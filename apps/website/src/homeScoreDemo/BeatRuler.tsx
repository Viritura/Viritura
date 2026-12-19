import { useLayoutEffect, useRef } from "react";
import { paintBeatRuler, type RulerTick } from "@viritura/renderer";
import { RULER_STEP, STEPS_PER_BEAT, type DemoNoteSelection } from "./condensingScore";

interface BeatRulerProps {
  readonly grid: readonly number[];
  readonly notes: readonly DemoNoteSelection[];
  readonly activeStep: number;
  readonly durationSteps: number;
  readonly contentX: number;
  readonly width: number;
  readonly top: number;
  readonly height: number;
  readonly spatium: number;
  readonly keyboard: boolean;
}

export function BeatRuler({
  grid,
  notes,
  activeStep,
  durationSteps,
  contentX,
  width,
  top,
  height,
  spatium,
  keyboard,
}: BeatRulerProps) {
  const ref = useRef<HTMLCanvasElement>(null);
  const rulerHeight = spatium + 2;

  useLayoutEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const rect = canvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.ceil(rect.width * dpr);
    canvas.height = Math.ceil(rect.height * dpr);
    ctx.setTransform(canvas.width / width, 0, 0, canvas.height / rulerHeight, 0, 0);

    const onsets = new Set(notes.map(({ note }) => note.step));
    const ticks: RulerTick[] = [];
    for (let step = 0; step + durationSteps <= grid.length; step += RULER_STEP) {
      ticks.push({
        x: grid[step]! - contentX,
        beat: step / STEPS_PER_BEAT,
        isEventOnset: onsets.has(step),
        active: step === activeStep,
      });
    }
    paintBeatRuler(ctx, ticks, { rulerY: 1, spatium });
  }, [activeStep, contentX, durationSteps, grid, notes, rulerHeight, spatium, width]);

  return (
    <canvas
      ref={ref}
      className="score-demo-ruler"
      data-keyboard={keyboard}
      aria-hidden="true"
      style={{ top: `${((top - 1) / height) * 100}%`, height: `${(rulerHeight / height) * 100}%` }}
    />
  );
}
