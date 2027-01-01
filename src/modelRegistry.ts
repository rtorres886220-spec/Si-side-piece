/**
 * Single source of truth for official free-tier Gemini models, client isolation,
 * role-based thinking policies, and strict parameter sanitization.
 *
 * Strictly excludes paid-only models and deprecated/retiring models.
 */

export type ModelCategory =
  | 'text'
  | 'stt'
  | 'tts'
  | 'live'
  | 'live_stt'
  | 'live_translate'
  | 'embedding'
  | 'decision';

export type ModelClientType = 'default' | 'audio' | 'live' | 'decisions';

export type ThinkingRole = 'answer' | 'plan' | 'critic' | 'action_route' | 'live';

export type InteractionsThinkingLevel = 'minimal' | 'low' | 'medium' | 'high' | 'xhigh';

export interface GeminiModelSpec {
  id: string;
  displayName: string;
  shortNote: string;
  category: ModelCategory;
  clientType: ModelClientType;
  apiVersion: 'v1' | 'v1beta';
  maxThinkingLevel: InteractionsThinkingLevel | null;
  adaptiveThinkingLevel: InteractionsThinkingLevel | null;
  supportsTemperature: boolean;
  supportsMinimalThinking: boolean;
  supportsTools: boolean;
  isDefault?: boolean;
  selectable: boolean;
  probeOnlyAlias?: boolean;
  legacyCheck?: boolean;
}

export const DEFAULT_MODEL_ID = 'gemini-3.5-flash-lite';

export const PAID_EXCLUDED_MODELS = new Set([
  'gemini-4-carbon',
  'gemini-4-neon',
  'gemini-4-argon',
  'gemini-3-pro-image',
  'gemini-nano-banana-3',
  'gemini-3.1-flash-lite-image',
  'gemini-omni-1.2-flash',
  'genie-4',
  'lyria-4',
  'lyria-3.5',
  'lyria-3-clip-preview',
  'antigravity-preview-09-2026',
  'deep-research-preview-04-2026',
  'deep-research-max-preview-04-2026',
]);

export const DEPRECATED_MODELS = new Set([
  'gemini-1.5-flash',
  'gemini-1.5-pro',
  'gemini-pro',
  'gemini-2.0-flash',
  'gemini-2.0-pro',
  'gemini-2.0-flash-thinking',
  'lyria-realtime-exp',
]);

export const FREE_TIER_MODELS: readonly GeminiModelSpec[] = [
  {
    id: 'gemini-3.5-flash-lite',
    displayName: 'gemini-3.5-flash-lite',
    shortNote: 'Default · Fast',
    category: 'text',
    clientType: 'default',
    apiVersion: 'v1',
    maxThinkingLevel: 'high',
    adaptiveThinkingLevel: 'minimal',
    supportsTemperature: true,
    supportsMinimalThinking: true,
    supportsTools: true,
    isDefault: true,
    selectable: true,
  },
  {
    id: 'gemini-helium',
    displayName: 'gemini-helium',
    shortNote: 'Gemini 4 Flash · xhigh thinking',
    category: 'text',
    clientType: 'default',
    apiVersion: 'v1',
    maxThinkingLevel: 'xhigh',
    adaptiveThinkingLevel: 'minimal',
    supportsTemperature: false,
    supportsMinimalThinking: true,
    supportsTools: true,
    selectable: true,
  },
  {
    id: 'gemini-4-hydrogen',
    displayName: 'gemini-4-hydrogen',
    shortNote: 'Hydrogen · xhigh thinking',
    category: 'text',
    clientType: 'default',
    apiVersion: 'v1',
    maxThinkingLevel: 'xhigh',
    adaptiveThinkingLevel: 'low',
    supportsTemperature: false,
    supportsMinimalThinking: false,
    supportsTools: true,
    selectable: true,
  },
  {
    id: 'gemini-flash-latest',
    displayName: 'gemini-flash-latest',
    shortNote: 'Alias probe only',
    category: 'text',
    clientType: 'default',
    apiVersion: 'v1',
    maxThinkingLevel: 'high',
    adaptiveThinkingLevel: 'low',
    supportsTemperature: false,
    supportsMinimalThinking: false,
    supportsTools: true,
    selectable: false,
    probeOnlyAlias: true,
  },
  {
    id: 'gemini-3.5-transcribe',
    displayName: 'gemini-3.5-transcribe',
    shortNote: 'Pre-recorded STT',
    category: 'stt',
    clientType: 'audio',
    apiVersion: 'v1beta',
    maxThinkingLevel: null,
    adaptiveThinkingLevel: null,
    supportsTemperature: false,
    supportsMinimalThinking: false,
    supportsTools: false,
    selectable: false,
  },
  {
    id: 'gemini-3.8-flash-lite-tts',
    displayName: 'gemini-3.8-flash-lite-tts',
    shortNote: 'Standard TTS (WAV / L16 PCM)',
    category: 'tts',
    clientType: 'audio',
    apiVersion: 'v1beta',
    maxThinkingLevel: null,
    adaptiveThinkingLevel: null,
    supportsTemperature: false,
    supportsMinimalThinking: false,
    supportsTools: false,
    selectable: false,
  },
  {
    id: 'gemini-3.8-flash-tts',
    displayName: 'gemini-3.8-flash-tts',
    shortNote: 'Multi-speaker / expressive TTS',
    category: 'tts',
    clientType: 'audio',
    apiVersion: 'v1beta',
    maxThinkingLevel: null,
    adaptiveThinkingLevel: null,
    supportsTemperature: false,
    supportsMinimalThinking: false,
    supportsTools: false,
    selectable: false,
  },
  {
    id: 'gemini-4-live',
    displayName: 'gemini-4-live',
    shortNote: 'Live audio/video (max HIGH)',
    category: 'live',
    clientType: 'live',
    apiVersion: 'v1beta',
    maxThinkingLevel: 'high',
    adaptiveThinkingLevel: 'minimal',
    supportsTemperature: false,
    supportsMinimalThinking: true,
    supportsTools: true,
    selectable: false,
  },
  {
    id: 'gemini-3.5-transcribe-live',
    displayName: 'gemini-3.5-transcribe-live',
    shortNote: 'Live STT',
    category: 'live_stt',
    clientType: 'live',
    apiVersion: 'v1beta',
    maxThinkingLevel: null,
    adaptiveThinkingLevel: null,
    supportsTemperature: false,
    supportsMinimalThinking: false,
    supportsTools: false,
    selectable: false,
  },
  {
    id: 'gemini-4-live-translate',
    displayName: 'gemini-4-live-translate',
    shortNote: 'Live speech translation',
    category: 'live_translate',
    clientType: 'live',
    apiVersion: 'v1beta',
    maxThinkingLevel: null,
    adaptiveThinkingLevel: null,
    supportsTemperature: false,
    supportsMinimalThinking: false,
    supportsTools: false,
    selectable: false,
  },
  {
    id: 'gemini-embedding-2',
    displayName: 'gemini-embedding-2',
    shortNote: 'Multimodal embeddings',
    category: 'embedding',
    clientType: 'default',
    apiVersion: 'v1',
    maxThinkingLevel: null,
    adaptiveThinkingLevel: null,
    supportsTemperature: false,
    supportsMinimalThinking: false,
    supportsTools: false,
    selectable: false,
  },
  {
    id: 'gemini-decision-2',
    displayName: 'gemini-decision-2',
    shortNote: 'Calibrated Decisions API',
    category: 'decision',
    clientType: 'decisions',
    apiVersion: 'v1beta',
    maxThinkingLevel: null,
    adaptiveThinkingLevel: null,
    supportsTemperature: false,
    supportsMinimalThinking: false,
    supportsTools: false,
    selectable: false,
  },
  {
    id: 'gemini-decision-1',
    displayName: 'gemini-decision-1',
    shortNote: 'Legacy Decisions check',
    category: 'decision',
    clientType: 'decisions',
    apiVersion: 'v1beta',
    maxThinkingLevel: null,
    adaptiveThinkingLevel: null,
    supportsTemperature: false,
    supportsMinimalThinking: false,
    supportsTools: false,
    selectable: false,
    legacyCheck: true,
  },
] as const;

const MODEL_MAP = new Map<string, GeminiModelSpec>(
  FREE_TIER_MODELS.map((m) => [m.id, m])
);

export const SELECTABLE_TEXT_MODELS: readonly GeminiModelSpec[] =
  FREE_TIER_MODELS.filter((m) => m.selectable && m.category === 'text');

export const SELECTABLE_TEXT_MODEL_IDS = new Set<string>(
  SELECTABLE_TEXT_MODELS.map((m) => m.id)
);

export function getModelSpec(id: string | undefined | null): GeminiModelSpec | undefined {
  if (!id) return undefined;
  return MODEL_MAP.get(String(id).trim());
}

export function isModelSelectableText(
  id: string | undefined | null,
  verifiedAliases?: Set<string>
): boolean {
  const clean = String(id || '').trim();
  if (!clean) return false;
  if (SELECTABLE_TEXT_MODEL_IDS.has(clean)) return true;
  if (clean === 'gemini-flash-latest' && verifiedAliases?.has(clean)) return true;
  return false;
}

export function validateTextModelSelection(
  requestedModel: unknown,
  verifiedAliases?: Set<string>
): { ok: true; model: string; spec: GeminiModelSpec } | { ok: false; status: number; error: string } {
  const raw = typeof requestedModel === 'string' && requestedModel.trim()
    ? requestedModel.trim()
    : DEFAULT_MODEL_ID;

  if (PAID_EXCLUDED_MODELS.has(raw)) {
    return {
      ok: false,
      status: 400,
      error: `Model "${raw}" requires a paid API key and is excluded from the free-tier registry.`,
    };
  }
  if (DEPRECATED_MODELS.has(raw)) {
    return {
      ok: false,
      status: 400,
      error: `Model "${raw}" is deprecated and unsupported.`,
    };
  }
  const spec = getModelSpec(raw);
  if (!spec || spec.category !== 'text') {
    return {
      ok: false,
      status: 400,
      error: `Model "${raw}" is not an allowed free-tier text model.`,
    };
  }
  if (spec.probeOnlyAlias && !verifiedAliases?.has(raw)) {
    return {
      ok: false,
      status: 400,
      error: `Alias "${raw}" has not been verified as available on this free-tier key. Run Verify Free-Tier Models first.`,
    };
  }
  return { ok: true, model: raw, spec };
}

export function resolveThinkingLevelForRole(
  modelId: string,
  role: ThinkingRole = 'answer'
): InteractionsThinkingLevel | undefined {
  const spec = getModelSpec(modelId);
  if (!spec || !spec.maxThinkingLevel) return undefined;

  if (spec.category === 'live') {
    const raw = role === 'action_route'
      ? (spec.adaptiveThinkingLevel ?? 'minimal')
      : spec.maxThinkingLevel;
    // Live API closes WS with 1007 on XHIGH.
    return raw === 'xhigh' ? 'high' : raw;
  }

  if (role === 'action_route') {
    const candidate = spec.adaptiveThinkingLevel ?? 'low';
    if (candidate === 'minimal' && !spec.supportsMinimalThinking) {
      return 'low';
    }
    return candidate;
  }

  // Max thinking on user-facing answers, plans, and audits/critic passes.
  return spec.maxThinkingLevel;
}

export function clampThinkingLevelForModel(
  modelId: string,
  level: string | undefined | null
): InteractionsThinkingLevel | undefined {
  const spec = getModelSpec(modelId);
  if (!spec || !spec.maxThinkingLevel) return undefined;
  if (!level) return undefined;

  const lower = String(level).trim().toLowerCase();
  const valid: InteractionsThinkingLevel[] = ['minimal', 'low', 'medium', 'high', 'xhigh'];
  if (!valid.includes(lower as InteractionsThinkingLevel)) return undefined;

  let normalized = lower as InteractionsThinkingLevel;

  if (normalized === 'minimal' && !spec.supportsMinimalThinking) {
    normalized = 'low';
  }
  if (normalized === 'xhigh' && spec.maxThinkingLevel !== 'xhigh') {
    normalized = spec.maxThinkingLevel;
  }
  return normalized;
}

export function toUpperThinkingLevel(
  level: InteractionsThinkingLevel | undefined
): 'MINIMAL' | 'LOW' | 'MEDIUM' | 'HIGH' | 'XHIGH' | undefined {
  if (!level) return undefined;
  return level.toUpperCase() as 'MINIMAL' | 'LOW' | 'MEDIUM' | 'HIGH' | 'XHIGH';
}

export function sanitizeGenerationConfigForModel(
  modelId: string,
  rawConfig: Record<string, any> | undefined,
  role: ThinkingRole = 'answer',
  mode: 'interactions' | 'generateContent' = 'interactions'
): Record<string, any> {
  const spec = getModelSpec(modelId);
  const input = { ...(rawConfig || {}) };
  const out: Record<string, any> = {};

  const maxOut = input.maxOutputTokens ?? input.max_output_tokens;
  if (typeof maxOut === 'number' && Number.isFinite(maxOut) && maxOut > 0) {
    if (mode === 'interactions') out.max_output_tokens = maxOut;
    else out.maxOutputTokens = maxOut;
  }

  if (typeof input.seed === 'number' && Number.isFinite(input.seed)) {
    out.seed = input.seed;
  }

  // Strictly preserve only model-supported sampling parameters.
  if (spec?.supportsTemperature) {
    const temp = input.temperature;
    if (typeof temp === 'number' && Number.isFinite(temp)) {
      out.temperature = temp;
    }
  }

  // Pass through structured response fields for generateContent legacy callers.
  if (mode === 'generateContent') {
    if (input.responseMimeType) out.responseMimeType = input.responseMimeType;
    if (input.responseSchema) out.responseSchema = input.responseSchema;
  }

  // Resolve and clamp thinking level (never emit thinking_budget on Gemini 4 / Helium).
  if (spec?.maxThinkingLevel) {
    const requestedLevel =
      input.thinking_level ??
      input.thinkingLevel ??
      input.thinkingConfig?.thinkingLevel ??
      input.thinkingConfig?.thinking_level;

    const resolvedLevel =
      requestedLevel !== undefined
        ? clampThinkingLevelForModel(modelId, String(requestedLevel))
        : resolveThinkingLevelForRole(modelId, role);

    if (resolvedLevel) {
      if (mode === 'interactions') {
        out.thinking_level = resolvedLevel;
      } else {
        out.thinkingConfig = {
          thinkingLevel: toUpperThinkingLevel(resolvedLevel),
        };
      }
    }
  }

  return out;
}

const UPPER_TO_LOWER_SCHEMA_TYPE: Record<string, string> = {
  OBJECT: 'object',
  ARRAY: 'array',
  STRING: 'string',
  NUMBER: 'number',
  INTEGER: 'integer',
  BOOLEAN: 'boolean',
};

export function normalizeJsonSchemaTypes(schema: any): any {
  if (!schema || typeof schema !== 'object') return schema;
  if (Array.isArray(schema)) return schema.map((item) => normalizeJsonSchemaTypes(item));
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(schema)) {
    if (k === 'type' && typeof v === 'string') {
      const upper = v.trim().toUpperCase();
      out[k] = UPPER_TO_LOWER_SCHEMA_TYPE[upper] || v.toLowerCase();
    } else if (v && typeof v === 'object') {
      out[k] = normalizeJsonSchemaTypes(v);
    } else {
      out[k] = v;
    }
  }
  return out;
}

export function sanitizeSecret(msg: unknown): string {
  const str = msg instanceof Error ? msg.message : String(msg ?? 'Unknown error');
  return str.replace(/AIza[0-9A-Za-z\-_]+/g, '[REDACTED_API_KEY]');
}

export function extractHttpStatus(err: any): number {
  const raw =
    err?.status ??
    err?.statusCode ??
    err?.response?.status ??
    err?.code;
  if (typeof raw === 'number' && raw >= 400 && raw <= 599) return raw;
  const msg = String(err?.message || '');
  const m = msg.match(/\b(400|401|403|404|408|409|413|429|500|502|503|504)\b/);
  return m ? Number(m[1]) : 500;
}

export interface ModelProbeResult {
  model: string;
  displayName: string;
  category: ModelCategory;
  apiVersion: 'v1' | 'v1beta';
  thinkingSent: string | null;
  ok: boolean;
  httpStatus: number;
  latencyMs: number;
  detail: string;
  errorMessage?: string;
  probeOnlyAlias?: boolean;
  legacyCheck?: boolean;
}

/**
 * Generates a tiny valid 24kHz/16kHz 16-bit mono PCM WAV buffer (~0.25s silence + gentle tone)
 * for live audio model verification without requiring external fixture files.
 */
export function buildTestWavBase64(sampleRate = 16000, durationMs = 300): string {
  const numSamples = Math.max(1, Math.floor((sampleRate * durationMs) / 1000));
  const dataBytes = numSamples * 2;
  const buf = Buffer.alloc(44 + dataBytes);

  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + dataBytes, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16); // PCM chunk size
  buf.writeUInt16LE(1, 20); // PCM format
  buf.writeUInt16LE(1, 22); // mono
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28); // byte rate
  buf.writeUInt16LE(2, 32); // block align
  buf.writeUInt16LE(16, 34); // bits per sample
  buf.write('data', 36);
  buf.writeUInt32LE(dataBytes, 40);

  for (let i = 0; i < numSamples; i++) {
    const sample = Math.round(Math.sin((2 * Math.PI * 440 * i) / sampleRate) * 4000);
    buf.writeInt16LE(sample, 44 + i * 2);
  }
  return buf.toString('base64');
}

export function buildTestPcm16Base64(sampleRate = 16000, durationMs = 200): string {
  const numSamples = Math.max(1, Math.floor((sampleRate * durationMs) / 1000));
  const buf = Buffer.alloc(numSamples * 2);
  for (let i = 0; i < numSamples; i++) {
    const sample = Math.round(Math.sin((2 * Math.PI * 440 * i) / sampleRate) * 2000);
    buf.writeInt16LE(sample, i * 2);
  }
  return buf.toString('base64');
}
