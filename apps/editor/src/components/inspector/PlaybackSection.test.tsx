// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { PlaybackOverrideSummary } from "../../playbackOverrides";
import { PlaybackSection } from "./PlaybackSection";

afterEach(cleanup);

const NOTATION: PlaybackOverrideSummary = {
  eventCount: 3,
  technique: { kind: "notation" },
  connection: { kind: "notation" },
  legatoSpeed: { kind: "notation" },
  offsetMs: { kind: "notation" },
};

describe("playback section", () => {
  it("lists articulations for the selected notes and applies the pick", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<PlaybackSection summary={NOTATION} onChange={onChange} />);

    expect(screen.getByText("Playback (3 notes)")).toBeTruthy();
    await user.click(screen.getByTestId("notation-playback-technique"));
    expect(screen.getAllByRole("option").map((option) => option.textContent)).toContain("SpiccatoShort");
    await user.click(screen.getByRole("option", { name: /Spiccato/ }));

    expect(onChange).toHaveBeenCalledWith({ technique: "spiccato" });
  });

  it("shows a mixed selection and resets every field to the notation", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(
      <PlaybackSection
        summary={{ ...NOTATION, connection: { kind: "mixed" }, offsetMs: { kind: "value", value: -20 } }}
        onChange={onChange}
      />,
    );

    expect(screen.getByTestId("notation-playback-connection").textContent).toBe("Mixed");
    expect((screen.getByTestId("notation-playback-offset") as HTMLInputElement).value).toBe("-20");
    await user.click(screen.getByTestId("notation-playback-reset"));

    expect(onChange).toHaveBeenCalledWith({
      technique: undefined,
      connection: undefined,
      legatoSpeed: undefined,
      offsetMs: undefined,
    });
  });

  it("clamps a typed timing offset", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<PlaybackSection summary={NOTATION} onChange={onChange} />);

    await user.type(screen.getByTestId("notation-playback-offset"), "900{Enter}");

    expect(onChange).toHaveBeenCalledWith({ offsetMs: 500 });
  });
});
