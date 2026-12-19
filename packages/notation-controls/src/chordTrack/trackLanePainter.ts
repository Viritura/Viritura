import { formatChordSymbolText, resolveChordSymbol } from "@viritura/core";
import { canvasTextFont, paintBeatRuler, paintCommand } from "@viritura/renderer";
import {
  LANE_ENTRY_BASELINE,
  LANE_ENTRY_TOP,
  LANE_HEIGHT,
  pointChord,
  positionTrackChords,
  sameTrackPoint,
} from "./trackGeometry";
import type { ChordDragPreview, TimedChord, TrackPoint, TrackSystem } from "./types";
import { HIDDEN_ITEM_COLOR } from "../hiddenItemColor";

interface PaintLaneArgs {
  system: TrackSystem;
  chords: readonly TimedChord[];
  points: TrackPoint[];
  active: TrackPoint | null;
  railY: number;
  background: string;
  ink?: string;
  playheadX?: number;
  drawHeader?: boolean;
  clipLeft?: number;
  dragPreview?: ChordDragPreview | null;
}

function fitChordLabel(ctx: CanvasRenderingContext2D, text: string, width: number): string {
  if (ctx.measureText(text).width <= width) return text;
  let shortened = text;
  while (shortened.length > 0 && ctx.measureText(`${shortened}...`).width > width) shortened = shortened.slice(0, -1);
  return `${shortened}...`;
}

function paintMeasures(
  ctx: CanvasRenderingContext2D,
  args: PaintLaneArgs,
  ink: string,
  tickVisible: (x: number) => boolean,
): void {
  const { system, points, active, railY, clipLeft } = args;
  let nextLabelX = clipLeft ?? -Infinity;
  for (const measure of system.measures) {
    ctx.strokeStyle = "rgba(74, 104, 96, 0.2)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(measure.x, railY + 10);
    ctx.lineTo(measure.x, railY + LANE_HEIGHT - 10);
    ctx.stroke();
    const labelX = measure.x + 5;
    if (labelX >= nextLabelX) {
      ctx.fillStyle = ink;
      ctx.font = "600 16px sans-serif";
      const label = String(measure.index + 1);
      ctx.fillText(label, labelX, railY + 17);
      nextLabelX = labelX + ctx.measureText(label).width + 6;
    }
    const ticks = points
      .filter((point) => point.measureIndex === measure.index && tickVisible(point.x))
      .map((point) => ({
        ...point,
        isEventOnset: measure.beatAnchors.some(([beat]) => Math.abs(beat - point.beat) < 1e-9),
        active: sameTrackPoint(point, active),
      }));
    paintBeatRuler(ctx, ticks, {
      rulerY: railY + LANE_ENTRY_BASELINE - 10,
      spatium: 13,
      inactiveColor: "rgb(74, 104, 96)",
      drawBaseline: false,
    });
  }
}

export function paintChordLane(ctx: CanvasRenderingContext2D, args: PaintLaneArgs): void {
  const {
    system,
    chords,
    active,
    railY,
    background,
    ink = "#243e36",
    playheadX,
    drawHeader = true,
    clipLeft,
    dragPreview,
  } = args;
  const first = system.measures[0];
  const last = system.measures[system.measures.length - 1];
  if (!first || !last) return;
  // The lane surface starts at clipLeft, so the background must not bleed past it.
  const left = Math.max(first.x - 96, clipLeft ?? -Infinity);
  ctx.fillStyle = background;
  ctx.beginPath();
  ctx.roundRect(left, railY, Math.max(0, last.x + last.width - left), LANE_HEIGHT, 8);
  ctx.fill();
  if (drawHeader) {
    ctx.fillStyle = ink;
    ctx.font = "12px sans-serif";
    ctx.fillText("CHORDS", first.x - 84, railY + 29);
  }
  ctx.save();
  if (clipLeft !== undefined) {
    ctx.beginPath();
    ctx.rect(clipLeft, railY, Math.max(0, last.x + last.width - clipLeft), LANE_HEIGHT);
    ctx.clip();
  }
  ctx.font = canvasTextFont("serif", 22);
  const labels = positionTrackChords(system, chords).map(({ chord, point, width }) => {
    const text = fitChordLabel(ctx, formatChordSymbolText(chord.symbol), width);
    return { chord, point, text, endX: point.x + ctx.measureText(text).width + 2 };
  });
  paintMeasures(ctx, args, ink, (x) => !labels.some(({ point, endX }) => x >= point.x && x < endX));
  for (const { chord, point, text } of labels) {
    const unsupported = resolveChordSymbol(chord.symbol).status === "unsupported";
    ctx.globalAlpha =
      dragPreview &&
      chord.measureIndex === dragPreview.source.measureIndex &&
      chord.symbol === dragPreview.source.symbol
        ? 0.3
        : 1;
    paintCommand(ctx, {
      type: "DrawText",
      x: point.x,
      y: railY + LANE_ENTRY_BASELINE,
      text,
      font: "serif",
      size: 22,
      color: chord.symbol.hide ? HIDDEN_ITEM_COLOR : unsupported ? "#b33d43" : ink,
      align: "left",
      baseline: "alphabetic",
    });
    if (unsupported) {
      ctx.fillStyle = "#b33d43";
      ctx.font = "10px sans-serif";
      ctx.fillText("!", point.x - 8, railY + 36);
    }
    ctx.globalAlpha = 1;
  }
  if (active) {
    ctx.fillStyle = "rgba(33, 150, 243, 0.7)";
    ctx.fillRect(active.x, railY + LANE_ENTRY_TOP, 1, LANE_ENTRY_BASELINE - LANE_ENTRY_TOP);
    if (!pointChord(chords, active)) {
      ctx.font = "20px sans-serif";
      ctx.fillText("+", active.x + 6, railY + LANE_ENTRY_BASELINE - 2);
    }
  }
  if (playheadX !== undefined) {
    ctx.fillStyle = "rgba(33, 150, 243, 0.7)";
    ctx.fillRect(playheadX, railY, 2, LANE_HEIGHT);
  }
  if (dragPreview?.target) {
    const x = dragPreview.target.x;
    ctx.font = canvasTextFont("serif", 22);
    const text = formatChordSymbolText(dragPreview.source.symbol);
    const width = ctx.measureText(text).width + 10;
    ctx.fillStyle = background;
    ctx.fillRect(x - 4, railY + LANE_ENTRY_TOP, width, LANE_HEIGHT - LANE_ENTRY_TOP - 4);
    ctx.strokeStyle = dragPreview.valid ? "#2196f3" : "#b33d43";
    ctx.strokeRect(x - 4, railY + LANE_ENTRY_TOP, width, LANE_HEIGHT - LANE_ENTRY_TOP - 4);
    paintCommand(ctx, {
      type: "DrawText",
      x,
      y: railY + LANE_ENTRY_BASELINE,
      text,
      font: "serif",
      size: 22,
      color: dragPreview.valid ? (dragPreview.source.symbol.hide ? HIDDEN_ITEM_COLOR : ink) : "#b33d43",
      align: "left",
      baseline: "alphabetic",
    });
  }
  ctx.restore();
}
