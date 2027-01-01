import { GoogleGenAI, Modality, ThinkingLevel } from '@google/genai';
import {
  FREE_TIER_MODELS,
  buildTestPcm16Base64,
  buildTestWavBase64,
  extractHttpStatus,
  sanitizeSecret,
  type GeminiModelSpec,
  type ModelProbeResult,
} from './modelRegistry.ts';

export interface IsolatedGeminiClients {
  ai: GoogleGenAI;
  audioAi: GoogleGenAI;
  liveAi: GoogleGenAI;
  decisionsAi: GoogleGenAI;
}

const DEFAULT_HEADERS = { 'User-Agent': 'aistudio-build' };

function createClientBundle(apiKey: string): IsolatedGeminiClients {
  // Default v1 client (Interactions API + multimodal embedContent)
  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: {
      timeout: 60000,
      headers: DEFAULT_HEADERS,
    },
  });

  // Dedicated v1beta clients (required on @google/genai >= 3.0.0 where default is v1)
  const audioAi = new GoogleGenAI({
    apiKey,
    apiVersion: 'v1beta',
    httpOptions: {
      timeout: 60000,
      headers: DEFAULT_HEADERS,
    },
  });

  const liveAi = new GoogleGenAI({
    apiKey,
    apiVersion: 'v1beta',
    httpOptions: {
      headers: DEFAULT_HEADERS,
    },
  });

  const decisionsAi = new GoogleGenAI({
    apiKey,
    apiVersion: 'v1beta',
    httpOptions: {
      timeout: 30000,
      headers: DEFAULT_HEADERS,
    },
  });

  return { ai, audioAi, liveAi, decisionsAi };
}

function normalizeEnvApiKey(): string | undefined {
  const raw = process.env.GEMINI_API_KEY;
  if (!raw) return undefined;
  const cleaned = String(raw).replace(/['"\s]/g, '').trim();
  return cleaned || undefined;
}

// Module-scope shared clients initialized for process.env.GEMINI_API_KEY
let envClientsKey: string | undefined = normalizeEnvApiKey();
let envClients: IsolatedGeminiClients | null = envClientsKey
  ? createClientBundle(envClientsKey)
  : null;

export function getGeminiClients(overrideApiKey?: string): IsolatedGeminiClients | null {
  const cleanOverride = overrideApiKey
    ? String(overrideApiKey).replace(/['"\s]/g, '').trim()
    : undefined;
  const envKey = normalizeEnvApiKey();

  if (cleanOverride && cleanOverride !== envKey) {
    return createClientBundle(cleanOverride);
  }
  if (!envKey) return null;
  if (!envClients || envClientsKey !== envKey) {
    envClientsKey = envKey;
    envClients = createClientBundle(envKey);
  }
  return envClients;
}

export function getActiveApiKey(overrideApiKey?: string): string | undefined {
  const cleanOverride = overrideApiKey
    ? String(overrideApiKey).replace(/['"\s]/g, '').trim()
    : undefined;
  return cleanOverride || normalizeEnvApiKey();
}

async function probeSingleLiveModel(
  liveAi: GoogleGenAI,
  spec: GeminiModelSpec
): Promise<ModelProbeResult> {
  const start = performance.now();
  const thinkingSent = spec.id === 'gemini-4-live' ? 'HIGH' : null;
  let session: any = null;
  let settled = false;

  return new Promise<ModelProbeResult>((resolve) => {
    const finish = (res: Omit<ModelProbeResult, 'latencyMs'>) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (session) {
        try {
          session.close();
        } catch {}
      }
      resolve({
        ...res,
        latencyMs: Math.round(performance.now() - start),
      });
    };

    const timer = setTimeout(() => {
      finish({
        model: spec.id,
        displayName: spec.displayName,
        category: spec.category,
        apiVersion: spec.apiVersion,
        thinkingSent,
        ok: false,
        httpStatus: 504,
        detail: 'Live WebSocket handshake timed out after 12s',
        errorMessage: 'Connection timeout',
      });
    }, 12000);

    const config: Record<string, any> =
      spec.category === 'live_stt'
        ? {
            responseModalities: [Modality.TEXT],
            inputAudioTranscription: { languageCodes: [] },
          }
        : spec.category === 'live_translate'
        ? {
            responseModalities: [Modality.AUDIO],
            inputAudioTranscription: {},
            outputAudioTranscription: {},
            translationConfig: {
              targetLanguageCode: 'es',
              echoTargetLanguage: false,
            },
          }
        : {
            responseModalities: [Modality.AUDIO],
            thinkingConfig: { thinkingLevel: ThinkingLevel.HIGH },
            systemInstruction: 'Respond concisely.',
          };

    let setupCompleteAck = false;
    let audioSent = false;
    let ackDetail = 'Live v1beta server ack verified';

    const tryCompleteSuccess = () => {
      if (settled || !setupCompleteAck || !audioSent) return;
      finish({
        model: spec.id,
        displayName: spec.displayName,
        category: spec.category,
        apiVersion: spec.apiVersion,
        thinkingSent,
        ok: true,
        httpStatus: 200,
        detail: ackDetail,
      });
    };

    liveAi.live
      .connect({
        model: spec.id,
        config,
        callbacks: {
          onopen: () => {
            // Send tiny PCM chunk to verify live channel accepts input cleanly
            try {
              const pcm = buildTestPcm16Base64(16000, 150);
              setTimeout(() => {
                if (settled) return;
                if (session) {
                  try {
                    session.sendRealtimeInput({
                      audio: { data: pcm, mimeType: 'audio/pcm;rate=16000' },
                    });
                    audioSent = true;
                    tryCompleteSuccess();
                  } catch {}
                }
                setTimeout(() => {
                  if (!settled && !setupCompleteAck) {
                    finish({
                      model: spec.id,
                      displayName: spec.displayName,
                      category: spec.category,
                      apiVersion: spec.apiVersion,
                      thinkingSent,
                      ok: false,
                      httpStatus: 504,
                      detail: 'No Live server setupComplete or response acknowledgment received',
                      errorMessage: 'Missing Live setupComplete acknowledgment',
                    });
                  }
                }, 3200);
              }, 200);
            } catch (err: any) {
              finish({
                model: spec.id,
                displayName: spec.displayName,
                category: spec.category,
                apiVersion: spec.apiVersion,
                thinkingSent,
                ok: false,
                httpStatus: extractHttpStatus(err),
                detail: 'Live WebSocket input send failed',
                errorMessage: sanitizeSecret(err),
              });
            }
          },
          onerror: (err: any) => {
            finish({
              model: spec.id,
              displayName: spec.displayName,
              category: spec.category,
              apiVersion: spec.apiVersion,
              thinkingSent,
              ok: false,
              httpStatus: extractHttpStatus(err),
              detail: 'Live WebSocket error',
              errorMessage: sanitizeSecret(err?.message || err),
            });
          },
          onclose: (evt: any) => {
            if (!settled) {
              const code = evt?.code;
              const reason = evt?.reason || `WS closed (code ${code ?? 'unknown'})`;
              finish({
                model: spec.id,
                displayName: spec.displayName,
                category: spec.category,
                apiVersion: spec.apiVersion,
                thinkingSent,
                ok: false,
                httpStatus: code === 1007 ? 400 : 502,
                detail: `WebSocket closed early (${code ?? 'unknown'})`,
                errorMessage: sanitizeSecret(reason),
              });
            }
          },
          onmessage: (msg: any) => {
            if (msg?.setupComplete || msg?.serverContent || msg?.toolCall) {
              setupCompleteAck = true;
              ackDetail = msg?.setupComplete
                ? 'Live v1beta setupComplete & 16kHz PCM verified'
                : 'Live v1beta server response & 16kHz PCM verified';
              tryCompleteSuccess();
            }
          },
        },
      })
      .then((s) => {
        session = s;
        if (settled) {
          try {
            s.close();
          } catch {}
        }
      })
      .catch((err) => {
        finish({
          model: spec.id,
          displayName: spec.displayName,
          category: spec.category,
          apiVersion: spec.apiVersion,
          thinkingSent,
          ok: false,
          httpStatus: extractHttpStatus(err),
          detail: 'Live connection failed',
          errorMessage: sanitizeSecret(err),
        });
      });
  });
}

async function probeSingleModel(
  clients: IsolatedGeminiClients,
  spec: GeminiModelSpec
): Promise<ModelProbeResult> {
  const start = performance.now();
  const base = {
    model: spec.id,
    displayName: spec.displayName,
    category: spec.category,
    apiVersion: spec.apiVersion,
    probeOnlyAlias: spec.probeOnlyAlias,
    legacyCheck: spec.legacyCheck,
  };

  try {
    if (spec.category === 'text') {
      const thinkingLevel = spec.maxThinkingLevel ?? undefined;
      const params: Record<string, any> = {
        model: spec.id,
        input: 'Reply with the single word OK.',
        store: false,
      };
      if (thinkingLevel) {
        params.generation_config = { thinking_level: thinkingLevel };
      }

      const interaction: any = await clients.ai.interactions.create(params as any);
      const output = typeof interaction?.output_text === 'string'
        ? interaction.output_text.trim().slice(0, 60)
        : '';
      return {
        ...base,
        thinkingSent: thinkingLevel ?? null,
        ok: true,
        httpStatus: 200,
        latencyMs: Math.round(performance.now() - start),
        detail: output ? `output_text="${output}"` : `status=${interaction?.status ?? 'ok'}`,
      };
    }

    if (spec.category === 'stt') {
      const wavB64 = buildTestWavBase64(16000, 300);
      const interaction: any = await clients.audioAi.interactions.create({
        model: spec.id,
        input: [
          { type: 'audio', data: wavB64, mime_type: 'audio/wav' },
          { type: 'text', text: 'Transcribe this audio. If only a tone is present, reply with "tone".' },
        ],
        store: false,
      } as any);
      const txt = typeof interaction?.output_text === 'string'
        ? interaction.output_text.trim().slice(0, 60)
        : '';
      return {
        ...base,
        thinkingSent: null,
        ok: true,
        httpStatus: 200,
        latencyMs: Math.round(performance.now() - start),
        detail: txt ? `output_text="${txt}"` : 'Audio accepted on v1beta',
      };
    }

    if (spec.category === 'tts') {
      const isExpressive = spec.id === 'gemini-3.8-flash-tts';
      const payload: Record<string, any> = isExpressive
        ? {
            model: spec.id,
            input: [
              {
                type: 'text',
                text: 'Alex: Ready.',
                annotations: [
                  { type: 'speech_metadata', speaker: 'Alex', style: 'Clear, concise' },
                ],
              },
            ],
            response_format: { type: 'audio' },
            generation_config: {
              speech_config: {
                speakers: [{ speaker: 'Alex', voice: 'Puck' }],
              },
            },
            store: false,
          }
        : {
            model: spec.id,
            input: [
              {
                type: 'text',
                text: 'Ready.',
                annotations: [{ type: 'speech_metadata', style: 'Clear, neutral' }],
              },
            ],
            response_format: { type: 'audio' },
            generation_config: {
              speech_config: [{ language: 'en-US', voice: 'Kore' }],
            },
            store: false,
          };

      const interaction: any = await clients.audioAi.interactions.create(payload as any);
      const audioData = interaction?.output_audio?.data;
      const mime = interaction?.output_audio?.mime_type || 'audio/wav';
      const byteLen = typeof audioData === 'string' ? Math.floor((audioData.length * 3) / 4) : 0;
      if (!audioData) {
        return {
          ...base,
          thinkingSent: null,
          ok: false,
          httpStatus: 502,
          latencyMs: Math.round(performance.now() - start),
          detail: 'No output_audio returned',
          errorMessage: `status=${interaction?.status ?? 'unknown'}`,
        };
      }
      return {
        ...base,
        thinkingSent: null,
        ok: true,
        httpStatus: 200,
        latencyMs: Math.round(performance.now() - start),
        detail: `${mime} (${byteLen.toLocaleString()} bytes)`,
      };
    }

    if (spec.category === 'embedding') {
      const result: any = await clients.ai.models.embedContent({
        model: spec.id,
        contents: ['Sidekick verification probe'],
      });
      const dims = result?.embeddings?.[0]?.values?.length ?? 0;
      if (!dims) {
        return {
          ...base,
          thinkingSent: null,
          ok: false,
          httpStatus: 502,
          latencyMs: Math.round(performance.now() - start),
          detail: 'Empty embedding vector returned',
        };
      }
      return {
        ...base,
        thinkingSent: null,
        ok: true,
        httpStatus: 200,
        latencyMs: Math.round(performance.now() - start),
        detail: `vector dims=${dims}`,
      };
    }

    if (spec.category === 'decision') {
      const result: any = await clients.decisionsAi.decisions.create({
        model: spec.id,
        input: 'The user clicked the checkout button and wants to pay.',
        questions: {
          is_checkout: {
            type: 'noul',
            instructions: 'Is this related to checkout or payment?',
            criteria: {
              true_description: 'Yes, involves checkout or payment.',
              false_description: 'No, unrelated action.',
            },
          },
        },
      });
      const ans = result?.answers?.is_checkout;
      if (!ans) {
        const reason = result?.prompt_feedback ? JSON.stringify(result.prompt_feedback) : 'No answers returned';
        return {
          ...base,
          thinkingSent: null,
          ok: false,
          httpStatus: 400,
          latencyMs: Math.round(performance.now() - start),
          detail: 'Decisions API omitted answers',
          errorMessage: sanitizeSecret(reason),
        };
      }
      return {
        ...base,
        thinkingSent: null,
        ok: true,
        httpStatus: 200,
        latencyMs: Math.round(performance.now() - start),
        detail: `noul=${Number(ans.noul).toFixed(3)} conf=${Number(ans.confidence).toFixed(3)}`,
      };
    }

    if (
      spec.category === 'live' ||
      spec.category === 'live_stt' ||
      spec.category === 'live_translate'
    ) {
      return await probeSingleLiveModel(clients.liveAi, spec);
    }

    return {
      ...base,
      thinkingSent: null,
      ok: false,
      httpStatus: 400,
      latencyMs: Math.round(performance.now() - start),
      detail: `Unsupported category: ${spec.category}`,
    };
  } catch (err: any) {
    return {
      ...base,
      thinkingSent: spec.maxThinkingLevel ?? null,
      ok: false,
      httpStatus: extractHttpStatus(err),
      latencyMs: Math.round(performance.now() - start),
      detail: 'Probe failed',
      errorMessage: sanitizeSecret(err),
    };
  }
}

export async function probeAllFreeTierModels(
  clients: IsolatedGeminiClients,
  filterModels?: string[]
): Promise<{
  results: ModelProbeResult[];
  summary: { total: number; passed: number; failed: number; verifiedAliases: string[] };
}> {
  const filterSet = filterModels && filterModels.length > 0 ? new Set(filterModels) : null;
  const targets = filterSet
    ? FREE_TIER_MODELS.filter((m) => filterSet.has(m.id))
    : [...FREE_TIER_MODELS];

  // Probe sequentially in small batches (2 at a time) with pacing delay to avoid spiking free-tier RPM limits
  const results: ModelProbeResult[] = [];
  for (let i = 0; i < targets.length; i += 2) {
    const batch = targets.slice(i, i + 2);
    const batchRes = await Promise.all(batch.map((spec) => probeSingleModel(clients, spec)));
    results.push(...batchRes);
    if (i + 2 < targets.length) {
      await new Promise((r) => setTimeout(r, 400));
    }
  }

  const verifiedAliases = results
    .filter((r) => r.probeOnlyAlias && r.ok)
    .map((r) => r.model);

  const passed = results.filter((r) => r.ok).length;
  return {
    results,
    summary: {
      total: results.length,
      passed,
      failed: results.length - passed,
      verifiedAliases,
    },
  };
}
