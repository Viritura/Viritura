import { beforeEach, describe, expect, it } from "vitest";
import { extractStickyClefInfo, type StaffInfo } from "../overlayPainter";
import { PatchReconstructor, type PatchFrame } from "../patchFrame";
import { stickyScanStats } from "../stickyLayerScan";
import type { DisplayList, RenderCommand } from "../wasm";

const SP = 10;
const SYSTEM_WIDTH = 600;
const TREBLE = 0xe050;
const BASS = 0xe062;
const SHARP = 0xe262;
const FLAT = 0xe260;
const NOTEHEAD = 0xe0a4;
const staves: StaffInfo[] = [100, 300].map((y, index) => ({
  x: 50,
  xEnd: 4 * SYSTEM_WIDTH,
  y,
  height: 4 * SP,
  spatium: SP,
  index,
}));

function glyph(x: number, y: number, codepoint: number): RenderCommand {
  return { type: "DrawGlyph", x, y, codepoint, font: "Bravura", size: 4 * SP, color: "#000", rotation: 0 };
}

/**
 * One horizon system: clefs, key signatures and notes on two staves. The
 * first system carries serif staff labels; `keyTail` ends the system inside a
 * key run that the next system continues, as a run split at a layer seam.
 */
function system(index: number, options: { keyTail?: boolean; keyHead?: boolean; pitch?: number } = {}): DisplayList {
  const ox = 50 + index * SYSTEM_WIDTH;
  const measure = index * 2;
  const commands: RenderCommand[] = [];
  const ids: (string | null)[] = [];
  const add = (command: RenderCommand, id: string | null): void => {
    commands.push(command);
    ids.push(id);
  };
  if (options.keyHead) add(glyph(ox + 2, 105, FLAT), `p0/m${measure - 1}/key`);
  if (index === 0) {
    for (const staff of staves) {
      add(
        {
          type: "DrawText",
          x: 10,
          y: staff.y + 20,
          size: 12,
          color: "#000",
          align: "right",
          baseline: "middle",
          font: "serif",
          text: `Staff ${staff.index}`,
        },
        null,
      );
    }
  }
  staves.forEach((staff, part) => {
    add({ type: "DrawLine", x1: ox, y1: staff.y, x2: ox + SYSTEM_WIDTH, y2: staff.y, width: 1, color: "#000" }, null);
    add(glyph(ox + 10, staff.y + 30, part === 0 ? TREBLE : BASS), `p${part}/m${measure}/clef`);
    add(glyph(ox + 40, staff.y + 5, SHARP), `p${part}/m${measure}/key`);
    add(glyph(ox + 50, staff.y + 20, SHARP), `p${part}/m${measure}/key`);
    for (let event = 0; event < 6; event++) {
      const y = staff.y + 10 + (event === 2 && part === 0 ? (options.pitch ?? 0) : event);
      add(glyph(ox + 80 + event * 70, y, NOTEHEAD), `p${part}/m${measure + (event >> 2)}/s0/e${event}`);
    }
  });
  if (options.keyTail) add(glyph(ox + SYSTEM_WIDTH - 4, 100, FLAT), `p0/m${measure + 1}/key`);
  return { width: 0, height: 0, commands, elementIds: ids };
}

function systems(pitch = 0): DisplayList[] {
  return [system(0), system(1, { keyTail: true }), system(2, { keyHead: true, pitch }), system(3)];
}

function patch(placements: PatchFrame["placements"]): { kind: "patch"; patch: PatchFrame } {
  const empty = (): DisplayList => ({ width: 0, height: 0, commands: [] });
  return {
    kind: "patch",
    patch: { width: 2400, height: 400, galleyOffsetY: 0, pages: [], prefix: empty(), overlay: empty(), placements },
  };
}

/** The same frame without retained layers, scanned as one fresh list. */
function fullRescan(frame: DisplayList): ReturnType<typeof extractStickyClefInfo> {
  return extractStickyClefInfo(
    { ...frame, commands: [...frame.commands], elementIds: [...frame.elementIds!], retainedRenderLayers: undefined },
    staves,
  );
}

function assembledFrame(reconstructor: PatchReconstructor, placements: PatchFrame["placements"]): DisplayList {
  const frame = reconstructor.apply(patch(placements));
  frame.finalizeRetainedFrame?.();
  return frame;
}

describe("incremental sticky rail scan", () => {
  let reconstructor: PatchReconstructor;
  let initial: DisplayList;

  beforeEach(() => {
    reconstructor = new PatchReconstructor();
    initial = assembledFrame(
      reconstructor,
      systems().map((segment) => ({ kind: "fresh", segment })),
    );
    expect(initial.retainedRenderLayers?.length).toBeGreaterThan(4);
  });

  it("matches a full rescan, including a key run split across systems", () => {
    const info = extractStickyClefInfo(initial, staves);
    expect(info).toEqual(fullRescan(initial));
    expect(info.map((staff) => staff.clefs.length)).toEqual([4, 4]);
    expect(info.map((staff) => staff.label?.text)).toEqual(["Staff 0", "Staff 1"]);
    expect(info[0]!.keySignatures.length).toBeGreaterThan(0);
  });

  it("rescans only the fresh system of a local edit", () => {
    extractStickyClefInfo(initial, staves);
    const edited = system(2, { keyHead: true, pitch: 6 });
    stickyScanStats.commands = 0;
    const frame = assembledFrame(reconstructor, [
      { kind: "reuse", prevIndex: 0, dx: 0, dy: 0 },
      { kind: "reuse", prevIndex: 1, dx: 0, dy: 0 },
      { kind: "fresh", segment: edited },
      { kind: "reuse", prevIndex: 3, dx: 0, dy: 0 },
    ]);
    const info = extractStickyClefInfo(frame, staves);
    expect(stickyScanStats.commands).toBe(edited.commands.length);
    expect(info).toEqual(fullRescan(frame));
  });

  it("reuses the scan of systems shifted by an insertion", () => {
    extractStickyClefInfo(initial, staves);
    const edited = system(1, { keyTail: true, pitch: 3 });
    stickyScanStats.commands = 0;
    const frame = assembledFrame(reconstructor, [
      { kind: "reuse", prevIndex: 0, dx: 0, dy: 0 },
      { kind: "fresh", segment: edited },
      { kind: "reuse", prevIndex: 2, dx: 35, dy: 0 },
      { kind: "reuse", prevIndex: 3, dx: 35, dy: 0 },
    ]);
    const info = extractStickyClefInfo(frame, staves);
    expect(stickyScanStats.commands).toBe(edited.commands.length);
    expect(info).toEqual(fullRescan(frame));
    expect(info[0]!.clefs.at(-1)!.x).toBe(50 + 3 * SYSTEM_WIDTH + 10 + 35);
  });

  it("reuses the scan across shifts when an intermediate frame is not painted", () => {
    extractStickyClefInfo(initial, staves);
    const shiftAll = (dx: number): DisplayList =>
      assembledFrame(
        reconstructor,
        systems().map((_, prevIndex) => ({ kind: "reuse", prevIndex, dx, dy: 0 })),
      );
    shiftAll(35);
    const frame = shiftAll(70);
    stickyScanStats.commands = 0;
    const info = extractStickyClefInfo(frame, staves);
    expect(stickyScanStats.commands).toBe(0);
    expect(info).toEqual(fullRescan(frame));
  });

  it("falls back to one whole-frame scan when a layer knocks out ink", () => {
    const knockout = system(2, { keyHead: true });
    knockout.commands.push({ type: "EraseRect", x: 0, y: 0, w: 1, h: 1 });
    knockout.elementIds!.push(null);
    const frame = assembledFrame(reconstructor, [
      { kind: "reuse", prevIndex: 0, dx: 0, dy: 0 },
      { kind: "reuse", prevIndex: 1, dx: 0, dy: 0 },
      { kind: "fresh", segment: knockout },
      { kind: "reuse", prevIndex: 3, dx: 0, dy: 0 },
    ]);
    stickyScanStats.commands = 0;
    const info = extractStickyClefInfo(frame, staves);
    expect(stickyScanStats.commands).toBe(frame.commands.length);
    expect(info).toEqual(fullRescan(frame));
  });
});
