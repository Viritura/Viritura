import { describe, expect, it } from "vitest";
import { resolvePartDisplayNames, type Part, type Score } from "@viritura/core";
import { getCatalogInstrument } from "../score/InstrumentCatalog";
import { restMeasure } from "../score/performerMutations";
import {
  hasBarChange,
  performerChoices,
  removeBarInstrumentChange,
  switchToInstrument,
  switchToPart,
  switchToTuning,
} from "./barChanges";
import {
  instrumentChangeMenuState,
  removeSelectedBarInstrumentChange,
  switchSelectedBarInstrument,
} from "./changeMenu";

const note = (step: "C" | "D" | "E") => ({
  sequences: [
    {
      content: [
        {
          type: "event" as const,
          id: `e-${step}`,
          duration: { base: "whole" as const },
          notes: [{ pitch: { step, octave: 5 as const } }],
        },
      ],
    },
  ],
});

function flutePart(measures = [note("C"), note("D"), note("E")]): Part {
  return { id: "fl", name: "Flute", _x: { viritura: { instrumentId: "wind.flutes.flute" } }, measures };
}

function singleFlute(): Score {
  return {
    mnx: { version: 1 },
    global: { measures: [{ id: "m1" }, { id: "m2" }, { id: "m3" }] },
    parts: [flutePart()],
    layouts: [{ id: "full", content: [{ type: "staff", sources: [{ part: "fl" }] }] }],
  };
}

function flutePiccolo(): Score {
  return {
    ...singleFlute(),
    parts: [
      flutePart([note("C"), note("D"), restMeasure({})]),
      {
        id: "picc",
        name: "Piccolo",
        transposition: { interval: { halfSteps: -12, staffDistance: -7 } },
        _x: { viritura: { instrumentId: "wind.flutes.flute.piccolo" } },
        measures: [restMeasure({}), restMeasure({}), note("E")],
      },
    ],
    performers: [
      {
        parts: ["fl", "picc"],
        instrumentChanges: [
          { part: "fl", location: { measure: "m1", position: { fraction: [0, 1] } } },
          { part: "picc", location: { measure: "m3", position: { fraction: [0, 1] } } },
        ],
      },
    ],
    layouts: [{ id: "full", content: [{ type: "staff", sources: [{ part: "fl" }, { part: "picc" }] }] }],
  };
}

const stepsOf = (score: Score, id: string) =>
  score.parts
    .find((part) => part.id === id)!
    .measures.map((measure) => {
      const event = measure.sequences[0]?.content[0];
      return event && "notes" in event ? event.notes?.[0]?.pitch.step : "-";
    });

const BAR_2 = { partIndex: 0, measureIndex: 1 };

describe("bar instrument changes", () => {
  it("lists the player's instruments and switches to an existing one with the bar's content", () => {
    const score = flutePiccolo();
    expect(performerChoices(score, BAR_2)).toEqual([
      { partIndex: 0, displayName: "Flute", active: true },
      { partIndex: 1, displayName: "Piccolo", active: false },
    ]);

    const { score: next, error } = switchToPart(score, BAR_2, 1);
    expect(error).toBeUndefined();
    expect(next.performers?.[0]?.instrumentChanges?.map((change) => change.part)).toEqual(["fl", "picc"]);
    expect(stepsOf(next, "fl")).toEqual(["C", "-", "-"]);
    expect(stepsOf(next, "picc")).toEqual(["-", "D", "E"]);
    expect(hasBarChange(next, BAR_2)).toBe(true);
    expect(performerChoices(next, BAR_2).find((choice) => choice.active)?.partIndex).toBe(1);
    expect(switchToPart(next, BAR_2, 1).error).toMatch(/already plays/);
  });

  it("turns a single-instrument player into a performer when adding an instrument", () => {
    const { score, error } = switchToInstrument(
      singleFlute(),
      BAR_2,
      getCatalogInstrument("wind.flutes.flute.piccolo")!,
    );
    expect(error).toBeUndefined();
    const added = score.parts[1]!;
    expect(added._x?.viritura?.instrumentId).toBe("wind.flutes.flute.piccolo");
    // Piccolo is conventionally notated at written pitch even in concert scores.
    expect(added.transposition).toMatchObject({
      interval: { halfSteps: -12, staffDistance: -7 },
      prefersWrittenPitches: true,
    });
    expect(score.performers).toEqual([
      expect.objectContaining({
        parts: ["fl", added.id],
        instrumentChanges: [
          { part: "fl", location: { measure: "m1", position: { fraction: [0, 1] } } },
          { part: added.id, location: { measure: "m2", position: { fraction: [0, 1] } } },
        ],
      }),
    ]);
    expect(score.layouts?.[0]?.content[0]).toMatchObject({ sources: [{ part: "fl" }, { part: added.id }] });
    expect(stepsOf(score, added.id!)).toEqual(["-", "D", "E"]);
  });

  it("reuses the player's existing part for the same instrument and tuning", () => {
    const { score } = switchToInstrument(flutePiccolo(), BAR_2, getCatalogInstrument("wind.flutes.flute.piccolo")!);
    expect(score.parts.map((part) => part.id)).toEqual(["fl", "picc"]);
    expect(stepsOf(score, "picc")).toEqual(["-", "D", "E"]);
  });

  it("blocks instruments with another staff count or unpitched percussion", () => {
    const score = flutePiccolo();
    expect(switchToInstrument(score, BAR_2, getCatalogInstrument("keyboard.piano")!).error).toMatch(/staves/);
    const grand = { ...score.parts[1]!, staves: 2 };
    const blocked = { ...score, parts: [score.parts[0]!, grand] };
    expect(performerChoices(blocked, BAR_2)[1]?.blocked).toMatch(/staves/);
    expect(switchToPart(blocked, BAR_2, 1).error).toMatch(/staves/);
  });

  it("adds a horn crook as its own part and reuses it for the same tuning", () => {
    const horn: Score = {
      ...singleFlute(),
      parts: [
        {
          ...flutePart(),
          id: "hn",
          name: "Horn",
          transposition: { interval: { halfSteps: 7, staffDistance: 4 } },
          _x: { viritura: { instrumentId: "brass.french-horn" } },
        },
      ],
      layouts: [{ id: "full", content: [{ type: "staff", sources: [{ part: "hn" }] }] }],
    };
    const eFlat = { interval: { halfSteps: 9, staffDistance: 5 } };
    const { score, error } = switchToTuning(horn, BAR_2, eFlat);
    expect(error).toBeUndefined();
    expect(score.parts[1]).toMatchObject({ name: "Horn", transposition: eFlat });
    expect(score.parts[1]?._x?.viritura?.instrumentId).toBe("brass.french-horn");
    expect(resolvePartDisplayNames(score.parts).map((name) => name.displayName)).toEqual(["Horn in F", "Horn in E♭"]);

    const later = switchToPart(score, { partIndex: 0, measureIndex: 2 }, 0).score;
    const again = switchToTuning(later, { partIndex: 0, measureIndex: 2 }, eFlat);
    expect(again.error).toBeUndefined();
    expect(again.score.parts).toHaveLength(2);
  });

  it("removes a bar's change and returns the rest of the piece to the previous instrument", () => {
    const switched = switchToPart(flutePiccolo(), BAR_2, 1).score;
    const { score, error } = removeBarInstrumentChange(switched, BAR_2);
    expect(error).toBeUndefined();
    expect(hasBarChange(score, BAR_2)).toBe(false);
    // Switching at bar 2 absorbed the later piccolo change, so the flute plays on to the end.
    expect(stepsOf(score, "fl")).toEqual(["C", "D", "E"]);
    expect(stepsOf(score, "picc")).toEqual(["-", "-", "-"]);
    expect(removeBarInstrumentChange(score, BAR_2).error).toMatch(/no instrument change/);
  });

  it("lists the player's instruments for the submenu and switches with no dialog", () => {
    const selection = {
      kind: "measure",
      startPartIndex: 0,
      endPartIndex: 0,
      startStaffIndex: 0,
      endStaffIndex: 0,
      startMeasure: 1,
      endMeasure: 1,
    } as const;
    const score = flutePiccolo();
    expect(instrumentChangeMenuState(score, selection)).toEqual({
      choices: [
        { partIndex: 0, label: "Flute", active: true },
        { partIndex: 1, label: "Piccolo", active: false },
      ],
      canAddTuning: true,
      canRemoveChange: false,
    });
    const switched = switchSelectedBarInstrument(score, selection, 1)!.score;
    expect(instrumentChangeMenuState(switched, selection)).toMatchObject({
      choices: [{ active: false }, { active: true }],
      canRemoveChange: true,
    });
    const removed = removeSelectedBarInstrumentChange(switched, selection)!.score;
    expect(instrumentChangeMenuState(removed, selection)?.canRemoveChange).toBe(false);
    expect(instrumentChangeMenuState(score, { kind: "none" })).toBeUndefined();
  });
});

describe("upstream doubling routed by a staff change", () => {
  function upstream(): Score {
    const base = flutePiccolo();
    const at = (measure: string) => ({ measure, position: { fraction: [0, 1] as [number, number] } });
    return {
      ...base,
      parts: base.parts.map(({ _x: _identity, ...part }) => part),
      layouts: [{ id: "full", content: [{ type: "staff", id: "fl2", sources: [{ part: "fl" }] }] }],
      scores: [
        {
          name: "Score",
          layout: "full",
          pages: [
            {
              systems: [
                { measure: "m1", staffChanges: [{ staff: "fl2", start: at("m3"), sources: [{ part: "picc" }] }] },
              ],
            },
          ],
        },
      ],
    };
  }

  it("keeps the music, the staff, and the piccolo choice when switching back and forth", () => {
    const target = { partIndex: 1, measureIndex: 2 };
    const back = switchToPart(upstream(), target, 0);
    expect(back.error).toBeUndefined();
    expect(stepsOf(back.score, "fl")).toEqual(["C", "D", "E"]);
    expect(back.score.scores![0]!.pages![0]!.systems[0]!.staffChanges).toBeUndefined();
    expect(back.score.layouts![0]!.content[0]).toMatchObject({ sources: [{ part: "fl" }, { part: "picc" }] });
    expect(performerChoices(back.score, target).map((choice) => choice.displayName)).toEqual(["Flute", "Piccolo"]);

    const again = switchToInstrument(back.score, target, getCatalogInstrument("wind.flutes.flute.piccolo")!);
    expect(again.error).toBeUndefined();
    expect(again.score.parts.map((part) => part.id)).toEqual(["fl", "picc"]);
    expect(stepsOf(again.score, "fl")).toEqual(["C", "D", "-"]);
    expect(stepsOf(again.score, "picc")).toEqual(["-", "-", "E"]);
  });
});
