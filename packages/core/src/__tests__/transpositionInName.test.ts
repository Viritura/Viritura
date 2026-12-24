import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import type { Part } from "../model/part";
import { resolvePartDisplayNames } from "../partDisplay";
import { TRANSPOSITION_IN_NAME_CONVENTIONS } from "../transpositionInName";

function part(name: string, halfSteps: number, instrumentId?: string, extra: Partial<Part> = {}): Part {
  return {
    name,
    measures: [],
    ...(halfSteps ? { transposition: { interval: { halfSteps, staffDistance: 0 } } } : {}),
    ...(instrumentId ? { _x: { viritura: { instrumentId } } } : {}),
    ...extra,
  };
}

const names = (parts: Part[]) => resolvePartDisplayNames(parts).map((info) => info.displayName);

describe("transpositionInName", () => {
  it("states C for instruments built in several keys", () => {
    expect(names([part("Trumpet", 0, "brass.trumpet.c"), part("Horn", 0, "brass.french-horn")])).toEqual([
      "Trumpet in C",
      "Horn in C",
    ]);
  });

  it("does not repeat a key the authored name already states", () => {
    const keyed = part("Clarinet in B♭", 2, "wind.reed.clarinet.bflat", { shortName: "Cl. in B♭" });
    const infos = resolvePartDisplayNames([keyed, { ...keyed }]);
    expect(infos.map((info) => [info.displayName, info.displayShortName])).toEqual([
      ["Clarinet in B♭ 1", "Cl. in B♭ 1"],
      ["Clarinet in B♭ 2", "Cl. in B♭ 2"],
    ]);
    expect(names([part("Violin", 7)])).toEqual(["Violin in F"]);
  });

  it("omits the usual key for instruments with a conventional default", () => {
    expect(
      names([
        part("Alto Saxophone", 9, "wind.reed.saxophone.alto"),
        part("Bass Clarinet", 14, "wind.reed.clarinet.bass"),
        part("Clarinet", 2, "wind.reed.clarinet.bflat"),
      ]),
    ).toEqual(["Alto Saxophone", "Bass Clarinet", "Clarinet in B♭"]);
  });

  it.each([
    ["Bass Clarinet", "wind.reed.clarinet.bass.a", 15, "A"],
    ["Alto Saxophone", "wind.reed.saxophone.alto", 2, "B♭"],
    ["Tenor Saxophone", "wind.reed.saxophone.tenor", 12, "C"],
    ["Alto Flute", "wind.flutes.flute.alto", 0, "C"],
    ["English Horn", "wind.reed.english-horn", 9, "E♭"],
    ["Flugelhorn", "brass.flugelhorn", 0, "C"],
    ["Euphonium", "brass.euphonium", 14, "B♭"],
  ])("states an unusual key for %s", (name, instrumentId, halfSteps, key) => {
    const [info] = resolvePartDisplayNames([part(name, halfSteps, instrumentId, { shortName: "Inst." })]);
    expect(info).toMatchObject({
      displayName: `${name} in ${key}`,
      displayShortName: `Inst. in ${key}`,
      keySuffix: `in ${key}`,
    });
  });

  it.each([
    ["brass.baritone-horn", 2],
    ["brass.euphonium", 0],
    ["brass.flugelhorn", 2],
    ["wind.flutes.flute", 0],
    ["wind.flutes.flute.piccolo", -12],
    ["wind.flutes.flute.bass", 12],
    ["wind.flutes.flute.alto", 5],
    ["wind.reed.clarinet.alto", 9],
    ["wind.reed.clarinet.bass", 14],
    ["wind.reed.clarinet.contra-alto", 21],
    ["wind.reed.clarinet.contrabass", 26],
    ["wind.reed.english-horn", 7],
    ["wind.reed.oboe-da-caccia", 7],
    ["wind.reed.oboe-damore", 3],
    ["wind.reed.saxophone.sopranino", -3],
    ["wind.reed.saxophone.soprano", 2],
    ["wind.reed.saxophone.alto", 9],
    ["wind.reed.saxophone.tenor", 14],
    ["wind.reed.saxophone.baritone", 21],
    ["wind.reed.saxophone.bass", 26],
    ["wind.reed.saxophone.contrabass", 33],
  ])("omits only the default key for %s", (instrumentId, halfSteps) => {
    expect(names([part("Instrument", halfSteps, instrumentId)])).toEqual(["Instrument"]);
    expect(names([part("Instrument", halfSteps + 1, instrumentId)])[0]).toContain(" in ");
  });

  it("keeps the transposing rule for unknown instruments", () => {
    expect(names([part("Trumpet", 2), part("Trumpet", 0)])).toEqual(["Trumpet in B♭", "Trumpet"]);
  });

  it("lets the part override the convention", () => {
    expect(
      names([
        part("Flute", 0, "wind.flutes.flute", { transpositionInName: "show" }),
        part("Clarinet", 2, "wind.reed.clarinet.bflat", { transpositionInName: "hide" }),
        part("Trumpet", 0, "brass.trumpet.c", { transpositionInName: "auto" }),
        part("Bass Clarinet", 15, "wind.reed.clarinet.bass", { transpositionInName: "hide" }),
        part("Alto Flute", 5, "wind.flutes.flute.alto", { transpositionInName: "show" }),
      ]),
    ).toEqual(["Flute in C", "Clarinet", "Trumpet in C", "Bass Clarinet", "Alto Flute in G"]);
  });

  it("matches the engine's convention table", () => {
    const rust = readFileSync(
      fileURLToPath(new URL("../../../../engine/viritura-engine/src/layout/page/key_in_name.rs", import.meta.url)),
      "utf8",
    );
    const table = [...rust.matchAll(/\("([a-z.-]+)", (?:None|Some\("([^"]+)"\))\)/g)].map(
      ([, prefix, usualKey]) => [prefix, usualKey ?? null] as const,
    );
    expect(table).toEqual(TRANSPOSITION_IN_NAME_CONVENTIONS);
  });
});
