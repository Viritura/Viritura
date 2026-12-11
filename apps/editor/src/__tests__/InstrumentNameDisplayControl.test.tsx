import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { LayoutContent, Score, ScoreDefinition } from "@viritura/core";
import { InstrumentNameDisplayControl } from "../components/parts/InstrumentNameDisplayControl";

afterEach(cleanup);

function documentWith(view: ScoreDefinition): Score {
  const content: LayoutContent[] = [
    { type: "staff", sources: [{ part: "fl", labelRef: { ref: "auto" } }] },
    { type: "staff", sources: [{ part: "ob", labelRef: { ref: "auto" } }] },
  ];
  return {
    mnx: { version: 1 },
    global: { measures: [] },
    parts: [
      { id: "fl", name: "Flute", measures: [] },
      { id: "ob", name: "Oboe", measures: [] },
    ],
    layouts: [{ id: "base", content }],
    scores: [{ ...view, name: "Full Score", layout: "base" }],
  };
}

describe("InstrumentNameDisplayControl", () => {
  it("distinguishes label display policy from label content editing", () => {
    render(<InstrumentNameDisplayControl document={documentWith({})} scoreIndex={0} onChange={vi.fn()} />);

    expect(screen.getByRole("combobox", { name: "First system" }).textContent).toContain("Full");
    expect(screen.getByRole("combobox", { name: "Later systems" }).textContent).toContain("Short");
    expect(screen.getByText("Edit full and short label text in Setup → Instruments.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Use house style" })).toBeNull();
  });

  it("reports independent first-system changes while retaining the subsequent-system policy", async () => {
    const onChange = vi.fn();
    const user = userEvent.setup();
    render(<InstrumentNameDisplayControl document={documentWith({})} scoreIndex={0} onChange={onChange} />);

    await user.click(screen.getByRole("combobox", { name: "First system" }));
    await user.click(screen.getByRole("option", { name: "Hidden" }));

    expect(onChange).toHaveBeenCalledWith({ firstSystem: "hidden", subsequentSystems: "short" });
  });

  it("returns an overridden layout to the house style", async () => {
    const onChange = vi.fn();
    const user = userEvent.setup();
    const document = documentWith({ instrumentNameDisplay: { firstSystem: "hidden", subsequentSystems: "hidden" } });
    render(<InstrumentNameDisplayControl document={document} scoreIndex={0} onChange={onChange} />);

    await user.click(screen.getByRole("button", { name: "Use house style" }));

    expect(onChange).toHaveBeenCalledWith(null);
  });
});
