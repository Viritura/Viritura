import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { parseMnx } from "../mnx/parser";
import { serializeMnx } from "../mnx/serializer";
import { validateRawScore } from "../mnx/validator";

const upstream = (name: string): Record<string, unknown> =>
  JSON.parse(readFileSync(resolve(__dirname, "../../../../mnx/upstream/examples", name), "utf8")) as Record<
    string,
    unknown
  >;

const whole = (step: string) => ({
  content: [{ type: "event", duration: { base: "whole" }, notes: [{ pitch: { step, octave: 5 } }] }],
});
const rest = { content: [], fullMeasure: { visualDuration: { base: "whole" } } };
const at = (measure: string) => ({ measure, position: { fraction: [0, 1] } });

function doubling(overrides: { performer?: Record<string, unknown>; piccolo?: unknown[] } = {}) {
  return {
    mnx: { version: 1 },
    global: { measures: [{ id: "m1", time: { count: 4, unit: 4 } }, { id: "m2" }] },
    parts: [
      { id: "fl", name: "Flute", measures: [{ sequences: [whole("C")] }, { sequences: [rest] }] },
      {
        id: "picc",
        name: "Piccolo",
        transposition: { interval: { halfSteps: -12, staffDistance: -7 } },
        measures: (overrides.piccolo ?? [rest, whole("D")]).map((sequence) => ({ sequences: [sequence] })),
      },
    ],
    performers: [
      {
        id: "player",
        name: "Flute / Piccolo",
        parts: ["fl", "picc"],
        instrumentChanges: [
          { part: "fl", location: at("m1") },
          { part: "picc", location: at("m2") },
        ],
        ...overrides.performer,
      },
    ],
  };
}

function errors(document: unknown): string[] {
  const result = validateRawScore(document);
  return result.ok ? [] : result.errors.map((error) => `${error.pointer} ${error.keyword}`);
}

describe("native performers", () => {
  it.each(["instrument-doubling.mnx", "multi-percussion.mnx"])("validates and round-trips upstream %s", (name) => {
    const source = upstream(name);
    expect(errors(source)).toEqual([]);
    const serialized = serializeMnx(parseMnx(source)) as Record<string, unknown>;
    expect(serialized["performers"]).toEqual(
      (source["performers"] as Record<string, unknown>[]).map(({ _x, ...performer }) => performer),
    );
    expect(errors(serialized)).toEqual([]);
  });

  it("parses performers into the score model", () => {
    expect(parseMnx(doubling()).performers).toEqual([
      {
        id: "player",
        name: "Flute / Piccolo",
        parts: ["fl", "picc"],
        instrumentChanges: [
          { part: "fl", location: { measure: "m1", position: { fraction: [0, 1] } } },
          { part: "picc", location: { measure: "m2", position: { fraction: [0, 1] } } },
        ],
      },
    ]);
  });

  it("accepts a label ref targeting a performer", () => {
    const source = {
      ...doubling(),
      layouts: [
        {
          id: "full",
          content: [{ type: "staff", labelRef: { target: "player" }, sources: [{ part: "fl" }, { part: "picc" }] }],
        },
      ],
    };
    expect(errors(source)).toEqual([]);
    expect(errors({ ...source, performers: [{ ...doubling().performers[0], id: "other" }] })).toContain(
      "/layouts/0/content/0/labelRef/target reference",
    );
  });

  it("rejects broken performer references and change order", () => {
    expect(errors(doubling({ performer: { parts: ["fl", "missing"] } }))).toEqual(
      expect.arrayContaining(["/performers/0/parts/1 reference", "/performers/0/instrumentChanges/1/part reference"]),
    );
    expect(
      errors(
        doubling({
          performer: {
            instrumentChanges: [
              { part: "fl", location: at("m2") },
              { part: "picc", location: at("m1") },
            ],
          },
        }),
      ),
    ).toEqual(
      expect.arrayContaining([
        "/performers/0/instrumentChanges/0/location initialChange",
        "/performers/0/instrumentChanges/1/location order",
      ]),
    );
    expect(
      errors({
        ...doubling(),
        performers: [doubling().performers[0], { parts: ["picc", "fl"] }],
      }),
    ).toContain("/performers/0/parts/0 exclusivePerformer");
  });

  it("rejects notes in a part while its performer plays another part", () => {
    expect(errors(doubling({ piccolo: [whole("E"), whole("D")] }))).toEqual(["/parts/1/measures/0 inactivePart"]);
  });

  it("rejects the superseded single-part doubling extension", () => {
    const legacy = doubling();
    const flute = legacy.parts[0] as Record<string, unknown>;
    flute["_x"] = {
      viritura: {
        instrumentId: "wind.flutes.flute",
        initialInstrument: "fl",
        instruments: { fl: { instrumentId: "wind.flutes.flute" } },
      },
    };
    expect(validateRawScore(legacy).ok).toBe(false);

    const measureChange = doubling();
    const measure = (measureChange.parts[0]!.measures as Record<string, unknown>[])[1]!;
    measure["_x"] = {
      viritura: { instrumentChanges: [{ transposition: { interval: { halfSteps: 9, staffDistance: 5 } } }] },
    };
    expect(validateRawScore(measureChange).ok).toBe(false);
  });

  it("round-trips performer label settings and preserves legacy instrument text", () => {
    const settings = {
      showChangeLabel: false,
      showAdvanceReminder: true,
      changeLabelName: "short",
      changeLabelTemplate: "Muta in {instrument}",
      changeReminderTemplate: "To {instrument}",
    };
    const source = doubling({
      performer: { _x: { viritura: settings } },
    });
    (source.parts[1] as Record<string, unknown>)["_x"] = {
      viritura: { changeLabelText: "Muta in Picc.", changeReminderText: "To Picc." },
    };
    expect(errors(source)).toEqual([]);
    const score = parseMnx(source);
    expect(score.performers?.[0]).toMatchObject(settings);
    expect(score.parts[1]).toMatchObject({ changeLabelText: "Muta in Picc.", changeReminderText: "To Picc." });
    const serialized = serializeMnx(score) as typeof source;
    expect(serialized.performers[0]!["_x"]).toEqual({
      viritura: settings,
    });
    expect((serialized.parts[1] as Record<string, unknown>)["_x"]).toMatchObject({
      viritura: { changeLabelText: "Muta in Picc.", changeReminderText: "To Picc." },
    });
    expect(errors(serialized)).toEqual([]);
  });

  it("rejects per-instrument visibility and unknown performer extension fields", () => {
    const perPart = doubling();
    (perPart.parts[1] as Record<string, unknown>)["_x"] = {
      viritura: { instrumentChangeLabels: { showChangeLabel: false } },
    };
    expect(validateRawScore(perPart).ok).toBe(false);
    expect(validateRawScore(doubling({ performer: { _x: { viritura: { changeLabelText: "Picc." } } } })).ok).toBe(
      false,
    );
  });
});
