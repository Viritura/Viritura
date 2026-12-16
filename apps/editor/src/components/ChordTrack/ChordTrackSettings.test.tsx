// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { useViewStateStore } from "../../store/viewStateStore";
import { ConnectedChordTrackSettings } from "./ChordTrackSettings";
import userEvent from "@testing-library/user-event";

const initial = useViewStateStore.getState();
afterEach(() => {
  cleanup();
  useViewStateStore.setState(initial);
});

describe("chord settings", () => {
  it("controls vertical stickiness and natural Horizon position independently", async () => {
    const user = userEvent.setup();
    useViewStateStore.setState({ chordTrackSticky: true, chordTrackPosition: "below" });
    render(<ConnectedChordTrackSettings />);
    fireEvent.click(screen.getByRole("switch", { name: "Sticky chord track" }));
    expect(useViewStateStore.getState().chordTrackSticky).toBe(false);
    await user.click(screen.getByRole("combobox", { name: "Chord track position" }));
    await user.click(await screen.findByRole("option", { name: "Above music", exact: true }));
    expect(useViewStateStore.getState().chordTrackPosition).toBe("above");
    expect(useViewStateStore.getState().chordTrackSticky).toBe(false);
  });

  it("keeps entry and playback settings together without navigation buttons", () => {
    render(<ConnectedChordTrackSettings />);
    expect(screen.queryByRole("button", { name: "Chord track" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Go to chords" })).toBeNull();
    expect(screen.getByRole("combobox", { name: "Chord entry grid" })).toBeTruthy();
    expect(screen.getByRole("switch", { name: "Audition chords" })).toBeTruthy();
    expect(screen.queryByText("Concert pitch")).toBeNull();
    expect(screen.queryByText(/The track displays and accepts/)).toBeNull();
    expect(screen.queryByRole("switch", { name: "Sticky CHORDS header" })).toBeNull();
  });

  it("updates the same audition preference used by chord entry", () => {
    useViewStateStore.setState({ chordTrackAudition: true });
    render(<ConnectedChordTrackSettings />);
    fireEvent.click(screen.getByRole("switch", { name: "Audition chords" }));
    expect(useViewStateStore.getState().chordTrackAudition).toBe(false);
  });

  it("shows quarter-note grid copy and explains the temporary Alt override", () => {
    useViewStateStore.setState({ chordTrackGrid: "quarter" });
    render(<ConnectedChordTrackSettings />);
    expect(screen.getByRole("combobox", { name: "Chord entry grid" }).textContent).toContain("Quarter");
    expect(screen.getByText("Hold Alt while dragging a chord to snap to sixteenth notes.")).toBeTruthy();
  });
});
