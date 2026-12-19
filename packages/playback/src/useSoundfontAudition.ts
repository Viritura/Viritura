import { useCallback, useEffect, useRef } from "react";
import { loadSoundfont } from "./soundfont";

interface AuditionVoice {
  dispose(): void;
}

type CreateVoice<V extends AuditionVoice> = (context: AudioContext, soundfont: ArrayBuffer) => Promise<V>;

function openAudition<V extends AuditionVoice>(createVoice: CreateVoice<V>) {
  const context = new AudioContext({ latencyHint: "interactive" });
  const controller = new AbortController();
  const ready = (async () => {
    await context.resume();
    const soundfont = await loadSoundfont(undefined, controller.signal);
    if (!soundfont) throw new Error("Audition SoundFont unavailable");
    const voice = await createVoice(context, soundfont);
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
      void context.close().catch((error: unknown) => console.warn("Could not close audition audio", error));
    },
  };
}

/**
 * Audition sounds without creating a score transport or preloading the SoundFont.
 * The audio context and voice open on the first call and close on unmount.
 */
export function useSoundfontAudition<V extends AuditionVoice>(createVoice: CreateVoice<V>) {
  const current = useRef<ReturnType<typeof openAudition<V>> | null>(null);

  useEffect(
    () => () => {
      current.current?.close();
      current.current = null;
    },
    [],
  );

  return useCallback(
    async (play: (voice: V) => void) => {
      const audition = (current.current ??= openAudition(createVoice));
      try {
        const voice = await audition.ready;
        if (!audition.controller.signal.aborted) play(voice);
      } catch (error) {
        if (audition.controller.signal.aborted) return;
        current.current = null;
        audition.close();
        throw error;
      }
    },
    [createVoice],
  );
}
