import { renderHook } from "@testing-library/react";
import type { Score } from "@viritura/core";
import { describe, expect, it, vi } from "vitest";
import { useDirectionTextHandlers } from "../components/inspector/useNotationInspectorActions";
import type { NotationSelectionTarget } from "../commands/notationInspectorCommands";

describe("direction text selection", () => {
  it.each(["expression", "system"] as const)("reads and updates the selected %s text only", (kind) => {
    const text = { text: [{ text: "original" }], position: { fraction: [0, 1] as [number, number] } };
    const score: Score = {
      mnx: { version: 1 },
      global: { measures: [{ systemText: [{ ...text, id: "instruction" }] }] },
      parts: [{ name: "Flute", measures: [{ sequences: [], expressions: [text] }] }],
    };
    const target: NotationSelectionTarget = {
      elementId: kind === "system" ? "system-text" : "p0/m0/expr0",
      elementType: kind === "system" ? "system-text" : "expr0",
      partIndex: 0,
      measureIndex: 0,
      ...(kind === "system" ? { systemTextId: "instruction" } : {}),
    };
    const updateScore = vi.fn();
    const { result } = renderHook(() => useDirectionTextHandlers({ score, target, updateScore }));
    expect(result.current.selectedExpression?.text).toEqual([{ text: "original" }]);
    result.current.handleExpressionTextChange([{ text: "changed" }]);
    const changed: Score = updateScore.mock.calls[0]![0];
    expect(changed.global.measures[0]!.systemText![0]!.text).toEqual([
      { text: kind === "system" ? "changed" : "original" },
    ]);
    expect(changed.parts[0]!.measures[0]!.expressions![0]!.text).toEqual([
      { text: kind === "expression" ? "changed" : "original" },
    ]);
    result.current.handleExpressionFrameChange({ border: "solid" });
    const framed: Score = updateScore.mock.calls[1]![0];
    const selected =
      kind === "system" ? framed.global.measures[0]!.systemText![0] : framed.parts[0]!.measures[0]!.expressions![0];
    expect(selected?.frame).toEqual({ border: "solid" });
  });
});
