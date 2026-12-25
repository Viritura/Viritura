import type { DisplayList, RenderCommand } from "@viritura/renderer";
import { BEAM_TAG, EVENT_TAG, type InkMark, indexInk } from "./notationInk";

type Stem = Extract<RenderCommand, { type: "DrawLine" }>;
type Beam = Extract<RenderCommand, { type: "DrawPolygon" }>;

interface BeamEdge {
  members: [string, string];
  stems: [Stem, Stem];
  levels: Beam[];
}

interface BeamMarks {
  marks: Map<number, InkMark[]>;
  partMeasures: Set<string>;
}

function isStem(command: RenderCommand): command is Stem {
  return command.type === "DrawLine" && command.x1 === command.x2;
}

// Beam group numbers change when a group splits. Match the boundary by its
// source events instead; anonymous IDs already include their measure and voice.
function memberKey(id: string): string {
  return id.replace(/^p(\d+)\/m\d+\/s\d+\/(?!e\d+$)/, "p$1/");
}

function beamEdges(list: DisplayList | null, ink: ReturnType<typeof indexInk>) {
  const edges = new Map<string, BeamEdge>();
  const members = new Map<string, { id: string; stem?: Stem }>();
  const ambiguous = new Set<string>();
  for (const id of ink.keys()) {
    const event = id.match(EVENT_TAG)?.[1];
    if (event) members.set(memberKey(event), { id: event });
  }
  for (const group of list?.selectionGroups ?? []) {
    if (!BEAM_TAG.test(group.elementId)) continue;
    const commands = ink.get(group.elementId) ?? [];
    const stems = commands.filter(isStem);
    const beams = commands.filter((command): command is Beam => command.type === "DrawPolygon");
    // Condensed or cross-staff groups can expose extra source aliases. Do not
    // guess at the member-to-stem correspondence for those groups.
    if (stems.length !== group.memberIds.length) {
      group.memberIds.forEach((id) => ambiguous.add(memberKey(id)));
      continue;
    }
    group.memberIds.forEach((id, i) => members.set(memberKey(id), { id, stem: stems[i] }));
    for (let i = 1; i < stems.length; i++) {
      const left = stems[i - 1]!;
      const right = stems[i]!;
      if (left.x1 >= right.x1) continue;
      const ids: [string, string] = [group.memberIds[i - 1]!, group.memberIds[i]!];
      const levels = beams.filter((beam) => {
        const xs = beam.points.map(([x]) => x);
        return Math.min(...xs) <= left.x1 && Math.max(...xs) >= right.x1;
      });
      if (levels.length > 0) {
        edges.set(JSON.stringify(ids.map(memberKey)), { members: ids, stems: [left, right], levels });
      }
    }
  }
  return { edges, members, ambiguous };
}

export function compareBeamInk(
  before: DisplayList | null,
  after: DisplayList | null,
  beforeInk: ReturnType<typeof indexInk>,
  afterInk: ReturnType<typeof indexInk>,
) {
  const a = beamEdges(before, beforeInk);
  const b = beamEdges(after, afterInk);
  const original: BeamMarks = { marks: new Map(), partMeasures: new Set() };
  const modified: BeamMarks = { marks: new Map(), partMeasures: new Set() };
  for (const key of new Set([...a.edges.keys(), ...b.edges.keys()])) {
    const left = a.edges.get(key);
    const right = b.edges.get(key);
    const leftLevels = left?.levels.length ?? 0;
    const rightLevels = right?.levels.length ?? 0;
    if (leftLevels === rightLevels) continue;
    const ids = (left ?? right)!.members;
    if (ids.some((id) => a.ambiguous.has(memberKey(id)) || b.ambiguous.has(memberKey(id)))) continue;
    markBoundary(ids, left, rightLevels, a.members, beforeInk, original);
    markBoundary(ids, right, leftLevels, b.members, afterInk, modified);
  }
  return { original, modified };
}

function markBoundary(
  ids: readonly string[],
  edge: BeamEdge | undefined,
  commonLevels: number,
  members: ReturnType<typeof beamEdges>["members"],
  ink: ReturnType<typeof indexInk>,
  marks: BeamMarks,
): void {
  for (const id of ids) {
    const member = members.get(memberKey(id));
    if (!member) continue;
    const stem = member.stem ?? ink.get(member.id)?.find(isStem);
    const commands = stem ? [stem] : (ink.get(`${member.id}/n0`) ?? []);
    for (const command of commands) addBeamMark(marks, member.id, { command });
  }
  if (!edge) return;
  const [left, right] = edge.stems;
  for (const command of edge.levels.slice(commonLevels)) {
    const mark: InkMark = { command, clip: [left.x1 - left.width / 2, right.x1 + right.width / 2] };
    for (const id of edge.members) addBeamMark(marks, id, mark);
  }
}

function addBeamMark({ marks, partMeasures }: BeamMarks, member: string, mark: InkMark): void {
  const match = member.match(/^(p\d+\/m(\d+))\//);
  if (!match) return;
  partMeasures.add(match[1]!);
  const measure = Number(match[2]);
  const bucket = marks.get(measure);
  if (!bucket) marks.set(measure, [mark]);
  else if (!bucket.some(({ command, clip }) => command === mark.command && clip === mark.clip)) bucket.push(mark);
}
