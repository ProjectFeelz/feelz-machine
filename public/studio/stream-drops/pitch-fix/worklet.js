/* FM Studio drop: Vocal Pitch Corrector, audio thread.
   SCAFFOLD: passes audio through untouched. Built on stream in prompt 1:
     1. detectPitch(): find the voice's fundamental frequency per block.
     2. targetFor(hz): nearest note in the chosen key and scale.
     3. shift(): move the voice towards the target at SPEED, kept natural by HUMANIZE.
     4. MIX the corrected voice with the dry voice. */
class FMPitchFix extends AudioWorkletProcessor {
  constructor() {
    super();
    this.params = { key: 0, scale: 1, speed: 0.5, humanize: 0.3, mix: 1 };
    this.alive = true;
    this.port.onmessage = ev => {
      if (ev.data.type === 'params') Object.assign(this.params, ev.data.params);
      if (ev.data.type === 'dispose') this.alive = false;
    };
  }
  process(inputs, outputs) {
    const input = inputs[0], output = outputs[0];
    for (let ch = 0; ch < output.length; ch++) {
      const src = input[ch] || input[0];
      if (src) output[ch].set(src);
    }
    return this.alive;
  }
}
registerProcessor('fm-pitch-fix', FMPitchFix);
