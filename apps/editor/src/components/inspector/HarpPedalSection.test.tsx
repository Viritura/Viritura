import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { Score } from "@viritura/core";
import { HarpPedalSection } from "./HarpPedalSection";

afterEach(cleanup);

it("shares dynamics' offset, collision, and reset controls for harp pedals", () => {
  const score: Score = {
    mnx: { version: 1 },
    global: { measures: [{}] },
    parts: [
      {
        measures: [
          {
            sequences: [],
            harpPedals: [
              {
                id: "hp",
                position: { fraction: [0, 1] },
                tuning: { D: 0, C: 0, B: 0, E: 0, F: 0, G: 0, A: 0 },
                manualOffset: [0.5, -0.25],
                avoidCollisions: false,
              },
            ],
          },
        ],
      },
    ],
  };
  const updateScore = vi.fn();
  render(
    <HarpPedalSection
      score={score}
      target={{
        elementId: "harpPedal/hp",
        elementType: "harp-pedal",
        partIndex: 0,
        measureIndex: 0,
        harpPedalIndex: 0,
      }}
      updateScore={updateScore}
    />,
  );
  fireEvent.change(screen.getByLabelText("Offset X (sp, +right)"), { target: { value: "1.5" } });
  expect(updateScore.mock.calls.at(-1)?.[0].parts[0].measures[0].harpPedals[0].manualOffset).toEqual([1.5, -0.25]);
  fireEvent.click(screen.getByLabelText("Avoid collisions"));
  expect(updateScore.mock.calls.at(-1)?.[0].parts[0].measures[0].harpPedals[0].avoidCollisions).toBeUndefined();
  fireEvent.click(screen.getByRole("button", { name: "Reset position" }));
  const reset = updateScore.mock.calls.at(-1)?.[0].parts[0].measures[0].harpPedals[0];
  expect(reset).not.toHaveProperty("manualOffset");
  expect(reset).not.toHaveProperty("avoidCollisions");
  expect(updateScore.mock.calls.at(-1)?.[1]).toEqual({ start: 0, end: 0 });
});
