// Mono input only. The output stays silent to avoid microphone feedback.
class RadioCapture extends AudioWorkletProcessor {
  constructor() {
    super();
    this.remaining = sampleRate * 10;
    this.chunk = new Float32Array(1024);
    this.used = 0;
  }

  process(inputs) {
    const input = inputs[0][0];
    if (!input) return true;
    const count = Math.min(input.length, this.remaining);
    this.chunk.set(input.subarray(0, count), this.used);
    this.remaining -= count;
    this.used += count;
    if (this.used === this.chunk.length || !this.remaining) {
      this.port.postMessage(this.chunk.subarray(0, this.used), [this.chunk.buffer]);
      this.chunk = new Float32Array(1024);
      this.used = 0;
    }
    return this.remaining > 0;
  }
}
registerProcessor('radio-capture', RadioCapture);
