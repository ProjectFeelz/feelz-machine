/* FM Studio VST bridge. Gathers audio in blocks for the FM Studio Helper,
   adds MIDI at the right sample, and plays back what the plugin returns a
   fixed number of samples later (the latency is constant, so notes are sent
   that much early and land on time). Until the helper answers, audio passes
   straight through. */
class FMVstBridge extends AudioWorkletProcessor {
  constructor(opts) {
    super();
    const o = (opts && opts.processorOptions) || {};
    this.B = o.block || 256;
    this.L = o.latency || 768;
    this.ready = false;
    this.inst = !!o.instrument;
    this.buf = [new Float32Array(this.B), new Float32Array(this.B)];
    this.fill = 0; this.blockStart = -1; this.seq = 0;
    this.midi = [];
    this.R = 1 << 15; this.ring = [new Float32Array(this.R), new Float32Array(this.R)];
    this.late = 0;
    // the dry sound keeps playing until the plugin's first block is back, so a plugin that is still loading
    // (or one just added beside it) never leaves a gap of silence. Instruments have no dry sound.
    this.wetFrom = Infinity;
    this.port.onmessage = ev => {
      const m = ev.data;
      if (m.type === 'midi') this.midi.push(m);
      else if (m.type === 'out') {
        const at = m.frame + this.L;
        if (this.wetFrom === Infinity) this.wetFrom = Math.max(at, currentFrame);
        // A block that comes back after its time has passed is not written into the
        // ring: those slots were already played and cleared, and anything left there
        // would sound a full ring later as a buzz. The delay grows instead.
        const from = Math.max(0, currentFrame - at);
        if (from > 0) this.late++;
        if (from >= m.frames) return;
        for (let c = 0; c < 2; c++) { const src = m.data[c], dst = this.ring[c]; for (let i = from; i < m.frames; i++) dst[(at + i) & (this.R - 1)] += src[i]; }
      }
      else if (m.type === 'ready') { this.ready = m.on; this.wetFrom = Infinity; if (m.latency) this.L = m.latency; }
      else if (m.type === 'latency') this.L = m.latency;
    };
  }
  process(inputs, outputs) {
    const inp = inputs[0] || [], out = outputs[0], n = out[0].length;
    const inL = inp[0], inR = inp[1] || inp[0];
    if (!this.ready) {
      // Pass-through (effects) or silence (instruments) until the plugin runs.
      for (let c = 0; c < out.length; c++) { const src = c === 0 ? inL : inR; if (src && !this.inst) out[c].set(src); else out[c].fill(0); }
      this.fill = 0; this.midi.length = 0;
      return true;
    }
    for (let i = 0; i < n; i++) {
      if (this.fill === 0) this.blockStart = currentFrame + i;
      this.buf[0][this.fill] = inL ? inL[i] : 0;
      this.buf[1][this.fill] = inR ? inR[i] : 0;
      if (++this.fill === this.B) {
        const f0 = this.blockStart, f1 = f0 + this.B, ev = [], keep = [];
        for (const m of this.midi) { if (m.frame < f1) ev.push([Math.max(0, m.frame - f0), m.b0, m.b1, m.b2]); else keep.push(m); }
        this.midi = keep;
        const data = [this.buf[0].slice(), this.buf[1].slice()];
        this.port.postMessage({ type: 'block', seq: this.seq++, frame: f0, frames: this.B, midi: ev, data, ch: this.inst ? 0 : 2 }, [data[0].buffer, data[1].buffer]);
        this.fill = 0;
      }
    }
    for (let c = 0; c < out.length; c++) {
      const r = this.ring[Math.min(c, 1)], o = out[c];
      const src = c === 0 ? inL : inR;
      for (let i = 0; i < n; i++) { const k = (currentFrame + i) & (this.R - 1); o[i] = (currentFrame + i < this.wetFrom) ? (!this.inst && src ? src[i] : 0) : r[k]; }
    }
    for (let c = 0; c < 2; c++) { const r = this.ring[c]; for (let i = 0; i < n; i++) r[(currentFrame + i) & (this.R - 1)] = 0; }
    if (this.late > 0) { this.port.postMessage({ type: 'late', count: this.late }); this.late = 0; }
    return true;
  }
}
registerProcessor('fm-vst-bridge', FMVstBridge);
