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

/** Warning colors per measure index; unchanged measures keep their map identity. */
type PartColors = readonly ReadonlyMap<string, string>[];

const NO_COLORS: ReadonlyMap<string, string> = new Map();
const measureColors = new WeakMap<PartMeasure, CachedMeasureColors>();
// Range colors depend only on the part, so structurally shared parts are reused.
const partColors = new WeakMap<Part, { partIndex: number; colors: PartColors; size: number }>();

type ElementColor = (command: RenderCommand, id: string) => string | undefined;

let previousColors: PartColors[] | undefined;
let previousColorForElement: ElementColor | undefined;
let previousTransition: ColorTransition | undefined;

/** Parse the leading `p<part>/m<measure>/` of an element ID. */
function partMeasureOf(id: string): [number, number] | null {
  const match = /^p(\d+)\/m(\d+)\//.exec(id);
  return match ? [Number(match[1]), Number(match[2])] : null;
}

function addMeasureDiff(
  changedIds: Set<string>,
  before: ReadonlyMap<string, string>,
  after: ReadonlyMap<string, string>,
) {
  if (before === after) return;
  for (const [id, color] of after) if (before.get(id) !== color) changedIds.add(id);
  for (const id of before.keys()) if (!after.has(id)) changedIds.add(id);
}

/** IDs whose color differs, visiting only parts and measures whose maps were replaced. */
function changedColorIds(previous: readonly PartColors[], colors: readonly PartColors[]): Set<string> {
  const changedIds = new Set<string>();
  for (let part = 0; part < Math.max(previous.length, colors.length); part++) {
    const before = previous[part] ?? [];
    const after = colors[part] ?? [];
    if (before === after) continue;
    for (let measure = 0; measure < Math.max(before.length, after.length); measure++) {
      addMeasureDiff(changedIds, before[measure] ?? NO_COLORS, after[measure] ?? NO_COLORS);
    }
  }
  return changedIds;
}

function stableColorForElement(colors: PartColors[]): { color: ElementColor; transition?: ColorTransition } {
  const previous = previousColors;
  if (previous && previousColorForElement) {
    const changedIds = changedColorIds(previous, colors);
    if (changedIds.size === 0) {
      previousColors = colors;
      return { color: previousColorForElement, transition: previousTransition };
    }
    previousTransition = { from: previousColorForElement, changedIds };
  } else {
    previousTransition = undefined;
  }
  previousColors = colors;
  previousColorForElement = (command, id) => {
    if (command.type !== "DrawGlyph") return undefined;
    const position = partMeasureOf(id);
    return position ? colors[position[0]]?.[position[1]]?.get(id) : undefined;
  };
  return { color: previousColorForElement, transition: previousTransition };
}

/** Stable note-range callback, or null when no notehead needs a warning color. */
export function noteRangeElementColor(
  score: Score | null,
): { color: ElementColor; transition?: ColorTransition } | null {
  if (!score) return null;
  let size = 0;
  const colors = score.parts.map((part, partIndex) => {
    let cached = partColors.get(part);
    if (cached?.partIndex !== partIndex) {
      cached = { partIndex, ...collectPartColors(part, partIndex) };
      partColors.set(part, cached);
    }
    size += cached.size;
    return cached.colors;
  });
  return size === 0 ? null : stableColorForElement(colors);
}

export function highlightOutOfRangeNoteheads(displayList: DisplayList, score: Score | null): DisplayList {
  const range = noteRangeElementColor(score);
  return range ? colorDisplayListElements(displayList, range.color, range.transition) : displayList;
}

function collectPartColors(part: Part, partIndex: number): { colors: PartColors; size: number } {
  const colors: ReadonlyMap<string, string>[] = [];
  let size = 0;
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
    colors[measureIndex] = NO_COLORS;
    if (!currentCatalog && measureChanges.length === 0) return;

    const cached = measureColors.get(measure);
    if (
      measureChanges.length === 0 &&
      cached &&
      cached.catalog === currentCatalog &&
      cached.partIndex === partIndex &&
      cached.measureIndex === measureIndex
    ) {
      colors[measureIndex] = cached.colors;
      size += cached.colors.size;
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
    colors[measureIndex] = localColors;
    size += localColors.size;
    // Stored scores use structural sharing. A replacement measure or changed
    // incoming instrument must be classified again; mid-bar changes bypass reuse.
    if (measureChanges.length === 0 && currentCatalog) {
      measureColors.set(measure, { catalog: currentCatalog, partIndex, measureIndex, colors: localColors });
    }
    if (measureChanges.length > 0) currentCatalog = measureChanges.at(-1)!.catalog;
  });
  return { colors, size };
}
