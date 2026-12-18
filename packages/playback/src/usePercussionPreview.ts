import { useCallback, useEffect, useRef, type RefObject } from "react";
import { createPercussionVoice } from "./percussionVoice";

type PercussionVoice = Awaited<ReturnType<typeof createPercussionVoice>>;

interface UsePercussionPreviewArgs {
  ensureEngine: () => unknown;
  audioContextRef: RefObject<AudioContext | null>;
  masterOutputRef: RefObject<GainNode | null>;
  sf2BufferRef: RefObject<ArrayBuffer | null>;
  sf2FetchPromiseRef: RefObject<Promise<ArrayBuffer | null> | null>;
}

/** Dedicated drum-channel preview independent of the currently loaded score's samplers. */
export function usePercussionPreview({
  ensureEngine,
  audioContextRef,
  masterOutputRef,
  sf2BufferRef,
  sf2FetchPromiseRef,
}: UsePercussionPreviewArgs) {
  const previewRef = useRef<{ program: number; context: AudioContext; voice: PercussionVoice } | null>(null);

  useEffect(() => () => previewRef.current?.voice.dispose(), []);

  return useCallback(
    async (midiNote: number, drumKitProgram = 0, velocity = 100, durationMs = 500) => {
      ensureEngine();
      const context = audioContextRef.current;
      const output = masterOutputRef.current;
      if (!context || !output) return;
      if (context.state === "suspended") await context.resume();
      let buffer = sf2BufferRef.current;
      if (!buffer && sf2FetchPromiseRef.current) buffer = await sf2FetchPromiseRef.current;
      if (!buffer) return;

      let preview = previewRef.current;
      if (!preview || preview.program !== drumKitProgram || preview.context !== context) {
        preview?.voice.dispose();
        preview = {
          program: drumKitProgram,
          context,
          voice: await createPercussionVoice(context, output, buffer, drumKitProgram),
        };
        previewRef.current = preview;
      }
      preview.voice.play(midiNote, velocity, durationMs);
    },
    [ensureEngine, audioContextRef, masterOutputRef, sf2BufferRef, sf2FetchPromiseRef],
  );
}
