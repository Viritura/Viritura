// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { TooltipPrimitives } from "@viritura/ui";
import { resolvePartDisplayNames, type Score } from "@viritura/core";
import { MixerPanel } from "../components/MixerPanel";
import { updatePartSoundSource, revertVstAssignmentsToNotationDefault } from "../components/mixerSoundPicker";
import { dbToGain } from "../store/mixerGain";
import { useMixer, useMixerActions, useMixerPartSync } from "../store/mixerStore";

const score: Score = {
  mnx: { version: 1 },
  global: { measures: [] },
  parts: [
    {
      id: "clarinet-1",
      name: "Clarinet",
      measures: [],
      transposition: { interval: { halfSteps: 2, staffDistance: 1 } },
      _x: { viritura: { instrumentId: "wind.reed.clarinet.bflat" } },
    },
    {
      id: "clarinet-2",
      name: "Clarinet",
      measures: [],
      transposition: { interval: { halfSteps: 2, staffDistance: 1 } },
      _x: { viritura: { instrumentId: "wind.reed.clarinet.bflat" } },
    },
  ],
};

function MixerHarness({
  score: scoreToRender = score,
  onSoundSourceChange = vi.fn(),
}: {
  score?: Score;
  onSoundSourceChange?: Parameters<typeof MixerPanel>[0]["onSoundSourceChange"];
}) {
  useMixerPartSync(scoreToRender.parts.length);
  const displayNames = resolvePartDisplayNames(scoreToRender.parts);
  const parts = scoreToRender.parts.map((part, index) => ({
    index,
    name: displayNames[index]!.displayName,
  }));
  return <MixerPanel parts={parts} score={scoreToRender} onSoundSourceChange={onSoundSourceChange} />;
}

afterEach(cleanup);

describe("MixerPanel metronome volume", () => {
  it("supports keyboard and pointer control and retains its level when the panel reopens", async () => {
    const user = userEvent.setup();
    const state = renderHook(() => ({ mixer: useMixer(), actions: useMixerActions() })).result;
    act(() => state.current.actions.reset());
    const view = render(
      <TooltipPrimitives.Provider delayDuration={0}>
        <MixerHarness />
      </TooltipPrimitives.Provider>,
    );
    const fader = screen.getByRole("slider", { name: "Volume Metronome" });
    expect(fader.getAttribute("aria-valuemax")).toBe("0");
    expect(fader.getAttribute("aria-valuetext")).toBe("0.0 dB");
    expect(fader.style.getPropertyValue("--fill")).toBe("100%");

    fader.focus();
    await user.keyboard("{Home}");
    expect(state.current.mixer.metronomeVolume).toBe(0);
    expect(fader.getAttribute("aria-valuetext")).toBe("-inf dB");
    await user.keyboard("{End}{ArrowDown}");
    expect(state.current.mixer.metronomeVolume).toBeCloseTo(dbToGain(-0.5));
    await user.keyboard("{End}{ArrowUp}");
    expect(state.current.mixer.metronomeVolume).toBe(1);

    vi.spyOn(fader, "getBoundingClientRect").mockReturnValue(new DOMRect(100, 0, 100, 28));
    Object.defineProperty(fader, "setPointerCapture", { value: vi.fn() });
    Object.defineProperty(fader, "hasPointerCapture", { value: vi.fn(() => false) });
    fireEvent.pointerDown(fader, { button: 0, pointerId: 1, clientX: 150 });
    fireEvent.pointerUp(fader, { button: 0, pointerId: 1, clientX: 150 });
    expect(state.current.mixer.metronomeVolume).toBeCloseTo(dbToGain(-30));
    expect(fader.getAttribute("aria-valuetext")).toBe("-30 dB");

    view.unmount();
    render(
      <TooltipPrimitives.Provider delayDuration={0}>
        <MixerPanel parts={[]} onSoundSourceChange={vi.fn()} />
      </TooltipPrimitives.Provider>,
    );
    expect(screen.getByRole("slider", { name: "Volume Metronome" }).getAttribute("aria-valuetext")).toBe("-30 dB");
    act(() => state.current.actions.reset());
  });
});

describe("MixerPanel sound profiles", () => {
  it("shows a keyboard-operable sound-pack hierarchy and sends the selected stable source ID", async () => {
    const user = userEvent.setup();
    const onSoundSourceChange = vi.fn();
    render(
      <TooltipPrimitives.Provider delayDuration={0}>
        <MixerHarness onSoundSourceChange={onSoundSourceChange} />
      </TooltipPrimitives.Provider>,
    );

    for (const name of ["Clarinet in B♭ 1", "Clarinet in B♭ 2"]) {
      const picker = (await screen.findByRole("button", {
        name: new RegExp(`^Sound for ${name}:`),
      })) as HTMLButtonElement;
      expect(picker.disabled).toBe(false);
      expect(picker.textContent).toBe("VirituraSounds — Notation default: Clarinet in B♭");
    }

    const picker = screen.getByRole("button", { name: /^Sound for Clarinet in B♭ 1:/ });
    picker.focus();
    await user.keyboard("{Enter}");
    expect(picker.getAttribute("aria-expanded")).toBe("true");

    const pack = await screen.findByRole("menuitem", { name: "VirituraSounds" });
    expect(pack.getAttribute("aria-haspopup")).toBe("menu");
    await user.keyboard("{ArrowRight}");

    const brass = await screen.findByRole("menuitem", { name: "Brass" });
    expect(brass.getAttribute("aria-haspopup")).toBe("menu");
    brass.focus();
    await user.keyboard("{ArrowRight}");

    await user.click(await screen.findByRole("menuitem", { name: "Tuba" }));
    expect(onSoundSourceChange).toHaveBeenCalledWith({
      partId: "clarinet-1",
      sourceId: "brass.tuba-primary",
      profileId: "viritura-sounds",
      profileVersion: 1,
    });
  });

  it("resets the source assignment from the notation-default menu item and restores trigger focus on Escape", async () => {
    const user = userEvent.setup();
    const onSoundSourceChange = vi.fn();
    const scoreWithTuba = updatePartSoundSource(score, {
      partId: "clarinet-1",
      sourceId: "brass.tuba-primary",
      profileId: "viritura-sounds",
      profileVersion: 1,
    });
    render(
      <TooltipPrimitives.Provider delayDuration={0}>
        <MixerHarness onSoundSourceChange={onSoundSourceChange} />
      </TooltipPrimitives.Provider>,
    );

    const picker = await screen.findByRole("button", { name: /^Sound for Clarinet in B♭ 1:/ });
    expect(picker.getAttribute("aria-label")).toContain("VirituraSounds — Notation default: Clarinet in B♭");
    picker.focus();
    await user.keyboard("{Space}");
    await user.keyboard("{Escape}");
    expect(document.activeElement).toBe(picker);

    cleanup();
    render(
      <TooltipPrimitives.Provider delayDuration={0}>
        <MixerHarness score={scoreWithTuba} onSoundSourceChange={onSoundSourceChange} />
      </TooltipPrimitives.Provider>,
    );

    const selectedPicker = await screen.findByRole("button", { name: /^Sound for Clarinet in B♭ 1:/ });
    expect(selectedPicker.getAttribute("aria-label")).toContain("VirituraSounds — Tuba");
    selectedPicker.focus();
    await user.keyboard("{Enter}");
    await user.keyboard("{ArrowRight}");
    await user.click(await screen.findByRole("menuitem", { name: "Notation default: Clarinet in B♭" }));
    expect(onSoundSourceChange).toHaveBeenLastCalledWith({
      partId: "clarinet-1",
      sourceId: undefined,
      profileId: "viritura-sounds",
      profileVersion: 1,
    });
  });

  it("shows dB faders, profile names, and compact Mute, Solo, and spatial-mode controls", async () => {
    const user = userEvent.setup();
    render(
      <TooltipPrimitives.Provider delayDuration={0}>
        <MixerHarness />
      </TooltipPrimitives.Provider>,
    );

    const channel = await screen.findByTestId("mixer-channel-0");
    const fader = screen.getByRole("slider", { name: "Volume Clarinet in B♭ 1" });
    expect(fader.getAttribute("aria-valuetext")).toBe("-6.0 dB");
    fader.focus();
    await user.keyboard("{ArrowDown}");
    expect(fader.getAttribute("aria-valuetext")).toBe("-6.5 dB");
    expect(channel.textContent).toContain("VirituraSounds");
    expect(screen.getByRole("button", { name: "Mute Clarinet in B♭ 1" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Solo Clarinet in B♭ 1" })).toBeTruthy();

    const mode = screen.getByRole("button", { name: "Clarinet in B♭ 1 spatial mode: Stage" });
    expect(mode.textContent).toBe("3D");
    await user.click(mode);
    expect(screen.getByRole("button", { name: "Clarinet in B♭ 1 spatial mode: Stereo" }).textContent).toBe("2D");
  });

  it("writes and resets only the stable part-ID-keyed source assignment", () => {
    const withTuba = updatePartSoundSource(score, {
      partId: "clarinet-1",
      sourceId: "brass.tuba-primary",
      profileId: "viritura-sounds",
      profileVersion: 1,
    });
    expect(withTuba.parts[0]!._x?.viritura?.instrumentId).toBe("wind.reed.clarinet.bflat");
    expect(withTuba.soundProfile).toEqual({
      profileId: "viritura-sounds",
      profileVersion: 1,
      parts: { "clarinet-1": { sourceId: "brass.tuba-primary" } },
    });

    const reset = updatePartSoundSource(withTuba, {
      partId: "clarinet-1",
      profileId: "viritura-sounds",
      profileVersion: 1,
    });
    expect(reset.soundProfile).toBeUndefined();
  });

  it("preserves full long instrument names in the fader tooltip and accessible controls", async () => {
    const name = "Contrabass Clarinet in B♭ — very long orchestral instrument name";
    render(
      <TooltipPrimitives.Provider delayDuration={0}>
        <MixerHarness score={{ ...score, parts: [{ id: "long-name", name, measures: [] }] }} />
      </TooltipPrimitives.Provider>,
    );
    const fader = screen.getByRole("slider", { name: `Volume ${name}` });
    expect(fader.textContent).toContain(name);
    await userEvent.setup().hover(fader);
    expect((await screen.findByRole("tooltip")).textContent).toContain(`Volume ${name}:`);
    expect(screen.getByRole("button", { name: `Mute ${name}` })).toBeTruthy();
    expect(screen.getByRole("button", { name: `Solo ${name}` })).toBeTruthy();
    expect(screen.getByRole("button", { name: new RegExp(`^Sound for ${name}:`) }).textContent).toBe(
      "VirituraSounds — Notation default: Double Bass",
    );
  });
});

describe("revertVstAssignmentsToNotationDefault", () => {
  it("drops VST-profile parts but keeps VirituraSounds selections", () => {
    const assigned: Score = {
      ...score,
      soundProfile: {
        profileId: "my-vst",
        profileVersion: 3,
        parts: {
          "clarinet-1": { sourceId: "slot-a" },
          "clarinet-2": { sourceId: "wind.flutes.flute-primary", profileId: "viritura-sounds", profileVersion: 1 },
        },
      },
    };
    const reverted = revertVstAssignmentsToNotationDefault(assigned, "viritura-sounds", 1);
    expect(reverted.soundProfile).toEqual({
      profileId: "viritura-sounds",
      profileVersion: 1,
      parts: { "clarinet-2": { sourceId: "wind.flutes.flute-primary" } },
    });
  });

  it("drops the assignment entirely when no VirituraSounds parts remain", () => {
    const assigned: Score = {
      ...score,
      soundProfile: {
        profileId: "my-vst",
        profileVersion: 3,
        parts: { "clarinet-1": { sourceId: "slot-a" } },
      },
    };
    const reverted = revertVstAssignmentsToNotationDefault(assigned, "viritura-sounds", 1);
    expect(reverted.soundProfile).toBeUndefined();
  });

  it("returns the same score reference when nothing targets a VST profile", () => {
    const onlyVs: Score = {
      ...score,
      soundProfile: {
        profileId: "viritura-sounds",
        profileVersion: 1,
        parts: { "clarinet-1": { sourceId: "brass.tuba-primary" } },
      },
    };
    expect(revertVstAssignmentsToNotationDefault(onlyVs, "viritura-sounds", 1)).toBe(onlyVs);
    expect(revertVstAssignmentsToNotationDefault(score, "viritura-sounds", 1)).toBe(score);
  });
});
