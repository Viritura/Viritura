import { useEffect, useMemo, useRef, useState, type PointerEvent } from "react";
import type { DisplayList, Engine, MeasureGeometry } from "@viritura/score-engine";
import {
  STAVES,
  condensingMnx,
  isCondensed,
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
  readonly grids: ReadonlyMap<MeasureGeometry, readonly number[]>;
  readonly width: number;
  readonly top: number;
  readonly height: number;
  readonly bands: readonly { readonly top: number; readonly bottom: number; readonly ink: string }[];
}

/** A fixed reading scale keeps all six staves compact without fitting the viewport. */
const BOARD_SCALE = 0.85;
const MIN_QUARTER_SPACING = 5;
const MAX_QUARTER_SPACING = 16;
const CONDENSED_INK = "#1c2822";
const SOURCE_INK = "#3d6489";

function layoutAt(engine: Engine, score: DemoScore, quarterNote: number): DisplayList {
  return engine.layout(condensingMnx(score), { pageWidth: 0, spatium: 8, spacing: { quarterNote, staves: 7 } });
}

// Horizon layout has a natural width, so widen note spacing until the system
// fills the window; narrower windows keep readable spacing and scroll.
function fittedLayout(engine: Engine, score: DemoScore, availableWidth: number): DisplayList {
  const target = availableWidth / BOARD_SCALE;
  const narrow = layoutAt(engine, score, MIN_QUARTER_SPACING);
  if (narrow.width >= target) return narrow;
  const wide = layoutAt(engine, score, MAX_QUARTER_SPACING);
  if (wide.width <= target) return wide;
  const fraction = (target - narrow.width) / (wide.width - narrow.width);
  return layoutAt(engine, score, MIN_QUARTER_SPACING + fraction * (MAX_QUARTER_SPACING - MIN_QUARTER_SPACING));
}

function engraveDemo(engine: Engine, score: DemoScore, availableWidth: number): DemoLayout {
  const displayList = fittedLayout(engine, score, availableWidth);
  const measures = engine.measures(displayList);
  const staves = STAVES.map((_, index) => measures.find((measure) => measure.staffIndex === index));
  if (staves.some((staff) => !staff)) throw new Error("The score did not produce every staff.");
  // Measure boxes cover staff lines, not ink such as slurs or dynamics.
  const paper = engine.horizonPaper(displayList);
  // Leave room for the ascenders of system text above its reported bounds.
  const top = Math.floor(paper.y - staves[0]!.height);
  const bottom = Math.ceil(paper.y + paper.height);
  const boundaries = staves.map((staff, index) =>
    index === 0 ? top : (staves[index - 1]!.y + staves[index - 1]!.height + staff!.y) / 2,
  );
  return {
    displayList,
    measures,
    grids: new Map(measures.map((bounds) => [bounds, measureGrid(measures, bounds)])),
    width: Math.ceil(displayList.width),
    top,
    height: bottom - top,
    bands: boundaries.map((top, index) => ({
      top,
      bottom: boundaries[index + 1] ?? bottom,
      ink: isCondensed(index) ? CONDENSED_INK : SOURCE_INK,
    })),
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
  ctx.translate(0, -layout.top);

  // Every staff shares one native layout; recolor each source staff's band.
  for (const { top, bottom, ink } of layout.bands) {
    engine.paint(ctx, layout.displayList, {
      ink,
      region: { x: 0, y: top, width: layout.width, height: bottom - top },
    });
  }
  return true;
}

interface CondensingCanvasProps {
  readonly engine: Engine;
  readonly score: DemoScore;
  readonly duration: DemoDuration;
  readonly writing: boolean;
  readonly selection: DemoNoteSelection | null;
  readonly onWrite: (staff: DemoStaff, note: DemoNote) => void;
  readonly onSelect: (selection: DemoNoteSelection | null) => void;
  readonly onDelete: () => void;
  readonly onEscape: () => void;
  readonly onMove: (message: string) => void;
  readonly onPaint: () => void;
  readonly onError: (message: string) => void;
}

export function CondensingCanvas({
  engine,
  score,
  duration,
  writing,
  selection,
  onWrite,
  onSelect,
  onDelete,
  onEscape,
  onMove,
  onPaint,
  onError,
}: CondensingCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [availableWidth, setAvailableWidth] = useState(0);
  const pan = useRef<{ pointerId: number; x: number; scrollLeft: number } | null>(null);
  const [panning, setPanning] = useState(false);

  useEffect(() => {
    const scroller = scrollRef.current;
    if (!scroller) return;
    // Round to avoid re-engraving for sub-pixel resize noise.
    const measure = () => setAvailableWidth(Math.floor(scroller.clientWidth / 8) * 8);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(scroller);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const scroller = scrollRef.current;
    if (!scroller) return;
    const shiftWheel = (event: WheelEvent) => {
      if (!event.shiftKey || event.ctrlKey || event.metaKey || event.deltaX || !event.deltaY) return;
      if (scroller.scrollWidth <= scroller.clientWidth) return;
      const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? scroller.clientWidth : 1;
      scroller.scrollLeft += event.deltaY * unit;
      event.preventDefault();
    };
    scroller.addEventListener("wheel", shiftWheel, { passive: false });
    return () => scroller.removeEventListener("wheel", shiftWheel);
  }, []);

  function startPan(event: PointerEvent<HTMLDivElement>) {
    const scroller = event.currentTarget;
    const onCanvas = event.target === canvasRef.current;
    const primaryPan = event.button === 0 && !event.ctrlKey && !event.metaKey && (event.shiftKey || onCanvas);
    if (event.pointerType !== "mouse" || pan.current || (!primaryPan && event.button !== 1)) return;
    event.preventDefault();
    scroller.setPointerCapture(event.pointerId);
    pan.current = { pointerId: event.pointerId, x: event.clientX, scrollLeft: scroller.scrollLeft };
    setPanning(true);
  }

  function movePan(event: PointerEvent<HTMLDivElement>) {
    const start = pan.current;
    if (start?.pointerId !== event.pointerId) return;
    event.currentTarget.scrollLeft = start.scrollLeft + start.x - event.clientX;
  }

  function endPan(event: PointerEvent<HTMLDivElement>) {
    if (pan.current?.pointerId !== event.pointerId) return;
    pan.current = null;
    setPanning(false);
  }

  const result = useMemo(() => {
    if (!availableWidth) return null;
    try {
      return { ok: true as const, layout: engraveDemo(engine, score, availableWidth) };
    } catch (error) {
      return { ok: false as const, error: error instanceof Error ? error.message : String(error) };
    }
  }, [availableWidth, engine, score]);

  useEffect(() => {
    if (!result) return;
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

  const layout = result?.ok ? result.layout : null;
  return (
    <div
      className="score-demo-scroll"
      ref={scrollRef}
      data-panning={panning}
      onPointerDown={startPan}
      onPointerMove={movePan}
      onPointerUp={endPan}
      onLostPointerCapture={endPan}
      onPointerCancel={endPan}
      onAuxClick={(event) => {
        if (event.button === 1) event.preventDefault();
      }}
    >
      {layout && (
        <div
          className="score-demo-board"
          style={{ width: layout.width * BOARD_SCALE, height: layout.height * BOARD_SCALE }}
        >
          <canvas ref={canvasRef} aria-hidden="true" />
          {layout.measures.map((bounds) => {
            const staff = bounds.staffIndex;
            if (staff < 0 || staff >= STAVES.length) return null;
            return (
              <ScoreNoteTarget
                key={`${staff}-${bounds.index}`}
                grid={layout.grids.get(bounds)!}
                bounds={bounds}
                staff={staff}
                band={layout.bands[staff]!}
                notes={notesOnStaff(score, staff, bounds.index)}
                selection={selection?.staff === staff && selection.note.measure === bounds.index ? selection : null}
                width={layout.width}
                height={layout.height}
                boardTop={layout.top}
                duration={duration}
                writing={writing}
                onWrite={onWrite}
                onSelect={onSelect}
                onDelete={onDelete}
                onEscape={onEscape}
                onMove={onMove}
              />
            );
          })}
        </div>
      )}
    </div>
  );
}
