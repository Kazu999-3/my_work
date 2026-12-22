// Web Audio API AudioWorkletProcessor
// ネイティブサンプルレート(48kHz/44.1kHz等)のステレオ音声をモノラル合成し、
// 折り返し雑音を抑える平均化ダウンサンプリングで 16kHz Int16 PCM (0.25秒単位) に変換する

const TARGET_SAMPLE_RATE = 16000;
const CHUNK_SAMPLES = 4000; // 16000Hz * 0.25秒 = 4000サンプル (8000 bytes)

class Pcm16kDownsamplerProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this._ratio = sampleRate / TARGET_SAMPLE_RATE;
    this._inputOffset = 0;
    this._accumSum = 0;
    this._accumCount = 0;
    this._outBuffer = new Int16Array(CHUNK_SAMPLES);
    this._outIndex = 0;
  }

  process(inputs) {
    const input = inputs[0];
    if (!input || input.length === 0 || !input[0]) {
      return true;
    }

    const channelCount = input.length;
    const frameLength = input[0].length;

    for (let i = 0; i < frameLength; i++) {
      let mono = 0;
      for (let ch = 0; ch < channelCount; ch++) {
        mono += input[ch][i];
      }
      mono /= channelCount;

      this._accumSum += mono;
      this._accumCount += 1;
      this._inputOffset += 1;

      if (this._inputOffset >= this._ratio) {
        this._inputOffset -= this._ratio;
        const averaged = this._accumCount > 0 ? this._accumSum / this._accumCount : 0;
        this._accumSum = 0;
        this._accumCount = 0;

        const clamped = Math.max(-1, Math.min(1, averaged));
        this._outBuffer[this._outIndex++] =
          clamped < 0 ? Math.round(clamped * 32768) : Math.round(clamped * 32767);

        if (this._outIndex >= CHUNK_SAMPLES) {
          const transferChunk = this._outBuffer;
          this.port.postMessage(transferChunk.buffer, [transferChunk.buffer]);
          this._outBuffer = new Int16Array(CHUNK_SAMPLES);
          this._outIndex = 0;
        }
      }
    }

    return true;
  }
}

registerProcessor("pcm-16k-downsampler", Pcm16kDownsamplerProcessor);
