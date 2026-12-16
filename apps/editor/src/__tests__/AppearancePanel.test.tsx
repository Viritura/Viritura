import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { AppearancePanel } from "../components/SettingsDialog/panels/AppearancePanel";
import { closeDialog, useDialogStore } from "../store/dialogStore";
import { useWorkspaceDockStore } from "../store/workspaceDockStore";

afterEach(() => {
  cleanup();
  closeDialog("calibration");
  useWorkspaceDockStore.setState(useWorkspaceDockStore.getInitialState());
  localStorage.clear();
});

describe("AppearancePanel", () => {
  it("opens display calibration from Settings", () => {
    render(<AppearancePanel />);

    fireEvent.click(screen.getByRole("button", { name: "Display calibration" }));

    expect(useDialogStore.getState().open.calibration).toBe(true);
  });

  it("pins the status bar by default and persists the reveal-on-hover setting", () => {
    render(<AppearancePanel />);
    const pinned = screen.getByRole("switch", { name: "Keep status bar visible", checked: true });

    fireEvent.click(pinned);

    expect(screen.getByRole("switch", { name: "Keep status bar visible", checked: false })).toBe(pinned);
    expect(JSON.parse(localStorage.getItem("viritura.workspace.docking") ?? "")).toMatchObject({ statusPinned: false });
  });

  it("persists the fullscreen focus preference without changing how the status bar is pinned", () => {
    render(<AppearancePanel />);
    fireEvent.click(screen.getByRole("switch", { name: "Focus in fullscreen", checked: true }));

    expect(screen.getByRole("switch", { name: "Focus in fullscreen", checked: false })).toBeTruthy();
    expect(JSON.parse(localStorage.getItem("viritura.workspace.docking") ?? "")).toMatchObject({
      fullscreenFocus: false,
      statusPinned: true,
    });
  });
});
