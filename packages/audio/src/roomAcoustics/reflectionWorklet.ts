export const REFLECTION_PROCESSOR_NAME = "viritura-room-reflections";
export const MAX_REFLECTION_DELAY_SECONDS = 0.2;
export const REFLECTION_CROSSFADE_SECONDS = 0.02;
export const MAX_REFLECTION_TAPS = 5;

/** Staged as same-origin JavaScript, like the SF2 and click processors. */
export function buildReflectionWorklet(): string {
  return `"use strict";
class ReflectionProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super();
    let length = 1;
    while (length < Math.ceil(${MAX_REFLECTION_DELAY_SECONDS} * sampleRate) + 2) length *= 2;
    this.mask = length - 1;
    this.history = [new Float32Array(length), new Float32Array(length)];
    this.position = 0;
    this.fadeFrames = Math.max(1, Math.round(${REFLECTION_CROSSFADE_SECONDS} * sampleRate));
    this.fade = this.fadeFrames;
    this.to = this.compile(options.processorOptions.taps);
    this.from = this.to;
    this.pending = null;
    this.disposed = false;
    this.port.onmessage = event => {
      if (event.data.type === "dispose") {
        this.disposed = true;
        this.port.onmessage = null;
        this.port.close();
      } else if (event.data.type === "taps") {
        this.pending = this.compile(event.data.taps);
      } else {
        throw new Error("Unknown room reflection message");
      }
    };
  }

  compile(taps) {
    if (!Array.isArray(taps) || taps.length > ${MAX_REFLECTION_TAPS} ||
      taps.some(tap => !Number.isFinite(tap.delaySeconds) || tap.delaySeconds < 0 ||
        tap.delaySeconds > ${MAX_REFLECTION_DELAY_SECONDS} || !Number.isFinite(tap.gain) || tap.gain < 0)) {
      throw new RangeError("Invalid room reflection taps");
    }
    // Two fractional-delay coefficients reproduce the sparse impulse exactly.
    const compiled = new Float64Array(taps.length * 3);
    for (let i = 0; i < taps.length; i++) {
      const position = taps[i].delaySeconds * sampleRate;
      const first = Math.floor(position);
      const fraction = position - first;
      compiled[i * 3] = first;
      compiled[i * 3 + 1] = Math.fround(taps[i].gain * (1 - fraction));
      compiled[i * 3 + 2] = Math.fround(taps[i].gain * fraction);
    }
    return compiled;
  }

  process(inputs, outputs) {
    if (this.disposed) return false;
    if (this.pending && this.fade >= this.fadeFrames) {
      this.from = this.to;
      this.to = this.pending;
      this.pending = null;
      this.fade = 0;
    }
    const input = inputs[0];
    const output = outputs[0];
    const fading = this.fade < this.fadeFrames;
    const to = this.to;
    const from = this.from;
    for (let channel = 0; channel < 2; channel++) {
      const source = input[1 - channel];
      const target = output[channel];
      const history = this.history[channel];
      let position = this.position;
      for (let frame = 0; frame < target.length; frame++) {
        history[position] = source ? source[frame] : 0;
        let next = 0;
        for (let tap = 0; tap < to.length; tap += 3) {
          const index = (position - to[tap]) & this.mask;
          next += history[index] * to[tap + 1] + history[(index - 1) & this.mask] * to[tap + 2];
        }
        if (fading) {
          let previous = 0;
          for (let tap = 0; tap < from.length; tap += 3) {
            const index = (position - from[tap]) & this.mask;
            previous += history[index] * from[tap + 1] + history[(index - 1) & this.mask] * from[tap + 2];
          }
          const mix = Math.min(1, (this.fade + frame) / this.fadeFrames);
          target[frame] = previous + (next - previous) * mix;
        } else {
          target[frame] = next;
        }
        position = (position + 1) & this.mask;
      }
    }
    this.position = (this.position + output[0].length) & this.mask;
    this.fade = Math.min(this.fadeFrames, this.fade + output[0].length);
    return true;
  }
}
registerProcessor("${REFLECTION_PROCESSOR_NAME}", ReflectionProcessor);
`;
}
