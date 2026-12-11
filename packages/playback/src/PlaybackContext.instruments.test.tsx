// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PlaybackEngine, Sf2Synth } from "@viritura/audio";
import * as audio from "@viritura/audio";
import { textContentFromPlain, type Score } from "@viritura/core";
import { PlaybackProvider } from "./PlaybackContext";
import { SCORE_CHANGE_DEBOUNCE_MS } from "./playbackReducer";
import { getPlaybackSnapshot } from "./usePlayback";
import { beginEditPresentation } from "@viritura/renderer";
import { ChordTestDevice, nativeTransport, recordingSynth } from "./chordTestDevice";

function score(): Score {
  return {
    mnx: { version: 1 },
    global: {
      measures: Array.from({ length: 3 }, () => ({
        time: { count: 4, unit: 4 },
        tempos: [{ bpm: 120, value: { base: "quarter" as const } }],
      })),
    },
    soundProfile: {
      profileId: "viritura-sounds",
      profileVersion: 1,
      parts: { wind: { sourceId: "brass.tuba-primary" } },
    },
    parts: [
      {
        id: "wind",
        name: "Player",
        _x: {
          viritura: {
            initialInstrument: "flute",
            instruments: {
              flute: { instrumentId: "wind.flutes.flute", midiProgram: 73 },
              piccolo: { instrumentId: "wind.flutes.flute.piccolo", midiProgram: 72 },
              violin: { instrumentId: "strings.violin", midiProgram: 40 },
            },
          },
        },
        measures: Array.from({ length: 3 }, (_, index) => ({
          instrumentChanges: index > 0 ? [{ instrument: index === 1 ? "piccolo" : "violin" }] : undefined,
          sequences: [
            {
              content: Array.from({ length: 4 }, () => ({
                type: "event" as const,
                duration: { base: "quarter" as const },
                notes: [{ pitch: { step: "C" as const, octave: 5 } }],
              })),
            },
          ],
        })),
      },
    ],
  };
}

let root: Root;
let container: HTMLDivElement;
const synths: ReturnType<typeof recordingSynth>[] = [];
const buffer = new TextEncoder().encode("RIFF0000sfbk").buffer;
const actions = () => getPlaybackSnapshot().actions;

async function publish(input: Score, host?: ReturnType<typeof nativeTransport>, settle = true) {
  await act(async () => {
    root.render(
      <PlaybackProvider
        score={input}
        audioRenderMode={host ? "native" : "web"}
        vstTransport={host}
        soundfontLoader={{ load: async () => buffer }}
      >
        {null}
      </PlaybackProvider>,
    );
    await vi.advanceTimersByTimeAsync(0);
  });
  if (!settle) return;
  await act(async () => {
    await vi.advanceTimersByTimeAsync(SCORE_CHANGE_DEBOUNCE_MS);
  });
}

function soundingPrograms() {
  return synths.flatMap(({ synth }) =>
    synth.noteOn.mock.calls.map(([channel, note]) => ({
      program: synth.programChange.mock.calls.find(([ch]) => ch === channel)?.[1],
      note,
    })),
  );
}

function clearNotes() {
  for (const { synth } of synths) synth.noteOn.mockClear();
}

beforeEach(() => {
  vi.spyOn(audio, "createSparseReflectionRenderer").mockImplementation(async (context) => ({
    node: context.createGain(),
    update: vi.fn(),
    dispose: vi.fn(),
  }));
  vi.useFakeTimers();
  synths.length = 0;
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("AudioContext", ChordTestDevice);
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(buffer)),
  );
  vi.spyOn(Sf2Synth, "create").mockImplementation(async (context) => {
    const synth = recordingSynth(context);
    synths.push(synth);
    return synth as unknown as Sf2Synth;
  });
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => {
    actions().stop();
    root.unmount();
  });
  container.remove();
  try {
    expect(console.warn).not.toHaveBeenCalled();
    expect(console.error).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  } finally {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  }
});

describe("published instrument changes", () => {
  it("routes browser SF2 channels to reflections without reusing the summed output", async () => {
    await publish(score());
    await act(async () => {
      await actions().play();
    });

    const connections = synths.flatMap(({ connectDryChannel }) => vi.mocked(connectDryChannel).mock.calls);
    expect(connections.length).toBeGreaterThan(0);
    expect(connections.every(([channel]) => Number.isInteger(channel) && channel >= 0 && channel <= 15)).toBe(true);
    expect(new Set(connections.map(([, destination]) => destination)).size).toBe(1);
    expect(synths.some(({ outputNode }) => connections.some(([, destination]) => destination === outputNode))).toBe(
      false,
    );
  });

  it("arms the regeneration debounce only after an edit is presented", async () => {
    await publish(score());
    const updated = score();
    updated.parts[0]!.measures.push(...structuredClone(updated.parts[0]!.measures));
    updated.global.measures.push(...structuredClone(updated.global.measures));
    const finish = beginEditPresentation();
    try {
      await publish(updated, undefined, false);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1000);
      });
      expect(getPlaybackSnapshot().state.duration).toBe(6);
      act(() => finish());
      await act(async () => {
        await vi.advanceTimersByTimeAsync(SCORE_CHANGE_DEBOUNCE_MS - 1);
      });
      expect(getPlaybackSnapshot().state.duration).toBe(6);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1);
      });
      expect(getPlaybackSnapshot().state.duration).toBe(12);
    } finally {
      finish();
    }
  });

  it("rechecks presentation when an already queued idle callback runs during a new edit", async () => {
    let idle!: () => void;
    vi.stubGlobal("requestIdleCallback", (callback: () => void) => {
      idle = callback;
      return 1;
    });
    vi.stubGlobal("cancelIdleCallback", vi.fn());
    await publish(score());
    act(() => idle());
    const updated = score();
    updated.parts[0]!.measures.push(...structuredClone(updated.parts[0]!.measures));
    updated.global.measures.push(...structuredClone(updated.global.measures));
    await publish(updated);
    const finish = beginEditPresentation();
    try {
      act(() => idle());
      expect(getPlaybackSnapshot().state.duration).toBe(6);
      act(() => finish());
      expect(getPlaybackSnapshot().state.duration).toBe(12);
    } finally {
      finish();
    }
  });

  it.each(["presentation", "Play"] as const)(
    "holds queued regeneration until %s and uses the latest score",
    async (release) => {
      await publish(score());
      const updated = score();
      updated.parts[0]!.measures.push(...structuredClone(updated.parts[0]!.measures));
      updated.global.measures.push(...structuredClone(updated.global.measures));
      await publish(updated, undefined, false);
      const finish = beginEditPresentation();
      try {
        await act(async () => {
          await vi.advanceTimersByTimeAsync(1000);
        });
        expect(getPlaybackSnapshot().state.duration).toBe(6);
        await act(async () => {
          if (release === "Play") await actions().play();
          else {
            finish();
            await vi.advanceTimersByTimeAsync(1000);
          }
        });
        expect(getPlaybackSnapshot().state.duration).toBe(12);
      } finally {
        finish();
      }
    },
  );

  it("regenerates as soon as an edit made during playback is presented", async () => {
    await publish(score());
    await act(async () => {
      await actions().play();
    });
    expect(getPlaybackSnapshot().state.status).toBe("playing");
    const updated = score();
    updated.parts[0]!.measures.push(...structuredClone(updated.parts[0]!.measures));
    updated.global.measures.push(...structuredClone(updated.global.measures));
    const finish = beginEditPresentation();
    try {
      await publish(updated, undefined, false);
      expect(getPlaybackSnapshot().state.duration).toBe(6);
      act(() => finish());
      expect(getPlaybackSnapshot().state.duration).toBe(12);
      expect(getPlaybackSnapshot().state.status).toBe("stopped");
    } finally {
      finish();
    }
  });

  it("re-resolves a selection seek made before an edit's timeline regenerates", async () => {
    await publish(score());
    act(() => {
      if (getPlaybackSnapshot().state.countInEnabled) actions().toggleCountIn();
    });
    const slower = score();
    for (const measure of slower.global.measures) measure.tempos = [{ bpm: 60, value: { base: "quarter" } }];
    await publish(slower, undefined, false);
    act(() => actions().seekScorePosition(2, 0));
    expect(getPlaybackSnapshot().state.playheadPosition?.timeSeconds).toBe(4);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(SCORE_CHANGE_DEBOUNCE_MS);
    });
    expect(getPlaybackSnapshot().state.playheadPosition?.timeSeconds).toBe(8);
    const play = vi.spyOn(PlaybackEngine.prototype, "play");
    await act(async () => {
      await actions().play();
    });
    expect(play).toHaveBeenCalledExactlyOnceWith(8);
  });

  it("resumes an edit made during playback at the same note after its tempo changes", async () => {
    await publish(score());
    act(() => {
      if (getPlaybackSnapshot().state.countInEnabled) actions().toggleCountIn();
    });
    await act(async () => {
      await actions().play();
    });
    act(() => actions().seekScorePosition(1, 2));
    // Pin the transport to the selected note (3 s at 120 BPM) instead of the
    // engine's output-latency-adjusted clock.
    const now = vi.spyOn(PlaybackEngine.prototype, "getScoreTimeSeconds").mockReturnValue(3);
    const slower = score();
    for (const measure of slower.global.measures) measure.tempos = [{ bpm: 60, value: { base: "quarter" } }];
    const finish = beginEditPresentation();
    try {
      await publish(slower, undefined, false);
      act(() => finish());
    } finally {
      finish();
      now.mockRestore();
    }
    expect(getPlaybackSnapshot().state.status).toBe("stopped");
    expect(getPlaybackSnapshot().state.playheadPosition?.timeSeconds).toBe(6);
    const play = vi.spyOn(PlaybackEngine.prototype, "play");
    await act(async () => {
      await actions().play();
    });
    expect(play).toHaveBeenCalledExactlyOnceWith(6);
  });

  it("places a selection seek in a measure that the pending edit inserts", async () => {
    await publish(score());
    act(() => {
      if (getPlaybackSnapshot().state.countInEnabled) actions().toggleCountIn();
    });
    const longer = score();
    longer.parts[0]!.measures.push(...structuredClone(longer.parts[0]!.measures));
    longer.global.measures.push(...structuredClone(longer.global.measures));
    await publish(longer, undefined, false);
    act(() => actions().seekScorePosition(4, 0));
    const play = vi.spyOn(PlaybackEngine.prototype, "play");
    await act(async () => {
      await actions().play();
    });
    expect(play).toHaveBeenCalledExactlyOnceWith(8);
  });

  it("restarts Play from an edit published while the transport prepares", async () => {
    await publish(score());
    act(() => {
      if (getPlaybackSnapshot().state.countInEnabled) actions().toggleCountIn();
    });
    let releaseSynth!: () => void;
    const synthGate = new Promise<void>((resolve) => (releaseSynth = resolve));
    const create = Sf2Synth.create;
    vi.spyOn(Sf2Synth, "create").mockImplementationOnce(async (...args) => {
      await synthGate;
      return create(...args);
    });
    const play = vi.spyOn(PlaybackEngine.prototype, "play");
    let starting!: Promise<void>;
    act(() => {
      starting = actions().play();
    });
    const longer = score();
    longer.parts[0]!.measures.push(...structuredClone(longer.parts[0]!.measures));
    longer.global.measures.push(...structuredClone(longer.global.measures));
    const finish = beginEditPresentation();
    try {
      await publish(longer, undefined, false);
      await act(async () => {
        releaseSynth();
        await starting;
      });
      expect(play).not.toHaveBeenCalled();
      expect(getPlaybackSnapshot().state.duration).toBe(6);
      await act(async () => {
        finish();
        await vi.advanceTimersByTimeAsync(0);
      });
    } finally {
      finish();
    }
    expect(getPlaybackSnapshot().state.duration).toBe(12);
    expect(play).toHaveBeenCalledExactlyOnceWith(0);
    expect(getPlaybackSnapshot().state.status).toBe("playing");
  });

  it("restores each string ensemble voice after pizzicato during playback and seeks", async () => {
    const input = score();
    delete input.soundProfile;
    const part = input.parts[0]!;
    part.name = "Violin";
    part._x = {
      viritura: {
        initialInstrument: "violin",
        instruments: { violin: { instrumentId: "strings.violin", midiProgram: 40 } },
      },
    };
    for (const [index, measure] of part.measures.entries()) {
      delete measure.instrumentChanges;
      if (index > 0) {
        measure.expressions = [
          {
            text: textContentFromPlain(index === 1 ? "pizz." : "arco"),
            position: { fraction: [0, 1] },
          },
        ];
      }
    }
    await publish(input);
    act(() => {
      actions().stop();
      actions().setSelectionPartIds(null);
      if (getPlaybackSnapshot().state.countInEnabled) actions().toggleCountIn();
      if (getPlaybackSnapshot().state.metronomeEnabled) actions().toggleMetronome();
    });
    await act(async () => {
      await actions().play();
    });
    const voices = synths.flatMap(({ synth }) =>
      [...new Map(synth.programChange.mock.calls).entries()]
        .filter(([, program]) => [40, 48, 49].includes(program))
        .map(([channel, program]) => ({ synth, channel, program })),
    );
    expect(voices.map(({ program }) => program).sort()).toEqual([40, 48, 49]);

    for (const { synth } of synths) synth.sendMessage.mockClear();
    await act(async () => {
      for (const synth of synths) {
        Object.defineProperty(synth.context, "currentTime", { value: synth.context.currentTime + 2 });
      }
      await vi.advanceTimersByTimeAsync(30);
    });
    for (const { synth, channel } of voices) {
      expect(synth.sendMessage).toHaveBeenCalledWith([0xc0 | channel, 45], 0, { time: expect.any(Number) });
    }
    for (const { synth } of synths) synth.sendMessage.mockClear();
    await act(async () => {
      for (const synth of synths) {
        Object.defineProperty(synth.context, "currentTime", { value: synth.context.currentTime + 2 });
      }
      await vi.advanceTimersByTimeAsync(30);
    });
    for (const { synth, channel, program } of voices) {
      expect(synth.sendMessage).toHaveBeenCalledWith([0xc0 | channel, program], 0, { time: expect.any(Number) });
    }

    for (const [time, pizz] of [
      [2.5, true],
      [4.5, false],
    ] as const) {
      act(() => actions().seek(time));
      for (const { synth, channel, program } of voices) {
        expect(synth.programChange.mock.calls.filter(([ch]) => ch === channel).at(-1)).toEqual([
          channel,
          pizz ? 45 : program,
        ]);
      }
    }
  });

  it("previews the selected bar's timbre and layers while preserving sounding MIDI", async () => {
    await publish(score());
    await act(async () => {
      await actions().previewNote(72, 0, 80, 400, undefined, { measureIndex: 1 });
    });
    expect(soundingPrograms()).toContainEqual({ program: 72, note: 72 });
    clearNotes();
    await act(async () => {
      await actions().previewNote(72, 0, 80, 400, undefined, { measureIndex: 2 });
    });
    expect(soundingPrograms()).toContainEqual({ program: 40, note: 72 });
    expect(soundingPrograms().length).toBeGreaterThan(1);
    clearNotes();
    await act(async () => {
      await actions().previewNote(72, 0, 80, 400, undefined, { measureIndex: 0 });
    });
    expect(soundingPrograms()).toContainEqual({ program: 58, note: 72 });
  });

  it("uses a selected bar's default program for held entry previews", async () => {
    await publish(score());
    await act(async () => {
      await actions().previewPartNoteOn(72, 0, 80, { measureIndex: 1 });
    });
    expect(soundingPrograms()).toContainEqual({ program: 72, note: 72 });
    act(() => actions().previewInstrumentNoteOff(72));
    await act(async () => {
      await actions().previewPartNoteOn(72, 0, 80, { measureIndex: 0 });
    });
    expect(soundingPrograms()).toContainEqual({ program: 58, note: 72 });
    act(() => actions().previewInstrumentNoteOff(72));
  });
  it("preloads assigned initial sound and defaults/layers, then routes seeks and rewinds", async () => {
    await publish(score());
    act(() => {
      actions().stop();
      actions().setSelectionPartIds(null);
      if (getPlaybackSnapshot().state.countInEnabled) actions().toggleCountIn();
      if (getPlaybackSnapshot().state.metronomeEnabled) actions().toggleMetronome();
    });
    await act(async () => {
      await actions().play();
    });
    expect(soundingPrograms()).toMatchObject([{ program: 58, note: 72 }]);
    clearNotes();
    act(() => actions().seek(2));
    expect(soundingPrograms().every(({ program, note }) => program === 72 && note === 72)).toBe(true);
    expect(soundingPrograms().length).toBeGreaterThan(0);
    clearNotes();
    act(() => actions().seek(4));
    expect(soundingPrograms()).toContainEqual({ program: 40, note: 72 });
    expect(soundingPrograms().length).toBeGreaterThan(1);
    clearNotes();
    act(() => actions().seek(0));
    expect(soundingPrograms().every(({ program }) => program === 58)).toBe(true);
  });

  it("rebuilds timbre routing when a change is edited with the same part IDs", async () => {
    const input = score();
    await publish(input);
    act(() => actions().seek(2));
    await act(async () => {
      await actions().play();
    });
    expect(soundingPrograms()).toContainEqual({ program: 72, note: 72 });
    const updated = structuredClone(input);
    updated.parts[0]!.measures[1]!.instrumentChanges = [{ instrument: "violin" }];
    await publish(updated);
    clearNotes();
    act(() => actions().seek(2));
    await act(async () => {
      await actions().play();
    });
    expect(soundingPrograms()).toContainEqual({ program: 40, note: 72 });
    expect(soundingPrograms().some(({ program }) => program === 72)).toBe(false);
  });

  it("keeps the loaded timeline for edits outside playback inputs and reloads for note edits", async () => {
    const input = score();
    await publish(input);
    await act(async () => {
      await actions().play();
    });
    const load = vi.spyOn(PlaybackEngine.prototype, "loadTimeline");
    await publish({ ...input, mixer: { channels: { wind: { muted: true } } } });
    expect(load).not.toHaveBeenCalled();
    expect(getPlaybackSnapshot().state.status).toBe("playing");

    const edited = { ...input, parts: [structuredClone(input.parts[0]!)] };
    edited.parts[0]!.measures[0]!.sequences[0]!.content.pop();
    await publish(edited);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it("keeps the sampler graph a cold preview builds when a note deletion lands during the build", async () => {
    const input = score();
    await publish(input);
    const create = vi.mocked(Sf2Synth.create);
    const build = create.getMockImplementation()!;
    let finishBuild!: () => void;
    const gate = new Promise<void>((resolve) => (finishBuild = resolve));
    create.mockImplementationOnce(async (...args) => {
      await gate;
      return build(...args);
    });
    let preview!: Promise<void>;
    act(() => {
      preview = Promise.resolve(actions().previewNote(72, 0, 80, 400, undefined, { measureIndex: 0 }));
    });
    const edited = { ...input, parts: [structuredClone(input.parts[0]!)] };
    edited.parts[0]!.measures[0]!.sequences[0]!.content.pop();
    await publish(edited, undefined, false);
    finishBuild();
    await act(async () => {
      await preview;
      await vi.advanceTimersByTimeAsync(SCORE_CHANGE_DEBOUNCE_MS);
    });
    const built = create.mock.calls.length;
    clearNotes();

    await act(async () => {
      await actions().previewNote(72, 0, 80, 400, undefined, { measureIndex: 0 });
    });
    expect(create).toHaveBeenCalledTimes(built);
    expect(soundingPrograms()).toContainEqual({ program: 58, note: 72 });
  });

  it("keeps the sampler graph across a pitch edit, a note deletion and an insertion", async () => {
    const input = score();
    await publish(input);
    await act(async () => {
      await actions().play();
    });
    act(() => actions().stop());
    const create = vi.mocked(Sf2Synth.create);
    const built = create.mock.calls.length;

    const pitched = { ...input, parts: [structuredClone(input.parts[0]!)] };
    Object.assign(pitched.parts[0]!.measures[0]!.sequences[0]!.content[0]!, {
      notes: [{ pitch: { step: "D", octave: 5 } }],
    });
    await publish(pitched);
    clearNotes();
    await act(async () => {
      await actions().play();
    });
    expect(create).toHaveBeenCalledTimes(built);
    expect(soundingPrograms()).toContainEqual({ program: 58, note: 74 });
    act(() => actions().stop());

    const deleted = { ...pitched, parts: [structuredClone(pitched.parts[0]!)] };
    deleted.parts[0]!.measures[0]!.sequences[0]!.content.pop();
    await publish(deleted);
    clearNotes();
    await act(async () => {
      await actions().play();
    });
    expect(create).toHaveBeenCalledTimes(built);
    expect(soundingPrograms()).toContainEqual({ program: 58, note: 74 });
    act(() => actions().stop());

    const inserted = { ...deleted, parts: [structuredClone(deleted.parts[0]!)] };
    inserted.parts[0]!.measures[0]!.sequences[0]!.content.unshift({
      type: "event",
      duration: { base: "quarter" },
      notes: [{ pitch: { step: "E", octave: 5 } }],
    });
    await publish(inserted);
    clearNotes();
    await act(async () => {
      await actions().play();
    });
    expect(create).toHaveBeenCalledTimes(built);
    expect(soundingPrograms()).toContainEqual({ program: 58, note: 76 });
  });

  it("keeps the sampler graph when deleting a note removes a glissando lane", async () => {
    const input = score();
    input.parts[0]!.measures.forEach((measure, m) =>
      measure.sequences[0]!.content.forEach((item, i) => Object.assign(item, { id: `e${m}-${i}` })),
    );
    const content = input.parts[0]!.measures[0]!.sequences[0]!.content;
    content[0] = {
      ...content[0]!,
      id: "from",
      glissandos: [{ target: "to", style: "straight" }],
    } as (typeof content)[0];
    content[1] = { ...content[1]!, id: "to", notes: [{ pitch: { step: "E", octave: 5 } }] } as (typeof content)[1];
    await publish(input);
    await act(async () => {
      await actions().play();
    });
    act(() => actions().stop());
    const create = vi.mocked(Sf2Synth.create);
    const built = create.mock.calls.length;

    const edited = { ...input, parts: [structuredClone(input.parts[0]!)] };
    edited.parts[0]!.measures[0]!.sequences[0]!.content[1] = {
      type: "event",
      id: "to",
      duration: { base: "quarter" },
      rest: {},
    };
    await publish(edited);
    clearNotes();
    await act(async () => {
      await actions().play();
    });
    expect(create).toHaveBeenCalledTimes(built);
    expect(soundingPrograms()).toContainEqual({ program: 58, note: 72 });
    act(() => actions().stop());

    // Undo restores a lane the kept graph still has; a new glissando needs one.
    await publish(input);
    expect(create).toHaveBeenCalledTimes(built);
    const added = structuredClone(input);
    Object.assign(added.parts[0]!.measures[0]!.sequences[0]!.content[2]!, {
      glissandos: [{ target: "e0-3", style: "straight" }],
    });
    await publish(added);
    await act(async () => {
      await actions().play();
    });
    expect(create.mock.calls.length).toBeGreaterThan(built);
  });

  it("plays an edit published moments before Play instead of the previous timeline", async () => {
    const input = score();
    await publish(input);
    const updated = structuredClone(input);
    updated.parts[0]!.measures[1]!.instrumentChanges = [{ instrument: "violin" }];
    await publish(updated, undefined, false);
    act(() => actions().seek(2));
    await act(async () => {
      await actions().play();
    });
    expect(soundingPrograms()).toContainEqual({ program: 40, note: 72 });
    expect(soundingPrograms().some(({ program }) => program === 72)).toBe(false);
  });

  it("keeps changing parts on browser samplers in native mode instead of claiming unsupported host routing", async () => {
    const host = nativeTransport();
    await publish(score(), host);
    act(() => actions().seek(2));
    await act(async () => {
      await actions().play();
    });
    expect(host.prepare).toHaveBeenCalled();
    expect(host.prepare.mock.calls.at(-1)![1]).toEqual({ vstParts: [], sf2Parts: [] });
    expect(soundingPrograms()).toContainEqual({ program: 72, note: 72 });
    expect(synths.flatMap(({ connectDryChannel }) => vi.mocked(connectDryChannel).mock.calls)).toEqual([]);
  });

  it("stops and refuses a stale timeline after an invalid instrument reference is published", async () => {
    const input = score();
    await publish(input);
    await act(async () => {
      await actions().play();
    });
    clearNotes();
    const invalid = structuredClone(input);
    invalid.parts[0]!.measures[1]!.instrumentChanges = [{ instrument: "missing" }];
    await publish(invalid);
    expect(getPlaybackSnapshot().state.status).toBe("stopped");
    expect(getPlaybackSnapshot().state.duration).toBe(0);
    await act(async () => {
      await actions().play();
    });
    expect(soundingPrograms()).toEqual([]);
    expect(console.warn).toHaveBeenCalled();
    expect(console.error).toHaveBeenCalled();
    vi.mocked(console.warn).mockClear();
    vi.mocked(console.error).mockClear();
  });
});

describe("click-only release", () => {
  it("tears down every score instrument and suspends the score graph, then rebuilds on play", async () => {
    await publish(score());
    act(() => {
      actions().setSelectionPartIds(null);
      if (getPlaybackSnapshot().state.countInEnabled) actions().toggleCountIn();
      if (getPlaybackSnapshot().state.metronomeEnabled) actions().toggleMetronome();
    });
    await act(async () => {
      await actions().play();
    });
    const built = [...synths];
    expect(built.length).toBeGreaterThan(0);
    const device = built[0]!.context as unknown as ChordTestDevice;

    await act(async () => {
      await actions().releaseAudio();
    });

    expect(getPlaybackSnapshot().state.status).toBe("stopped");
    for (const synth of built) expect(synth.destroy).toHaveBeenCalledOnce();
    expect(device.suspend).toHaveBeenCalledOnce();
    expect(device.state).toBe("suspended");

    await act(async () => {
      await actions().play();
    });
    expect(synths.length).toBeGreaterThan(built.length);
    expect(device.state).toBe("running");
  });

  it("releases the native host", async () => {
    const host = nativeTransport();
    await publish(score(), host);
    await act(async () => {
      await actions().releaseAudio();
    });
    expect(host.release).toHaveBeenCalledOnce();
  });
});
