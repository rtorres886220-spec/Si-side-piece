/**
 * Sidekick AudioWorkletProcessor — converts microphone Float32 frames to 16 kHz Int16 PCM
 * off the main UI thread without wiring capture audio back to speaker output.
 */
class SidekickPcmCaptureProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this._targetRate = 16000;
    this._accumulator = [];
  }

  process(inputs) {
    const inputList = inputs && inputs[0];
    const channel = inputList && inputList[0];
    if (!channel || channel.length === 0) return true;

    const srcRate = typeof sampleRate === "number" && sampleRate > 0 ? sampleRate : 48000;
    const ratio = srcRate / this._targetRate;
    const outLen = Math.max(1, Math.floor(channel.length / ratio));
    const pcm = new Int16Array(outLen);
    for (let i = 0; i < outLen; i++) {
      const idx = Math.min(channel.length - 1, Math.floor(i * ratio));
      const s = Math.max(-1, Math.min(1, channel[idx] || 0));
      pcm[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
    }
    this.port.postMessage(pcm.buffer, [pcm.buffer]);
    return true;
  }
}

registerProcessor("sidekick-pcm-capture", SidekickPcmCaptureProcessor);
