import { act, cleanup, fireEvent, render, renderHook, screen, waitFor, within } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import userEvent from "@testing-library/user-event";
import type { ClickEngineEvent, ClickSound } from "@viritura/audio/click";
import { Button, WorkspaceShell } from "@viritura/ui";
import score from "../../../../mnx/fixtures/notation/c-major-scale.mnx?raw";
import rehearsals from "../../../../mnx/fixtures/notation/rehearsal-marks.mnx?raw";
import multipleLayouts from "../../../../mnx/fixtures/notation/multiple-layouts.mnx?raw";
import { ClickView } from "./index";
import { useClickPlayer } from "./useClickPlayer";
import { percentToZoom } from "../zoomScale";
import { keyboardRegistry } from "../keyboard/KeyboardRegistry";
import { AppShell } from "../components/AppShell";
import { useClickSettingsStore } from "../store/clickSettingsStore";
import { useReaderViewStore } from "../readerView";
import { DocumentProvider, useDocumentStoreApi } from "../store/DocumentContext";
import {
  publishClickCanvasConfig,
  publishClickCanvasPlayback,
  useClickCanvasConfig,
  useClickCanvasPlayback,
} from "../store/clickCanvasStore";

const audio = vi.hoisted(() => ({
  create: vi.fn(),
  load: vi.fn(async () => 0),
  setSound: vi.fn(async (_sound: ClickSound) => {}),
  start: vi.fn(async () => ({ contextTime: 1 })),
  stop: vi.fn(async () => 0.75),
  dispose: vi.fn(async () => {}),
  context: { currentTime: 0, state: "running", resume: vi.fn(async () => {}), onstatechange: null },
  listener: undefined as ((event: ClickEngineEvent) => void) | undefined,
}));

vi.mock("@viritura/audio/click", () => ({
  ClickEngine: { create: audio.create },
}));

const playback = vi.hoisted(() => ({
  releaseAudio: vi.fn(async () => {}),
  statusListener: undefined as ((status: string) => void) | undefined,
  sound: "tick" as ClickSound,
  soundListener: undefined as ((sound: ClickSound) => void) | undefined,
}));

const loadMusicFont = vi.hoisted(() => vi.fn(async () => ({ failed: [] })));

vi.mock("@viritura/renderer", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@viritura/renderer")>()),
  loadMusicFont,
}));

vi.mock("@viritura/playback", () => ({
  getMetronomeSound: () => playback.sound,
  subscribeMetronomeSound: (listener: (sound: ClickSound) => void) => {
    playback.soundListener = listener;
    return () => {
      playback.soundListener = undefined;
    };
  },
  usePlaybackActions: () => ({ releaseAudio: playback.releaseAudio }),
  subscribePlaybackStatus: (listener: (status: string) => void) => {
    playback.statusListener = listener;
    return () => {
      playback.statusListener = undefined;
    };
  },
}));

function SharedCanvasProbe() {
  const config = useClickCanvasConfig();
  const playback = useClickCanvasPlayback();
  return (
    <div
      data-testid="shared-click-canvas"
      data-score-index={config.selectedScoreIndex}
      data-part-ids={JSON.stringify(config.selectedPartIds ?? [])}
      data-mode={config.viewMode}
      data-fit-to-view={config.fitToView}
      data-fit-request={config.fitRequest}
      data-written={config.useWritten}
      data-active={playback.active}
      data-measure={playback.position?.measureIndex ?? ""}
      data-beat={playback.position?.beat ?? ""}
    />
  );
}

function ClickTestShell({ children }: PropsWithChildren) {
  return (
    <DocumentProvider>
      <AppShell>
        {children}
        <SharedCanvasProbe />
      </AppShell>
    </DocumentProvider>
  );
}

function DocumentGenerationControl() {
  const store = useDocumentStoreApi();
  return (
    <Button onClick={() => store.setState((state) => ({ documentGeneration: state.documentGeneration + 1 }))}>
      Open identical document
    </Button>
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  useClickSettingsStore.setState({ flashMode: "beat" });
  audio.listener = undefined;
  audio.setSound.mockReset().mockResolvedValue(undefined);
  audio.context.currentTime = 0;
  playback.sound = "tick";
  playback.soundListener = undefined;
  audio.create.mockResolvedValue({
    ...audio,
    onEvent: (listener: (event: ClickEngineEvent) => void) => {
      audio.listener = listener;
      return () => {
        audio.listener = undefined;
      };
    },
  });
});

afterEach(() => {
  cleanup();
  publishClickCanvasConfig({ selectedScoreIndex: 0, viewMode: "horizon" });
  publishClickCanvasPlayback({ active: false, position: null });
  useReaderViewStore.setState({ settings: { responsive: false } });
});

async function renderClick(text = score) {
  const view = render(<ClickView mnx={text} />, { wrapper: ClickTestShell });
  fireEvent.click(await screen.findByRole("button", { name: "Click controls" }));
  await waitFor(() =>
    expect(screen.getByRole("region", { name: "Click player" }).getAttribute("aria-busy")).toBe("false"),
  );
  return view;
}

function settings() {
  return screen.getByRole("group", { name: "Click settings" });
}

function scoreControls() {
  return within(screen.getByRole("status", { name: "Click score view" }));
}

/** Pausing before release prevents a dial drag from flinging past its target. */
async function holdStill(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 120));
}

describe("click activity", () => {
  it("keeps the transport outside the reveal zone and fullscreen available during playback", async () => {
    render(<WorkspaceShell statusVisible={false} statusBar={<ClickView mnx={score} />} />, { wrapper: ClickTestShell });
    fireEvent.click(await screen.findByRole("button", { name: "Click controls" }));
    const transport = await screen.findByRole("region", { name: "Click player" });
    await waitFor(() => expect(transport.getAttribute("aria-busy")).toBe("false"));
    expect(transport.closest("[data-workspace-status-zone]")).toBeNull();
    expect(within(settings()).getByRole("button", { name: "Enter fullscreen" })).toBeTruthy();
    expect(scoreControls().queryByRole("button", { name: "Enter fullscreen" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Start", exact: true }));
    await screen.findByRole("button", { name: "Stop", exact: true });
    expect(scoreControls().getByRole("button", { name: "Enter fullscreen" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Stop", exact: true }));
    await waitFor(() => expect(within(settings()).getByRole("button", { name: "Enter fullscreen" })).toBeTruthy());
  });

  it("starts with the floating controls hidden and toggles them from the toolbar without losing the selection", async () => {
    const user = userEvent.setup();
    render(<ClickView mnx={rehearsals} />, { wrapper: ClickTestShell });
    const toggle = await screen.findByRole("button", { name: "Click controls" });
    expect(toggle.closest(".app-chrome--top")).not.toBeNull();
    expect(toggle.getAttribute("aria-pressed")).toBe("false");
    expect(screen.queryByRole("region", { name: "Click player" })).toBeNull();
    await user.click(toggle);
    expect(toggle.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(screen.getByRole("option", { name: "Bar 3, rehearsal B" }));
    await user.click(toggle);
    expect(screen.queryByRole("region", { name: "Click player" })).toBeNull();
    expect(audio.create).not.toHaveBeenCalled();
    await user.click(toggle);
    expect(screen.getByRole("option", { name: "Bar 3, rehearsal B" }).getAttribute("aria-selected")).toBe("true");
  });

  it("shows Stop when Space starts playback with the controls hidden", async () => {
    const uninstall = keyboardRegistry.install();
    try {
      render(<ClickView mnx={score} />, { wrapper: ClickTestShell });
      await screen.findByRole("button", { name: "Click controls" });
      fireEvent.keyDown(document.body, { key: " ", code: "Space" });
      await waitFor(() => expect(screen.getByRole("button", { name: "Stop", exact: true })).toBeTruthy());
      fireEvent.click(screen.getByRole("button", { name: "Stop", exact: true }));
      await waitFor(() => expect(screen.queryByRole("region", { name: "Click player" })).toBeNull());
    } finally {
      uninstall();
    }
  });

  it("reports score errors even while the floating controls are hidden", async () => {
    const { rerender } = render(<ClickView mnx={score} />, { wrapper: ClickTestShell });
    await screen.findByRole("button", { name: "Click controls" });
    rerender(<ClickView mnx="{}" />);
    expect(screen.getByRole("alert").textContent).toBeTruthy();
  });

  it("uses the saved sound and updates future clicks without restarting playback", async () => {
    playback.sound = "woodblock";
    const { result } = renderHook(() => useClickPlayer(score));
    await act(async () => result.current.play());
    expect(audio.setSound).toHaveBeenCalledWith("woodblock");
    expect(audio.setSound.mock.invocationCallOrder[0]).toBeLessThan(audio.start.mock.invocationCallOrder[0]!);

    act(() => {
      playback.sound = "oscillator";
      playback.soundListener?.("oscillator");
    });
    await waitFor(() => expect(audio.setSound).toHaveBeenLastCalledWith("oscillator"));
    expect(audio.start).toHaveBeenCalledOnce();
    expect(audio.stop).not.toHaveBeenCalled();
  });

  it("stops and reports a sound change that the audio thread cannot apply", async () => {
    const { result } = renderHook(() => useClickPlayer(score));
    await act(async () => result.current.play());
    audio.setSound.mockRejectedValueOnce(new Error("no acknowledgement"));
    act(() => playback.soundListener?.("woodblock"));
    await waitFor(() => expect(result.current.error).toContain("no acknowledgement"));
    expect(result.current.phase).toBe("ready");
    expect(audio.dispose).toHaveBeenCalledOnce();
  });

  it("reports a score bar without a full playback visit and clears the error after a valid selection", async () => {
    const { result } = renderHook(() => useClickPlayer(rehearsals));
    act(() => result.current.selectScoreMeasure(99));
    expect(result.current.error).toContain("no full-bar visit");
    expect(result.current.startBar).toBe(0);
    act(() => result.current.selectScoreMeasure(2));
    expect(result.current.startBar).toBe(2);
    expect(result.current.error).toBe("");
    expect(audio.create).not.toHaveBeenCalled();
  });

  it("keeps the start bar through edits but starts another project score from its beginning", () => {
    const { result, rerender } = renderHook(
      ({ mnx, documentGeneration }) => useClickPlayer(mnx, { documentGeneration }),
      { initialProps: { mnx: rehearsals, documentGeneration: 1 } },
    );
    act(() => result.current.setStartBar(2));
    rerender({ mnx: `${rehearsals} `, documentGeneration: 1 });
    expect(result.current.startBar).toBe(2);
    rerender({ mnx: `${rehearsals} `, documentGeneration: 2 });
    expect(result.current.startBar).toBe(0);
    act(() => result.current.setStartBar(2));
    rerender({ mnx: rehearsals, documentGeneration: 2 });
    expect(result.current.startBar).toBe(2);
  });

  it.each([
    { base: "quarter", dots: 1, label: "Dotted quarter", glyph: "\uECA5" },
    { base: "half", dots: 2, label: "Double-dotted half", glyph: "\uECA3" },
    { base: "eighth", dots: 0, label: "Eighth", glyph: "\uECA7" },
    { base: "whole", dots: 0, label: "Whole", glyph: "\uECA2" },
    { base: "16th", dots: 1, label: "Dotted 16th", glyph: "\uECA9" },
    { base: "32nd", dots: 0, label: "32nd", glyph: "\uECAB" },
    { base: "64th", dots: 0, label: "64th", glyph: "\uECAD" },
    { base: "breve", dots: 0, label: "Breve", glyph: "\uECA0" },
  ])(
    "shows the written $label tempo unit and scales its BPM without starting audio",
    async ({ base, dots, label, glyph }) => {
      await renderClick(
        JSON.stringify({
          mnx: { version: 1 },
          global: {
            measures: [{ time: { count: 4, unit: 4 }, tempos: [{ bpm: 80, value: { base, dots } }] }],
          },
          parts: [{ measures: [{ sequences: [{ content: [] }] }] }],
        }),
      );
      const readout = screen.getByRole("status", { name: `${label} note equals 80 beats per minute` });
      expect(readout.querySelector("svg text")?.textContent).toBe(glyph);
      expect(readout.querySelectorAll("svg text")[1]?.textContent ?? "").toBe("\uECB7".repeat(dots));
      expect(readout.textContent).toContain("= 80");
      fireEvent.change(screen.getByRole("slider", { name: "Session tempo %" }), { target: { value: "50" } });
      expect(screen.getByRole("status", { name: `${label} note equals 40 beats per minute` }).textContent).toContain(
        "= 40",
      );
      expect(audio.create).not.toHaveBeenCalled();
    },
  );

  it("returns to the last take's start without playing after stopping and navigating", async () => {
    const { rerender } = await renderClick(rehearsals);
    expect(screen.getByRole("button", { name: "Previous", exact: true }).hasAttribute("disabled")).toBe(true);
    fireEvent.click(screen.getByRole("option", { name: "Bar 3, rehearsal B" }));
    fireEvent.click(screen.getByRole("button", { name: "Start", exact: true }));
    await screen.findByRole("button", { name: "Stop", exact: true });
    expect(screen.queryByRole("button", { name: "Previous", exact: true })).toBeNull();
    audio.stop.mockResolvedValueOnce(4.25);
    fireEvent.click(screen.getByRole("button", { name: "Stop", exact: true }));
    await screen.findByRole("button", { name: "Start", exact: true });
    expect(screen.getByRole("option", { name: "Bar 4, rehearsal C" }).getAttribute("aria-selected")).toBe("true");
    fireEvent.click(screen.getByRole("option", { name: "Bar 1, rehearsal A" }));
    fireEvent.click(screen.getByRole("button", { name: "Click controls" }));
    fireEvent.click(screen.getByRole("button", { name: "Click controls" }));
    fireEvent.click(screen.getByRole("button", { name: "Previous", exact: true }));
    expect(screen.getByRole("option", { name: "Bar 3, rehearsal B" }).getAttribute("aria-selected")).toBe("true");
    expect(screen.getByTestId("shared-click-canvas").dataset.measure).toBe("2");
    expect(audio.start).toHaveBeenCalledOnce();
    expect(audio.load).toHaveBeenCalledOnce();
    expect(screen.getByRole("button", { name: "Previous", exact: true }).hasAttribute("disabled")).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Start", exact: true }));
    await waitFor(() => expect(audio.start).toHaveBeenCalledTimes(2));
    expect(audio.load.mock.calls[1]).toEqual(audio.load.mock.calls[0]);
    act(() => audio.listener?.({ type: "ended" }));
    fireEvent.click(screen.getByRole("option", { name: "Bar 1, rehearsal A" }));
    fireEvent.click(screen.getByRole("button", { name: "Previous", exact: true }));
    expect(screen.getByRole("option", { name: "Bar 3, rehearsal B" }).getAttribute("aria-selected")).toBe("true");
    rerender(<ClickView mnx={score} />);
    expect(screen.getByRole("button", { name: "Previous", exact: true }).hasAttribute("disabled")).toBe(true);
  });

  it("remembers only successful starts and ignores Previous during preparation or playback", async () => {
    const { result } = renderHook(() => useClickPlayer(rehearsals));
    act(() => result.current.setStartBar(2));
    await act(async () => result.current.play());
    await act(async () => result.current.stop());
    act(() => result.current.setStartBar(0));
    let finishLoad!: (count: number) => void;
    audio.load.mockReturnValueOnce(new Promise<number>((resolve) => (finishLoad = resolve)));
    let playing!: Promise<void>;
    act(() => {
      playing = result.current.play();
    });
    await waitFor(() => expect(audio.load).toHaveBeenCalledTimes(2));
    act(() => result.current.returnToPreviousStart());
    expect(result.current.startBar).toBe(0);
    expect(result.current.previousStartBar).toBe(2);
    audio.start.mockRejectedValueOnce(new Error("Start failed"));
    await act(async () => {
      finishLoad(0);
      await playing;
    });
    expect(result.current.error).toContain("Start failed");
    expect(result.current.previousStartBar).toBe(2);
    act(() => result.current.returnToPreviousStart());
    expect(result.current.startBar).toBe(2);
    expect(result.current.error).toBe("");
    act(() => result.current.setStartBar(1));
    await act(async () => result.current.play());
    expect(result.current.previousStartBar).toBe(1);
    act(() => result.current.returnToPreviousStart());
    expect(result.current.phase).toBe("playing");
    expect(audio.start).toHaveBeenCalledTimes(3);
  });

  it("keeps a valid remembered start through edits but clears it on a new document or removed bar", async () => {
    const { result, rerender } = renderHook(
      ({ mnx, documentGeneration }) => useClickPlayer(mnx, { documentGeneration }),
      { initialProps: { mnx: rehearsals, documentGeneration: 1 } },
    );
    act(() => result.current.setStartBar(2));
    await act(async () => result.current.play());
    await act(async () => result.current.stop());
    rerender({ mnx: `${rehearsals} `, documentGeneration: 1 });
    expect(result.current.previousStartBar).toBe(2);
    rerender({ mnx: score, documentGeneration: 1 });
    expect(result.current.previousStartBar).toBeUndefined();
    await act(async () => result.current.play());
    await act(async () => result.current.stop());
    expect(result.current.previousStartBar).toBe(0);
    rerender({ mnx: score, documentGeneration: 2 });
    expect(result.current.previousStartBar).toBeUndefined();
    rerender({ mnx: rehearsals, documentGeneration: 2 });
    expect(result.current.previousStartBar).toBeUndefined();
  });

  it("stops and resets when an identical document opens during a take", async () => {
    const { result, rerender } = renderHook(
      ({ documentGeneration }) => useClickPlayer(rehearsals, { documentGeneration }),
      { initialProps: { documentGeneration: 1 } },
    );
    act(() => result.current.setStartBar(2));
    await act(async () => result.current.play());
    rerender({ documentGeneration: 2 });
    await waitFor(() => expect(audio.stop).toHaveBeenCalledOnce());
    await waitFor(() => expect(result.current.phase).toBe("ready"));
    expect(result.current.startBar).toBe(0);
    expect(result.current.previousStartBar).toBeUndefined();
    expect(result.current.error).toContain("score changed");
  });

  it("observes identical-document changes from the editor store", async () => {
    render(
      <ClickTestShell>
        <ClickView mnx={rehearsals} />
        <DocumentGenerationControl />
      </ClickTestShell>,
    );
    fireEvent.click(await screen.findByRole("button", { name: "Click controls" }));
    await waitFor(() =>
      expect(screen.getByRole("region", { name: "Click player" }).getAttribute("aria-busy")).toBe("false"),
    );
    fireEvent.click(screen.getByRole("option", { name: "Bar 3, rehearsal B" }));
    fireEvent.click(screen.getByRole("button", { name: "Start", exact: true }));
    await waitFor(() => expect(audio.start).toHaveBeenCalledOnce());

    fireEvent.click(screen.getByRole("button", { name: "Open identical document" }));
    await waitFor(() => expect(audio.stop).toHaveBeenCalledOnce());
    await waitFor(() =>
      expect(screen.getByRole("option", { name: "Bar 1, rehearsal A" }).getAttribute("aria-selected")).toBe("true"),
    );
  });

  it("does not start when an identical document opens during preparation", async () => {
    let finishLoad!: (count: number) => void;
    audio.load.mockReturnValueOnce(new Promise<number>((resolve) => (finishLoad = resolve)));
    const { result, rerender } = renderHook(
      ({ documentGeneration }) => useClickPlayer(rehearsals, { documentGeneration }),
      { initialProps: { documentGeneration: 1 } },
    );
    let playing!: Promise<void>;
    act(() => {
      playing = result.current.play();
    });
    await waitFor(() => expect(audio.load).toHaveBeenCalledOnce());
    rerender({ documentGeneration: 2 });
    await act(async () => {
      finishLoad(0);
      await playing;
    });
    expect(audio.start).not.toHaveBeenCalled();
    expect(result.current.error).toContain("score changed");
  });

  it("uses the app toolbar's shared score picker and preserves the selected view during playback", async () => {
    const user = userEvent.setup();
    await renderClick(multipleLayouts);
    const nav = within(settings());
    expect(settings().closest(".app-chrome--top")).not.toBeNull();
    const selector = () => nav.getByRole("button", { name: /^Select score or part:/ });
    const canvas = screen.getByTestId("shared-click-canvas");
    await user.click(selector());
    await user.click(screen.getByRole("option", { name: "TwoStaffSplit", exact: true }));
    expect(canvas.dataset.scoreIndex).toBe("1");
    await user.click(selector());
    await user.click(screen.getByRole("option", { name: "Alto", exact: true }));
    const selectedPartIds = canvas.dataset.partIds;
    expect(JSON.parse(selectedPartIds!)).toHaveLength(1);
    expect(audio.create).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Start", exact: true }));
    await waitFor(() => expect(audio.start).toHaveBeenCalledOnce());
    expect(screen.queryByRole("group", { name: "Click settings" })).toBeNull();
    expect(screen.getByTestId("shared-click-canvas")).toBe(canvas);
    expect(canvas.dataset.partIds).toBe(selectedPartIds);
    expect(audio.start).toHaveBeenCalledOnce();
    expect(audio.load).toHaveBeenCalledOnce();
  });

  it("switches page, spread, horizontal spread, and horizon without restarting audio", async () => {
    const user = userEvent.setup();
    await renderClick();
    const canvas = screen.getByTestId("shared-click-canvas");
    const selector = screen.getByRole("button", { name: "View mode" });
    for (const [label, mode, fit] of [
      ["Page", "page", "true"],
      ["Spread", "spread", "true"],
      ["Horizon", "horizon", "true"],
      ["Spread (H)", "spread-h", "true"],
    ]) {
      await user.click(selector);
      await user.click(screen.getByRole("option", { name: label, exact: true }));
      expect(canvas.dataset.mode).toBe(mode);
      expect(selector.getAttribute("aria-label")).toBe("View mode");
      await user.click(screen.getByRole("button", { name: "Zoom options" }));
      expect(Boolean(screen.getByRole("menuitem", { name: "Fit view" }).querySelector("svg.lucide-check"))).toBe(
        fit === "true",
      );
      await user.keyboard("{Escape}");
    }
    expect(audio.create).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Start", exact: true }));
    await waitFor(() => expect(audio.start).toHaveBeenCalledOnce());
    expect(screen.queryByRole("button", { name: "View mode" })).toBeNull();
    expect(screen.getByTestId("shared-click-canvas")).toBe(canvas);
    expect(canvas.dataset.mode).toBe("spread-h");
    fireEvent.click(screen.getByRole("button", { name: "Stop", exact: true }));
    await waitFor(() => expect(screen.getByRole("button", { name: "View mode" })).toBeTruthy());
    expect(canvas.dataset.mode).toBe("spread-h");
    expect(audio.start).toHaveBeenCalledOnce();
  });

  it("switches between Responsive and paper modes without losing reader preferences", async () => {
    const user = userEvent.setup();
    await renderClick();
    const selector = screen.getByRole("button", { name: "View mode" });
    const canvas = screen.getByTestId("shared-click-canvas");
    expect(selector.textContent).toContain("Horizon");
    expect(screen.queryByRole("button", { name: "Responsive mode" })).toBeNull();

    await user.click(selector);
    const options = within(screen.getByRole("listbox", { name: "View mode" }));
    expect(options.getAllByRole("option").map((option) => option.textContent)).toEqual([
      "Page",
      "Spread",
      "Spread (H)",
      "Horizon",
      "Responsive",
    ]);
    await user.click(options.getByRole("option", { name: "Responsive", exact: true }));
    act(() => useReaderViewStore.getState().updateSettings({ columns: 2, staffSizeMm: 6, noteSpacing: 4 }));
    expect(selector.textContent).toContain("Responsive");
    expect(canvas.dataset.mode).toBe("reader-spread");
    expect(screen.getByRole("button", { name: "Reader view settings" })).toBeTruthy();
    expect(screen.queryByRole("slider", { name: "Zoom slider" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Zoom options" })).toBeNull();

    await user.click(selector);
    expect(screen.getByRole("option", { name: "Responsive", exact: true }).getAttribute("aria-selected")).toBe("true");
    await user.click(screen.getByRole("option", { name: "Horizon", exact: true }));
    expect(selector.textContent).toContain("Horizon");
    expect(canvas.dataset.mode).toBe("horizon");
    expect(useReaderViewStore.getState().settings).toEqual({
      responsive: false,
      columns: 2,
      staffSizeMm: 6,
      noteSpacing: 4,
    });
    expect(screen.queryByRole("button", { name: "Reader view settings" })).toBeNull();
    expect(screen.getByRole("slider", { name: "Zoom slider" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Zoom options" })).toBeTruthy();

    await user.click(selector);
    await user.click(screen.getByRole("option", { name: "Responsive", exact: true }));
    expect(canvas.dataset.mode).toBe("reader-spread");
    expect(useReaderViewStore.getState().settings).toEqual({
      responsive: true,
      columns: 2,
      staffSizeMm: 6,
      noteSpacing: 4,
    });

    await user.click(selector);
    await user.click(screen.getByRole("option", { name: "Spread (H)", exact: true }));
    expect(selector.textContent).toContain("Spread (H)");
    expect(canvas.dataset.mode).toBe("spread-h");
    expect(useReaderViewStore.getState().settings.responsive).toBe(false);
    expect(audio.create).not.toHaveBeenCalled();
  });

  it("keeps reader settings through chrome-free playback and restores their controls on stop", async () => {
    const user = userEvent.setup();
    await renderClick();
    await user.click(screen.getByRole("button", { name: "View mode" }));
    await user.click(screen.getByRole("option", { name: "Responsive", exact: true }));
    act(() => useReaderViewStore.getState().updateSettings({ staffSizeMm: 6, noteSpacing: 4 }));
    expect(screen.getByRole("button", { name: "Reader view settings" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Start", exact: true }));
    await waitFor(() => expect(audio.start).toHaveBeenCalledOnce());
    expect(screen.queryByRole("button", { name: "Reader view settings" })).toBeNull();
    expect(screen.queryByRole("group", { name: "Click settings" })).toBeNull();
    expect(useReaderViewStore.getState().settings).toEqual({ responsive: true, staffSizeMm: 6, noteSpacing: 4 });
    fireEvent.click(screen.getByRole("button", { name: "Stop", exact: true }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Reader view settings" })).toBeTruthy());
    expect(screen.getByRole("button", { name: "View mode" }).textContent).toContain("Responsive");
  });

  it("uses status-bar zoom and fit controls and keeps the view across document edits", async () => {
    const user = userEvent.setup();
    const { rerender } = await renderClick(score);
    const nav = scoreControls();
    fireEvent.change(nav.getByRole("slider", { name: "Zoom slider" }), { target: { value: percentToZoom(120) } });
    const zoomOptions = () => nav.getByRole("button", { name: "Zoom options" });
    expect(zoomOptions().textContent).toContain("120%");
    await user.click(zoomOptions());
    await user.click(screen.getByRole("menuitem", { name: "Fit view" }));
    await user.click(zoomOptions());
    expect(screen.getByRole("menuitem", { name: "Fit view" }).querySelector("svg.lucide-check")).not.toBeNull();
    await user.click(screen.getByRole("menuitem", { name: "Reset to 100%" }));
    expect(zoomOptions().textContent).toContain("100%");
    await user.click(zoomOptions());
    expect(screen.getByRole("menuitem", { name: "Fit view" }).querySelector("svg.lucide-check")).toBeNull();
    await user.keyboard("{Escape}");
    fireEvent.change(nav.getByRole("slider", { name: "Zoom slider" }), { target: { value: percentToZoom(120) } });
    await user.click(nav.getByRole("button", { name: "View mode" }));
    await user.click(screen.getByRole("option", { name: "Spread", exact: true }));
    rerender(<ClickView mnx={rehearsals} />);
    expect(zoomOptions().textContent).toContain("120%");
    expect(screen.getByTestId("shared-click-canvas").dataset.scoreIndex).toBe("0");
    expect(screen.getByTestId("shared-click-canvas").dataset.mode).toBe("spread");
    expect(audio.create).not.toHaveBeenCalled();
  });

  it("reapplies Fit on every press and displays the actual fitted canvas zoom", async () => {
    const user = userEvent.setup();
    const { rerender } = await renderClick();
    const canvas = screen.getByTestId("shared-click-canvas");
    const openZoomOptions = async () => user.click(screen.getByRole("button", { name: "Zoom options" }));
    await openZoomOptions();
    await user.click(screen.getByRole("menuitem", { name: "Fit view" }));
    expect(canvas.dataset.fitRequest).toBe("1");
    await openZoomOptions();
    await user.click(screen.getByRole("menuitem", { name: "Fit view" }));
    expect(canvas.dataset.fitRequest).toBe("2");
    rerender(<ClickView mnx={score} canvasZoom={percentToZoom(45)} />);
    expect(screen.getByRole("button", { name: "Zoom options" }).textContent).toContain("45%");
    expect(canvas.dataset.fitToView).toBe("true");
    fireEvent.change(screen.getByRole("slider", { name: "Zoom slider" }), { target: { value: percentToZoom(120) } });
    expect(canvas.dataset.fitToView).toBe("false");
    expect(audio.create).not.toHaveBeenCalled();
  });

  it("toggles displayed pitch and restores each selected view's authored default without starting audio", async () => {
    const user = userEvent.setup();
    await renderClick(multipleLayouts);
    const canvas = screen.getByTestId("shared-click-canvas");
    const written = () => scoreControls().getByRole("radio", { name: "Written" });
    const concert = () => scoreControls().getByRole("radio", { name: "Concert" });
    expect(canvas.dataset.written).toBe("false");
    fireEvent.click(written());
    expect(canvas.dataset.written).toBe("true");
    expect(written().getAttribute("aria-checked")).toBe("true");
    const selector = () => within(settings()).getByRole("button", { name: /^Select score or part:/ });
    await user.click(selector());
    await user.click(screen.getByRole("option", { name: "FourStaff", exact: true }));
    expect(canvas.dataset.written).toBe("true");
    fireEvent.click(concert());
    expect(canvas.dataset.written).toBe("false");

    await user.click(selector());
    await user.click(screen.getByRole("option", { name: "Alto", exact: true }));
    expect(canvas.dataset.written).toBe("true");
    fireEvent.click(concert());
    expect(canvas.dataset.written).toBe("false");
    await user.click(selector());
    await user.click(screen.getByRole("option", { name: "FourStaff", exact: true }));
    expect(canvas.dataset.written).toBe("false");
    expect(audio.create).not.toHaveBeenCalled();
  });

  it("shows compact playback controls and restores navigation and countoff on Stop", async () => {
    await renderClick(rehearsals);
    const transport = within(screen.getByRole("region", { name: "Click player" }));
    expect(transport.getByRole("listbox", { name: "Start bar" })).toBeTruthy();
    expect(transport.getByRole("listbox", { name: "Rehearsal" })).toBeTruthy();
    expect(transport.queryByRole("slider", { name: "Session tempo %" })).toBeNull();
    const tempo = within(settings()).getByRole("slider", { name: "Session tempo %" });
    expect(tempo).toBeTruthy();
    fireEvent.click(screen.getByRole("option", { name: "Bar 3, rehearsal B" }));
    expect(transport.getByRole("option", { name: "Bar 3, rehearsal B" }).getAttribute("aria-selected")).toBe("true");
    expect(audio.create).not.toHaveBeenCalled();
    fireEvent.click(transport.getByRole("button", { name: "Start", exact: true }));
    await waitFor(() => expect(audio.start).toHaveBeenCalledOnce());
    expect(tempo.closest("fieldset")?.disabled).toBe(true);
    await waitFor(() => expect(transport.getByRole("status", { name: "Playback position" }).textContent).toBe("-4"));
    expect(screen.queryByRole("group", { name: "Click settings" })).toBeNull();
    expect(transport.queryByRole("listbox", { name: "Start bar" })).toBeNull();
    expect(transport.queryByRole("listbox", { name: "Rehearsal" })).toBeNull();
    expect(transport.queryByRole("radiogroup", { name: "Countoff" })).toBeNull();
    expect(screen.getByRole("region", { name: "Click player" }).dataset.compact).toBe("true");
    fireEvent.click(transport.getByRole("button", { name: "Stop", exact: true }));
    await waitFor(() => expect(transport.getByRole("listbox", { name: "Start bar" })).toBeTruthy());
    expect(settings()).toBeTruthy();
    expect(within(settings()).getByRole("slider", { name: "Session tempo %" })).toBe(tempo);
    expect(transport.getByRole("listbox", { name: "Rehearsal" })).toBeTruthy();
    expect(transport.getByRole("radiogroup", { name: "Countoff" })).toBeTruthy();
    expect(transport.getByRole("option", { name: "Bar 3, rehearsal B" }).getAttribute("aria-selected")).toBe("true");
    expect(transport.queryByRole("status", { name: "Playback position" })).toBeNull();
    expect(screen.getByRole("region", { name: "Click player" }).dataset.compact).toBeUndefined();
  });

  it("publishes the click clock position to the shared canvas without restarting audio", async () => {
    await renderClick();
    const canvas = screen.getByTestId("shared-click-canvas");
    expect(canvas.dataset.mode).toBe("horizon");
    fireEvent.click(screen.getByRole("option", { name: "Bar 2" }));
    expect(canvas.dataset.measure).toBe("1");
    expect(canvas.dataset.beat).toBe("0");
    fireEvent.click(screen.getByRole("option", { name: "Bar 1" }));
    fireEvent.click(screen.getByRole("button", { name: "Start", exact: true }));
    await waitFor(() => expect(audio.start).toHaveBeenCalledOnce());
    act(() => {
      audio.context.currentTime = 2;
    });
    await waitFor(() =>
      expect(screen.getByRole("status", { name: "Playback status" }).textContent).toBe("Counting off"),
    );
    expect(canvas.dataset.beat).toBe("0");
    act(() => {
      audio.context.currentTime = 5.25;
    });
    await waitFor(() => expect(canvas.dataset.measure).toBe("1"));
    expect(Number(canvas.dataset.beat)).toBeCloseTo(0.5);
    expect(audio.start).toHaveBeenCalledOnce();
    expect(audio.load).toHaveBeenCalledOnce();
    audio.stop.mockResolvedValueOnce(4.25);
    fireEvent.click(screen.getByRole("button", { name: "Stop", exact: true }));
    await waitFor(() => expect(screen.getByRole("status", { name: "Playback status" }).textContent).toBe("Ready"));
    expect(canvas.dataset.measure).toBe("1");
    expect(canvas.dataset.beat).toBe("0");
  });

  it("loads the open document without audio and toggles Start and Stop with a fresh countoff", async () => {
    await renderClick();
    const navigation = within(settings());
    expect(navigation.queryByRole("heading", { name: "Click" })).toBeNull();
    expect(navigation.queryByRole("button", { name: "Open MNX" })).toBeNull();
    expect(screen.getByText("4 clicks free")).toBeTruthy();
    expect(screen.queryByText("Next start")).toBeNull();
    expect(screen.queryByRole("button", { name: /Pause|Resume|Stop/ })).toBeNull();
    expect(audio.create).not.toHaveBeenCalled();

    const transport = screen.getByRole("button", { name: "Start", exact: true });
    fireEvent.click(transport);
    await waitFor(() =>
      expect(screen.getByRole("status", { name: "Playback status" }).textContent).toContain("Counting off"),
    );
    expect(audio.load).toHaveBeenCalledWith(
      expect.arrayContaining([
        { time: 0, level: "accent" },
        { time: 2, level: "accent" },
      ]),
      6,
    );
    expect(audio.start).toHaveBeenLastCalledWith();

    expect(screen.queryByRole("button", { name: /Start|Pause|Resume/ })).toBeNull();
    expect(screen.getByRole("button", { name: "Stop" })).toBe(transport);
    fireEvent.click(screen.getByRole("button", { name: "Stop", exact: true }));
    await waitFor(() => expect(screen.getByRole("status", { name: "Playback status" }).textContent).toBe("Ready"));
    expect(audio.stop).toHaveBeenCalledOnce();
    expect(screen.queryByRole("button", { name: "Stop" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Start", exact: true }));
    await waitFor(() => expect(audio.load).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.getByRole("button", { name: "Stop" })).toBe(transport));
    expect(audio.start).toHaveBeenLastCalledWith();
    act(() => audio.listener?.({ type: "ended" }));
    expect(screen.getByRole("button", { name: "Start" })).toBe(transport);
    expect(settings()).toBeTruthy();
    expect(screen.getByRole("listbox", { name: "Start bar" })).toBeTruthy();
    expect(screen.queryByRole("status", { name: "Playback position" })).toBeNull();
  });

  it("reports an invalid document instead of playing stale data", async () => {
    const { rerender } = await renderClick();
    rerender(<ClickView mnx="{}" />);
    expect(screen.getByRole("alert").textContent).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Start", exact: true })).toBeNull();
    expect(audio.create).not.toHaveBeenCalled();
  });

  it("shows an empty state when no document is open", () => {
    render(
      <DocumentProvider>
        <ClickView mnx="" />
      </DocumentProvider>,
    );
    expect(screen.getByText("Open or create a score to set up a click track.")).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Click player" })).toBeNull();
    expect(screen.queryByRole("group", { name: "Click settings" })).toBeNull();
  });

  it("stops and reports a document edit during playback before adopting it", async () => {
    const { rerender } = await renderClick(rehearsals);
    fireEvent.click(screen.getByRole("option", { name: "Bar 3, rehearsal B" }));
    fireEvent.click(screen.getByRole("button", { name: "Start", exact: true }));
    await waitFor(() => expect(audio.start).toHaveBeenCalledOnce());
    const edited = JSON.stringify(JSON.parse(rehearsals));
    rerender(<ClickView mnx={edited} />);
    await waitFor(() => expect(audio.stop).toHaveBeenCalledOnce());
    await waitFor(() => expect(screen.getByRole("status", { name: "Playback status" }).textContent).toBe("Ready"));
    expect(screen.getByRole("alert").textContent).toContain("score changed");
    expect(screen.getByRole("option", { name: "Bar 3, rehearsal B" }).getAttribute("aria-selected")).toBe("true");
    rerender(<ClickView mnx={score} />);
    expect(screen.getByRole("option", { name: "Bar 1" }).getAttribute("aria-selected")).toBe("true");
  });

  it("does not start a program if the document changes during preparation", async () => {
    let finishLoad!: (count: number) => void;
    audio.load.mockReturnValueOnce(new Promise<number>((resolve) => (finishLoad = resolve)));
    const { rerender } = await renderClick(rehearsals);
    fireEvent.click(screen.getByRole("button", { name: "Start", exact: true }));
    await waitFor(() => expect(audio.load).toHaveBeenCalledOnce());
    rerender(<ClickView mnx={score} />);
    await act(async () => finishLoad(0));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("score changed"));
    expect(audio.start).not.toHaveBeenCalled();
    expect(audio.dispose).toHaveBeenCalledOnce();
  });

  it("stops an acknowledged start when the document changes while start is pending", async () => {
    let finishStart!: (receipt: { contextTime: number }) => void;
    audio.start.mockReturnValueOnce(new Promise((resolve) => (finishStart = resolve)));
    const { rerender } = await renderClick(rehearsals);
    fireEvent.click(screen.getByRole("button", { name: "Start", exact: true }));
    await waitFor(() => expect(audio.start).toHaveBeenCalledOnce());
    rerender(<ClickView mnx={score} />);
    await act(async () => finishStart({ contextTime: 1 }));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("score changed"));
    expect(audio.stop).toHaveBeenCalledOnce();
    expect(audio.dispose).toHaveBeenCalledOnce();
  });

  it("reports a document change while a user-requested stop is pending", async () => {
    let finishStop!: (elapsed: number) => void;
    audio.stop.mockReturnValueOnce(new Promise((resolve) => (finishStop = resolve)));
    const { rerender } = await renderClick(rehearsals);
    fireEvent.click(screen.getByRole("button", { name: "Start", exact: true }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Stop", exact: true })).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: "Stop", exact: true }));
    await waitFor(() => expect(audio.stop).toHaveBeenCalledOnce());
    rerender(<ClickView mnx={score} />);
    await act(async () => finishStop(0.75));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("score changed"));
    expect(audio.stop).toHaveBeenCalledOnce();
  });

  it("releases editor audio before the click engine is created", async () => {
    const order: string[] = [];
    playback.releaseAudio.mockImplementation(async () => {
      order.push("release");
    });
    audio.create.mockImplementationOnce(async () => {
      order.push("create");
      return { ...audio, onEvent: () => () => {} };
    });
    await renderClick();
    expect(playback.releaseAudio).toHaveBeenCalled();
    order.length = 0;
    fireEvent.click(screen.getByRole("button", { name: "Start", exact: true }));
    await waitFor(() => expect(audio.start).toHaveBeenCalledOnce());
    expect(order).toEqual(["release", "create"]);
  });

  it("releases editor audio again if instrument playback starts while open", async () => {
    await renderClick();
    playback.releaseAudio.mockClear();
    act(() => playback.statusListener?.("playing"));
    expect(playback.releaseAudio).toHaveBeenCalledOnce();
  });

  it("toggles the click with Space ahead of the editor play/pause shortcut", async () => {
    const editorPlay = vi.fn();
    const teardownEditor = keyboardRegistry.register({
      id: "test.editorPlayPause",
      key: "Space",
      context: "global",
      when: () => true,
      handler: editorPlay,
    });
    const uninstall = keyboardRegistry.install();
    try {
      await renderClick();
      fireEvent.keyDown(document.body, { key: " ", code: "Space" });
      await waitFor(() => expect(audio.start).toHaveBeenCalledOnce());
      fireEvent.keyDown(document.body, { key: " ", code: "Space" });
      await waitFor(() => expect(audio.stop).toHaveBeenCalledOnce());
      expect(editorPlay).not.toHaveBeenCalled();
    } finally {
      uninstall();
      teardownEditor();
    }
  });

  it("toggles the countoff cue and plays both bars before the selected start", async () => {
    await renderClick();
    const transport = within(screen.getByRole("region", { name: "Click player" }));
    expect(transport.queryByText("Countoff", { exact: true })).toBeNull();
    expect(transport.getByRole("radiogroup", { name: "Countoff" })).toBeTruthy();
    fireEvent.click(screen.getByRole("radio", { name: "2 bars" }));
    expect(screen.getByText("8 clicks free")).toBeTruthy();
    fireEvent.click(screen.getByRole("radio", { name: "1 bar" }));
    expect(screen.getByText("4 clicks free")).toBeTruthy();
    fireEvent.click(screen.getByRole("radio", { name: "2 bars" }));
    fireEvent.click(screen.getByRole("option", { name: "Bar 2" }));
    expect(screen.getByText("8 clicks free")).toBeTruthy();
    expect(screen.getByRole("option", { name: "Bar 2" }).getAttribute("aria-selected")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "Start", exact: true }));
    await waitFor(() =>
      expect(audio.load).toHaveBeenCalledWith(
        expect.arrayContaining([
          { time: 0, level: "accent" },
          { time: 2, level: "accent" },
          { time: 4, level: "accent" },
        ]),
        6,
      ),
    );
    expect(screen.queryByRole("radiogroup", { name: "Countoff" })).toBeNull();
    for (let click = 0; click < 8; click++) {
      act(() => {
        audio.context.currentTime = 1 + click / 2 + 0.01;
      });
      await waitFor(() =>
        expect(screen.getByRole("status", { name: "Playback position" }).textContent).toBe(String(click - 8)),
      );
    }
    act(() => {
      audio.context.currentTime = 4.6;
    });
    await waitFor(() =>
      expect(screen.getByRole("status", { name: "Playback status" }).textContent).toBe("Counting off"),
    );
    expect(screen.getByRole("status", { name: "Playback position" }).textContent).toBe("-1");
    act(() => {
      audio.context.currentTime = 5.1;
    });
    await waitFor(() => expect(screen.getByRole("status", { name: "Playback status" }).textContent).toBe("Playing"));
    expect(screen.getByRole("status", { name: "Playback position" }).textContent).toBe("2:1");
    for (let beat = 2; beat <= 4; beat++) {
      act(() => {
        audio.context.currentTime = 5.1 + (beat - 1) / 2;
      });
      await waitFor(() =>
        expect(screen.getByRole("status", { name: "Playback position" }).textContent).toBe(`2:${beat}`),
      );
    }
    fireEvent.click(screen.getByRole("button", { name: "Stop", exact: true }));
    await waitFor(() => expect(screen.getByText("8 clicks free")).toBeTruthy());
    expect(screen.getByRole("radio", { name: "2 bars" }).getAttribute("aria-checked")).toBe("true");
  });

  it("shows the selected start's meter and scaled tempo alongside its countoff", async () => {
    const mixedMeter = JSON.parse(score) as {
      global: {
        measures: {
          time?: { count: number; unit: number };
          tempos?: { bpm: number; value: { base: string } }[];
        }[];
      };
    };
    mixedMeter.global.measures[1]!.time = { count: 3, unit: 4 };
    mixedMeter.global.measures[1]!.tempos = [{ bpm: 90, value: { base: "quarter" } }];
    await renderClick(JSON.stringify(mixedMeter));
    const startDetails = screen.getByRole("group", { name: "Selected start" });
    const details = within(startDetails);
    expect(details.getByRole("status", { name: "Time signature 4 over 4" })).toBeTruthy();
    const tempo = details.getByRole("status", { name: "Quarter note equals 120 beats per minute" });
    expect(tempo.querySelector("svg text")?.textContent).toBe(String.fromCodePoint(0xeca5));
    expect(tempo.textContent).toContain("= 120");
    expect(screen.getByText("4 clicks free")).toBeTruthy();
    fireEvent.click(screen.getByRole("option", { name: "Bar 2" }));
    expect(details.getByRole("status", { name: "Time signature 3 over 4" })).toBeTruthy();
    expect(details.getByRole("status", { name: "Quarter note equals 90 beats per minute" })).toBeTruthy();
    expect(screen.getByText("3 clicks free")).toBeTruthy();
    fireEvent.change(screen.getByRole("slider", { name: "Session tempo %" }), { target: { value: "50" } });
    expect(details.getByRole("status", { name: "Quarter note equals 45 beats per minute" })).toBeTruthy();
    fireEvent.click(screen.getByRole("radio", { name: "2 bars" }));
    expect(screen.getByText("6 clicks free")).toBeTruthy();
  });

  it("shows a multi-digit time signature even without a rehearsal dial", async () => {
    const compound = JSON.parse(score) as { global: { measures: { time?: { count: number; unit: number } }[] } };
    compound.global.measures[0]!.time = { count: 12, unit: 8 };
    await renderClick(JSON.stringify(compound));
    expect(screen.queryByRole("listbox", { name: "Rehearsal" })).toBeNull();
    const meter = screen.getByRole("status", { name: "Time signature 12 over 8" });
    expect(Array.from(meter.querySelectorAll("svg text"), (digit) => digit.textContent)).toEqual([
      String.fromCodePoint(0xe081),
      String.fromCodePoint(0xe082),
      String.fromCodePoint(0xe088),
    ]);
  });

  it("overrides written click patterns for the countoff and take, then restores Follow score", async () => {
    const user = userEvent.setup();
    const patterned = JSON.parse(score) as {
      global: {
        measures: {
          tempos?: {
            bpm: number;
            value: { base: string };
            _x: { viritura: { clickSubdivision: number; clickGrouping?: number[] } };
          }[];
        }[];
      };
    };
    patterned.global.measures[0]!.tempos = [
      { bpm: 120, value: { base: "quarter" }, _x: { viritura: { clickSubdivision: 2, clickGrouping: [3, 3, 2] } } },
    ];
    patterned.global.measures[1]!.tempos = [
      { bpm: 120, value: { base: "quarter" }, _x: { viritura: { clickSubdivision: 0 } } },
    ];
    await renderClick(JSON.stringify(patterned));
    const selector = within(settings()).getByRole("combobox", { name: "Clicks per beat" });
    expect(selector.textContent).toContain("Score");
    expect(screen.getByText("3 clicks free")).toBeTruthy();

    await user.click(selector);
    await user.click(screen.getByRole("option", { name: "2", exact: true }));
    fireEvent.change(screen.getByRole("slider", { name: "Session tempo %" }), { target: { value: "50" } });
    expect(screen.getByText("8 clicks free")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Start", exact: true }));
    await screen.findByRole("button", { name: "Stop", exact: true });
    expect(selector.hasAttribute("disabled")).toBe(true);
    expect(audio.load).toHaveBeenLastCalledWith(
      Array.from({ length: 24 }, (_, index) => ({
        time: index * 0.5,
        level: index % 8 === 0 ? "accent" : index % 2 === 0 ? "beat" : "subdivision",
      })),
      12,
    );

    fireEvent.click(screen.getByRole("button", { name: "Stop", exact: true }));
    await screen.findByRole("button", { name: "Start", exact: true });
    await user.click(selector);
    await user.click(screen.getByRole("option", { name: "Follow score" }));
    expect(screen.getByText("3 clicks free")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Start", exact: true }));
    await screen.findByRole("button", { name: "Stop", exact: true });
    expect(audio.load).toHaveBeenLastCalledWith(
      [
        { time: 0, level: "accent" },
        { time: 1.5, level: "subdivision" },
        { time: 3, level: "beat" },
        { time: 4, level: "accent" },
        { time: 5.5, level: "subdivision" },
        { time: 7, level: "beat" },
      ],
      12,
    );
  });

  it("keeps a silent click override across track switches without changing the track duration", async () => {
    const user = userEvent.setup();
    const { rerender } = await renderClick();
    await user.click(screen.getByRole("combobox", { name: "Clicks per beat" }));
    await user.click(screen.getByRole("option", { name: "No clicks (free time)" }));
    expect(screen.getByText("0 clicks free")).toBeTruthy();
    rerender(<ClickView mnx={rehearsals} />);
    expect(screen.getByRole("combobox", { name: "Clicks per beat" }).textContent).toContain("0");
    fireEvent.click(screen.getByRole("button", { name: "Start", exact: true }));
    await screen.findByRole("button", { name: "Stop", exact: true });
    expect(audio.load).toHaveBeenLastCalledWith([], 10);
  });

  it("uses a 0–100% tempo scale and requires a positive tempo to start", async () => {
    await renderClick();

    const slider = screen.getByRole("slider", { name: "Session tempo %" });
    const play = screen.getByRole("button", { name: "Start", exact: true });
    expect(slider.getAttribute("min")).toBe("0");
    expect(slider.getAttribute("max")).toBe("100");

    fireEvent.change(slider, { target: { value: "0" } });
    expect(screen.getByText("0%")).toBeTruthy();
    expect(screen.getByRole("status", { name: "Quarter note equals 0 beats per minute" })).toBeTruthy();
    expect(play.hasAttribute("disabled")).toBe(true);
    expect(screen.getByRole("status", { name: "Playback status" }).textContent).toBe("Set tempo above 0% to start");
    fireEvent.click(play);
    expect(audio.create).not.toHaveBeenCalled();

    fireEvent.change(slider, { target: { value: "1" } });
    expect(screen.getByText("1%")).toBeTruthy();
    expect(screen.getByRole("status", { name: "Quarter note equals 1.2 beats per minute" })).toBeTruthy();
    expect(play.hasAttribute("disabled")).toBe(false);

    fireEvent.change(slider, { target: { value: "50" } });
    expect(screen.getByText("50%")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Reset to 100%" })).toBeNull();
    fireEvent.change(slider, { target: { value: "100" } });
    expect(screen.getByRole("status", { name: "Session tempo percentage" }).textContent).toBe("100%");

    fireEvent.change(slider, { target: { value: "50" } });
    fireEvent.click(play);
    await waitFor(() =>
      expect(audio.load).toHaveBeenCalledWith(
        expect.arrayContaining([
          { time: 0, level: "accent" },
          { time: 4, level: "accent" },
        ]),
        12,
      ),
    );
  });

  it("settles touch scrolling before enabling Start and starts at the selected rehearsal", async () => {
    await renderClick(rehearsals);
    const dial = screen.getByRole("listbox", { name: "Start bar" });
    const play = screen.getByRole("button", { name: "Start", exact: true });

    fireEvent.pointerDown(dial, { pointerId: 1, pointerType: "touch", clientX: 300 });
    expect(play.hasAttribute("disabled")).toBe(true);
    fireEvent.pointerMove(dial, { pointerId: 1, clientX: 140 });
    expect(play.hasAttribute("disabled")).toBe(true);
    await holdStill();
    fireEvent.pointerUp(dial, { pointerId: 1, clientX: 140 });
    await waitFor(() => expect(play.hasAttribute("disabled")).toBe(false));
    expect(screen.getByRole("option", { name: "Bar 3, rehearsal B" }).getAttribute("aria-selected")).toBe("true");
    expect(play.hasAttribute("disabled")).toBe(false);

    fireEvent.click(play);
    await waitFor(() =>
      expect(audio.load).toHaveBeenCalledWith(
        expect.arrayContaining([
          { time: 0, level: "accent" },
          { time: 2, level: "accent" },
          { time: 6, level: "accent" },
        ]),
        8,
      ),
    );
    await waitFor(() => expect(screen.getByRole("status", { name: "Playback position" }).textContent).toBe("-4"));
  });

  it("selects a repeated bar visit rather than silently starting its first occurrence", async () => {
    const repeated = JSON.parse(score) as {
      global: { measures: { repeatStart?: object; repeatEnd?: object }[] };
    };
    repeated.global.measures[0]!.repeatStart = {};
    repeated.global.measures[1]!.repeatEnd = {};
    await renderClick(JSON.stringify(repeated));
    fireEvent.click(screen.getByRole("option", { name: "Bar 1, visit 2 of 2" }));
    fireEvent.change(screen.getByRole("slider", { name: "Session tempo %" }), { target: { value: "50" } });
    expect(screen.getByRole("option", { name: "Bar 1, visit 2 of 2" }).getAttribute("aria-selected")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "Start", exact: true }));
    await waitFor(() => expect(audio.load).toHaveBeenCalledWith(expect.any(Array), 12));
    await waitFor(() => expect(screen.getByRole("status", { name: "Playback position" }).textContent).toBe("-4"));
    act(() => {
      audio.context.currentTime = 5.1;
    });
    await waitFor(() => expect(screen.getByRole("status", { name: "Playback position" }).textContent).toBe("1:1"));
    expect(screen.getByRole("status", { name: "Playback position" }).getAttribute("aria-description")).toBe(
      "Bar 1, visit 2 of 2, beat 1",
    );
    audio.stop.mockResolvedValueOnce(8.5);
    fireEvent.click(screen.getByRole("button", { name: "Stop", exact: true }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Start", exact: true })).toBeTruthy());
    expect(screen.getByRole("option", { name: "Bar 2, visit 2 of 2" }).getAttribute("aria-selected")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "Previous", exact: true }));
    expect(screen.getByRole("option", { name: "Bar 1, visit 2 of 2" }).getAttribute("aria-selected")).toBe("true");
    fireEvent.click(screen.getByRole("option", { name: "Bar 2, visit 2 of 2" }));
    fireEvent.click(screen.getByRole("button", { name: "Start", exact: true }));
    await waitFor(() => expect(audio.load).toHaveBeenLastCalledWith(expect.any(Array), 8));
    await waitFor(() => expect(screen.getByRole("button", { name: "Stop", exact: true })).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: "Stop", exact: true }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Start", exact: true })).toBeTruthy());
    expect(screen.getByRole("option", { name: "Bar 2, visit 2 of 2" }).getAttribute("aria-selected")).toBe("true");
  });

  it("scrolls through rehearsals independently and synchronizes the selected bar", async () => {
    await renderClick(rehearsals);
    const rehearsalTrack = screen.getByRole("listbox", { name: "Rehearsal" });
    const barTrack = screen.getByRole("listbox", { name: "Start bar" });
    expect(within(rehearsalTrack).getAllByRole("option")).toHaveLength(4);
    fireEvent.pointerDown(rehearsalTrack, { pointerId: 1, pointerType: "touch", clientX: 300 });
    fireEvent.pointerMove(rehearsalTrack, { pointerId: 1, clientX: 220 });
    expect(within(barTrack).getByRole("option", { name: "Bar 1, rehearsal A" }).getAttribute("aria-selected")).toBe(
      "true",
    );
    expect(screen.getByRole("button", { name: "Start", exact: true }).hasAttribute("disabled")).toBe(true);
    await holdStill();
    fireEvent.pointerUp(rehearsalTrack, { pointerId: 1, clientX: 220 });
    await waitFor(() =>
      expect(within(barTrack).getByRole("option", { name: "Bar 3, rehearsal B" }).getAttribute("aria-selected")).toBe(
        "true",
      ),
    );
    expect(
      within(rehearsalTrack).getByRole("option", { name: "Rehearsal B, Bar 3" }).getAttribute("aria-selected"),
    ).toBe("true");
    fireEvent.click(within(barTrack).getByRole("option", { name: "Bar 2" }));
    expect(
      within(rehearsalTrack).getByRole("option", { name: "Rehearsal A, Bar 1" }).getAttribute("aria-selected"),
    ).toBe("true");
    expect(within(barTrack).getByRole("option", { name: "Bar 2" }).getAttribute("aria-selected")).toBe("true");
  });

  it("keeps Start disabled until both tracks have settled", async () => {
    await renderClick(rehearsals);
    const rehearsalTrack = screen.getByRole("listbox", { name: "Rehearsal" });
    fireEvent.pointerDown(rehearsalTrack, { pointerType: "touch" });
    fireEvent.wheel(screen.getByRole("listbox", { name: "Start bar" }), { deltaY: 80 });
    await waitFor(() =>
      expect(screen.getByRole("option", { name: "Bar 2" }).getAttribute("aria-selected")).toBe("true"),
    );
    const play = screen.getByRole("button", { name: "Start", exact: true });
    expect(play.hasAttribute("disabled")).toBe(true);
    fireEvent.pointerUp(rehearsalTrack, { pointerType: "touch" });
    await waitFor(() => expect(play.hasAttribute("disabled")).toBe(false));
  });

  it("follows the current performed bar in the compact display without restarting the playing take", async () => {
    await renderClick(rehearsals);
    fireEvent.click(screen.getByRole("button", { name: "Start", exact: true }));
    await waitFor(() => expect(audio.start).toHaveBeenCalledOnce());
    act(() => {
      audio.context.currentTime = 7.1;
    });
    await waitFor(() => expect(screen.getByRole("status", { name: "Playback position" }).textContent).toBe("3:1"));
    expect(screen.queryByRole("listbox", { name: "Start bar" })).toBeNull();
    expect(audio.load).toHaveBeenCalledOnce();
    expect(audio.start).toHaveBeenCalledOnce();
  });

  it("uses the acknowledged Stop position even ahead of the UI clock and restarts that bar with a countoff", async () => {
    await renderClick();
    fireEvent.click(screen.getByRole("button", { name: "Start", exact: true }));
    await waitFor(() =>
      expect(screen.getByRole("status", { name: "Playback status" }).textContent).toContain("Counting off"),
    );

    act(() => {
      audio.context.currentTime = 3.1;
    });
    await waitFor(() => expect(screen.getByRole("status", { name: "Playback status" }).textContent).toBe("Playing"));
    expect(screen.getByRole("status", { name: "Playback position" }).textContent).toBe("1:1");

    audio.stop.mockResolvedValueOnce(4.1);
    fireEvent.click(screen.getByRole("button", { name: "Stop", exact: true }));
    await waitFor(() => expect(screen.getByRole("status", { name: "Playback status" }).textContent).toBe("Ready"));
    expect(screen.getByRole("option", { name: "Bar 2" }).getAttribute("aria-selected")).toBe("true");
    const canvas = screen.getByTestId("shared-click-canvas");
    expect(canvas.dataset.measure).toBe("1");
    expect(canvas.dataset.beat).toBe("0");
    fireEvent.click(screen.getByRole("button", { name: "Start", exact: true }));
    await waitFor(() =>
      expect(audio.load).toHaveBeenLastCalledWith(
        expect.arrayContaining([
          { time: 0, level: "accent" },
          { time: 2, level: "accent" },
        ]),
        4,
      ),
    );
    await waitFor(() =>
      expect(screen.getByRole("status", { name: "Playback status" }).textContent).toBe("Counting off"),
    );
    expect(screen.getByRole("status", { name: "Playback position" }).textContent).toBe("-4");
  });

  it("reports worklet errors and permits an explicit fresh retry", async () => {
    audio.create.mockRejectedValueOnce(new Error("Worklet unavailable"));
    await renderClick();
    fireEvent.click(screen.getByRole("button", { name: "Start", exact: true }));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toBe("Worklet unavailable"));
    fireEvent.click(screen.getByRole("button", { name: "Start", exact: true }));
    await waitFor(() =>
      expect(screen.getByRole("status", { name: "Playback status" }).textContent).toContain("Counting off"),
    );
    await act(async () => audio.listener?.({ type: "failed", message: "Audio processor failed" }));
    expect(screen.getByRole("alert").textContent).toBe("Audio processor failed");
    expect(settings()).toBeTruthy();
    expect(audio.dispose).toHaveBeenCalledOnce();
    expect(screen.getByRole("listbox", { name: "Start bar" })).toBeTruthy();
    expect(screen.queryByRole("status", { name: "Playback position" })).toBeNull();
  });
});

describe("detached click controller", () => {
  function installPictureWindow(existing: Window | null = null) {
    const body = document.createElement("div");
    body.dataset.pictureWindow = "";
    document.body.append(body);
    const doc = {
      body,
      head: document.createElement("div"),
      documentElement: document.createElement("div"),
      createElement: document.createElement.bind(document),
      fonts: { add: vi.fn() },
      title: "",
    } as unknown as Document;
    const listeners = new Map<string, EventListener>();
    const pipWindow = {
      document: doc,
      addEventListener: vi.fn((type: string, listener: EventListener) => listeners.set(type, listener)),
      removeEventListener: vi.fn(),
      focus: vi.fn(),
      close: vi.fn(() => act(() => listeners.get("pagehide")?.(new Event("pagehide")))),
    } as unknown as Window;
    const api = {
      window: existing,
      requestWindow: vi.fn(async () => {
        api.window = pipWindow;
        return pipWindow;
      }),
    };
    Object.defineProperty(globalThis, "documentPictureInPicture", { value: api, configurable: true });
    return { api, pipWindow, doc, listeners };
  }

  afterEach(() => {
    delete (globalThis as { documentPictureInPicture?: unknown }).documentPictureInPicture;
    for (const host of document.querySelectorAll("[data-picture-window]")) host.remove();
  });

  it("explains when the browser cannot keep controls above other apps", async () => {
    await renderClick();
    fireEvent.click(screen.getByRole("button", { name: "Keep above other apps" }));
    expect(screen.getByText(/can't keep the controls above other apps/).textContent).toContain("stay in this window");
    expect(screen.getByRole("listbox", { name: "Start bar" })).toBeTruthy();
  });

  it("moves the controls to a picture window and back without interrupting the take", async () => {
    const pip = installPictureWindow();
    await renderClick();
    fireEvent.click(screen.getByRole("button", { name: "Keep above other apps" }));
    const detached = within(pip.doc.body);
    await waitFor(() => expect(detached.getByRole("listbox", { name: "Start bar" })).toBeTruthy());
    expect(loadMusicFont).toHaveBeenCalledWith({ textFont: false, targetFonts: pip.doc.fonts });
    expect(detached.getByRole("status", { name: "Time signature 4 over 4" })).toBeTruthy();
    expect(detached.getByRole("status", { name: "Quarter note equals 120 beats per minute" })).toBeTruthy();
    const inPage = within(screen.getByText("Controls are in a separate window.").closest("section")!);
    expect(inPage.queryByRole("listbox", { name: "Start bar" })).toBeNull();

    fireEvent.click(detached.getByRole("button", { name: "Start", exact: true }));
    await waitFor(() => expect(detached.getByRole("button", { name: "Stop" })).toBeTruthy());
    expect(inPage.getByRole("button", { name: "Stop" })).toBeTruthy();
    expect(detached.getByRole("status", { name: "Playback position" }).textContent).toBe("-4");
    expect(inPage.getByRole("status", { name: "Playback position" }).textContent).toBe("-4");
    act(() => {
      audio.context.currentTime = 3.75;
    });

    await waitFor(() => expect(detached.getByRole("status", { name: "Playback position" }).textContent).toBe("1:2"));
    expect(inPage.getByRole("status", { name: "Playback position" }).textContent).toBe("1:2");

    const keyDown = pip.listeners.get("keydown")!;
    act(() => keyDown(new KeyboardEvent("keydown", { code: "Space" })));
    await waitFor(() => expect(audio.stop).toHaveBeenCalledOnce());
    fireEvent.click(detached.getByRole("button", { name: "Start", exact: true }));
    await waitFor(() => expect(audio.start).toHaveBeenCalledTimes(2));

    // The window's own close control fires pagehide; the controls return to the page.
    expect(detached.queryByRole("button", { name: "Return to editor" })).toBeNull();
    act(() => pip.listeners.get("pagehide")!(new Event("pagehide")));
    expect(pip.doc.body.childElementCount).toBe(0);
    expect(audio.stop).toHaveBeenCalledOnce();
    expect(screen.getByRole("button", { name: "Stop" })).toBeTruthy();
  });

  it("keeps the detached controls open when the in-page panel is toggled off", async () => {
    const pip = installPictureWindow();
    await renderClick();
    fireEvent.click(screen.getByRole("button", { name: "Keep above other apps" }));
    const detached = within(pip.doc.body);
    await waitFor(() => expect(detached.getByRole("button", { name: "Start" })).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: "Click controls" }));
    expect(pip.pipWindow.close).not.toHaveBeenCalled();
    expect(detached.getByRole("button", { name: "Start" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Click controls" }));
    expect(screen.getByText("Controls are in a separate window.")).toBeTruthy();
  });

  it("shares beat flashes and preference changes with the picture window", async () => {
    const pip = installPictureWindow();
    await renderClick();
    fireEvent.click(screen.getByRole("button", { name: "Keep above other apps" }));
    const detached = within(pip.doc.body);
    await waitFor(() => expect(detached.getByRole("button", { name: "Start" })).toBeTruthy());
    fireEvent.click(detached.getByRole("button", { name: "Start" }));
    await waitFor(() => expect(detached.getByRole("button", { name: "Stop" })).toBeTruthy());
    const inPage = screen.getByText("Controls are in a separate window.").closest("section")!;
    const pulse = (host: Element) =>
      Number.parseFloat(
        host.querySelector<HTMLElement>("[data-click-flash]")!.parentElement!.style.getPropertyValue("--click-pulse"),
      );

    act(() => {
      audio.context.currentTime = 1.02;
    });
    await waitFor(() => {
      expect(pulse(inPage)).toBeGreaterThan(0);
      expect(pulse(pip.doc.body)).toBeGreaterThan(0);
    });
    act(() => {
      useClickSettingsStore.getState().setFlashMode("measure");
      audio.context.currentTime = 1.52;
    });
    await waitFor(() => {
      expect(pulse(inPage)).toBe(0);
      expect(pulse(pip.doc.body)).toBe(0);
    });
    act(() => {
      audio.context.currentTime = 3.02;
    });
    await waitFor(() => {
      expect(pulse(inPage)).toBeGreaterThan(0);
      expect(pulse(pip.doc.body)).toBeGreaterThan(0);
    });
    act(() => useClickSettingsStore.getState().setFlashMode("off"));
    expect(inPage.querySelector("[data-click-flash]")).toBeNull();
    expect(pip.doc.body.querySelector("[data-click-flash]")).toBeNull();
    expect(inPage.style.getPropertyValue("--click-pulse")).toBe("");
    expect(detached.getByRole("region", { name: "Click player" }).style.getPropertyValue("--click-pulse")).toBe("");
  });

  it("asks before replacing another picture window", async () => {
    const pip = installPictureWindow({} as Window);
    await renderClick();
    fireEvent.click(screen.getByRole("button", { name: "Keep above other apps" }));
    expect(pip.api.requestWindow).not.toHaveBeenCalled();
    expect(screen.getByText(/only one window can stay above other apps/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Replace picture window" }));
    await waitFor(() => expect(within(pip.doc.body).getByRole("listbox", { name: "Start bar" })).toBeTruthy());
    expect(pip.api.requestWindow).toHaveBeenCalledOnce();
  });
});
