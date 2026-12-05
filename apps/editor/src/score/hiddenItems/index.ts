import type { DisplayList, RenderCommand } from "@viritura/renderer";
import type { Score, SequenceContent } from "@viritura/core";
import { fractionToDuration, HIDDEN_REST_ID_PREFIX, hiddenRestPlaceholderSuffix } from "../hiddenRestMutations";
import { canonicalChordSymbolId, chordSymbolId } from "../ElementPath";
import { colorDisplayListElements } from "./displayListColors";

export { colorDisplayListElements, type ColorTransition } from "./displayListColors";

export const HIDDEN_ITEM_COLOR = "#777777";

interface JsonObject {
  [key: string]: unknown;
}

function isObject(value: unknown): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function projectContent(content: unknown[], parentPath: readonly number[] = []): boolean {
  let changed = false;
  for (let index = 0; index < content.length; index++) {
    const item = content[index];
    const path = [...parentPath, index];
    if (!isObject(item)) continue;
    if (item["type"] === "space" && Array.isArray(item["duration"]) && item["duration"].length === 2) {
      const duration = fractionToDuration(item["duration"] as [number, number]);
      if (!duration) continue;
      content[index] = {
        id: hiddenRestPlaceholderSuffix({ contentPath: path, eventIndex: index }),
        duration,
        rest: {},
      };
      changed = true;
      continue;
    }
    if (item["type"] !== "tuplet" || !Array.isArray(item["content"])) continue;
    changed = projectContent(item["content"], path) || changed;
  }
  return changed;
}

function revealChordSymbols(measure: unknown): boolean {
  if (!isObject(measure)) return false;
  const extensions = measure["_x"];
  const vendor = isObject(extensions) ? extensions["viritura"] : undefined;
  if (!isObject(vendor) || !Array.isArray(vendor["chordSymbols"])) return false;
  let changed = false;
  for (const chord of vendor["chordSymbols"]) {
    if (isObject(chord) && chord["hide"] === true) {
      chord["hide"] = false;
      changed = true;
    }
  }
  return changed;
}

/** Reveal hidden notation only in the engine-facing copy, preserving source indices. */
export function projectHiddenItemsForWrite(mnxJson: string): string {
  if (!mnxJson) return mnxJson;
  const root: unknown = JSON.parse(mnxJson);
  if (!isObject(root)) return mnxJson;
  let changed = false;
  const projectMeasure = (measure: unknown) => {
    if (!isObject(measure) || !Array.isArray(measure["sequences"])) return;
    for (const sequence of measure["sequences"]) {
      if (isObject(sequence) && Array.isArray(sequence["content"])) {
        changed = projectContent(sequence["content"]) || changed;
      }
    }
  };
  for (const part of Array.isArray(root["parts"]) ? root["parts"] : []) {
    if (!isObject(part) || !Array.isArray(part["measures"])) continue;
    for (const measure of part["measures"]) projectMeasure(measure);
  }
  if (isObject(root["partMeasures"])) {
    for (const measures of Object.values(root["partMeasures"])) {
      if (!isObject(measures)) continue;
      for (const measure of Object.values(measures)) projectMeasure(measure);
    }
  }
  const global = root["global"];
  if (isObject(global) && Array.isArray(global["measures"])) {
    for (const measure of global["measures"]) changed = revealChordSymbols(measure) || changed;
  }
  if (isObject(root["globalMeasures"])) {
    for (const measure of Object.values(root["globalMeasures"])) {
      changed = revealChordSymbols(measure) || changed;
    }
  }
  return changed ? JSON.stringify(root) : mnxJson;
}

function contentHasSpace(content: readonly SequenceContent[]): boolean {
  return content.some((item) => item.type === "space" || (item.type === "tuplet" && contentHasSpace(item.content)));
}

export function scoreHasHiddenItems(score: Score | null): boolean {
  return (
    (score?.global.measures.some((measure) => measure.chordSymbols?.some((chord) => chord.hide === true)) ||
      score?.parts.some((part) =>
        part.measures.some((measure) => measure.sequences.some((sequence) => contentHasSpace(sequence.content))),
      )) ??
    false
  );
}

let hiddenChordKey = "";
let hiddenItemColor: ((command: RenderCommand, id: string) => string | undefined) | undefined;

/** Reuse the callback while hidden chords are unchanged so retained segments keep their cached colors. */
function hiddenItemColorFor(hiddenChords: ReadonlySet<string>) {
  const key = [...hiddenChords].join("\n");
  if (hiddenItemColor && key === hiddenChordKey) return hiddenItemColor;
  hiddenChordKey = key;
  hiddenItemColor = (command, id) => {
    if (!("color" in command)) return undefined;
    const chordId = canonicalChordSymbolId(id);
    return id.includes(HIDDEN_REST_ID_PREFIX) || (chordId !== null && hiddenChords.has(chordId))
      ? HIDDEN_ITEM_COLOR
      : undefined;
  };
  return hiddenItemColor;
}

const hiddenChordsByMeasures = new WeakMap<Score["global"]["measures"], Set<string>>();

/** Stable per-element hidden-item tint for `score`; identity changes only when hidden chords change. */
export function hiddenItemColorForScore(
  score: Score | null,
): (command: RenderCommand, id: string) => string | undefined {
  const measures = score?.global.measures ?? [];
  let hiddenChords = hiddenChordsByMeasures.get(measures);
  if (!hiddenChords) {
    const collected = new Set<string>();
    measures.forEach((measure, measureIndex) => {
      measure.chordSymbols?.forEach((chord, index) => {
        if (chord.hide === true) collected.add(chordSymbolId(measureIndex, index));
      });
    });
    hiddenChordsByMeasures.set(measures, collected);
    hiddenChords = collected;
  }
  return hiddenItemColorFor(hiddenChords);
}

export function tintHiddenItems(displayList: DisplayList, score: Score | null): DisplayList {
  return colorDisplayListElements(displayList, hiddenItemColorForScore(score));
}
