/* FM Studio recorder tap: hands raw audio to the page in 4096-frame blocks,
   each stamped with the audio clock time of its first frame. No compression,
   so a take lands sample-accurate. */
class FMRecTap extends AudioWorkletProcessor {
  constructor() { super(); this.buf = null; this.n = 0; this.t0 = 0; }
  process(inputs) {
    const inp = inputs[0];
    if (!inp || !inp.length) return true;
    const frames = inp[0].length;
    if (!this.buf) { this.buf = inp.map(() => new Float32Array(4096)); this.n = 0; }
    if (this.n === 0) this.t0 = currentTime;
    const chs = Math.min(inp.length, this.buf.length);
    for (let c = 0; c < chs; c++) this.buf[c].set(inp[c], this.n);
    this.n += frames;
    if (this.n >= 4096) { this.port.postMessage({ t: this.t0, ch: this.buf }, this.buf.map(b => b.buffer)); this.buf = null; this.n = 0; }
    return true;
  }
}
registerProcessor('fm-rec-tap', FMRecTap);
