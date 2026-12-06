import { resolveGlobalFermata } from "../score/ElementPath";
import type {
  Fermata,
  Glissando,
  GlissandoStyle,
  KitNote,
  Note,
  Score,
  NoteEvent,
  SequenceContent,
  TupletBracket,
  TupletDisplaySetting,
  Placement,
} from "@viritura/core";
import type { NoteValueBase, Octave, StemDirection, Step } from "@viritura/core";
import { getEventNoteheads, walkSequenceEvents } from "@viritura/core";
import type { Selection } from "../store/selectionStore";
import {
  getNoteEventAtLocation,
  resolveEventLocation,
  resolveEventFromSubElement,
  resolveGraceLocation,
  resolveFullMeasureRestLocation,
  resolveHarpPedalLocation,
  resolveTupletSelectionLocation,
} from "../score/ElementPath";
import { parseElementType } from "../score/elementTypes";
import { setSlurProperties, setTieProperties } from "./noteCommands";
import { setGlissandoProperties } from "./glissandoCommands";
import { parseClefElementId } from "../score/clefElementId";

import { applyLayoutOverrides } from "./layoutCommands";
import { produce } from "../score/scoreClone";
import { resolveCondensedEventTargets } from "../score/condensedWriteback";

export interface NotationSelectionTarget {
  elementId: string;
  elementType: string;
  partIndex: number;
  measureIndex: number;
  clefIndex?: number;
  sequenceIndex?: number;
  eventIndex?: number;
  /** If the event is inside a tuplet, the index of the tuplet in seq.content. */
  tupletIndex?: number;
  /** If the event is a grace note, the index of its grace container in seq.content. */
  graceContainerIndex?: number;
  /** Full sequence-content index path for recursively nested tuplets. */
  contentPath?: number[];
  /** For tie selections: index of the note in the source event holding the tie. */
  noteIndex?: number;
  /** For tie selections: index into the note's `ties` array. */
  tieIndex?: number;
  /** For slur selections: index into the source event's `slurs` array. */
  slurIndex?: number;
  /** For glissando selections: index into the source event's `glissandos` array. */
  glissandoIndex?: number;
  /** Stable owner-measure ID for globally owned system text. */
  systemTextId?: string;
  harpPedalIndex?: number;
}

interface EditResult {
  ok: boolean;
  score?: Score;
  error?: string;
}

const NOTE_STEPS = new Set(["A", "B", "C", "D", "E", "F", "G"]);

export function resolveNotationSelectionTarget(selection: Selection, score: Score): NotationSelectionTarget | null {
  // Text frames are edited in the text-frame panels, not the notation inspector.
  if (selection.kind !== "single" || selection.elementType === "text-frame") return null;
  return resolveSingleSelectionTarget(selection, score);
}

function resolveSingleSelectionTarget(
  selection: Extract<Selection, { kind: "single" }>,
  score: Score,
): NotationSelectionTarget | null {
  const { elementId } = selection;
  const globalFermata = resolveGlobalFermata(elementId, score);
  if (globalFermata)
    return { elementId, elementType: "fermata", partIndex: 0, measureIndex: globalFermata.measureIndex };
  if (/\/tuplet\d+$/.test(elementId)) {
    const location = resolveTupletSelectionLocation(score, elementId);
    return location
      ? {
          elementId,
          elementType: "tuplet",
          partIndex: location.partIndex,
          measureIndex: location.measureIndex,
          sequenceIndex: location.sequenceIndex,
          eventIndex: location.tupletIndex,
        }
      : null;
  }
  const specialTarget = resolveSpecialNotationSelectionTarget(selection, score);
  if (specialTarget !== undefined) return specialTarget;

  // A grace-note element id (`…/{ev}/grace/{g}`) would otherwise resolve to its
  // principal event via resolveEventLocation (which ignores the trailing
  // /grace/ segment), so check for a grace location first and target the grace
  // event itself.
  const graceLoc = resolveGraceLocation(elementId, score);
  if (graceLoc && graceLoc.tupletIndex === undefined) {
    return {
      elementId,
      elementType: parseElementType(elementId),
      partIndex: graceLoc.partIndex,
      measureIndex: graceLoc.measureIndex,
      sequenceIndex: graceLoc.sequenceIndex,
      eventIndex: graceLoc.graceNoteIndex,
      graceContainerIndex: graceLoc.graceContainerIndex,
    };
  }

  const eventLoc = resolveEventFromSubElement(elementId, score) ?? resolveEventLocation(elementId, score);
  if (eventLoc) {
    return {
      elementId,
      elementType: "event",
      partIndex: eventLoc.partIndex,
      measureIndex: eventLoc.measureIndex,
      sequenceIndex: eventLoc.sequenceIndex,
      eventIndex: eventLoc.eventIndex,
      tupletIndex: eventLoc.tupletIndex,
      contentPath: eventLoc.contentPath,
      noteIndex: eventLoc.noteIndex,
    };
  }

  const fullRest = resolveFullMeasureRestLocation(elementId, score);
  if (fullRest) return { ...fullRest, elementId, elementType: "rest" };

  const measureMatch = elementId.match(/(?:^|\/)m(\d+)(?:\/|$)/);
  if (!measureMatch) return null;
  const partMatch = elementId.match(/(?:^|\/)p(\d+)(?:\/|$)/);
  const clefLocation = parseClefElementId(elementId);
  const tokens = elementId.split("/");
  const elementType = clefLocation ? "clef" : (tokens[tokens.length - 1] ?? "measure");
  return {
    elementId,
    elementType,
    partIndex: partMatch ? Number.parseInt(partMatch[1]!, 10) : 0,
    measureIndex: Number.parseInt(measureMatch[1]!, 10),
    ...(clefLocation ? { clefIndex: clefLocation.clefIndex } : {}),
  };
}

function resolveSpecialNotationSelectionTarget(
  selection: Extract<Selection, { kind: "single" }>,
  score: Score,
): NotationSelectionTarget | null | undefined {
  const { elementId } = selection;
  if (elementId.startsWith("harpPedal/")) {
    const location = resolveHarpPedalLocation(elementId, score);
    return location
      ? {
          elementId,
          elementType: "harp-pedal",
          partIndex: location.partIndex,
          measureIndex: location.measureIndex,
          harpPedalIndex: location.settingIndex,
        }
      : null;
  }
  const systemTextMatch = elementId.match(/^m(\d+)\/systemText\/(.+)$/);
  if (systemTextMatch) {
    const measureIndex = Number.parseInt(systemTextMatch[1]!, 10);
    const systemTextId = systemTextMatch[2]!;
    if (!score.global.measures[measureIndex]?.systemText?.some((text) => text.id === systemTextId)) return null;
    const anchoredPart = selection.measureAnchor?.partIndex;
    return {
      elementId,
      elementType: "system-text",
      systemTextId,
      partIndex: anchoredPart !== undefined && score.parts[anchoredPart] ? anchoredPart : 0,
      measureIndex,
    };
  }

  const chordMatch = elementId.match(/^m(\d+)\/chord(\d+)(?:\/p(\d+)\/staff\d+)?$/);
  if (chordMatch) {
    const measureIndex = Number(chordMatch[1]);
    if (!score.global.measures[measureIndex]?.chordSymbols?.[Number(chordMatch[2])]) return null;
    return {
      elementId,
      elementType: `chord${chordMatch[2]}`,
      partIndex: chordMatch[3] !== undefined ? Number(chordMatch[3]) : (selection.measureAnchor?.partIndex ?? 0),
      measureIndex,
    };
  }

  // Spanner IDs use model-ID paths: `slur/{srcEventId}/{tgtEventId}` and
  // `tie/{srcNoteId}/{tgtNoteId|lv}`. Resolve them by locating the source
  // event (slur) or the source note's event (tie) in the score, and record
  // the sub-index of the matching slur/tie so the inspector can edit it.
  if (elementId.startsWith("slur/")) {
    return resolveSlurSelectionTarget(elementId, score);
  }
  if (elementId.startsWith("gliss/")) {
    return resolveGlissandoSelectionTarget(elementId, score);
  }
  if (elementId.startsWith("trill-line/")) return resolveTrillLineSelectionTarget(elementId, score);
  if (elementId.startsWith("tie/")) {
    return resolveTieSelectionTarget(elementId, score);
  }
  return undefined;
}

function resolveTrillLineSelectionTarget(elementId: string, score: Score): NotationSelectionTarget | null {
  const sourceEventId = elementId.split("/")[1];
  if (!sourceEventId) return null;
  const loc = locateEventByModelId(score, sourceEventId);
  if (!loc) return null;
  return {
    elementId,
    elementType: "trill",
    partIndex: loc.partIndex,
    measureIndex: loc.measureIndex,
    sequenceIndex: loc.sequenceIndex,
    eventIndex: loc.eventIndex,
    tupletIndex: loc.tupletIndex,
    graceContainerIndex: loc.graceContainerIndex,
  };
}

function resolveGlissandoSelectionTarget(elementId: string, score: Score): NotationSelectionTarget | null {
  const parts = elementId.split("/");
  const sourceEventId = parts[1];
  const targetEventId = parts[2];
  if (!sourceEventId || !targetEventId) return null;
  const loc = locateEventByModelId(score, sourceEventId);
  if (!loc) return null;
  const event = getEventAtLoc(score, loc);
  const glissandoIndex =
    event?.glissandos?.findIndex(
      (glissando) => glissando.target === targetEventId || glissando.target.replaceAll("/", "_") === targetEventId,
    ) ?? -1;
  if (glissandoIndex < 0) return null;
  return {
    elementId,
    elementType: "glissando",
    partIndex: loc.partIndex,
    measureIndex: loc.measureIndex,
    sequenceIndex: loc.sequenceIndex,
    eventIndex: loc.eventIndex,
    tupletIndex: loc.tupletIndex,
    graceContainerIndex: loc.graceContainerIndex,
    glissandoIndex,
  };
}

function resolveSlurSelectionTarget(elementId: string, score: Score): NotationSelectionTarget | null {
  const parts = elementId.split("/");
  const srcEventId = parts[1];
  const tgtEventId = parts[2];
  if (!srcEventId || !tgtEventId) return null;
  const loc = locateEventByModelId(score, srcEventId);
  if (!loc) return null;
  const event = getEventAtLoc(score, loc);
  const slurIndex = event?.slurs?.findIndex((s) => s.target === tgtEventId) ?? -1;
  if (slurIndex < 0) return null;
  return {
    elementId,
    elementType: "slur",
    partIndex: loc.partIndex,
    measureIndex: loc.measureIndex,
    sequenceIndex: loc.sequenceIndex,
    eventIndex: loc.eventIndex,
    tupletIndex: loc.tupletIndex,
    graceContainerIndex: loc.graceContainerIndex,
    slurIndex,
  };
}

function resolveTieSelectionTarget(elementId: string, score: Score): NotationSelectionTarget | null {
  const parts = elementId.split("/");
  const srcNoteId = parts[1];
  const tgtNoteId = parts[2];
  if (!srcNoteId || !tgtNoteId) return null;
  const isLv = tgtNoteId === "lv";
  const loc = locateNoteByModelId(score, srcNoteId, tgtNoteId);
  if (!loc) return null;
  const event = getEventAtLoc(score, loc);
  const note = event ? getEventNoteheads(event)[loc.noteIndex ?? 0] : undefined;
  let tieIndex = note?.ties?.findIndex((t) => (isLv ? t.lv === true : t.target === tgtNoteId)) ?? -1;
  if (tieIndex < 0 && !isLv) {
    tieIndex = note?.ties?.findIndex((t) => t.target?.replaceAll("/", "_") === tgtNoteId) ?? -1;
  }
  if (tieIndex < 0) return null;
  return {
    elementId,
    elementType: "tie",
    partIndex: loc.partIndex,
    measureIndex: loc.measureIndex,
    sequenceIndex: loc.sequenceIndex,
    eventIndex: loc.eventIndex,
    tupletIndex: loc.tupletIndex,
    graceContainerIndex: loc.graceContainerIndex,
    noteIndex: loc.noteIndex,
    tieIndex,
  };
}

interface EventLoc {
  partIndex: number;
  measureIndex: number;
  sequenceIndex: number;
  eventIndex: number;
  tupletIndex?: number;
  graceContainerIndex?: number;
  noteIndex?: number;
}

function* iterScoreEvents(score: Score): Generator<{ event: NoteEvent; loc: EventLoc }> {
  for (let p = 0; p < score.parts.length; p++) {
    const part = score.parts[p]!;
    for (let m = 0; m < part.measures.length; m++) {
      const measure = part.measures[m]!;
      for (let s = 0; s < measure.sequences.length; s++) {
        const seq = measure.sequences[s]!;
        yield* iterSequenceEvents(seq.content, p, m, s);
      }
    }
  }
}

function* iterSequenceEvents(
  content: readonly SequenceContent[],
  partIndex: number,
  measureIndex: number,
  sequenceIndex: number,
): Generator<{ event: NoteEvent; loc: EventLoc }> {
  // Container descent (tuplet/grace/tremolo) lives in the canonical
  // `walkSequenceEvents` primitive; here we only project its general index
  // path onto the legacy per-kind EventLoc fields.
  for (const { event, path } of walkSequenceEvents(content)) {
    yield { event, loc: pathToEventLoc(path, content, partIndex, measureIndex, sequenceIndex) };
  }
}

/**
 * Project a general container index path onto the legacy EventLoc shape.
 * `tupletIndex` covers both tuplet and tremolo containers (they share that
 * field by long-standing convention); grace containers use `graceContainerIndex`.
 */
function pathToEventLoc(
  path: readonly number[],
  content: readonly SequenceContent[],
  partIndex: number,
  measureIndex: number,
  sequenceIndex: number,
): EventLoc {
  const base = { partIndex, measureIndex, sequenceIndex };
  if (path.length === 1) {
    return { ...base, eventIndex: path[0]! };
  }
  const containerIndex = path[0]!;
  const eventIndex = path[path.length - 1]!;
  const container = content[containerIndex];
  if (container?.type === "grace") {
    return { ...base, eventIndex, graceContainerIndex: containerIndex };
  }
  return { ...base, eventIndex, tupletIndex: containerIndex };
}

function locateEventByModelId(score: Score, eventId: string): EventLoc | null {
  let sanitizedMatch: EventLoc | null = null;
  for (const { event, loc } of iterScoreEvents(score)) {
    if (event.id === eventId) return loc;
    if (event.id?.replaceAll("/", "_") === eventId) sanitizedMatch ??= loc;
  }
  return sanitizedMatch;
}

function locateNoteByModelId(score: Score, noteId: string, targetId: string): EventLoc | null {
  let sanitizedMatch: EventLoc | null = null;
  const hasSelectedTie = (note: Note | KitNote) =>
    note.ties?.some((tie) => (targetId === "lv" ? tie.lv === true : tie.target?.replaceAll("/", "_") === targetId));
  for (const { event, loc } of iterScoreEvents(score)) {
    const notes = getEventNoteheads(event);
    const ni = notes.findIndex((n) => n.id === noteId && hasSelectedTie(n));
    if (ni >= 0) return { ...loc, noteIndex: ni };
    const sanitizedIndex = notes.findIndex((n) => n.id?.replaceAll("/", "_") === noteId && hasSelectedTie(n));
    if (sanitizedIndex >= 0) sanitizedMatch ??= { ...loc, noteIndex: sanitizedIndex };
  }
  return sanitizedMatch;
}

function getEventAtLoc(score: Score, loc: EventLoc): NoteEvent | null {
  if (loc.graceContainerIndex !== undefined) {
    const seq = score.parts[loc.partIndex]?.measures[loc.measureIndex]?.sequences[loc.sequenceIndex];
    if (!seq) return null;
    const g = seq.content[loc.graceContainerIndex];
    if (!g || g.type !== "grace" || !g.content) return null;
    const ev = g.content[loc.eventIndex];
    return ev?.type === "event" ? ev : null;
  }
  return getNoteEventAtLocation(score, loc) ?? null;
}

export function setMeasureNumber(score: Score, target: NotationSelectionTarget, value: string): EditResult {
  const measure = score.global.measures[target.measureIndex];
  if (!measure) return { ok: false, error: "Selected measure does not exist." };

  const trimmed = value.trim();
  if (trimmed === "") {
    const nextScore = produce(score, (draft) => {
      delete draft.global.measures[target.measureIndex]!.number;
    });
    return { ok: true, score: nextScore };
  }
  if (!/^\d+$/.test(trimmed)) {
    return { ok: false, error: "Measure number must be a positive integer." };
  }
  const parsed = Number.parseInt(trimmed, 10);
  if (parsed < 1) {
    return { ok: false, error: "Measure number must be at least 1." };
  }
  const nextScore = produce(score, (draft) => {
    draft.global.measures[target.measureIndex]!.number = parsed;
  });
  return { ok: true, score: nextScore };
}

function _setEventDurationBase(score: Score, target: NotationSelectionTarget, base: NoteValueBase): EditResult {
  if (!getSelectedEvent(score, target)) return { ok: false, error: "Selection is not a note event." };
  const nextScore = produce(score, (draft) => {
    getSelectedEvent(draft, target)!.duration.base = base;
  });
  return { ok: true, score: nextScore };
}

function _setEventDots(score: Score, target: NotationSelectionTarget, value: string): EditResult {
  if (!getSelectedEvent(score, target)) return { ok: false, error: "Selection is not a note event." };

  const trimmed = value.trim();
  if (trimmed === "" || trimmed === "0") {
    const nextScore = produce(score, (draft) => {
      delete getSelectedEvent(draft, target)!.duration.dots;
    });
    return { ok: true, score: nextScore };
  }
  if (!/^\d+$/.test(trimmed)) {
    return { ok: false, error: "Dots must be an integer from 0 to 3." };
  }
  const parsed = Number.parseInt(trimmed, 10);
  if (parsed < 0 || parsed > 3) {
    return { ok: false, error: "Dots must be between 0 and 3." };
  }
  const nextScore = produce(score, (draft) => {
    getSelectedEvent(draft, target)!.duration.dots = parsed;
  });
  return { ok: true, score: nextScore };
}

function _setPrimaryNoteStep(score: Score, target: NotationSelectionTarget, value: string): EditResult {
  const event = getSelectedEvent(score, target);
  const note = event?.notes?.[0];
  if (!note) return { ok: false, error: "Selection has no editable note." };

  const upper = value.trim().toUpperCase();
  if (!NOTE_STEPS.has(upper)) {
    return { ok: false, error: "Pitch step must be one of A, B, C, D, E, F, G." };
  }
  const nextScore = produce(score, (draft) => {
    getSelectedEvent(draft, target)!.notes![0]!.pitch.step = upper as Step;
  });
  return { ok: true, score: nextScore };
}

export function setPrimaryNoteAlter(score: Score, target: NotationSelectionTarget, value: string): EditResult {
  const event = getSelectedEvent(score, target);
  const note = event?.notes?.[0];
  if (!note) return { ok: false, error: "Selection has no editable note." };

  const trimmed = value.trim();
  if (trimmed === "") {
    const nextScore = produce(score, (draft) => {
      delete getSelectedEvent(draft, target)!.notes![0]!.pitch.alter;
    });
    return { ok: true, score: nextScore };
  }
  if (!/^-?\d+$/.test(trimmed)) {
    return { ok: false, error: "Alter must be an integer from -2 to 2." };
  }
  const parsed = Number.parseInt(trimmed, 10);
  if (parsed < -2 || parsed > 2) {
    return { ok: false, error: "Alter must be between -2 and 2." };
  }
  const nextScore = produce(score, (draft) => {
    getSelectedEvent(draft, target)!.notes![0]!.pitch.alter = parsed;
  });
  return { ok: true, score: nextScore };
}

function _setPrimaryNoteOctave(score: Score, target: NotationSelectionTarget, value: string): EditResult {
  const event = getSelectedEvent(score, target);
  const note = event?.notes?.[0];
  if (!note) return { ok: false, error: "Selection has no editable note." };

  const trimmed = value.trim();
  if (!/^\d+$/.test(trimmed)) {
    return { ok: false, error: "Octave must be an integer from 0 to 9." };
  }
  const parsed = Number.parseInt(trimmed, 10);
  if (parsed < 0 || parsed > 9) {
    return { ok: false, error: "Octave must be between 0 and 9." };
  }
  const nextScore = produce(score, (draft) => {
    getSelectedEvent(draft, target)!.notes![0]!.pitch.octave = parsed as Octave;
  });
  return { ok: true, score: nextScore };
}

export interface TieInspectorPatch {
  target?: string | null;
  targetType?: string | null;
  side?: string | null;
  lv?: boolean | null;
}

export function setPrimaryTieProperties(
  score: Score,
  target: NotationSelectionTarget,
  patch: TieInspectorPatch,
): EditResult {
  if (target.sequenceIndex === undefined || target.eventIndex === undefined) {
    return { ok: false, error: "Selection is not a note event." };
  }

  try {
    const nextScore = produce(score, (draft) => {
      setTieProperties(draft, {
        partIndex: target.partIndex,
        measureIndex: target.measureIndex,
        sequenceIndex: target.sequenceIndex!,
        eventIndex: target.eventIndex!,
        tupletIndex: target.tupletIndex,
        graceContainerIndex: target.graceContainerIndex,
        noteIndex: target.noteIndex,
        tieIndex: target.tieIndex,
        ...patch,
      });
    });
    return { ok: true, score: nextScore };
  } catch (error: unknown) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : "Unable to update tie properties.",
    };
  }
}

export interface SlurInspectorPatch {
  target?: string | null;
  side?: "up" | "down" | null;
  sideEnd?: "up" | "down" | null;
  lineType?: "solid" | "dashed" | "dotted" | null;
  startNote?: string | null;
  endNote?: string | null;
}

export function setPrimarySlurProperties(
  score: Score,
  target: NotationSelectionTarget,
  patch: SlurInspectorPatch,
): EditResult {
  if (target.sequenceIndex === undefined || target.eventIndex === undefined) {
    return { ok: false, error: "Selection is not a note event." };
  }

  try {
    const nextScore = produce(score, (draft) => {
      setSlurProperties(draft, {
        partIndex: target.partIndex,
        measureIndex: target.measureIndex,
        sequenceIndex: target.sequenceIndex!,
        eventIndex: target.eventIndex!,
        tupletIndex: target.tupletIndex,
        graceContainerIndex: target.graceContainerIndex,
        slurIndex: target.slurIndex,
        ...patch,
      });
    });
    return { ok: true, score: nextScore };
  } catch (error: unknown) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : "Unable to update slur properties.",
    };
  }
}

export interface GlissandoInspectorPatch {
  target?: string;
  kind?: NonNullable<Glissando["kind"]>;
  style?: GlissandoStyle;
  playbackType?: Glissando["playbackType"];
  text?: string | null;
  showText?: boolean;
}

export function setPrimaryGlissandoProperties(
  score: Score,
  target: NotationSelectionTarget,
  patch: GlissandoInspectorPatch,
): EditResult {
  if (target.sequenceIndex === undefined || target.eventIndex === undefined) {
    return { ok: false, error: "Selection is not a note event." };
  }

  try {
    const nextScore = produce(score, (draft) => {
      const result = setGlissandoProperties(draft, {
        partIndex: target.partIndex,
        measureIndex: target.measureIndex,
        sequenceIndex: target.sequenceIndex!,
        eventIndex: target.eventIndex!,
        tupletIndex: target.tupletIndex,
        graceContainerIndex: target.graceContainerIndex,
        glissandoIndex: target.glissandoIndex,
        ...patch,
      });
      if (!result) throw new Error("Selected glissando was not found.");
    });
    return { ok: true, score: nextScore };
  } catch (error: unknown) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : "Unable to update glissando properties.",
    };
  }
}

export function setFermataProperties(
  score: Score,
  target: NotationSelectionTarget,
  patch: Partial<Pick<Fermata, "symbol" | "duration" | "placement">>,
  selectedScoreIndex?: number,
): EditResult {
  const event = getSelectedEvent(score, target);
  if (!event?.fermata) return { ok: false, error: "Selection is not a fermata." };

  const targets =
    selectedScoreIndex === undefined ||
    target.sequenceIndex === undefined ||
    target.eventIndex === undefined ||
    target.graceContainerIndex !== undefined
      ? [target]
      : resolveCondensedEventTargets(score, selectedScoreIndex, {
          partIndex: target.partIndex,
          measureIndex: target.measureIndex,
          sequenceIndex: target.sequenceIndex,
          eventIndex: target.eventIndex,
          tupletIndex: target.tupletIndex,
        });
  const nextScore = produce(score, (draft) => {
    for (const sourceTarget of targets) {
      const sourceEvent = getSelectedEvent(draft, { ...target, ...sourceTarget });
      if (sourceEvent) sourceEvent.fermata = { ...sourceEvent.fermata, ...patch };
    }
  });
  return { ok: true, score: nextScore };
}

export function getSelectedEvent(score: Score, target: NotationSelectionTarget): NoteEvent | null {
  if (target.sequenceIndex === undefined || target.eventIndex === undefined) {
    return null;
  }
  const seq = score.parts[target.partIndex]?.measures[target.measureIndex]?.sequences[target.sequenceIndex];
  if (!seq) return null;
  let event;
  if (target.graceContainerIndex !== undefined) {
    const grace = seq.content[target.graceContainerIndex];
    if (!grace || grace.type !== "grace") return null;
    event = grace.content[target.eventIndex];
  } else if (target.tupletIndex !== undefined) {
    const t = seq.content[target.tupletIndex];
    if (!t || (t.type !== "tuplet" && t.type !== "tremolo")) return null;
    event = t.content[target.eventIndex];
  } else {
    event = seq.content[target.eventIndex];
  }
  return event?.type === "event" ? event : null;
}

// ═══════════════════════════════════════════
// Layout overrides inspector
// ═══════════════════════════════════════════

export interface LayoutOverridesInspectorPatch {
  event?: {
    staff?: number | null;
    stemDirection?: StemDirection | null;
  };
  sequence?: {
    directionHint?: "upper" | "lower" | null;
  };
  tuplet?: {
    placement?: Placement | null;
    bracket?: TupletBracket | null;
    showNumber?: TupletDisplaySetting | null;
    showValue?: TupletDisplaySetting | null;
  };
}

export function setLayoutOverridesProperties(
  score: Score,
  target: NotationSelectionTarget,
  patch: LayoutOverridesInspectorPatch,
): EditResult {
  if (!target.elementId) {
    return { ok: false, error: "No element selected." };
  }

  const nextScore = applyLayoutOverrides(score, target.elementId, patch);
  return { ok: true, score: nextScore };
}
