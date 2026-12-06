import { beforeEach, describe, expect, it } from "vitest";
import type { NoteEvent, Pitch, Score } from "@viritura/core";
import { parseMnx, serializeMnx } from "@viritura/format";
import { createDocumentStore } from "../store/documentStore";
import { dispatchMcpTool } from "./toolDispatch";
import { useMcpSessionStore } from "./sessionStore";
import { clearPatchBatches } from "./patchBatches";
import { clearIdempotentRequests } from "./idempotentRequests";
import { acceptMcpProposal } from "./proposalAcceptance";

const NATURAL = { D: 0, C: 0, B: 0, E: 0, F: 0, G: 0, A: 0 } as const;

function quarter(id: string, step: Pitch["step"], alter = 0): NoteEvent {
  return {
    type: "event",
    id,
    duration: { base: "quarter" },
    notes: [{ id: `${id}-note`, pitch: { step, alter, octave: 4 } }],
  };
}

/** Bar 1 holds C then C sharp, bar 2 holds F then F sharp: each needs a pedal change or a respelling. */
function harpScore(): Score {
  return {
    mnx: { version: 1 },
    global: {
      measures: [
        { id: "m1", time: { count: 2, unit: 4 } },
        { id: "m2", time: { count: 2, unit: 4 } },
      ],
    },
    parts: [
      {
        id: "harp",
        name: "Harp",
        staves: 2,
        _x: { viritura: { instrumentId: "pluck.harp" } },
        measures: [
          { sequences: [{ staff: 1, content: [quarter("c", "C"), quarter("c-sharp", "C", 1)] }] },
          { sequences: [{ staff: 1, content: [quarter("f", "F"), quarter("f-sharp", "F", 1)] }] },
        ],
      },
      {
        id: "piano",
        name: "Piano",
        measures: [
          { sequences: [{ content: [{ type: "event", id: "p1", duration: { base: "half" }, rest: {} }] }] },
          { sequences: [{ content: [{ type: "event", id: "p2", duration: { base: "half" }, rest: {} }] }] },
        ],
      },
    ],
  };
}

function loadedStore() {
  const store = createDocumentStore();
  store.getState().loadScore(parseMnx(serializeMnx(harpScore())));
  return store;
}

function savedScore(store: ReturnType<typeof createDocumentStore>): Score {
  return parseMnx(JSON.parse(store.getState().mnxJson));
}

interface ReportedSolution {
  kind: string;
  totalSettings: number;
  settings: { measureOrdinal: number; measureId: string; fraction: number[] }[];
  spellingEdits: { measureOrdinal: number; eventId: string; noteId: string; oldPitch: Pitch; newPitch: Pitch }[];
}

describe("MCP harp pedal tools", () => {
  beforeEach(() => {
    useMcpSessionStore.setState(useMcpSessionStore.getInitialState());
    clearPatchBatches();
    clearIdempotentRequests();
  });

  it("proposes harp pedal settings through score patches and round-trips them", async () => {
    const store = loadedStore();
    const result = await dispatchMcpTool(store, "preview.propose_patches", {
      patches: [
        {
          kind: "setHarpPedalSetting",
          measurePath: { partId: "harp", measureIndex: 0 },
          setting: {
            id: "pedals-1",
            position: { fraction: [1, 4] },
            tuning: { ...NATURAL, C: 1 },
            source: "manual",
            staff: 2,
          },
        },
      ],
    });
    const { proposalId } = result.structuredContent as { proposalId: string };
    acceptMcpProposal(store, useMcpSessionStore.getState().proposals[proposalId]!);

    expect(savedScore(store).parts[0]!.measures[0]!.harpPedals).toEqual([
      { id: "pedals-1", position: { fraction: [1, 4] }, tuning: { ...NATURAL, C: 1 }, source: "manual", staff: 2 },
    ]);

    const removal = await dispatchMcpTool(store, "preview.propose_patches", {
      patches: [
        {
          kind: "removeHarpPedalSetting",
          measurePath: { partId: "harp", measureIndex: 0 },
          position: { fraction: [2, 8] },
        },
      ],
    });
    const removed = removal.structuredContent as { proposalId: string };
    acceptMcpProposal(store, useMcpSessionStore.getState().proposals[removed.proposalId]!);
    expect(savedScore(store).parts[0]!.measures[0]!.harpPedals).toBeUndefined();
  });

  it.each([
    ["an out-of-range pedal position", { tuning: { ...NATURAL, A: 2 } }],
    ["a missing pedal letter", { tuning: { D: 0, C: 0, B: 0, E: 0, F: 0, G: 0 } }],
    ["an unknown property", { tuning: NATURAL, color: "red" }],
    ["a fractional staff", { tuning: NATURAL, staff: 1.5 }],
  ])("rejects a harp setting with %s", async (_label, fields) => {
    const result = await dispatchMcpTool(loadedStore(), "preview.propose_patches", {
      patches: [
        {
          kind: "setHarpPedalSetting",
          measurePath: { partId: "harp", measureIndex: 0 },
          setting: { id: "bad", position: { fraction: [0, 1] }, ...fields },
        },
      ],
    });
    expect(result.isError).toBe(true);
    expect(result.structuredContent).toMatchObject({ code: "invalid_patches" });
  });

  it("rejects harp settings on a part that is not a harp", async () => {
    const result = await dispatchMcpTool(loadedStore(), "preview.propose_patches", {
      patches: [
        {
          kind: "setHarpPedalSetting",
          measurePath: { partId: "piano", measureIndex: 0 },
          setting: { id: "piano-pedals", position: { fraction: [0, 1] }, tuning: NATURAL },
        },
      ],
    });
    expect(result.isError).toBe(true);
    expect(JSON.stringify(result.structuredContent)).toContain("not a harp");
  });

  it("reports solver solutions with measure references and an optional measure range", async () => {
    const store = loadedStore();
    const all = await dispatchMcpTool(store, "score.calculate_harp_pedals", { partId: "harp" });
    const report = all.structuredContent as { solutions: ReportedSolution[]; startMeasure: number };

    expect(report.solutions.map((solution) => solution.kind)).toEqual([
      "no-respelling",
      "suggest-respelling",
      "maximum-respell",
    ]);
    expect(report.solutions[0]!.settings.map(({ measureOrdinal, fraction }) => [measureOrdinal, fraction])).toEqual([
      [1, [0, 1]],
      [1, [1, 2]],
      [2, [1, 2]],
    ]);
    const maximum = report.solutions[2]!;
    expect(maximum.spellingEdits).toHaveLength(2);
    expect(maximum.spellingEdits[0]).toMatchObject({ measureOrdinal: 1, measureId: "m1", noteId: expect.any(String) });
    expect(maximum.spellingEdits[0]!.oldPitch).not.toEqual(maximum.spellingEdits[0]!.newPitch);

    const ranged = await dispatchMcpTool(store, "score.calculate_harp_pedals", { partId: "harp", startMeasure: 2 });
    const second = (ranged.structuredContent as { solutions: ReportedSolution[] }).solutions[0]!;
    expect(second.totalSettings).toBe(3);
    expect(second.settings).toHaveLength(1);
    expect(second.settings.every((setting) => setting.measureOrdinal === 2)).toBe(true);
  });

  it("rejects solver requests for parts that are not harps", async () => {
    const result = await dispatchMcpTool(loadedStore(), "score.calculate_harp_pedals", { partId: "piano" });
    expect(result.structuredContent).toMatchObject({ code: "invalid_harp_calculation" });
  });

  it("proposes applying a chosen solver solution", async () => {
    const store = loadedStore();
    const result = await dispatchMcpTool(store, "preview.apply_harp_pedal_solution", {
      partId: "harp",
      kind: "maximum-respell",
    });
    expect(result.structuredContent).toMatchObject({
      status: "pending",
      harpPedalSolution: { kind: "maximum-respell", spellingEditCount: 2 },
    });
    const { proposalId } = result.structuredContent as { proposalId: string };
    acceptMcpProposal(store, useMcpSessionStore.getState().proposals[proposalId]!);

    const saved = savedScore(store);
    const settings = saved.parts[0]!.measures.flatMap((measure) => measure.harpPedals ?? []);
    expect(settings.length).toBeGreaterThan(0);
    expect(settings.every((setting) => setting.source === "calculated")).toBe(true);
    const followUp = await dispatchMcpTool(store, "score.calculate_harp_pedals", { partId: "harp" });
    expect((followUp.structuredContent as { solutions: ReportedSolution[] }).solutions[0]).toMatchObject({
      kind: "no-respelling",
      spellingEdits: [],
    });
  });

  it("reports which solution kinds exist when the requested kind is unavailable", async () => {
    const store = createDocumentStore();
    const source = harpScore();
    source.parts[0]!.measures = [
      { sequences: [{ staff: 1, content: [quarter("c", "C"), quarter("d", "D")] }] },
      { sequences: [{ staff: 1, content: [quarter("e", "E"), quarter("f", "F")] }] },
    ];
    store.getState().loadScore(source);
    const result = await dispatchMcpTool(store, "preview.apply_harp_pedal_solution", {
      partId: "harp",
      kind: "maximum-respell",
    });
    expect(result.structuredContent).toMatchObject({ code: "invalid_harp_solution" });
    expect(JSON.stringify(result.structuredContent)).toContain("available: no-respelling");
  });
});
