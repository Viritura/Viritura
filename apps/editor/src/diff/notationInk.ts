import { paintCommand, type DisplayList, type RenderCommand } from "@viritura/renderer";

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

export function paintNotationInk(
  ctx: CanvasRenderingContext2D,
  marks: readonly InkMark[],
  side: "original" | "modified",
): void {
  const color = side === "original" ? "#c62828" : "#218038";
  for (const { command, clip } of marks) {
    ctx.save();
    if (clip) {
      ctx.beginPath();
      const ys = command.type === "DrawPolygon" ? command.points.map((point) => point[1]) : [];
      const top = Math.min(...ys) - 1;
      ctx.rect(clip[0], top, clip[1] - clip[0], Math.max(...ys) - top + 1);
      ctx.clip();
    }
    paintCommand(ctx, { ...command, color });
    ctx.restore();
  }
}
