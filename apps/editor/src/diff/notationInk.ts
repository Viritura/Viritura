import { paintElementHighlight, type DisplayList, type RenderCommand } from "@viritura/renderer";

type InkCommand = Exclude<RenderCommand, { type: "SetOpacity" | "EraseRect" }>;

export interface InkMark {
  command: InkCommand;
  clip?: readonly [left: number, right: number];
}

export const EVENT_TAG = /^(p\d+\/m(\d+)\/s\d+\/[^/]+(?:\/grace\/[^/]+)?)(?:\/(.*))?$/;
export const BEAM_TAG = /^p\d+\/m\d+\/beam\d+(?:\/|$)/;

export function indexInk(list: DisplayList | null): Map<string, InkCommand[]> {
  const index = new Map<string, InkCommand[]>();
  list?.elementIds?.forEach((id, i) => {
    const command = list.commands[i];
    if (!id || !command || command.type === "SetOpacity" || command.type === "EraseRect") return;
    const commands = index.get(id);
    if (commands) commands.push(command);
    else index.set(id, [command]);
  });
  return index;
}

/**
 * Diff ink colours: removed (before) and added (after). Both clear 4.5:1 on
 * white paper, and the selection halo they are painted with is a thickness
 * and luminance cue, so a change never relies on hue alone.
 */
export const DIFF_INK_COLORS = { original: "#c62828", modified: "#218038" } as const;

/**
 * Diffs always use the selection highlight's high-contrast halo: an excerpt
 * fitted to a pane is drawn small, where the standard halo is too faint to
 * carry the change without its hue.
 */
const DIFF_HALO = { contrast: true } as const;

/** Vertical room kept around a clipped beam segment for its halo. */
const HALO_REACH = 10;

/**
 * Paint changed notation like an editor selection: the shared shape-conformal
 * highlight re-inks each mark in the diff colour and wraps it in a halo.
 * Clipped marks (a broken or joined beam span) keep their horizontal clip so
 * only the changed segment lights up.
 */
export function paintNotationInk(
  ctx: CanvasRenderingContext2D,
  marks: readonly InkMark[],
  side: "original" | "modified",
  dimmed = false,
): void {
  if (marks.length === 0) return;
  const color = DIFF_INK_COLORS[side];
  ctx.save();
  if (dimmed) ctx.globalAlpha = 0.35;
  for (const { command, clip } of marks) {
    if (!clip) continue;
    ctx.save();
    ctx.beginPath();
    const ys = command.type === "DrawPolygon" ? command.points.map((point) => point[1]) : [];
    const top = Math.min(...ys) - HALO_REACH;
    ctx.rect(clip[0], top, clip[1] - clip[0], Math.max(...ys) + HALO_REACH - top);
    ctx.clip();
    paintElementHighlight(ctx, [command], color, DIFF_HALO);
    ctx.restore();
  }
  const whole = marks.filter(({ clip }) => !clip).map(({ command }) => command);
  if (whole.length > 0) paintElementHighlight(ctx, whole, color, DIFF_HALO);
  ctx.restore();
}
