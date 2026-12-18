import { useCallback, useEffect, useRef } from "react";
import { createPercussionVoice } from "./percussionVoice";
import { loadSoundfont } from "./soundfont";

function openAudition() {
  const context = new AudioContext({ latencyHint: "interactive" });
  const controller = new AbortController();
  const ready = (async () => {
    await context.resume();
    const soundfont = await loadSoundfont(undefined, controller.signal);
    if (!soundfont) throw new Error("Percussion SoundFont unavailable");
    const voice = await createPercussionVoice(context, context.destination, soundfont);
    if (controller.signal.aborted) voice.dispose();
    return voice;
  })();

  return {
    controller,
    ready,
    close() {
      controller.abort();
      void ready.then(
        (voice) => voice.dispose(),
        () => undefined,
      );
      void context.close().catch((error: unknown) => console.warn("Could not close percussion audio", error));
    },
  };
}

/** Audition percussion without creating a score transport or preloading its SoundFont. */
export function usePercussionAudition() {
  const current = useRef<ReturnType<typeof openAudition> | null>(null);

  useEffect(
    () => () => {
      current.current?.close();
      current.current = null;
    },
    [],
  );

  return useCallback(async (midiKey: number, program?: number) => {
    const audition = (current.current ??= openAudition());
    try {
      const voice = await audition.ready;
      if (!audition.controller.signal.aborted) voice.play(midiKey, undefined, undefined, program);
    } catch (error) {
      if (audition.controller.signal.aborted) return;
      current.current = null;
      audition.close();
      throw error;
    }
  }, []);
}
