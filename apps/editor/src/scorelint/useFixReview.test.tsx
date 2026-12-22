import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { act, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { expect, it } from "vitest";
import { patch } from "@viritura/core";
import { parseMnx, serializeMnx } from "@viritura/format";
import { DocumentProvider, useDocumentStore, useDocumentStoreApi } from "../store/DocumentContext";
import type { FixProposal } from "./proposals";
import { useFixReview } from "./useFixReview";

const source = JSON.parse(readFileSync(resolve(__dirname, "../../../../mnx/upstream/examples/beams.mnx"), "utf8"));

const proposals: FixProposal[] = [0, 1].map((measure) => ({
  id: `split-${measure}`,
  ruleId: "rhythm/beam-boundary",
  severity: "warning",
  message: `Beam crosses the midpoint in measure ${measure + 1}`,
  description: "Break the beam at the midpoint",
  location: { selector: `/parts/0/measures/${measure}/beams/0` },
  patch: [
    {
      op: "replace",
      path: `/parts/0/measures/${measure}/beams/0`,
      value: { events: [`ev${measure * 8 + 1}`, `ev${measure * 8 + 2}`] },
    },
    {
      op: "add",
      path: `/parts/0/measures/${measure}/beams/1`,
      value: { events: [`ev${measure * 8 + 3}`, `ev${measure * 8 + 4}`] },
    },
  ],
}));

function useHarness(configJson: string) {
  const store = useDocumentStoreApi();
  const score = useDocumentStore((state) => state.workingScore ?? state.score);
  const documentGeneration = useDocumentStore((state) => state.documentGeneration);
  const fixes = useFixReview({ score, documentGeneration, configJson, wire: score ? serializeMnx(score) : undefined });
  return { store, fixes };
}

function setup() {
  const wrapper = ({ children }: { children: ReactNode }) => <DocumentProvider>{children}</DocumentProvider>;
  const hook = renderHook(useHarness, { wrapper, initialProps: "{}" });
  act(() => hook.result.current.store.getState().loadScore(parseMnx(source), "beams.mnx"));
  return hook;
}

it("accepts every fix of a rule as one measure-scoped commit", () => {
  const { result } = setup();
  act(() => result.current.fixes.preview("Fix all 2 rhythm/beam-boundary", proposals));
  expect(result.current.fixes.review?.details).toEqual(["Break the beam at the midpoint (2)"]);
  expect(result.current.fixes.stale).toBe(false);
  const before = result.current.store.getState().workingScore;
  act(() => result.current.fixes.accept());
  const state = result.current.store.getState();
  expect(result.current.fixes.review).toBeUndefined();
  expect(state.workingScore).not.toBe(before);
  expect(state.lastCommittedPatches.map((item) => item.kind)).toEqual(["setPartMeasureField", "setPartMeasureField"]);
  expect(state.workingScore!.parts[0]!.measures.map((measure) => measure.beams!.length)).toEqual([3, 3]);
});

it("refuses to apply a preview made under an old rule config", () => {
  const { result, rerender } = setup();
  act(() => result.current.fixes.preview("Preview fix", proposals.slice(0, 1)));
  const score = result.current.store.getState().workingScore;
  rerender('{"rules":{"rhythm/beam-boundary":"off"}}');
  expect(result.current.fixes.stale).toBe(true);
  act(() => result.current.fixes.accept());
  expect(result.current.store.getState().workingScore).toBe(score);
});

it("marks the review stale and refuses to apply after the score changes", () => {
  const { result } = setup();
  act(() => result.current.fixes.preview("Preview fix: rhythm/beam-boundary", proposals.slice(0, 1)));
  const partId = result.current.store.getState().workingScore!.parts[0]!.id!;
  act(() =>
    result.current.store
      .getState()
      .commitPatches([patch.setPartMeasureField({ partId, measureIndex: 1 }, { field: "beams", value: [] })]),
  );
  expect(result.current.fixes.stale).toBe(true);
  const edited = result.current.store.getState().workingScore;
  act(() => result.current.fixes.accept());
  expect(result.current.store.getState().workingScore).toBe(edited);
  expect(result.current.fixes.review).toBeDefined();
});
