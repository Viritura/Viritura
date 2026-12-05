import { afterEach, expect, it, vi } from "vitest";
import { getGlobalPerfTracker, whenEditsPresented } from "@viritura/renderer";
import type { Score } from "@viritura/core";
import { toast } from "sonner";
import { createDocumentStore } from "../documentStore";

const publications = vi.hoisted(() => [] as Array<() => void>);
vi.mock("@viritura/renderer", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@viritura/renderer")>()),
  afterNextPaint: (callback: () => void) => publications.push(callback),
}));

const perf = getGlobalPerfTracker();
const previousCallback = perf.fastLayoutCallback;

afterEach(() => {
  perf.fastLayoutCallback = previousCallback;
  while (publications.length) publications.shift()!();
  vi.restoreAllMocks();
});

it("releases background work and reports a rejected layout without publishing a successful frame", async () => {
  const store = createDocumentStore();
  const initial: Score = { mnx: { version: 1 }, global: { measures: [] }, parts: [] };
  store.getState().loadScore(initial);
  const error = new Error("Layout dispatch failed");
  const notify = vi.spyOn(toast, "error").mockReturnValue(1);
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  perf.fastLayoutCallback = () => {
    throw error;
  };
  const next = structuredClone(initial);
  next.global.measures.push({ time: { count: 4, unit: 4 } });
  store.getState().updateScore(next);
  const background = vi.fn();
  whenEditsPresented(background);
  expect(background).not.toHaveBeenCalled();
  for (let index = 0; index < 8; index++) await Promise.resolve();
  expect(background).toHaveBeenCalledOnce();
  expect(publications).toHaveLength(0);
  expect(store.getState().score).toBe(initial);
  expect(notify).toHaveBeenCalledWith("Score update failed", { description: error.message });
  expect(log).toHaveBeenCalledWith("[Document] Edit layout failed:", error);
});

it("publishes only the latest edit after paint while commands retain the newest working score", async () => {
  const store = createDocumentStore();
  const score: Score = {
    mnx: { version: 1 },
    global: { measures: [{ time: { count: 4, unit: 4 } }] },
    parts: [
      {
        id: "flute",
        name: "Flute",
        measures: [
          {
            sequences: [
              {
                content: [
                  {
                    type: "event",
                    id: "note",
                    duration: { base: "whole" },
                    notes: [{ pitch: { step: "C", octave: 5 } }],
                  },
                ],
              },
            ],
          },
        ],
      },
    ],
  };
  store.getState().loadScore(score);
  const initial = store.getState().score;
  perf.fastLayoutCallback = vi.fn(async () => {});
  const first = structuredClone(initial!);
  first.parts[0]!.name = "First";
  store.getState().updateScore(first);
  for (let index = 0; index < 8; index++) await Promise.resolve();
  expect(publications).toHaveLength(1);
  expect(store.getState().score).toBe(initial);
  expect(store.getState().workingScore).toBe(first);
  const background = vi.fn();
  whenEditsPresented(background);
  expect(background).not.toHaveBeenCalled();
  const latest = structuredClone(first);
  latest.parts[0]!.name = "Latest";
  store.getState().updateScore(latest);
  publications.shift()!();
  expect(store.getState().score).toBe(initial);
  expect(store.getState().workingScore).toBe(latest);
  expect(background).not.toHaveBeenCalled();
  for (let index = 0; index < 8; index++) await Promise.resolve();
  publications.shift()!();
  expect(store.getState().score).toBe(latest);
  expect(background).toHaveBeenCalledOnce();
});
