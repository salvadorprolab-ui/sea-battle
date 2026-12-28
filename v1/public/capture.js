// Integrate input samples into 16 kHz mono bins. The audio thread owns the cap,
// even when the UI is suspended. The output is silent (no microphone feedback).
class Capture extends AudioWorkletProcessor {
  constructor() {
    super();
    this.data = new DataView(new ArrayBuffer(320000));
    this.count = this.sum = this.samples = this.phase = 0;
    this.port.onmessage = () => this.finish();
  }
  finish() {
    if (this.done) return;
    this.done = true;
    const audio = this.data.buffer.slice(0, this.count * 2);
    this.port.postMessage(audio, [audio]);
  }
  process(inputs) {
    if (this.done) return false;
    const input = inputs[0][0];
    if (!input) return true;
    for (const v of input) {
      this.sum += v;
      this.samples++;
      this.phase += 16000;
      if (this.phase >= sampleRate) {
        this.phase -= sampleRate;
        this.data.setInt16(
          this.count++ * 2,
          Math.max(-1, Math.min(1, this.sum / this.samples)) * 32767,
          true,
        );
        this.sum = this.samples = 0;
        if (this.count === 160000) {
          this.finish();
          return false;
        }
      }
    }
    return true;
  }
}
registerProcessor("radio-capture", Capture);
