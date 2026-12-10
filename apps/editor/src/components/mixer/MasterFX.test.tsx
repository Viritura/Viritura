// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TooltipPrimitives } from "@viritura/ui";
import { MasterFX } from "./MasterFX";

const engine = vi.hoisted(() => ({
  settings: {
    reverbPresetId: "musikvereinsaal",
    reverbWet: 0.6,
    airEqGainDb: -1.5,
    limiterThresholdDb: -10,
    limiterRatio: 8,
    roomReflectionLevel: 1.3,
  },
  setRoomReflectionLevel: vi.fn(),
}));

vi.mock("@viritura/playback", () => ({
  usePlaybackActions: () => ({
    setReverbPreset: vi.fn(),
    setReverbWet: vi.fn(),
    setAirEQGain: vi.fn(),
    setLimiterThreshold: vi.fn(),
    setLimiterRatio: vi.fn(),
    setRoomReflectionLevel: engine.setRoomReflectionLevel,
    getMasterFxSettings: () => engine.settings,
  }),
}));
vi.mock("../../instrumentProfiles", () => ({
  useAudioRenderModeStore: (selector: (state: { mode: "web" }) => unknown) => selector({ mode: "web" }),
  useFxChainDialogStore: vi.fn(),
  useFxChainStore: vi.fn(),
  isDesktopHost: () => false,
}));

afterEach(cleanup);

describe("MasterFX", () => {
  it("restores the engine's master bus settings when the panel remounts", () => {
    render(
      <TooltipPrimitives.Provider delayDuration={0}>
        <MasterFX />
      </TooltipPrimitives.Provider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Master FX" }));

    expect(screen.getByText("60")).toBeTruthy();
    expect(screen.queryByRole("slider", { name: "Air EQ gain" })).toBeNull();
    expect(screen.getByText("-10")).toBeTruthy();
    expect(screen.getByText("8:1")).toBeTruthy();
    expect(screen.getByText("130")).toBeTruthy();

    fireEvent.change(screen.getByRole("slider", { name: "Close reflections level" }), {
      target: { value: "1.4" },
    });
    expect(engine.setRoomReflectionLevel).toHaveBeenCalledWith(1.4);
  });
});
