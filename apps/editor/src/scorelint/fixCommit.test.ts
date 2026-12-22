import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { parseMnx, serializeMnx } from "@viritura/format";
import { buildFixCommit } from "./fixCommit";
import {
  isApplicableProposal,
  parseProposalSet,
  proposalsByFinding,
  type FixProposal,
  type PatchOperation,
} from "./proposals";

const source = JSON.parse(readFileSync(resolve(__dirname, "../../../../mnx/upstream/examples/beams.mnx"), "utf8"));
const score = parseMnx(source);
const wire = serializeMnx(score);

function proposal(id: string, patch: PatchOperation[]): FixProposal {
  return {
    id,
    ruleId: "rhythm/beam-boundary",
    severity: "warning",
    message: id,
    description: "Break the beam",
    location: { selector: "/parts/0/measures/0/beams/0" },
    patch,
  };
}

const splitBeam = proposal("split", [
  { op: "replace", path: "/parts/0/measures/0/beams/0", value: { events: ["ev1", "ev2"] } },
  { op: "add", path: "/parts/0/measures/0/beams/1", value: { events: ["ev3", "ev4"] } },
]);
const respell = proposal("respell", [
  {
    op: "replace",
    path: "/parts/0/measures/1/sequences/0/content/0/notes/0/pitch",
    value: { step: "B", octave: 4, alter: 1 },
  },
]);

describe("buildFixCommit", () => {
  it("replaces only the touched measures with beam and voice patches", () => {
    const commit = buildFixCommit(score, wire, [splitBeam, respell]);
    expect(commit.patches.map((patch) => patch.kind).toSorted()).toEqual(["setPartMeasureField", "setSequenceContent"]);
    expect(commit.affectedMeasures).toEqual({ start: 0, end: 1 });
    const [measure0, measure1] = commit.proposed.parts[0]!.measures;
    expect(measure0!.beams!.map((beam) => beam.events)).toEqual([
      ["ev1", "ev2"],
      ["ev3", "ev4"],
      ["ev5", "ev6", "ev7", "ev8"],
    ]);
    expect(measure0!.sequences).toBe(score.parts[0]!.measures[0]!.sequences);
    const event = measure1!.sequences[0]!.content[0];
    expect(event?.type === "event" && event.notes?.[0]?.pitch).toMatchObject({ step: "B", alter: 1 });
    expect(score.parts[0]!.measures[0]!.beams).toHaveLength(2);
  });

  it("rejects edits outside a part measure and patches that do not fit the analyzed snapshot", () => {
    expect(() =>
      buildFixCommit(score, wire, [proposal("global", [{ op: "remove", path: "/global/measures/0" }])]),
    ).toThrow(/outside a part measure/);
    expect(() =>
      buildFixCommit(score, wire, [proposal("missing", [{ op: "remove", path: "/parts/0/measures/0/beams/9" }])]),
    ).toThrow(/out of range/);
  });

  it("validates the patched measures before anything is committed", () => {
    const broken = proposal("broken", [
      { op: "replace", path: "/parts/0/measures/0/beams/0", value: { events: "ev1" } },
    ]);
    expect(() => buildFixCommit(score, wire, [broken])).toThrow(/beams/);
  });
});

describe("proposal sets", () => {
  it("accepts version 1 MNX sets, rejects other operations, and pairs proposals with findings", () => {
    const set = { schemaVersion: 1, kind: "scorelint-fix-proposals", source: { format: "mnx", sha256: "abc" } };
    const parsed = parseProposalSet(JSON.stringify({ ...set, proposals: [splitBeam] }));
    expect(parsed.sha256).toBe("abc");
    const move = { ...splitBeam, patch: [{ op: "move", from: "/a", path: "/b" }] };
    expect(() => parseProposalSet(JSON.stringify({ ...set, proposals: [move] }))).toThrow(/unsupported/);
    expect(() => parseProposalSet(JSON.stringify({ ...set, schemaVersion: 2, proposals: [] }))).toThrow();
    const finding = {
      ruleId: splitBeam.ruleId,
      severity: splitBeam.severity,
      message: "split",
      location: splitBeam.location,
    };
    const other = { ...finding, message: "unrelated" };
    expect([...proposalsByFinding([finding, other], parsed.proposals)]).toEqual([[finding, splitBeam]]);
    // A level changed by project config is a different finding from the one the fix was proposed for.
    expect(proposalsByFinding([{ ...finding, severity: "error" }], parsed.proposals).size).toBe(0);
  });

  it("offers only fixes Viritura can apply as measure beam and voice content edits", () => {
    const addVoice = proposal("add-voice", [
      { op: "add", path: "/parts/0/measures/0/sequences/1", value: { content: [] } },
    ]);
    const measureField = proposal("time", [{ op: "add", path: "/parts/0/measures/0/clefs", value: [] }]);
    expect([splitBeam, respell, addVoice, measureField].map(isApplicableProposal)).toEqual([true, true, false, false]);
    const finding = ({ ruleId, severity, message, location }: FixProposal) => ({ ruleId, severity, message, location });
    const paired = proposalsByFinding([finding(splitBeam), finding(addVoice)], [splitBeam, addVoice]);
    expect([...paired.values()]).toEqual([splitBeam]);
  });
});
