import { useCallback, useState } from "react";
import { Sf2Sampler, Sf2Synth } from "@viritura/audio";
import { useSoundfontAudition } from "./useSoundfontAudition";

async function createInstrumentVoice(context: AudioContext, soundfont: ArrayBuffer, program: number) {
  const synth = await Sf2Synth.create(context, soundfont);
  synth.outputNode.connect(context.destination);
  const sampler = new Sf2Sampler(synth, 0, program);
  return {
    play(midiNote: number, velocity: number, durationMs: number) {
      const now = context.currentTime;
      sampler.noteOn(midiNote, velocity, now);
      sampler.noteOff(midiNote, now + durationMs / 1000);
    },
    dispose: () => synth.destroy(),
  };
}

/** Audition notes on one General MIDI program without a score transport or preloaded SoundFont. */
export function useInstrumentAudition(program: number) {
  const [createVoice] = useState(
    () => (context: AudioContext, soundfont: ArrayBuffer) => createInstrumentVoice(context, soundfont, program),
  );
  const audition = useSoundfontAudition(createVoice);
  return useCallback(
    (midiNote: number, velocity = 100, durationMs = 800) =>
      audition((voice) => voice.play(midiNote, velocity, durationMs)),
    [audition],
  );
}
