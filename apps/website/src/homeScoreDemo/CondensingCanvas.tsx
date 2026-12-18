import { useEffect, useMemo, useRef } from "react";
import type { DisplayList, Engine, MeasureGeometry } from "@viritura/score-engine";
import {
  STEPS_PER_BEAT,
  condensingMnx,
  notesOnStaff,
  type DemoDuration,
  type DemoNote,
  type DemoNoteSelection,
  type DemoScore,
  type DemoStaff,
} from "./condensingScore";
import { measureGrid } from "./scoreCoordinates";
import { ScoreNoteTarget } from "./ScoreNoteTarget";

interface DemoLayout {
  readonly displayList: DisplayList;
  readonly measures: readonly MeasureGeometry[];
  readonly grids: ReadonlyMap<number, readonly number[]>;
  readonly width: number;
  readonly height: number;
  readonly sourceTop: number;
}

function engraveDemo(engine: Engine, score: DemoScore): DemoLayout {
  const displayList = engine.layout(condensingMnx(score), {
    pageWidth: 0,
    spatium: 8,
    spacing: { quarterNote: 5, staves: 7 },
  });
  const measures = engine.measures(displayList);
  const condensed = measures.find((measure) => measure.staffIndex === 0);
  const firstSource = measures.find((measure) => measure.staffIndex === 1);
  if (!condensed || !firstSource || !measures.some((measure) => measure.staffIndex === 2)) {
    throw new Error("The score did not produce all three staves.");
  }
  return {
    displayList,
    measures,
    grids: new Map(
      measures
        .filter((bounds) => bounds.staffIndex === 0)
        .map((bounds) => [bounds.index, measureGrid(engine, displayList, measures, bounds, score)]),
    ),
    width: Math.ceil(displayList.width),
    height: Math.ceil(Math.max(...measures.map((measure) => measure.y + measure.height))) + 24,
    sourceTop: (condensed.y + condensed.height + firstSource.y) / 2,
  };
}

function paintDemo(canvas: HTMLCanvasElement, engine: Engine, layout: DemoLayout): boolean {
  const ctx = canvas.getContext("2d");
  if (!ctx) return false;
  const dpr = window.devicePixelRatio || 1;
  const { width, height } = canvas.getBoundingClientRect();
  canvas.width = Math.ceil(width * dpr);
  canvas.height = Math.ceil(height * dpr);
  ctx.setTransform(canvas.width / layout.width, 0, 0, canvas.height / layout.height, 0, 0);

  // Both source staves share the native layout; recolor only the lower band.
  for (const [top, bottom, ink] of [
    [0, layout.sourceTop, "#1c2822"],
    [layout.sourceTop, layout.height, "#3d6489"],
  ] as const) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, top, layout.width, bottom - top);
    ctx.clip();
    engine.paint(ctx, layout.displayList, { ink });
    ctx.restore();
  }
  return true;
}

interface CondensingCanvasProps {
  readonly engine: Engine;
  readonly score: DemoScore;
  readonly duration: DemoDuration;
  readonly selection: DemoNoteSelection | null;
  readonly onWrite: (staff: DemoStaff, note: DemoNote) => void;
  readonly onSelect: (selection: DemoNoteSelection | null) => void;
  readonly onDelete: () => void;
  readonly onMove: (message: string) => void;
  readonly onPaint: () => void;
  readonly onError: (message: string) => void;
}

export function CondensingCanvas({
  engine,
  score,
  duration,
  selection,
  onWrite,
  onSelect,
  onDelete,
  onMove,
  onPaint,
  onError,
}: CondensingCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const result = useMemo(() => {
    try {
      return { ok: true as const, layout: engraveDemo(engine, score) };
    } catch (error) {
      return { ok: false as const, error: error instanceof Error ? error.message : String(error) };
    }
  }, [engine, score]);

  useEffect(() => {
    if (!result.ok) {
      onError(result.error);
      return;
    }
    const canvas = canvasRef.current;
    if (!canvas) return;
    const draw = () => {
      if (paintDemo(canvas, engine, result.layout)) onPaint();
      else onError("This browser could not draw the score.");
    };
    draw();
    const observer = new ResizeObserver(draw);
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [engine, onError, onPaint, result]);

  if (!result.ok) return null;
  const { measures, grids, width, height } = result.layout;
  return (
    <div>
      <div className="score-demo-ruler" aria-hidden="true">
        {[...grids].map(([measure, grid]) =>
          grid.map((x, step) => (
            <span
              key={`${measure}-${step}`}
              className="score-demo-ruler-tick"
              data-beat={step % STEPS_PER_BEAT === 0}
              style={{ left: `${(x / width) * 100}%` }}
            >
              {step % STEPS_PER_BEAT === 0 ? 1 + step / STEPS_PER_BEAT : null}
            </span>
          )),
        )}
      </div>
      <div className="score-demo-board" style={{ aspectRatio: `${width} / ${height}` }}>
        <canvas ref={canvasRef} aria-hidden="true" />
        {measures.map((bounds) => {
          const staff = bounds.staffIndex;
          if (staff !== 0 && staff !== 1 && staff !== 2) return null;
          return (
            <ScoreNoteTarget
              key={`${staff}-${bounds.index}`}
              grid={grids.get(bounds.index)!}
              bounds={bounds}
              staff={staff}
              notes={notesOnStaff(score, staff, bounds.index)}
              selection={selection?.staff === staff && selection.note.measure === bounds.index ? selection : null}
              width={width}
              height={height}
              duration={duration}
              onWrite={onWrite}
              onSelect={onSelect}
              onDelete={onDelete}
              onMove={onMove}
            />
          );
        })}
      </div>
    </div>
  );
}
