/* FM Studio drop: Denoiser, audio thread.
   It listens all the time and learns what the noise sounds like from the quiet parts (the gaps between words,
   the room before a take), one value per frequency band. Then every band that is close to that noise is turned
   down, and bands well above it (the voice, the instrument) pass through. AMOUNT is how far the noise is pulled
   down; at 0 the sound passes through untouched.
   Method: short-time FFT (2048 points, 75% overlap), a noise profile per bin learned from quiet frames, a smoothed
   Wiener-style gain with a floor set by AMOUNT, and overlap-add back to sound. */
const N = 2048, HOP = 512, BINS = N / 2 + 1;

function makeFFT(n) {
  const levels = Math.log2(n) | 0, rev = new Uint32Array(n), cos = new Float32Array(n / 2), sin = new Float32Array(n / 2);
  for (let i = 0; i < n; i++) { let r = 0; for (let b = 0; b < levels; b++) r |= ((i >>> b) & 1) << (levels - 1 - b); rev[i] = r; }
  for (let i = 0; i < n / 2; i++) { cos[i] = Math.cos(2 * Math.PI * i / n); sin[i] = Math.sin(2 * Math.PI * i / n); }
  // in place, complex; inv = true gives the inverse without the 1/n
  return (re, im, inv) => {
    for (let i = 0; i < n; i++) { const j = rev[i]; if (j > i) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
    for (let size = 2; size <= n; size <<= 1) { const half = size >> 1, step = n / size;
      for (let i = 0; i < n; i += size) for (let j = 0, k = 0; j < half; j++, k += step) {
        const c = cos[k], s = inv ? sin[k] : -sin[k], a = i + j, b = a + half;
        const tr = re[b] * c - im[b] * s, ti = re[b] * s + im[b] * c;
        re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti; } }
  };
}

class Chan {
  constructor() {
    this.inBuf = new Float32Array(N); this.fill = 0; this.acc = new Float32Array(N);
    // the cleaned sound waits in a ring; it starts N samples of silence ahead, which is the plug-in's delay
    this.fifo = new Float32Array(N * 4); this.fr = 0; this.fw = N;
    this.dry = new Float32Array(N * 4); this.dw = 0;
    this.re = new Float32Array(N); this.im = new Float32Array(N);
    this.noise = new Float32Array(BINS); this.smooth = new Float32Array(BINS); this.gain = new Float32Array(BINS).fill(1);
    this.frames = 0; this.eMin = 1e9;
  }
}

class FMDenoise extends AudioWorkletProcessor {
  constructor() {
    super();
    this.params = { amount: 0.6, sensitivity: 0.5, learn: 0, mix: 1 };
    this.alive = true; this.fft = makeFFT(N); this.ch = [];
    this.win = new Float32Array(N); for (let i = 0; i < N; i++) this.win[i] = Math.sqrt(0.5 - 0.5 * Math.cos(2 * Math.PI * i / N));
    this.reportT = 0;
    this.port.onmessage = ev => {
      const d = ev.data || {};
      if (d.type === 'params') Object.assign(this.params, d.params);
      if (d.type === 'relearn') for (const c of this.ch) { c.noise.fill(0); c.frames = 0; c.eMin = 1e9; }
      if (d.type === 'dispose') this.alive = false;
    };
  }
  frame(c) {
    const { re, im, win, noise, smooth, gain } = Object.assign({ win: this.win }, c), P = this.params;
    for (let i = 0; i < N; i++) { re[i] = c.inBuf[i] * win[i]; im[i] = 0; }
    this.fft(re, im, false);
    // how loud this frame is, against the quietest frames heard lately
    let e = 0; for (let k = 1; k < BINS; k++) e += re[k] * re[k] + im[k] * im[k];
    c.eMin = Math.min(c.eMin * 1.0015, Math.max(e, 1e-12));   // the floor drifts up slowly, so it follows a room that gets louder
    const quiet = e < c.eMin * 4, learning = P.learn < 0.5;   // learn 0: keep learning; 1: hold the profile it has
    c.frames++;
    const amt = Math.max(0, Math.min(1, P.amount)), over = 1 + 2.5 * amt * (0.4 + P.sensitivity), floor = Math.pow(10, -amt * 36 / 20);
    for (let k = 0; k < BINS; k++) {
      const p = re[k] * re[k] + im[k] * im[k];
      smooth[k] = smooth[k] ? 0.7 * smooth[k] + 0.3 * p : p;
      if (learning) {
        if (!noise[k] || c.frames < 8) noise[k] = noise[k] ? 0.7 * noise[k] + 0.3 * smooth[k] : smooth[k];   // the first instants: a first guess
        else if (quiet) noise[k] = 0.9 * noise[k] + 0.1 * smooth[k];          // a quiet part: learn from it
        else if (smooth[k] < noise[k]) noise[k] = 0.8 * noise[k] + 0.2 * smooth[k];   // quieter than we thought: follow down
      }
      let g = amt <= 0 ? 1 : 1 - over * noise[k] / (smooth[k] + 1e-20);
      if (g < floor) g = floor; if (g > 1) g = 1;
      // smoothed over time so the leftover noise doesn't twinkle: quick to open for sound, slower to close
      gain[k] = g > gain[k] ? 0.5 * gain[k] + 0.5 * g : 0.75 * gain[k] + 0.25 * g;
    }
    // and across neighbouring bins
    let prev = gain[0];
    for (let k = 1; k < BINS - 1; k++) { const g = 0.25 * prev + 0.5 * gain[k] + 0.25 * gain[k + 1]; prev = gain[k]; c.re[k] *= g; c.im[k] *= g; }
    re[0] *= gain[0]; im[0] *= gain[0]; re[BINS - 1] *= gain[BINS - 1]; im[BINS - 1] *= gain[BINS - 1];
    for (let k = 1; k < BINS - 1; k++) { re[N - k] = re[k]; im[N - k] = -im[k]; }
    this.fft(re, im, true);
    // overlap-add: sqrt-Hann both ways at 75% overlap sums to 2, so scale by 1/(n*2)
    const sc = 1 / (N * 2);
    for (let i = 0; i < N; i++) c.acc[i] += re[i] * win[i] * sc;
    // the first hop is now complete: out it goes, and the rest moves up
    const F = c.fifo, L = F.length; for (let i = 0; i < HOP; i++) { F[c.fw] = c.acc[i]; c.fw = (c.fw + 1) % L; }
    c.acc.copyWithin(0, HOP); c.acc.fill(0, N - HOP);
  }
  process(inputs, outputs) {
    const input = inputs[0] || [], output = outputs[0];
    const nch = output.length, len = output[0].length, P = this.params, mix = Math.max(0, Math.min(1, P.mix));
    for (let ch = 0; ch < nch; ch++) {
      const src = input[ch] || input[0], dst = output[ch];
      if (!this.ch[ch]) this.ch[ch] = new Chan();
      const c = this.ch[ch], F = c.fifo, L = F.length, D = c.dry;
      for (let i = 0; i < len; i++) {
        const x = src ? src[i] : 0;
        c.inBuf[c.fill++] = x;
        if (c.fill === N) { this.frame(c); c.inBuf.copyWithin(0, HOP); c.fill = N - HOP; }
        let y = F[c.fr]; F[c.fr] = 0; c.fr = (c.fr + 1) % L;
        if (!(y === y) || y > 4 || y < -4) y = 0;   // never pass on a broken value
        // the dry sound, held back by the same delay so MIX blends in step
        D[c.dw] = x; const dryX = D[(c.dw - N + L) % L]; c.dw = (c.dw + 1) % L;
        dst[i] = mix * y + (1 - mix) * dryX;
      }
    }
    // tell the face how much it is taking out, a few times a second
    if ((this.reportT += len) > sampleRate / 8 && this.ch[0]) { this.reportT = 0; const c = this.ch[0];
      let gsum = 0; for (let k = 4; k < BINS; k++) gsum += c.gain[k]; const avg = gsum / (BINS - 4);
      this.port.postMessage({ type: 'meter', reductionDb: Math.round(-20 * Math.log10(Math.max(avg, 1e-4))), learned: c.frames > 8 }); }
    return this.alive;
  }
}
registerProcessor('fm-denoise', FMDenoise);
