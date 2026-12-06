/**
 * Semantic diff tree — MNX-aware structural comparison.
 *
 * Walks two MNX documents in parallel, producing a tree of DiffNode objects
 * that describe what changed at each structural level (global, parts,
 * measures, sequences, events, notes).
 */

import {
  type DiffType,
  type DiffNode,
  type MnxNote,
  type MnxEvent,
  type MnxSequence,
  type MnxPartMeasure,
  type MnxPart,
  type MnxGlobalMeasure,
  type MnxDocument,
  jsonSnippet,
  stableHash,
  deepEqual,
  pitchLabel,
  durationLabel,
  eventLabel,
  summarizeGlobalMeasureChange,
} from "./semanticDiffHelpers";
import { lcsAlign, lcsAlignWithModifications, type AlignmentEntry } from "./lcsAlign";

// Re-export public surface for existing callers/tests.
export type { DiffType, DiffNode, MnxDocument };
export { lcsAlign, lcsAlignWithModifications };

function identityHash<T extends { id?: string }>(item: T): string {
  return typeof item.id === "string" && item.id.length > 0 ? `id:${item.id}` : `value:${stableHash(item)}`;
}

// ─── Core diff functions ────────────────────────────────────────

function diffNotes(
  beforePath: string,
  afterPath: string,
  label: string,
  before: MnxNote[],
  after: MnxNote[],
): DiffNode[] {
  const alignment = lcsAlignWithModifications(before, after, identityHash);
  return alignment.flatMap((entry) => diffNoteEntry(beforePath, afterPath, label, before, after, entry));
}

function diffNoteEntry(
  beforePath: string,
  afterPath: string,
  label: string,
  before: MnxNote[],
  after: MnxNote[],
  entry: AlignmentEntry,
): DiffNode[] {
  const b = entry.originalIndex === undefined ? undefined : before[entry.originalIndex];
  const a = entry.modifiedIndex === undefined ? undefined : after[entry.modifiedIndex];
  const beforeNotePath =
    b && entry.originalIndex !== undefined ? `${beforePath}.notes[${entry.originalIndex}]` : undefined;
  const afterNotePath =
    a && entry.modifiedIndex !== undefined ? `${afterPath}.notes[${entry.modifiedIndex}]` : undefined;
  const notePath = afterNotePath ?? beforeNotePath;
  if (!notePath) return [];

  if (!b && a) {
    return [
      {
        path: notePath,
        afterPath: afterNotePath,
        label: `${label} → Note ${(entry.modifiedIndex ?? 0) + 1}`,
        type: "added",
        summary: `Added: ${pitchLabel(a.pitch)}`,
        changeKinds: ["addition"],
        afterJson: jsonSnippet(a),
      },
    ];
  }
  if (b && !a) {
    return [
      {
        path: notePath,
        beforePath: beforeNotePath,
        label: `${label} → Note ${(entry.originalIndex ?? 0) + 1}`,
        type: "removed",
        summary: `Removed: ${pitchLabel(b.pitch)}`,
        changeKinds: ["removal"],
        beforeJson: jsonSnippet(b),
      },
    ];
  }
  if (!b || !a || deepEqual(b, a)) return [];

  return [
    diffModifiedNote(
      b,
      a,
      notePath,
      beforeNotePath,
      afterNotePath,
      label,
      (entry.modifiedIndex ?? entry.originalIndex ?? 0) + 1,
    ),
  ];
}

function diffModifiedNote(
  before: MnxNote,
  after: MnxNote,
  path: string,
  beforePath: string | undefined,
  afterPath: string | undefined,
  label: string,
  noteNumber: number,
): DiffNode {
  const summaryParts: string[] = [];
  const changeKinds: NonNullable<DiffNode["changeKinds"]> = [];
  if (!deepEqual(before.pitch, after.pitch)) {
    summaryParts.push(`Pitch ${pitchLabel(before.pitch)} → ${pitchLabel(after.pitch)}`);
    changeKinds.push("pitch");
  }
  if (!deepEqual(before.ties, after.ties)) {
    summaryParts.push("Ties changed");
    changeKinds.push("notation");
  }
  if (!deepEqual(before.accidentalDisplay, after.accidentalDisplay)) {
    summaryParts.push("Accidental display changed");
    changeKinds.push("notation");
  }
  if (!deepEqual(before.markings, after.markings)) {
    summaryParts.push("Markings changed");
    changeKinds.push("notation");
  }
  if (
    !deepEqual(before.notehead, after.notehead) ||
    !deepEqual(before.written, after.written) ||
    before.staff !== after.staff
  ) {
    summaryParts.push("Note properties changed");
    changeKinds.push("notation");
  }
  if (summaryParts.length === 0) {
    summaryParts.push("Note properties changed");
    changeKinds.push("notation");
  }
  return {
    path,
    beforePath,
    afterPath,
    label: `${label} → Note ${noteNumber}`,
    type: "modified",
    summary: summaryParts.join("; "),
    changeKinds,
    beforeJson: jsonSnippet(before),
    afterJson: jsonSnippet(after),
  };
}

function diffEvents(
  beforePath: string,
  afterPath: string,
  label: string,
  before: MnxEvent[],
  after: MnxEvent[],
): DiffNode[] {
  const nodes: DiffNode[] = [];
  const alignment = lcsAlignWithModifications(before, after, identityHash);

  for (const entry of alignment) {
    const b = entry.originalIndex === undefined ? undefined : before[entry.originalIndex];
    const a = entry.modifiedIndex === undefined ? undefined : after[entry.modifiedIndex];
    const beforeEventPath =
      b && entry.originalIndex !== undefined ? `${beforePath}.content[${entry.originalIndex}]` : undefined;
    const afterEventPath =
      a && entry.modifiedIndex !== undefined ? `${afterPath}.content[${entry.modifiedIndex}]` : undefined;
    const evPath = afterEventPath ?? beforeEventPath;
    if (!evPath) continue;
    const evNum = (entry.modifiedIndex ?? entry.originalIndex ?? 0) + 1;

    if (!b && a) {
      nodes.push({
        path: evPath,
        afterPath: afterEventPath,
        label: `${label} → Event ${evNum}`,
        type: "added",
        summary: `Added: ${eventLabel(a)}`,
        changeKinds: ["addition"],
        afterJson: jsonSnippet(a),
      });
    } else if (b && !a) {
      nodes.push({
        path: evPath,
        beforePath: beforeEventPath,
        label: `${label} → Event ${evNum}`,
        type: "removed",
        summary: `Removed: ${eventLabel(b)}`,
        changeKinds: ["removal"],
        beforeJson: jsonSnippet(b),
      });
    } else if (b && a && !deepEqual(b, a)) {
      const { summaryParts, children, changeKinds } = summarizeEventChange(
        beforeEventPath!,
        afterEventPath!,
        `${label} → Event ${evNum}`,
        b,
        a,
      );

      const node: DiffNode = {
        path: evPath,
        beforePath: beforeEventPath,
        afterPath: afterEventPath,
        label: `${label} → Event ${evNum}`,
        type: "modified",
        summary: summaryParts.join("; "),
        changeKinds,
        beforeJson: jsonSnippet(b),
        afterJson: jsonSnippet(a),
      };
      if (children.length > 0) {
        node.children = children;
      }
      nodes.push(node);
    }
  }

  return nodes;
}

function summarizeEventChange(
  beforeEventPath: string,
  afterEventPath: string,
  evLabel: string,
  b: MnxEvent,
  a: MnxEvent,
): { summaryParts: string[]; children: DiffNode[]; changeKinds: NonNullable<DiffNode["changeKinds"]> } {
  const summaryParts: string[] = [];
  const children: DiffNode[] = [];
  const changeKinds: NonNullable<DiffNode["changeKinds"]> = [];

  // Duration change
  if (!deepEqual(b.duration, a.duration)) {
    summaryParts.push(
      `Duration ${b.duration ? durationLabel(b.duration) : "none"} → ${a.duration ? durationLabel(a.duration) : "none"}`,
    );
    changeKinds.push("rhythm");
  }

  // Rest ↔ notes change
  if (b.rest !== undefined && a.rest === undefined) {
    summaryParts.push("Rest → notes");
    changeKinds.push("rhythm");
  } else if (b.rest === undefined && a.rest !== undefined) {
    summaryParts.push("Notes → rest");
    changeKinds.push("rhythm");
  } else if (b.rest !== undefined && a.rest !== undefined && !deepEqual(b.rest, a.rest)) {
    summaryParts.push("Rest properties changed");
    changeKinds.push("rhythm");
  }

  // Note-level diff
  const bNotes = b.notes ?? [];
  const aNotes = a.notes ?? [];
  if (!deepEqual(bNotes, aNotes)) {
    const noteChildren = diffNotes(beforeEventPath, afterEventPath, evLabel, bNotes, aNotes);
    children.push(...noteChildren);
    summaryParts.push(...noteChildren.map((child) => child.summary));
  }

  for (const [field, label] of [
    ["markings", "Markings"],
    ["slurs", "Slurs"],
    ["lyrics", "Lyrics"],
    ["fermata", "Fermata"],
    ["glissandos", "Glissandos"],
  ] as const) {
    if (!deepEqual(b[field], a[field])) {
      summaryParts.push(`${label} changed`);
      changeKinds.push("notation");
    }
  }

  const ignoredFields = new Set([
    "id",
    "duration",
    "rest",
    "notes",
    "markings",
    "slurs",
    "lyrics",
    "fermata",
    "glissandos",
  ]);
  const beforeOther = Object.fromEntries(Object.entries(b).filter(([key]) => !ignoredFields.has(key)));
  const afterOther = Object.fromEntries(Object.entries(a).filter(([key]) => !ignoredFields.has(key)));
  if (!deepEqual(beforeOther, afterOther)) {
    summaryParts.push("Event properties changed");
    changeKinds.push("notation");
  }

  if (summaryParts.length === 0) {
    summaryParts.push("Event modified");
    changeKinds.push("notation");
  }
  return { summaryParts, children, changeKinds };
}

function diffSequences(
  beforePath: string,
  afterPath: string,
  label: string,
  before: MnxSequence[],
  after: MnxSequence[],
): DiffNode[] {
  const nodes: DiffNode[] = [];
  const alignment = lcsAlignWithModifications(before, after, (sequence) =>
    sequence.voice == null ? stableHash(sequence) : `staff:${sequence.staff ?? ""}/voice:${sequence.voice}`,
  );

  for (const entry of alignment) {
    const b = entry.originalIndex === undefined ? undefined : before[entry.originalIndex];
    const a = entry.modifiedIndex === undefined ? undefined : after[entry.modifiedIndex];
    const beforeSequencePath =
      b && entry.originalIndex !== undefined ? `${beforePath}.sequences[${entry.originalIndex}]` : undefined;
    const afterSequencePath =
      a && entry.modifiedIndex !== undefined ? `${afterPath}.sequences[${entry.modifiedIndex}]` : undefined;
    const seqPath = afterSequencePath ?? beforeSequencePath;
    if (!seqPath) continue;
    const voiceName = a?.voice ?? b?.voice ?? `Voice ${(entry.modifiedIndex ?? entry.originalIndex ?? 0) + 1}`;
    const seqLabel = `${label} → ${voiceName}`;

    if (!b && a) {
      nodes.push({
        path: seqPath,
        afterPath: afterSequencePath,
        label: seqLabel,
        type: "added",
        summary: `Added: ${voiceName}`,
        changeKinds: ["addition"],
        afterJson: jsonSnippet(a),
      });
    } else if (b && !a) {
      nodes.push({
        path: seqPath,
        beforePath: beforeSequencePath,
        label: seqLabel,
        type: "removed",
        summary: `Removed: ${voiceName}`,
        changeKinds: ["removal"],
        beforeJson: jsonSnippet(b),
      });
    } else if (b && a && !deepEqual(b, a)) {
      const children = diffEvents(beforeSequencePath!, afterSequencePath!, seqLabel, b.content, a.content);
      const summary = children.length > 0 ? children.map((child) => child.summary).join("; ") : "Sequence modified";

      const node: DiffNode = {
        path: seqPath,
        beforePath: beforeSequencePath,
        afterPath: afterSequencePath,
        label: seqLabel,
        type: "modified",
        summary,
        beforeJson: jsonSnippet(b),
        afterJson: jsonSnippet(a),
      };
      if (children.length > 0) {
        node.children = children;
      }
      nodes.push(node);
    }
  }

  return nodes;
}

function diffPartMeasures(
  beforePath: string,
  afterPath: string,
  partLabel: string,
  before: MnxPartMeasure[],
  after: MnxPartMeasure[],
): DiffNode[] {
  // Use LCS alignment with modification pairing for measures
  const alignment = lcsAlignWithModifications(before, after, stableHash);
  const nodes: DiffNode[] = [];

  for (const entry of alignment) {
    if (entry.type === "match" && entry.originalIndex !== undefined && entry.modifiedIndex !== undefined) {
      const b = before[entry.originalIndex]!;
      const a = after[entry.modifiedIndex]!;
      const beforeMeasurePath = `${beforePath}.measures[${entry.originalIndex}]`;
      const afterMeasurePath = `${afterPath}.measures[${entry.modifiedIndex}]`;
      const mPath = afterMeasurePath;
      const mLabel = `${partLabel} → Measure ${entry.modifiedIndex + 1}`;

      if (!deepEqual(b, a)) {
        const children: DiffNode[] = [];
        const summaryParts: string[] = [];
        const changeKinds: NonNullable<DiffNode["changeKinds"]> = [];

        // Clef changes
        if (!deepEqual(b.clefs, a.clefs)) {
          summaryParts.push("Clefs changed");
          changeKinds.push("notation");
        }

        // Dynamics changes
        if (!deepEqual(b.dynamics, a.dynamics)) {
          summaryParts.push("Dynamics changed");
          changeKinds.push("notation");
        }

        // Beam changes
        if (!deepEqual(b.beams, a.beams)) {
          summaryParts.push("Beams changed");
          changeKinds.push("notation");
        }

        // Sequence-level diff
        const bSeqs = b.sequences ?? [];
        const aSeqs = a.sequences ?? [];
        if (!deepEqual(bSeqs, aSeqs)) {
          const seqChildren = diffSequences(beforeMeasurePath, afterMeasurePath, mLabel, bSeqs, aSeqs);
          children.push(...seqChildren);
        }

        summaryParts.push(...children.map((child) => child.summary));
        const summary = summaryParts.length > 0 ? [...new Set(summaryParts)].join("; ") : "Measure modified";

        const node: DiffNode = {
          path: mPath,
          beforePath: beforeMeasurePath,
          afterPath: afterMeasurePath,
          label: mLabel,
          type: "modified",
          summary,
          changeKinds,
          beforeJson: jsonSnippet(b),
          afterJson: jsonSnippet(a),
        };
        if (children.length > 0) {
          node.children = children;
        }
        nodes.push(node);
      }
    } else if (entry.type === "added" && entry.modifiedIndex !== undefined) {
      const a = after[entry.modifiedIndex]!;
      nodes.push({
        path: `${afterPath}.measures[${entry.modifiedIndex}]`,
        afterPath: `${afterPath}.measures[${entry.modifiedIndex}]`,
        label: `${partLabel} → Measure ${entry.modifiedIndex + 1}`,
        type: "added",
        summary: "Measure added",
        changeKinds: ["addition"],
        afterJson: jsonSnippet(a),
      });
    } else if (entry.type === "removed" && entry.originalIndex !== undefined) {
      const b = before[entry.originalIndex]!;
      nodes.push({
        path: `${beforePath}.measures[${entry.originalIndex}]`,
        beforePath: `${beforePath}.measures[${entry.originalIndex}]`,
        label: `${partLabel} → Measure ${entry.originalIndex + 1}`,
        type: "removed",
        summary: "Measure removed",
        changeKinds: ["removal"],
        beforeJson: jsonSnippet(b),
      });
    }
  }

  return nodes;
}

function diffGlobalMeasures(before: MnxGlobalMeasure[], after: MnxGlobalMeasure[]): DiffNode[] {
  const alignment = lcsAlignWithModifications(before, after, stableHash);
  const nodes: DiffNode[] = [];

  for (const entry of alignment) {
    if (entry.type === "match" && entry.originalIndex !== undefined && entry.modifiedIndex !== undefined) {
      const b = before[entry.originalIndex]!;
      const a = after[entry.modifiedIndex]!;
      const beforeMeasurePath = `global.measures[${entry.originalIndex}]`;
      const afterMeasurePath = `global.measures[${entry.modifiedIndex}]`;
      const mPath = afterMeasurePath;
      const mLabel = `Global → Measure ${entry.modifiedIndex + 1}`;

      if (!deepEqual(b, a)) {
        const summaryParts = summarizeGlobalMeasureChange(b, a);
        const changeKinds: NonNullable<DiffNode["changeKinds"]> = [];
        if (summaryParts.some((part) => /^tempo|^time signature/i.test(part))) changeKinds.push("rhythm");
        if (summaryParts.some((part) => !/^tempo|^time signature/i.test(part))) changeKinds.push("notation");
        nodes.push({
          path: mPath,
          beforePath: beforeMeasurePath,
          afterPath: afterMeasurePath,
          label: mLabel,
          type: "modified",
          summary: summaryParts.join("; "),
          changeKinds,
          beforeJson: jsonSnippet(b),
          afterJson: jsonSnippet(a),
        });
      }
    } else if (entry.type === "added" && entry.modifiedIndex !== undefined) {
      nodes.push({
        path: `global.measures[${entry.modifiedIndex}]`,
        afterPath: `global.measures[${entry.modifiedIndex}]`,
        label: `Global → Measure ${entry.modifiedIndex + 1}`,
        type: "added",
        summary: "Global measure added",
        changeKinds: ["addition"],
        afterJson: jsonSnippet(after[entry.modifiedIndex]),
      });
    } else if (entry.type === "removed" && entry.originalIndex !== undefined) {
      nodes.push({
        path: `global.measures[${entry.originalIndex}]`,
        beforePath: `global.measures[${entry.originalIndex}]`,
        label: `Global → Measure ${entry.originalIndex + 1}`,
        type: "removed",
        summary: "Global measure removed",
        changeKinds: ["removal"],
        beforeJson: jsonSnippet(before[entry.originalIndex]),
      });
    }
  }

  return nodes;
}

function diffModifiedPart(
  b: MnxPart,
  a: MnxPart,
  beforePartPath: string,
  afterPartPath: string,
  pLabel: string,
): DiffNode | undefined {
  if (deepEqual(b, a)) return undefined;

  const children: DiffNode[] = [];
  const summaryParts: string[] = [];

  if (b.name !== a.name) {
    summaryParts.push(`Name: "${b.name ?? ""}" → "${a.name ?? ""}"`);
  }
  if (b.staves !== a.staves) {
    summaryParts.push(`Staves: ${b.staves ?? 1} → ${a.staves ?? 1}`);
  }

  const measureChildren = diffPartMeasures(beforePartPath, afterPartPath, pLabel, b.measures, a.measures);
  children.push(...measureChildren);

  summaryParts.push(...children.map((child) => child.summary));
  const summary = summaryParts.length > 0 ? [...new Set(summaryParts)].join("; ") : "Part modified";

  const node: DiffNode = {
    path: afterPartPath,
    beforePath: beforePartPath,
    afterPath: afterPartPath,
    label: pLabel,
    type: "modified",
    summary,
    changeKinds: summaryParts.some((part) => part.startsWith("Name:") || part.startsWith("Staves:"))
      ? ["notation"]
      : [],
    beforeJson: jsonSnippet(b),
    afterJson: jsonSnippet(a),
  };
  if (children.length > 0) {
    node.children = children;
  }
  return node;
}

function diffParts(before: MnxPart[], after: MnxPart[]): DiffNode[] {
  // Align parts by name/id with LCS + modification pairing
  const alignment = lcsAlignWithModifications(before, after, (p) => p.id ?? p.name ?? "");
  const nodes: DiffNode[] = [];

  for (const entry of alignment) {
    if (entry.type === "match" && entry.originalIndex !== undefined && entry.modifiedIndex !== undefined) {
      const b = before[entry.originalIndex]!;
      const a = after[entry.modifiedIndex]!;
      const beforePartPath = `parts[${entry.originalIndex}]`;
      const afterPartPath = `parts[${entry.modifiedIndex}]`;
      const partName = a.name ?? a.id ?? `Part ${entry.modifiedIndex + 1}`;
      const node = diffModifiedPart(b, a, beforePartPath, afterPartPath, partName);
      if (node) nodes.push(node);
    } else if (entry.type === "added" && entry.modifiedIndex !== undefined) {
      const a = after[entry.modifiedIndex]!;
      const partName = a.name ?? a.id ?? `Part ${entry.modifiedIndex + 1}`;
      nodes.push({
        path: `parts[${entry.modifiedIndex}]`,
        afterPath: `parts[${entry.modifiedIndex}]`,
        label: partName,
        type: "added",
        summary: `Added part: ${partName}`,
        changeKinds: ["addition"],
        afterJson: jsonSnippet(a),
      });
    } else if (entry.type === "removed" && entry.originalIndex !== undefined) {
      const b = before[entry.originalIndex]!;
      const partName = b.name ?? b.id ?? `Part ${entry.originalIndex + 1}`;
      nodes.push({
        path: `parts[${entry.originalIndex}]`,
        beforePath: `parts[${entry.originalIndex}]`,
        label: partName,
        type: "removed",
        summary: `Removed part: ${partName}`,
        changeKinds: ["removal"],
        beforeJson: jsonSnippet(b),
      });
    }
  }

  return nodes;
}

// ─── Public API ─────────────────────────────────────────────────

/**
 * Produce a semantic diff tree comparing two MNX documents.
 *
 * @param original  The original (before) MNX document as a parsed JSON object.
 * @param modified  The modified (after) MNX document as a parsed JSON object.
 * @returns The root DiffNode representing the entire comparison.
 */
export function semanticDiff(original: unknown, modified: unknown): DiffNode {
  const before = original as MnxDocument;
  const after = modified as MnxDocument;

  if (deepEqual(before, after)) {
    return {
      path: "",
      label: "Score",
      type: "unchanged",
      summary: "No changes",
    };
  }

  const children: DiffNode[] = [];

  // Version change (rare but possible)
  if (!deepEqual(before.mnx, after.mnx)) {
    children.push({
      path: "mnx",
      label: "MNX Version",
      type: "modified",
      summary: `Version ${before.mnx?.version ?? "?"} → ${after.mnx?.version ?? "?"}`,
      changeKinds: ["notation"],
      beforeJson: jsonSnippet(before.mnx),
      afterJson: jsonSnippet(after.mnx),
    });
  }

  // Global measures
  const bGlobal = before.global?.measures ?? [];
  const aGlobal = after.global?.measures ?? [];
  if (!deepEqual(bGlobal, aGlobal)) {
    const globalChildren = diffGlobalMeasures(bGlobal, aGlobal);
    if (globalChildren.length > 0) {
      children.push({
        path: "global",
        label: "Global",
        type: "modified",
        summary:
          globalChildren.length === 1 && globalChildren[0]
            ? globalChildren[0].summary
            : `${globalChildren.length} global measures changed`,
        changeKinds: [],
        children: globalChildren,
      });
    }
  }

  // Layouts
  if (!deepEqual(before.layouts, after.layouts)) {
    children.push({
      path: "layouts",
      label: "Layouts",
      type: "modified",
      summary: "Layout definitions changed",
      changeKinds: ["notation"],
      beforeJson: jsonSnippet(before.layouts),
      afterJson: jsonSnippet(after.layouts),
    });
  }

  // Scores
  if (!deepEqual(before.scores, after.scores)) {
    children.push({
      path: "scores",
      label: "Scores",
      type: "modified",
      summary: "Score definitions changed",
      changeKinds: ["notation"],
      beforeJson: jsonSnippet(before.scores),
      afterJson: jsonSnippet(after.scores),
    });
  }

  // Parts
  const bParts = before.parts ?? [];
  const aParts = after.parts ?? [];
  if (!deepEqual(bParts, aParts)) {
    const partChildren = diffParts(bParts, aParts);
    children.push(...partChildren);
  }

  const root: DiffNode = {
    path: "",
    label: "Score",
    type: "modified",
    summary: children.length === 1 && children[0] ? children[0].summary : `${children.length} sections changed`,
  };
  if (children.length > 0) {
    root.children = children;
  }
  root.summary = summarizeChanges(root);
  return root;
}

/**
 * Collect all leaf DiffNodes (nodes with no children) from a diff tree.
 * Useful for displaying a flat list of changes.
 */
export function collectLeaves(node: DiffNode): DiffNode[] {
  if (!node.children || node.children.length === 0) {
    return node.type === "unchanged" ? [] : [node];
  }
  const leaves: DiffNode[] = [];
  for (const child of node.children) {
    leaves.push(...collectLeaves(child));
  }
  return leaves;
}

function pluralize(count: number, singular: string): string {
  return `${count} ${singular}${count === 1 ? "" : "s"}`;
}

function summarizeChangeKinds(node: DiffNode): string {
  const kinds = new Map<string, number>();
  function visit(current: DiffNode): void {
    if (current.type === "unchanged") return;
    const changeKinds = current.changeKinds;
    if (changeKinds?.length) {
      for (const changeKind of changeKinds) {
        const label = changeKind === "addition" || changeKind === "removal" ? changeKind : `${changeKind} change`;
        kinds.set(label, (kinds.get(label) ?? 0) + 1);
      }
    } else if (!current.children || current.children.length === 0) {
      const summary = current.summary.toLowerCase();
      const kind =
        current.type === "added"
          ? "addition"
          : current.type === "removed"
            ? "removal"
            : summary.includes("pitch")
              ? "pitch change"
              : summary.includes("duration") || summary.includes("rhythm") || summary.includes("tempo")
                ? "rhythm change"
                : "notation change";
      kinds.set(kind, (kinds.get(kind) ?? 0) + 1);
    }
    for (const child of current.children ?? []) visit(child);
  }
  visit(node);
  const order = ["pitch change", "rhythm change", "addition", "removal", "notation change"];
  const phrases = order.filter((kind) => kinds.has(kind)).map((kind) => pluralize(kinds.get(kind)!, kind));
  if (phrases.length <= 1) return phrases[0] ?? "No changes";
  return `${phrases.slice(0, -1).join(", ")} and ${phrases.at(-1)}`;
}

/**
 * Summarize the musical effect and scope of a semantic diff without exposing
 * JSON tree terminology to the user.
 */
export function summarizeChanges(node: DiffNode): string {
  const leaves = collectLeaves(node);
  if (leaves.length === 0) return "No musical changes";

  const measureNumbers = new Set<number>();
  const partIndexes = new Set<number>();
  for (const leaf of leaves) {
    const sourcePath = leaf.afterPath ?? leaf.beforePath ?? leaf.path;
    const measureMatch = sourcePath.match(/measures\[(\d+)\]/);
    if (measureMatch?.[1] !== undefined) measureNumbers.add(Number(measureMatch[1]) + 1);
    const partMatch = sourcePath.match(/parts\[(\d+)\]/);
    if (partMatch?.[1] !== undefined) partIndexes.add(Number(partMatch[1]));
  }

  const changeSummary = summarizeChangeKinds(node);
  const scopes: string[] = [];
  if (measureNumbers.size === 1) {
    scopes.push(`in measure ${[...measureNumbers][0]}`);
  } else if (measureNumbers.size > 1) {
    scopes.push(`across ${pluralize(measureNumbers.size, "measure")}`);
  }
  if (partIndexes.size > 1) scopes.push(`in ${pluralize(partIndexes.size, "part")}`);
  return scopes.length > 0 ? `${changeSummary} ${scopes.join(" ")}` : changeSummary;
}

/**
 * Count the number of changes in a diff tree by type.
 */
export function countChanges(node: DiffNode): Record<DiffType, number> {
  const counts: Record<DiffType, number> = {
    unchanged: 0,
    modified: 0,
    added: 0,
    removed: 0,
  };
  const leaves = collectLeaves(node);
  for (const leaf of leaves) {
    counts[leaf.type]++;
  }
  return counts;
}
