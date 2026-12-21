import { describe, expect, it } from "vitest";
import type { LayoutStaff, Part, Performer, Score } from "@viritura/core";
import {
  buildPerformerRoster,
  doublingPartOnStaff,
  groupStaffSourcesByPerformer,
  isSinglePlayerLayout,
  performerDisplayName,
  renamePerformer,
} from "../performerRoster";

function part(id: string, name: string): Part {
  return { id, name, measures: [] } as unknown as Part;
}

const parts = [part("fl", "Flute 2"), part("ob", "Oboe"), part("picc", "Piccolo"), part("hn", "Horn")];
const doubling: Performer = { parts: ["fl", "picc"] };
const roster: Pick<Score, "parts" | "performers"> = { parts, performers: [doubling] };

function staff(...ids: string[]): LayoutStaff {
  return { sources: ids.map((id) => ({ part: id })) } as LayoutStaff;
}

describe("buildPerformerRoster", () => {
  it("nests a performer's parts in one entry and keeps other parts as plain rows", () => {
    const entries = buildPerformerRoster(roster);
    expect(entries.map((entry) => (entry.kind === "performer" ? entry.parts.map((p) => p.id) : entry.part.id))).toEqual(
      [["fl", "picc"], "ob", "hn"],
    );
    expect(entries[0]).toMatchObject({ kind: "performer", performer: doubling, performerIndex: 0 });
  });

  it("names an unnamed performer after its instruments", () => {
    expect(performerDisplayName(doubling, [parts[0]!, parts[2]!])).toBe("Flute 2 / Piccolo");
    expect(performerDisplayName({ ...doubling, name: "Flute 2" }, [parts[0]!, parts[2]!])).toBe("Flute 2");
  });
});

describe("renamePerformer", () => {
  it("sets a name and removes it again when cleared", () => {
    const score = { ...roster } as Score;
    const named = renamePerformer(score, 0, { name: " Horn ", shortName: "Hn." });
    expect(named.performers?.[0]).toMatchObject({ name: "Horn", shortName: "Hn." });
    expect(renamePerformer(named, 0, { name: "" }).performers?.[0]).not.toHaveProperty("name");
  });
});

describe("staff sources", () => {
  it("offers only a performer's other part as a removable doubling", () => {
    expect(doublingPartOnStaff(roster, staff("fl", "picc"), 1)).toBe("picc");
    expect(doublingPartOnStaff(roster, staff("fl", "ob"), 1)).toBeUndefined();
  });

  it("groups a condensed staff's sources by player", () => {
    const groups = groupStaffSourcesByPerformer(roster, staff("fl", "picc", "ob").sources);
    expect(groups.map((group) => [group.performer, group.sources.map((entry) => entry.index)])).toEqual([
      [doubling, [0, 1]],
      [undefined, [2]],
    ]);
  });

  it("treats a layout of one performer's parts as a single player", () => {
    expect(isSinglePlayerLayout(roster, new Set(["fl", "picc"]))).toBe(true);
    expect(isSinglePlayerLayout(roster, new Set(["fl", "ob"]))).toBe(false);
  });
});
