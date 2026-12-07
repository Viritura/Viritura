import { createElement, type ReactNode } from "react";
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { PartMeasure, PositionedStringConfig, Score } from "@viritura/core";
import { partHasStringTuning } from "../../score/tablature";
import { DocumentProvider, useDocumentStore, useDocumentStoreApi } from "../../store/DocumentContext";
import { usePartListStringTuning } from "./usePartListStringTuning";

afterEach(cleanup);

function wrapper({ children }: { children: ReactNode }) {
  return createElement(DocumentProvider, null, children);
}

const tuning: PositionedStringConfig = {
  config: { strings: [{ pitch: { step: "E", octave: 4 } }] },
};

function measure(stringConfigs: PositionedStringConfig[]): PartMeasure {
  return {
    stringConfigs,
    sequences: [
      {
        content: [
          {
            type: "event",
            duration: { base: "whole" },
            notes: [{ pitch: { step: "E", octave: 4 }, tab: { string: 1 } }],
          },
        ],
      },
    ],
  };
}

const score: Score = {
  mnx: { version: 1 },
  global: { measures: [{ time: { count: 4, unit: 4 } }, {}] },
  parts: [
    {
      id: "gtr",
      name: "Guitar",
      measures: [measure([tuning, { ...tuning, position: { fraction: [1, 2] } }]), measure([tuning])],
    },
    { id: "bass", name: "Bass", measures: [measure([tuning]), measure([])] },
  ],
};

describe("part-list string tuning removal", () => {
  it("removes all tunings from the selected part, preserving notes, other parts, and pending edits", () => {
    const { result } = renderHook(
      () => {
        const current = useDocumentStore((state) => state.score);
        return { commands: usePartListStringTuning(current), store: useDocumentStoreApi() };
      },
      { wrapper },
    );

    act(() => result.current.store.getState().loadScore(structuredClone(score)));
    const loaded = result.current.store.getState().workingScore!;
    const pending = {
      ...loaded,
      parts: [{ ...loaded.parts[1]!, name: "Updated bass" }, loaded.parts[0]!],
    };
    act(() => result.current.store.setState({ workingScore: pending }));
    act(() => result.current.commands.onRemoveStringTuning("gtr"));

    const state = result.current.store.getState();
    const updated = state.workingScore!;
    expect(updated.parts[0]!.name).toBe("Updated bass");
    expect(partHasStringTuning(updated.parts[0])).toBe(true);
    expect(updated.parts[1]!.measures.map((m) => m.stringConfigs)).toEqual([undefined, undefined]);
    expect(updated.parts[1]!.measures[0]!.sequences[0]!.content).toEqual(
      pending.parts[1]!.measures[0]!.sequences[0]!.content,
    );
    expect(
      JSON.parse(state.mnxJson).parts[1].measures.every((m: { stringConfigs?: unknown }) => !m.stringConfigs),
    ).toBe(true);
  });
});
