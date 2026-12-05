import {
  initialInstrumentState,
  listInstrumentChanges,
  pitchToMidi,
  walkSequenceEvents,
  type ActiveInstrumentState,
  type Part,
  type PartMeasure,
  type Score,
} from "@viritura/core";
import type { DisplayList, RenderCommand } from "@viritura/renderer";
import { colorDisplayListElements, type ColorTransition } from "../../score/hiddenItems";
import { sequenceEventTiming } from "../../commands/noteCommandsDurations";
import { classifyCatalogNoteRange, getCatalogInstrument, type CatalogInstrument } from "../../score/InstrumentCatalog";

export const OUT_OF_RANGE_NOTE_COLOR = "#C62828";
export const EXTENDED_RANGE_NOTE_COLOR = "#967500";

interface CachedMeasureColors {
  catalog: CatalogInstrument;
  partIndex: number;
  measureIndex: number;
  colors: Map<string, string>;
}

const measureColors = new WeakMap<PartMeasure, CachedMeasureColors>();
// Range colors depend only on the part, so structurally shared parts are reused.
const partColors = new WeakMap<Part, { partIndex: number; colors: Map<string, string> }>();
let previousMerged: { parts: Map<string, string>[]; colors: Map<string, string> } | undefined;

type ElementColor = (command: RenderCommand, id: string) => string | undefined;

let previousColors: Map<string, string> | undefined;
let previousColorForElement: ElementColor | undefined;
let previousTransition: ColorTransition | undefined;

function stableColorForElement(colors: Map<string, string>): { color: ElementColor; transition?: ColorTransition } {
  const previous = previousColors;
  if (previous && previousColorForElement) {
    if (previous === colors) return { color: previousColorForElement, transition: previousTransition };
    const changedIds = new Set<string>();
    for (const [id, color] of colors) if (previous.get(id) !== color) changedIds.add(id);
    for (const id of previous.keys()) if (!colors.has(id)) changedIds.add(id);
    if (changedIds.size === 0) {
      previousColors = colors;
      return { color: previousColorForElement, transition: previousTransition };
    }
    previousTransition = { from: previousColorForElement, changedIds };
  } else {
    previousTransition = undefined;
  }
  previousColors = colors;
  previousColorForElement = (command, id) => (command.type === "DrawGlyph" ? colors.get(id) : undefined);
  return { color: previousColorForElement, transition: previousTransition };
}

/** Stable note-range callback, or null when no notehead needs a warning color. */
export function noteRangeElementColor(
  score: Score | null,
): { color: ElementColor; transition?: ColorTransition } | null {
  if (!score) return null;
  const collected = collectNoteheadColors(score);
  return collected.size === 0 ? null : stableColorForElement(collected);
}

export function highlightOutOfRangeNoteheads(displayList: DisplayList, score: Score | null): DisplayList {
  const range = noteRangeElementColor(score);
  return range ? colorDisplayListElements(displayList, range.color, range.transition) : displayList;
}

function collectNoteheadColors(score: Score): Map<string, string> {
  const partMaps = score.parts.map((part, partIndex) => {
    const cached = partColors.get(part);
    if (cached?.partIndex === partIndex) return cached.colors;
    const colors = collectPartColors(part, partIndex);
    partColors.set(part, { partIndex, colors });
    return colors;
  });
  if (
    previousMerged &&
    previousMerged.parts.length === partMaps.length &&
    previousMerged.parts.every((colors, index) => colors === partMaps[index])
  ) {
    return previousMerged.colors;
  }
  const colors = new Map<string, string>();
  for (const partMap of partMaps) for (const [id, color] of partMap) colors.set(id, color);
  previousMerged = { parts: partMaps, colors };
  return colors;
}

function collectPartColors(part: Part, partIndex: number): Map<string, string> {
  const colors = new Map<string, string>();
  const catalogForState = (state: ActiveInstrumentState) => {
    const instrumentId =
      state.instrumentKey !== undefined ? state.instrument?.instrumentId : part._x?.viritura?.instrumentId;
    return instrumentId ? getCatalogInstrument(instrumentId) : undefined;
  };
  const changes = listInstrumentChanges(part);
  let changeIndex = 0;
  let currentCatalog = catalogForState(initialInstrumentState(part));
  part.measures.forEach((measure, measureIndex) => {
    const measureChanges: { beat: number; catalog: CatalogInstrument | undefined }[] = [];
    while (changes[changeIndex]?.measureIndex === measureIndex) {
      const change = changes[changeIndex]!;
      measureChanges.push({
        beat: (change.position[0] / change.position[1]) * 4,
        catalog: catalogForState(change.state),
      });
      changeIndex++;
    }
    if (!currentCatalog && measureChanges.length === 0) return;

    const cached = measureColors.get(measure);
    if (
      measureChanges.length === 0 &&
      cached &&
      cached.catalog === currentCatalog &&
      cached.partIndex === partIndex &&
      cached.measureIndex === measureIndex
    ) {
      for (const [id, color] of cached.colors) colors.set(id, color);
      return;
    }
    const localColors = new Map<string, string>();
    measure.sequences.forEach((sequence, sequenceIndex) => {
      let eventIndex = 0;
      for (const { event, path } of walkSequenceEvents(sequence.content)) {
        const timing =
          path.length > 1 || measureChanges.length > 0 ? sequenceEventTiming(sequence.content, path, event) : undefined;
        if (timing?.timing === "graceAnchor") continue;
        const suffix = (event.id ?? `__auto_m${measureIndex}_v${sequenceIndex}_e${eventIndex}`).replaceAll("/", "_");
        eventIndex++;
        let catalog = currentCatalog;
        if (timing) {
          for (const change of measureChanges) {
            if (change.beat > timing.onsetBeat + 1e-9) break;
            catalog = change.catalog;
          }
        }
        if (!catalog) continue;
        for (const [noteIndex, note] of (event.notes ?? []).entries()) {
          const range = classifyCatalogNoteRange(catalog, pitchToMidi(note.pitch));
          const color = range === "extension" ? EXTENDED_RANGE_NOTE_COLOR : range ? OUT_OF_RANGE_NOTE_COLOR : undefined;
          if (color) localColors.set(`p${partIndex}/m${measureIndex}/s${sequenceIndex}/${suffix}/n${noteIndex}`, color);
        }
      }
    });
    for (const [id, color] of localColors) colors.set(id, color);
    // Stored scores use structural sharing. A replacement measure or changed
    // incoming instrument must be classified again; mid-bar changes bypass reuse.
    if (measureChanges.length === 0 && currentCatalog) {
      measureColors.set(measure, { catalog: currentCatalog, partIndex, measureIndex, colors: localColors });
    }
    if (measureChanges.length > 0) currentCatalog = measureChanges.at(-1)!.catalog;
  });
  return colors;
}
