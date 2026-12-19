import { useCallback } from "react";
import { createPercussionVoice } from "./percussionVoice";
import { useSoundfontAudition } from "./useSoundfontAudition";

function createVoice(context: AudioContext, soundfont: ArrayBuffer) {
  return createPercussionVoice(context, context.destination, soundfont);
}

/** Audition percussion without creating a score transport or preloading its SoundFont. */
export function usePercussionAudition() {
  const audition = useSoundfontAudition(createVoice);
  return useCallback(
    (midiKey: number, program?: number) => audition((voice) => voice.play(midiKey, undefined, undefined, program)),
    [audition],
  );
}
