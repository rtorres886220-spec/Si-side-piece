export type LiveVoiceMode = 'live' | 'live_stt' | 'live_translate';

export function resolveLiveModelForMode(mode: LiveVoiceMode): string {
  if (mode === 'live_stt') return 'gemini-3.5-transcribe-live';
  if (mode === 'live_translate') return 'gemini-4-live-translate';
  return 'gemini-4-live';
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function base64ToUint8Array(base64: string): Uint8Array {
  const bin = atob(base64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

export interface RecorderSession {
  stopAndTranscribe: () => Promise<{ transcript: string; model: string }>;
  cancel: () => void;
}

export async function startMicRecorder(baseUrl = ''): Promise<RecorderSession> {
  if (
    typeof navigator === 'undefined' ||
    !navigator.mediaDevices?.getUserMedia ||
    typeof MediaRecorder === 'undefined'
  ) {
    throw new Error('Microphone recording is not available in this browser.');
  }
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  const chunks: Blob[] = [];
  const recorder = new MediaRecorder(stream);
  recorder.ondataavailable = (ev) => {
    if (ev.data && ev.data.size > 0) chunks.push(ev.data);
  };
  recorder.start();

  const cleanup = () => {
    try {
      stream.getTracks().forEach((t) => t.stop());
    } catch {
      // ignore
    }
  };

  return {
    cancel: () => {
      try {
        if (recorder.state !== 'inactive') recorder.stop();
      } catch {
        // ignore
      }
      cleanup();
    },
    stopAndTranscribe: () =>
      new Promise((resolve, reject) => {
        recorder.onstop = async () => {
          cleanup();
          try {
            const blob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' });
            const buffer = await blob.arrayBuffer();
            const res = await fetch(`${baseUrl}/api/transcribe`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                audioBase64: arrayBufferToBase64(buffer),
                mimeType: blob.type || 'audio/webm',
                model: 'gemini-3.5-transcribe',
              }),
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok) {
              reject(new Error(data?.error || `Transcription failed (HTTP ${res.status})`));
              return;
            }
            resolve({
              transcript: String(data?.transcript ?? data?.text ?? '').trim(),
              model: String(data?.model || 'gemini-3.5-transcribe'),
            });
          } catch (err: any) {
            reject(new Error(err?.message || 'Transcription request failed'));
          }
        };
        try {
          if (recorder.state !== 'inactive') recorder.stop();
          else cleanup();
        } catch (err: any) {
          cleanup();
          reject(new Error(err?.message || 'Failed to stop recorder'));
        }
      }),
  };
}

export interface TTSPlaybackHandle {
  stop: () => void;
  promise: Promise<void>;
}

export async function speakViaServerTTS(
  text: string,
  options: {
    baseUrl?: string;
    voiceName?: string;
    model?: string;
    onEnd?: () => void;
    onError?: (err: Error) => void;
  } = {}
): Promise<TTSPlaybackHandle> {
  const baseUrl = options.baseUrl || '';
  const cleanText = String(text || '').trim().slice(0, 4000);
  if (!cleanText) {
    throw new Error('No text provided for TTS');
  }

  const res = await fetch(`${baseUrl}/api/tts`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      text: cleanText,
      voiceName: options.voiceName || 'Kore',
      model: options.model || 'gemini-3.8-flash-lite-tts',
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.audioBase64) {
    throw new Error(data?.error || `TTS failed (HTTP ${res.status})`);
  }

  const bytes = base64ToUint8Array(data.audioBase64);
  const blob = new Blob([bytes.buffer as ArrayBuffer], { type: data.mimeType || 'audio/wav' });
  const objectUrl = URL.createObjectURL(blob);
  const audio = new Audio(objectUrl);

  const cleanup = () => {
    try {
      URL.revokeObjectURL(objectUrl);
    } catch {
      // ignore
    }
  };

  const promise = new Promise<void>((resolve, reject) => {
    audio.onended = () => {
      cleanup();
      options.onEnd?.();
      resolve();
    };
    audio.onerror = () => {
      cleanup();
      const err = new Error('Audio playback failed');
      options.onError?.(err);
      reject(err);
    };
  });

  await audio.play();

  return {
    stop: () => {
      try {
        audio.pause();
        audio.currentTime = 0;
      } catch {
        // ignore
      }
      cleanup();
      options.onEnd?.();
    },
    promise,
  };
}

export class LiveGeminiVoiceClient {
  private ws: WebSocket | null = null;
  private stream: MediaStream | null = null;
  private captureCtx: AudioContext | null = null;
  private playCtx: AudioContext | null = null;
  private workletNode: AudioWorkletNode | null = null;
  private workletBlobUrl: string | null = null;
  private activeSources = new Set<AudioBufferSourceNode>();
  private nextPlayTime = 0;
  private handlers: {
    onStatus?: (status: string) => void;
    onTranscript?: (text: string, role: 'model' | 'user') => void;
    onError?: (message: string) => void;
    onClose?: () => void;
  };

  constructor(
    handlers: {
      onStatus?: (status: string) => void;
      onTranscript?: (text: string, role: 'model' | 'user') => void;
      onError?: (message: string) => void;
      onClose?: () => void;
    } = {}
  ) {
    this.handlers = handlers;
  }

  private stopQueuedPlayback() {
    for (const src of this.activeSources) {
      try {
        src.stop();
        src.disconnect();
      } catch {
        // ignore
      }
    }
    this.activeSources.clear();
    this.nextPlayTime = this.playCtx?.currentTime || 0;
  }

  async start(mode: LiveVoiceMode = 'live', wsOrigin = '') {
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof AudioContext === 'undefined' ||
      typeof AudioWorkletNode === 'undefined'
    ) {
      throw new Error('Live audio streaming requires Web Audio Worklet & microphone permission.');
    }

    const model = resolveLiveModelForMode(mode);
    const origin =
      wsOrigin ||
      (typeof window !== 'undefined'
        ? `${window.location.protocol === 'https:' ? 'wss:' : 'ws:'}//${window.location.host}`
        : '');
    const wsUrl = `${origin}/ws/live?mode=${encodeURIComponent(mode)}&model=${encodeURIComponent(model)}`;

    this.handlers.onStatus?.(`Requesting microphone…`);
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    this.stream = stream;

    this.handlers.onStatus?.(`Connecting ${model}…`);
    const ws = new WebSocket(wsUrl);
    this.ws = ws;

    const captureCtx = new AudioContext();
    this.captureCtx = captureCtx;
    const playCtx = new AudioContext({ sampleRate: 24000 });
    this.playCtx = playCtx;
    this.nextPlayTime = playCtx.currentTime;

    const workletCode = `
      class SidekickPcmCaptureProcessor extends AudioWorkletProcessor {
        constructor() {
          super();
          this._buf = [];
        }
        process(inputs) {
          const ch = inputs[0] && inputs[0][0];
          if (!ch || !ch.length) return true;
          const ratio = sampleRate / 16000;
          const outLen = Math.max(1, Math.floor(ch.length / ratio));
          const pcm = new Int16Array(outLen);
          for (let i = 0; i < outLen; i++) {
            const s = Math.max(-1, Math.min(1, ch[Math.floor(i * ratio)] || 0));
            pcm[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
          }
          this.port.postMessage(pcm.buffer, [pcm.buffer]);
          return true;
        }
      }
      registerProcessor('sidekick-pcm-capture', SidekickPcmCaptureProcessor);
    `;
    const blob = new Blob([workletCode], { type: 'application/javascript' });
    this.workletBlobUrl = URL.createObjectURL(blob);
    await captureCtx.audioWorklet.addModule(this.workletBlobUrl);

    const source = captureCtx.createMediaStreamSource(stream);
    const workletNode = new AudioWorkletNode(captureCtx, 'sidekick-pcm-capture');
    this.workletNode = workletNode;
    workletNode.port.onmessage = (ev) => {
      if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
      try {
        this.ws.send(
          JSON.stringify({
            audio: arrayBufferToBase64(ev.data as ArrayBuffer),
            mimeType: 'audio/pcm;rate=16000',
          })
        );
      } catch {
        // ignore send errors on close
      }
    };
    source.connect(workletNode);

    ws.onmessage = (ev) => {
      try {
        const msg = JSON.parse(ev.data);
        if (msg.ready) {
          this.handlers.onStatus?.(`Live · ${msg.model || model}`);
        } else if (msg.error) {
          this.handlers.onError?.(String(msg.error));
        } else if (msg.interimTranscript) {
          this.handlers.onTranscript?.(String(msg.interimTranscript), 'user');
        } else if (msg.inputTranscript) {
          this.handlers.onTranscript?.(String(msg.inputTranscript), 'user');
        } else if (msg.outputTranscript) {
          this.handlers.onTranscript?.(String(msg.outputTranscript), 'model');
        } else if (msg.interrupted) {
          this.stopQueuedPlayback();
        }
        if (msg.audio && this.playCtx) {
          const rawBytes = base64ToUint8Array(String(msg.audio));
          const samples = new Int16Array(
            rawBytes.buffer,
            rawBytes.byteOffset,
            Math.floor(rawBytes.byteLength / 2)
          );
          const f32 = new Float32Array(samples.length);
          for (let i = 0; i < samples.length; i++) f32[i] = samples[i] / 32768;
          const ab = this.playCtx.createBuffer(1, f32.length, 24000);
          ab.getChannelData(0).set(f32);
          const src = this.playCtx.createBufferSource();
          src.buffer = ab;
          src.connect(this.playCtx.destination);
          this.activeSources.add(src);
          src.onended = () => {
            this.activeSources.delete(src);
          };
          const startAt = Math.max(this.playCtx.currentTime, this.nextPlayTime);
          src.start(startAt);
          this.nextPlayTime = startAt + ab.duration;
        }
      } catch {
        // ignore parse noise
      }
    };

    ws.onerror = () => {
      this.handlers.onError?.('Live WebSocket connection error');
      this.stop();
    };

    ws.onclose = () => {
      if (this.ws === ws) this.stop();
    };
  }

  stop() {
    const hadWs = Boolean(this.ws);
    this.stopQueuedPlayback();
    try {
      this.workletNode?.disconnect();
    } catch {
      // ignore
    }
    this.workletNode = null;
    if (this.workletBlobUrl) {
      try {
        URL.revokeObjectURL(this.workletBlobUrl);
      } catch {
        // ignore
      }
      this.workletBlobUrl = null;
    }
    try {
      this.ws?.close();
    } catch {
      // ignore
    }
    this.ws = null;
    try {
      this.stream?.getTracks().forEach((t) => t.stop());
    } catch {
      // ignore
    }
    this.stream = null;
    try {
      this.captureCtx?.close();
    } catch {
      // ignore
    }
    this.captureCtx = null;
    try {
      this.playCtx?.close();
    } catch {
      // ignore
    }
    this.playCtx = null;
    this.nextPlayTime = 0;
    if (hadWs) this.handlers.onClose?.();
  }
}

export async function evaluateDecisionGate(params: {
  question: string;
  context?: string;
  criterion?: string;
  choices?: string[];
  baseUrl?: string;
}): Promise<{ decision?: unknown; model?: string } | null> {
  const res = await fetch(`${params.baseUrl || ''}/api/decisions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      question: params.question,
      context: params.context || '',
      criterion: params.criterion || '',
      choices: params.choices,
      model: 'gemini-decision-2',
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) return null;
  return data;
}

export async function rankTextsByEmbedding(params: {
  query: string;
  documents: string[];
  baseUrl?: string;
}): Promise<Array<{ index: number; score: number }> | null> {
  const res = await fetch(`${params.baseUrl || ''}/api/embeddings`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      query: params.query,
      documents: params.documents,
      model: 'gemini-embedding-2',
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !Array.isArray(data?.ranked)) return null;
  return data.ranked;
}
