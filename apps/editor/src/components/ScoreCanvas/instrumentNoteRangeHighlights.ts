import {
  initialInstrumentState,
  listInstrumentChanges,
  pitchToMidi,
  walkSequenceEvents,
  type ActiveInstrumentState,
  type PartMeasure,
  type Score,
} from "@viritura/core";
import type { DisplayList, RenderCommand } from "@viritura/renderer";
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

interface CachedHighlight {
  elementIds: DisplayList["elementIds"];
  commandCount: number;
  colors: ReadonlyMap<string, string>;
  commands: RenderCommand[];
}

// Retained layers keep their command arrays across edits; with an unchanged
// colour map their highlighted commands can be reused rather than rescanned.
const highlightedLayers = new WeakMap<readonly RenderCommand[], CachedHighlight>();
let previousColors: Map<string, string> | null = null;

function stableColors(colors: Map<string, string>): Map<string, string> {
  const previous = previousColors;
  if (previous && previous.size === colors.size) {
    let same = true;
    for (const [id, color] of colors) {
      if (previous.get(id) !== color) {
        same = false;
        break;
      }
    }
    if (same) return previous;
  }
  previousColors = colors;
  return colors;
}

export function highlightOutOfRangeNoteheads(displayList: DisplayList, score: Score | null): DisplayList {
  if (!score) return displayList;
  const collected = collectNoteheadColors(score);
  if (collected.size === 0) return displayList;
  const noteheadColors = stableColors(collected);

  const highlighted: DisplayList = { ...displayList };
  applyHighlights(highlighted, displayList, noteheadColors);
  const finalizeRetainedFrame = displayList.finalizeRetainedFrame;
  if (finalizeRetainedFrame) {
    Object.defineProperty(highlighted, "finalizeRetainedFrame", {
      configurable: true,
      writable: true,
      value: () => {
        finalizeRetainedFrame();
        Object.assign(highlighted, displayList);
        delete highlighted.finalizeRetainedFrame;
        applyHighlights(highlighted, displayList, noteheadColors);
      },
    });
  }
  return highlighted;
}

function applyHighlights(target: DisplayList, source: DisplayList, noteheadColors: ReadonlyMap<string, string>): void {
  target.commands = highlightCommands(source, noteheadColors);

  if (!source.retainedRenderLayers) return;
  const retainedRenderLayers = source.retainedRenderLayers.map((layer) => {
    const layerCommands = highlightLayerCommands(layer.displayList, noteheadColors);
    if (layerCommands === layer.displayList.commands) return layer;
    return { ...layer, displayList: { ...layer.displayList, commands: layerCommands } };
  });
  Object.defineProperty(target, "retainedRenderLayers", {
    configurable: true,
    writable: true,
    value: retainedRenderLayers,
  });
}

function collectNoteheadColors(score: Score): Map<string, string> {
  const colors = new Map<string, string>();
  score.parts.forEach((part, partIndex) => {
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
            path.length > 1 || measureChanges.length > 0
              ? sequenceEventTiming(sequence.content, path, event)
              : undefined;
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
            const color =
              range === "extension" ? EXTENDED_RANGE_NOTE_COLOR : range ? OUT_OF_RANGE_NOTE_COLOR : undefined;
            if (color)
              localColors.set(`p${partIndex}/m${measureIndex}/s${sequenceIndex}/${suffix}/n${noteIndex}`, color);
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
  });
  return colors;
}

function highlightLayerCommands(
  displayList: DisplayList,
  noteheadColors: ReadonlyMap<string, string>,
): RenderCommand[] {
  const cached = highlightedLayers.get(displayList.commands);
  if (
    cached &&
    cached.colors === noteheadColors &&
    cached.elementIds === displayList.elementIds &&
    cached.commandCount === displayList.commands.length
  ) {
    return cached.commands;
  }
  const commands = highlightCommands(displayList, noteheadColors);
  highlightedLayers.set(displayList.commands, {
    elementIds: displayList.elementIds,
    commandCount: displayList.commands.length,
    colors: noteheadColors,
    commands,
  });
  return commands;
}

function highlightCommands(displayList: DisplayList, noteheadColors: ReadonlyMap<string, string>): RenderCommand[] {
  const source = displayList.commands;
  const elementIds = displayList.elementIds;
  if (!elementIds) return source;
  let commands = source;
  for (let index = 0; index < source.length; index++) {
    const command = source[index]!;
    if (command.type !== "DrawGlyph") continue;
    const id = elementIds[index];
    const color = id ? noteheadColors.get(id) : undefined;
    if (!color) continue;
    if (commands === source) commands = source.slice();
    commands[index] = { ...command, color };
  }
  return commands;
}
