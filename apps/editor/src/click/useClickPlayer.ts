import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState, type RefObject } from "react";
import { ClickEngine } from "@viritura/audio/click";
import { getMetronomeSound } from "@viritura/playback";
import { buildClickSessionProgram, type ClickSessionProgram } from "@viritura/playback/click";
import { readClickDocument, type ClickDocument } from "./clickDocument";
import { clickBarAtTime, clickBarForMeasure, type ClickBar } from "./barNavigation";
import { useClickSound } from "./useClickSound";

type Phase = "empty" | "ready" | "playing" | "complete";

interface ClickPlayerOptions {
  /** Releases every other audio graph before the click engine starts. */
  readonly releaseOtherAudio?: () => Promise<void>;
  /** Changes when a different document opens, even if its MNX is identical. */
  readonly documentGeneration?: number;
}

const noRelease = async (): Promise<void> => {};
const DOCUMENT_CHANGED = "Click stopped because the score changed. Press Start for a fresh countoff.";

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function readSource(mnx: string): { document?: ClickDocument; error: string } {
  if (!mnx) return { error: "" };
  try {
    return { document: readClickDocument(mnx), error: "" };
  } catch (failure) {
    return { error: message(failure) };
  }
}

function firstStartable(bars: readonly ClickBar[]): number {
  return bars.findIndex((bar) => bar.startable);
}

/** Edits keep the chosen start bar when still startable; another score starts from its own beginning. */
function useDocumentStartBar(
  document: ClickDocument | undefined,
  documentGeneration: number | undefined,
  { playing, locked, setError }: { playing: boolean; locked: RefObject<boolean>; setError: (error: string) => void },
) {
  const [startBar, setStartBarState] = useState(0);
  const [previousStartBar, setPreviousStartBar] = useState<number>();
  const [barsDocument, setBarsDocument] = useState<ClickDocument>();
  const [barsGeneration, setBarsGeneration] = useState(documentGeneration);
  // The document generation and the new score's MNX can arrive in separate renders, and
  // identical files never change the document, so a switch restarts on both sides.
  const [restartPending, setRestartPending] = useState(false);
  const keyChanged = barsGeneration !== documentGeneration;
  const documentChanged = barsDocument !== document;
  if (keyChanged || documentChanged) {
    setBarsGeneration(documentGeneration);
    setBarsDocument(document);
    const restart = keyChanged || (documentChanged && restartPending);
    setRestartPending(documentChanged && document ? false : restartPending || keyChanged);
    if (previousStartBar !== undefined && (restart || !document?.bars[previousStartBar]?.startable)) {
      setPreviousStartBar(undefined);
    }
    if (document) {
      const kept = !restart && document.bars[startBar]?.startable ? startBar : firstStartable(document.bars);
      if (kept !== startBar) setStartBarState(kept);
    }
  }
  const setStartBar = useCallback((bar: number) => {
    setRestartPending(false);
    setStartBarState(bar);
  }, []);
  const selectScoreMeasure = useCallback(
    (measureIndex: number): void => {
      if (!document || playing || locked.current) return;
      const next = clickBarForMeasure(document.bars, measureIndex, startBar);
      if (next === undefined) {
        setError("This bar has no full-bar visit in the playback order. Choose a start from the bar dial.");
        return;
      }
      setError("");
      setStartBar(next);
    },
    [document, playing, locked, startBar, setError, setStartBar],
  );

  function returnToPreviousStart(): void {
    if (playing || locked.current || previousStartBar === undefined) return;
    setError("");
    setStartBar(previousStartBar);
  }

  return { startBar, setStartBar, previousStartBar, setPreviousStartBar, selectScoreMeasure, returnToPreviousStart };
}

function useClickClock(engineRef: RefObject<ClickEngine | undefined>, anchor: RefObject<number>, playing: boolean) {
  const [elapsed, setElapsed] = useState(0);
  const getPlaybackTime = useCallback(() => {
    const engine = engineRef.current;
    return engine ? engine.context.currentTime - anchor.current : undefined;
  }, [engineRef, anchor]);

  useEffect(() => {
    if (!playing) return;
    const timer = setInterval(() => {
      const time = getPlaybackTime();
      if (time !== undefined) setElapsed(Math.max(0, time));
    }, 75);
    return () => clearInterval(timer);
  }, [playing, getPlaybackTime]);

  return { elapsed, setElapsed, getPlaybackTime };
}

function useClickResolution() {
  const [clicksPerBeat, setClicksPerBeat] = useState<number>();
  const resolutions = useMemo(
    () => (clicksPerBeat === undefined ? undefined : [{ fromMeasure: 0, subdivision: clicksPerBeat }]),
    [clicksPerBeat],
  );
  return { clicksPerBeat, setClicksPerBeat, resolutions };
}

/**
 * Click-only transport for the open document. A document change interrupts a
 * take rather than letting its score diverge from the loaded click program.
 */
export function useClickPlayer(
  mnx: string,
  { releaseOtherAudio = noRelease, documentGeneration }: ClickPlayerOptions = {},
) {
  const [tempoPercent, setTempoPercent] = useState(100);
  const clickResolution = useClickResolution();
  const [countoffBars, setCountoffBars] = useState<1 | 2>(1);
  const [transportPhase, setPhase] = useState<Exclude<Phase, "empty">>("ready");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [sourceMnx, setSourceMnx] = useState(mnx);
  const [sourceGeneration, setSourceGeneration] = useState(documentGeneration);
  if ((mnx !== sourceMnx || documentGeneration !== sourceGeneration) && transportPhase !== "playing" && !busy) {
    setSourceMnx(mnx);
    setSourceGeneration(documentGeneration);
  }
  const source = useMemo(() => readSource(sourceMnx), [sourceMnx]);
  const document = source.document;
  const phase: Phase = document ? transportPhase : "empty";
  const [program, setProgram] = useState<ClickSessionProgram>();
  const engineRef = useRef<ClickEngine | undefined>(undefined);
  const mounted = useRef(true);
  const locked = useRef(false);
  const { startBar, setStartBar, previousStartBar, setPreviousStartBar, selectScoreMeasure, returnToPreviousStart } =
    useDocumentStartBar(document, sourceGeneration, { playing: phase === "playing", locked, setError });
  const documentChanged = useRef(false);
  const anchor = useRef(0);
  const { elapsed, setElapsed, getPlaybackTime } = useClickClock(engineRef, anchor, phase === "playing");

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      const engine = engineRef.current;
      engineRef.current = undefined;
      void engine?.dispose().catch((failure: unknown) => console.error("Could not close click audio", failure));
    };
  }, []);

  async function closeEngine(): Promise<void> {
    const engine = engineRef.current;
    engineRef.current = undefined;
    await engine?.dispose();
  }

  useClickSound(engineRef, mounted, (detail) => {
    setPhase("ready");
    setError(detail);
  });

  async function run(action: () => Promise<void>): Promise<void> {
    if (locked.current) return;
    locked.current = true;
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (failure) {
      let detail = message(failure);
      try {
        await closeEngine();
      } catch (cleanupFailure) {
        detail += `; could not close audio: ${message(cleanupFailure)}`;
      }
      if (mounted.current) {
        setError(detail);
        setPhase("ready");
      }
    } finally {
      locked.current = false;
      if (mounted.current) setBusy(false);
    }
  }

  const interruptForDocumentChange = useEffectEvent(() => {
    documentChanged.current = true;
    if (locked.current || transportPhase !== "playing") return;
    void run(async () => {
      const engine = engineRef.current;
      if (!engine || !document || !program) throw new Error(DOCUMENT_CHANGED);
      const stoppedElapsed = await engine.stop();
      if (!mounted.current || engineRef.current !== engine) return;
      setStartBar(clickBarAtTime(document.timing, program, stoppedElapsed, tempoPercent));
      setElapsed(0);
      setPhase("ready");
      setError(DOCUMENT_CHANGED);
    });
  });

  useEffect(() => {
    if ((mnx !== sourceMnx || documentGeneration !== sourceGeneration) && (transportPhase === "playing" || busy)) {
      interruptForDocumentChange();
    }
  }, [mnx, sourceMnx, documentGeneration, sourceGeneration, transportPhase, busy]);

  async function getEngine(): Promise<ClickEngine | undefined> {
    if (engineRef.current) return engineRef.current;
    const engine = await ClickEngine.create();
    if (!mounted.current) {
      await engine.dispose();
      return;
    }
    engineRef.current = engine;
    engine.onEvent((event) => {
      if (engineRef.current !== engine) return;
      if (event.type === "ended") {
        setPhase("complete");
      } else if (event.type === "missed" || event.type === "failed") {
        setError(
          event.type === "failed"
            ? event.message
            : `Click interrupted: ${event.count} missed click(s). Press Start for a fresh countoff.`,
        );
        setPhase("ready");
        void closeEngine().catch((failure: unknown) => setError(`Could not close audio: ${message(failure)}`));
      }
    });
    engine.context.onstatechange = () => {
      if (engineRef.current !== engine || engine.context.state === "running") return;
      setError("Click audio was interrupted. Press Start for a fresh countoff.");
      setPhase("ready");
      void closeEngine().catch((failure: unknown) => setError(`Could not close audio: ${message(failure)}`));
    };
    return engine;
  }

  function play(): Promise<void> {
    return run(async () => {
      documentChanged.current = false;
      if (!document) throw new Error("Open a score first");
      const next = buildClickSessionProgram(document.timing, {
        tempoPercent,
        countoffBars,
        startTimelineMeasure: startBar,
        resolutions: clickResolution.resolutions,
      });
      setProgram(next);
      // Instrument playback and previews must be silent before a recording take.
      await releaseOtherAudio();
      if (!mounted.current) return;
      if (documentChanged.current) throw new Error(DOCUMENT_CHANGED);
      // Creation happens inside the Start gesture, not while opening a score.
      const engine = await getEngine();
      if (!engine) return;
      if (documentChanged.current) throw new Error(DOCUMENT_CHANGED);
      await engine.context.resume();
      if (documentChanged.current) throw new Error(DOCUMENT_CHANGED);
      await engine.setSound(getMetronomeSound());
      if (documentChanged.current) throw new Error(DOCUMENT_CHANGED);
      await engine.load(next.events, next.duration);
      if (documentChanged.current) throw new Error(DOCUMENT_CHANGED);
      const receipt = await engine.start();
      if (!mounted.current || engineRef.current !== engine) return;
      if (documentChanged.current) {
        await engine.stop();
        throw new Error(DOCUMENT_CHANGED);
      }
      anchor.current = receipt.contextTime;
      setPreviousStartBar(startBar);
      setElapsed(0);
      setPhase("playing");
    });
  }

  function stop(): Promise<void> {
    return run(async () => {
      const engine = engineRef.current;
      if (!engine || !document || !program) throw new Error("No click playback to stop");
      const stoppedElapsed = await engine.stop();
      if (!mounted.current || engineRef.current !== engine) return;
      setStartBar(clickBarAtTime(document.timing, program, stoppedElapsed, tempoPercent));
      setElapsed(0);
      setPhase("ready");
      if (documentChanged.current) setError(DOCUMENT_CHANGED);
    });
  }

  return {
    document,
    tempoPercent,
    setTempoPercent,
    ...clickResolution,
    countoffBars,
    setCountoffBars,
    startBar,
    setStartBar,
    previousStartBar,
    returnToPreviousStart,
    selectScoreMeasure,
    phase,
    busy,
    error: error || source.error,
    elapsed,
    getPlaybackTime,
    program,
    play,
    stop,
  };
}
