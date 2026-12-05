import { describe, expect, it, vi } from "vitest";
import type { DisplayList, ElementBBox as EngineElementBBox, RenderCommand } from "../wasm";
import { SpatialIndex } from "../hitTest";

const layerSourcesIndexed = vi.hoisted(() => [] as unknown[]);

vi.mock("../spatialIndexEntries", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../spatialIndexEntries")>();
  return {
    ...actual,
    elementBBoxEntries: (...args: Parameters<typeof actual.elementBBoxEntries>) => {
      if (args[1] === undefined) layerSourcesIndexed.push(args[0].elementBboxes);
      return actual.elementBBoxEntries(...args);
    },
  };
});

const PARTS = 33;
const MEASURES_PER_SYSTEM = 3;
const EVENTS_PER_MEASURE = 4;
const MEASURE_WIDTH = 240;

interface SystemSpec {
  system: number;
  /** Systems whose cross-system slur starts here and continues into the next system(s). */
  slurSpan?: number;
  /** Moves one event of the first part, as a pitch edit would. */
  editedPitch?: number;
  /** Adds an articulation box to one event of the first part. */
  articulation?: boolean;
  dropTies?: boolean;
}

type Mode = "page" | "horizon";

function systemOrigin(mode: Mode, system: number): { x: number; y: number } {
  return mode === "page" ? { x: 40, y: system * 4200 } : { x: 40 + system * MEASURES_PER_SYSTEM * MEASURE_WIDTH, y: 0 };
}

function line(x: number, y: number, x2: number, y2: number): RenderCommand {
  return { type: "DrawLine", x1: x, y1: y, x2, y2, width: 1, color: "#000" } as RenderCommand;
}

function text(x: number, y: number, value: string): RenderCommand {
  return { type: "DrawText", x, y, text: value, size: 10, color: "#000" } as RenderCommand;
}

/** One system segment: engine boxes and tagged commands for every part. */
function systemSegment(mode: Mode, spec: SystemSpec, specs: readonly SystemSpec[]): DisplayList {
  const { x: ox, y: oy } = systemOrigin(mode, spec.system);
  const bboxes: EngineElementBBox[] = [];
  const commands: RenderCommand[] = [];
  const ids: (string | null)[] = [];
  const box = (elementId: string, x: number, y: number, width: number, height: number): void => {
    bboxes.push({ elementId, bbox: { x, y, width, height } });
  };
  const command = (id: string | null, cmd: RenderCommand): void => {
    commands.push(cmd);
    ids.push(id);
  };
  for (let part = 0; part < PARTS; part++) {
    const staffY = oy + part * 120;
    command(null, line(ox, staffY, ox + MEASURES_PER_SYSTEM * MEASURE_WIDTH, staffY));
    for (let local = 0; local < MEASURES_PER_SYSTEM; local++) {
      const measure = spec.system * MEASURES_PER_SYSTEM + local;
      const mx = ox + local * MEASURE_WIDTH;
      box(`p${part}/m${measure}/barline`, mx + MEASURE_WIDTH - 1, staffY, 1, 48);
      if (part % 4 === 0) box(`p${part}/m${measure}/barline`, mx + MEASURE_WIDTH - 1, staffY + 70, 1, 48);
      for (let event = 0; event < EVENTS_PER_MEASURE; event++) {
        const ex = mx + 20 + event * 50;
        const edited = part === 0 && local === 1 && event === 2 && spec.editedPitch !== undefined;
        const ey = staffY + 10 + ((event + part) % 5) * 4 + (edited ? spec.editedPitch! : 0);
        const id = `p${part}/m${measure}/s0/e${event}`;
        box(id, ex, ey, 12, 30);
        // A second box on the same staff merges into the first.
        box(id, ex + 2, ey + 26, 8, 8);
        box(`${id}/n0`, ex, ey + 24, 12, 10);
        // A second voice at the identical position: equal area and center.
        if (event === 1) box(`p${part}/m${measure}/s1/e${event}`, ex, ey, 12, 30);
        if (edited && spec.articulation) box(`${id}/art0`, ex + 2, ey - 12, 8, 6);
        if (event === 3 && !spec.dropTies) command(`tie/${id}`, line(ex + 10, ey + 34, ex + 60, ey + 34));
      }
      // Tagged text without engine boxes, and a tagged command whose id has engine boxes.
      command(`p${part}/m${measure}/expr0`, text(mx + 5, staffY - 8, "dolce"));
      command(`p${part}/m${measure}/s0/e0`, line(mx + 20, staffY, mx + 30, staffY + 40));
    }
    // A hairpin tagged in this system and the next one (no engine boxes).
    if (part % 3 === 0) {
      command(`hairpin/p${part}/sys${spec.system}`, line(ox + 400, staffY + 60, ox + 700, staffY + 64));
      const previous = specs.find((other) => other.system === spec.system - 1);
      if (previous) command(`hairpin/p${part}/sys${previous.system}`, line(ox, staffY + 60, ox + 80, staffY + 62));
    }
  }
  // Slurs crossing system breaks: engine boxes in every system they touch.
  for (const start of specs) {
    const span = start.slurSpan ?? 0;
    if (span === 0 || spec.system < start.system || spec.system > start.system + span) continue;
    for (let part = 0; part < PARTS; part += 5) {
      box(`slur/p${part}/from${start.system}`, ox + 300, oy + part * 120 - 20, 400, 18);
    }
  }
  // Engine box in this system for an id only tagged by commands in the overlay.
  box(`sys${spec.system}/label`, ox, oy - 40, 60, 14);
  return { commands, elementIds: ids, elementBboxes: bboxes, width: 0, height: 0 };
}

function frameLayer(label: string, systems: readonly SystemSpec[]): DisplayList {
  const commands = [text(10, 10, label), line(0, 0, 10, 0)];
  const ids = [`title/${label}`, null];
  for (const spec of systems) {
    commands.push(text(0, systemOrigin("page", spec.system).y - 40, `${spec.system}`));
    ids.push(`sys${spec.system}/label`);
  }
  return { commands, elementIds: ids, width: 0, height: 0 };
}

/** Flatten layers as `PatchReconstructor` does, exposing the retained layers. */
function assemble(layers: readonly DisplayList[]): { retained: DisplayList; flat: DisplayList } {
  const flat: DisplayList = { commands: [], elementIds: [], elementBboxes: [], width: 0, height: 0 };
  for (const layer of layers) {
    const base = flat.commands.length;
    flat.commands.push(...layer.commands);
    for (let index = 0; index < layer.commands.length; index++) {
      flat.elementIds!.push(layer.elementIds?.[index] ?? null);
    }
    expect(flat.elementIds!.length).toBe(base + layer.commands.length);
    flat.elementBboxes!.push(...(layer.elementBboxes ?? []));
  }
  const retained: DisplayList = { ...flat };
  retained.retainedRenderLayers = layers.map((displayList) => ({ displayList, bounds: null, stateCommands: [] }));
  return { retained, flat };
}

function translated(segment: DisplayList, dx: number, dy: number): DisplayList {
  return {
    ...segment,
    commands: segment.commands.map((command) =>
      command.type === "DrawLine"
        ? { ...command, x1: command.x1 + dx, x2: command.x2 + dx, y1: command.y1 + dy, y2: command.y2 + dy }
        : command.type === "DrawText"
          ? { ...command, x: command.x + dx, y: command.y + dy }
          : command,
    ),
    elementBboxes: segment.elementBboxes?.map((entry) => ({
      ...entry,
      bbox: { ...entry.bbox, x: entry.bbox.x + dx, y: entry.bbox.y + dy },
    })),
  };
}

function expectEquivalent(retained: DisplayList, flat: DisplayList, probes: readonly [number, number][]): void {
  const incremental = SpatialIndex.fromDisplayList(retained);
  const full = SpatialIndex.fromDisplayList(flat);
  incremental.prepare();
  expect(incremental.size).toBe(full.size);
  const fullAll = full.all;
  const incrementalAll = incremental.all;
  const firstDifference = fullAll.findIndex((entry, index) => {
    const other = incrementalAll[index];
    return (
      other === undefined ||
      other.id !== entry.id ||
      other.x !== entry.x ||
      other.y !== entry.y ||
      other.width !== entry.width ||
      other.height !== entry.height
    );
  });
  expect(firstDifference).toBe(-1);
  const stride = Math.max(1, Math.floor(fullAll.length / 150));
  const points: [number, number][] = [...probes];
  for (let index = 0; index < fullAll.length; index += stride) {
    const entry = fullAll[index]!;
    points.push([entry.x + entry.width / 2, entry.y + entry.height / 2], [entry.x, entry.y], [entry.x - 6, entry.y]);
  }
  const mismatches: string[] = [];
  for (const [x, y] of points) {
    if (incremental.hitTest(x, y) !== full.hitTest(x, y)) mismatches.push(`hitTest(${x}, ${y})`);
    if (incremental.findNearest(x, y, 12) !== full.findNearest(x, y, 12)) mismatches.push(`findNearest(${x}, ${y})`);
  }
  for (let index = 0; index < fullAll.length; index += stride * 3) {
    const id = fullAll[index]!.id;
    if (JSON.stringify(incremental.getAllBBoxes(id)) !== JSON.stringify(full.getAllBBoxes(id))) {
      mismatches.push(`getAllBBoxes(${id})`);
    }
  }
  expect(mismatches).toEqual([]);
}

function probesFor(mode: Mode, system: number): [number, number][] {
  const { x, y } = systemOrigin(mode, system);
  // Edited note center, overlapping voices, articulation, and a crossing slur.
  const ex = x + MEASURE_WIDTH + 20 + 2 * 50;
  return [
    [ex + 6, y + 10 + 2 * 4 + 15],
    [ex + 6, y + 10 + 2 * 4 - 9],
    [ex + 6, y + 10 + 2 * 4 + 30],
    [x + 20 + 50 + 6, y + 10 + 4 * 1 + 15],
    [x + 500, y - 11],
    [x + 30, y + 120 * 3 + 20],
  ];
}

describe.each<Mode>(["page", "horizon"])("retained hit-index parts (%s)", (mode) => {
  it("matches a full rebuild across several edits and reuses unchanged systems", () => {
    const SYSTEMS = 24;
    let specs: SystemSpec[] = Array.from({ length: SYSTEMS }, (_, system) => ({
      system,
      slurSpan: system % 5 === 1 ? 1 : 0,
    }));
    const build = (spec: SystemSpec): DisplayList => systemSegment(mode, spec, specs);
    let segments = specs.map(build);
    const frame = (label: string) => assemble([frameLayer(label, specs), ...segments, frameLayer(`${label}-o`, [])]);

    const initial = frame("initial");
    expectEquivalent(initial.retained, initial.flat, probesFor(mode, 3));

    // Pitch edit in system 3: one fresh segment.
    specs = specs.map((spec) => (spec.system === 3 ? { ...spec, editedPitch: 8 } : spec));
    segments[3] = build(specs[3]!);
    layerSourcesIndexed.length = 0;
    const pitch = frame("pitch");
    expectEquivalent(pitch.retained, pitch.flat, probesFor(mode, 3));
    const reindexed = new Set(layerSourcesIndexed);
    expect(reindexed.has(segments[3]!.elementBboxes)).toBe(true);
    for (const [index, segment] of segments.entries()) {
      if (index !== 3) expect(reindexed.has(segment.elementBboxes), `system ${index} reindexed`).toBe(false);
    }

    // Articulation edit that also adds a slur into the next two systems.
    specs = specs.map((spec) => (spec.system === 3 ? { ...spec, articulation: true, slurSpan: 2 } : spec));
    segments = segments.map((segment, index) => (index >= 3 && index <= 5 ? build(specs[index]!) : segment));
    const articulation = frame("articulation");
    expectEquivalent(articulation.retained, articulation.flat, probesFor(mode, 3));

    // A taller system pushes the following ones down (translated reuse).
    segments = segments.map((segment, index) => (index > 6 && index < 12 ? translated(segment, 0, 37) : segment));
    const shifted = frame("shifted");
    expectEquivalent(shifted.retained, shifted.flat, probesFor(mode, 8));

    // Remove the crossing slur again and drop ties in one system.
    specs = specs.map((spec) =>
      spec.system === 3 ? { ...spec, slurSpan: 0 } : spec.system === 4 ? { ...spec, dropTies: true } : spec,
    );
    segments = segments.map((segment, index) => (index >= 3 && index <= 5 ? build(specs[index]!) : segment));
    const unslurred = frame("unslurred");
    expectEquivalent(unslurred.retained, unslurred.flat, probesFor(mode, 3));

    // Reflow removes a system; later segments are reused at new ordinals.
    specs = specs.filter((spec) => spec.system !== 10);
    segments = segments.filter((_, index) => index !== 10);
    const reflowed = frame("reflowed");
    expectEquivalent(reflowed.retained, reflowed.flat, probesFor(mode, 11));

    // Indexing an older frame after a newer one still matches its own rebuild.
    expectEquivalent(articulation.retained, articulation.flat, probesFor(mode, 3));
    expectEquivalent(reflowed.retained, reflowed.flat, probesFor(mode, 11));
  }, 30_000);
});
