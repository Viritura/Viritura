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

  it("omits the key for single-key transposing instruments", () => {
    expect(
      names([
        part("Alto Saxophone", 9, "wind.reed.saxophone.alto"),
        part("Bass Clarinet", 14, "wind.reed.clarinet.bass"),
        part("Clarinet", 2, "wind.reed.clarinet.bflat"),
      ]),
    ).toEqual(["Alto Saxophone", "Bass Clarinet", "Clarinet in B♭"]);
  });

  it("keeps the transposing rule for unknown instruments", () => {
    expect(names([part("Trumpet", 2), part("Trumpet", 0)])).toEqual(["Trumpet in B♭", "Trumpet"]);
  });

  it("uses the initial doubling definition's identity", () => {
    const doubling = part("Trumpet", 0, "wind.flutes.flute", {
      _x: {
        viritura: {
          instrumentId: "wind.flutes.flute",
          instruments: { tpt: { instrumentId: "brass.trumpet.c" } },
          initialInstrument: "tpt",
        },
      },
    });
    expect(names([doubling])).toEqual(["Trumpet in C"]);
  });

  it("lets the part override the convention", () => {
    expect(
      names([
        part("Flute", 0, "wind.flutes.flute", { transpositionInName: "show" }),
        part("Clarinet", 2, "wind.reed.clarinet.bflat", { transpositionInName: "hide" }),
        part("Trumpet", 0, "brass.trumpet.c", { transpositionInName: "auto" }),
      ]),
    ).toEqual(["Flute in C", "Clarinet", "Trumpet in C"]);
  });

  it("matches the engine's convention table", () => {
    const rust = readFileSync(
      fileURLToPath(new URL("../../../../engine/viritura-engine/src/layout/page/key_in_name.rs", import.meta.url)),
      "utf8",
    );
    const table = [...rust.matchAll(/\("([a-z.-]+)", (true|false)\)/g)].map(
      ([, prefix, show]) => [prefix, show === "true"] as const,
    );
    expect(table).toEqual(TRANSPOSITION_IN_NAME_CONVENTIONS);
  });
});
