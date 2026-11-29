// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Glissando } from "@viritura/core";
import { GlissandoSection } from "./GlissandoSection";

afterEach(cleanup);

function setup(harpPedalDefault: boolean, glissando: Glissando = { target: "target" }) {
  const onPlaybackTypeChange = vi.fn();
  render(
    <GlissandoSection
      glissando={glissando}
      harpPedalDefault={harpPedalDefault}
      focusedSection={null}
      error={null}
      onTargetChange={vi.fn()}
      onKindChange={vi.fn()}
      onStyleChange={vi.fn()}
      onPlaybackTypeChange={onPlaybackTypeChange}
      onTextVisibleChange={vi.fn()}
      onTextChange={vi.fn()}
    />,
  );
  return onPlaybackTypeChange;
}

describe("glissando playback choices", () => {
  it.each([
    { harp: true, expected: "Harp pedals", excluded: "Diatonic" },
    { harp: false, expected: "Diatonic", excluded: "Harp pedals" },
  ])("offers instrument-appropriate playback for harp=$harp", async ({ harp, expected, excluded }) => {
    const user = userEvent.setup();
    const onChange = setup(harp);
    const trigger = screen.getByTestId("notation-glissando-playback-type");
    expect(trigger.textContent).toBe(expected);
    await user.click(trigger);
    expect(screen.queryByRole("option", { name: excluded })).toBeNull();
    expect(screen.getAllByRole("option").map((option) => option.textContent)).toEqual([
      "Chromatic",
      expected,
      "Pitch bend",
    ]);
    await user.click(screen.getByRole("option", { name: "Chromatic" }));
    expect(onChange).toHaveBeenCalledWith("chromatic");
  });

  it("retains the pitch-bend default for harp portamento", () => {
    setup(true, { target: "target", kind: "portamento" });
    expect(screen.getByTestId("notation-glissando-playback-type").textContent).toBe("Pitch bend");
  });

  it.each([
    { harp: true, playbackType: "diatonic" as const, label: "Diatonic (saved setting)" },
    { harp: false, playbackType: "harp-pedals" as const, label: "Harp pedals (saved setting)" },
  ])("displays existing $playbackType without silently changing playback", async ({ harp, playbackType, label }) => {
    const user = userEvent.setup();
    const onChange = setup(harp, { target: "target", playbackType });
    const trigger = screen.getByTestId("notation-glissando-playback-type");
    expect(trigger.textContent).toBe(label);
    await user.click(trigger);
    expect(screen.getByRole("option", { name: label }).getAttribute("aria-disabled")).toBe("true");
    expect(onChange).not.toHaveBeenCalled();
    await user.click(screen.getByRole("option", { name: harp ? "Harp pedals" : "Diatonic", exact: true }));
    expect(onChange).toHaveBeenCalledWith(harp ? "harp-pedals" : "diatonic");
  });
});
