import type { TextContent } from "@viritura/core";
import {
  isDenigmaFretboardPayload,
  isDenigmaGapSchemaVersion,
  isDenigmaGapShapeTable,
  hasKnownFretboardReferences,
  hasKnownGapShapeReferences,
  type DenigmaDiagnostic,
  type DenigmaGapOutcome,
  type DenigmaGapReport,
} from "../types";
import { applyTextFormattingGaps } from "./textFormatting";
import { applyChordSymbolGaps } from "./chordSymbols";
import { formattedTextContent, hasUnimportedFormatting } from "./textRuns";
import { isAdaptedDenigmaGap, isPageTextGap, normalizeGapReport, type NormalizedGap } from "./normalizeReport";
import { applyPageFormatGaps, isPageFormatGap } from "./pageFormat";
import { applyPageTextGap, applyTextBlockGap } from "./textBlocks";
import {
  asDocumentRecord,
  ensureArrayProperty,
  ensureRecordProperty,
  ensureViritura,
  eventId,
  TargetIndex,
} from "./targetIndex";
import {
  isChordGap,
  isExpressionGap,
  isMarkerTextGap,
  type KnownMarkerTextGap,
  isNoteheadGap,
  isRecord,
  isSmartShapeGap,
  type AdaptedDenigmaGap,
  type ExpressionPayload,
  type GapAdaptationResult,
  type GapApplication,
  type GeneralLinePayload,
  type JsonRecord,
  type NoteheadPayload,
} from "./types";

function subtypeOf(gap: NormalizedGap): string | undefined {
  if (gap.type === "page-text") return "page-text";
  if (gap.type === "text-block") return "text-block";
  if (gap.type === "articulation" && isRecord(gap.articulation)) {
    return typeof gap.articulation.type === "string" ? gap.articulation.type : undefined;
  }
  if (!isAdaptedDenigmaGap(gap)) return undefined;
  if (isChordGap(gap)) return "chord-symbol";
  if (isNoteheadGap(gap)) return gap.notehead.shape;
  if (isExpressionGap(gap)) return gap.expression.type;
  if (isMarkerTextGap(gap)) return gap.marker;
  if (isSmartShapeGap(gap)) return gap.smartShape.shapeType;
  return undefined;
}

const NOTEHEAD_GLYPH_MAP: Readonly<Record<string, "circleX" | "triangle" | "triangleDown">> = {
  noteheadCircleX: "circleX",
  noteheadCircleXBlack: "circleX",
  noteheadCircleXHalf: "circleX",
  noteheadCircleXWhole: "circleX",
  noteheadCircleXDoubleWhole: "circleX",
  noteheadTriangleUpBlack: "triangle",
  noteheadTriangleUpHalf: "triangle",
  noteheadTriangleUpWhole: "triangle",
  noteheadTriangleUpDoubleWhole: "triangle",
  noteheadTriangleDownBlack: "triangleDown",
  noteheadTriangleDownHalf: "triangleDown",
  noteheadTriangleDownWhole: "triangleDown",
  noteheadTriangleDownDoubleWhole: "triangleDown",
};

function tempoDisplayContent(expression: ExpressionPayload): TextContent | undefined {
  const runs = expression.text?.runs;
  const generatedIndex = runs?.findIndex(
    (run) => (run.glyphs?.length ?? 0) > 0 || run.insert?.kind === "playback-value",
  );
  if (runs && generatedIndex !== undefined && generatedIndex >= 0) {
    const prefix = formattedTextContent({ plain: "", runs: runs.slice(0, generatedIndex) });
    return prefix ? dropTrailingOpener(prefix) : undefined;
  }
  return expression.type === "metronome-mark" ? undefined : expressionContent(expression);
}

/**
 * Drop the opening bracket that introduced the metronome mark we are about to
 * render ourselves, e.g. the `(` of `Allegro (quarter = 120)`.
 */
function dropTrailingOpener(content: TextContent): TextContent | undefined {
  const result = content.map((chunk) => ({ ...chunk }));
  const last = result.at(-1);
  if (last && "text" in last) last.text = last.text.replace(/[\s([{]+$/, "");
  const kept = result.filter((chunk) => !("text" in chunk) || chunk.text !== "");
  return kept.length > 0 ? kept : undefined;
}

function hasVisibleMetronome(expression: ExpressionPayload): boolean {
  return (
    expression.type === "metronome-mark" ||
    expression.text?.runs?.some((run) => run.glyphs?.some((glyph) => glyph.startsWith("metNote"))) === true
  );
}

function outcome(disposition: DenigmaGapOutcome["disposition"], reason?: string): GapApplication {
  return { outcome: { disposition, ...(reason ? { reason } : {}) } };
}

function expressionText(expression: ExpressionPayload): string | undefined {
  const semantic =
    expression.genericText?.text ??
    expression.technique?.text ??
    expression.rehearsalMark?.text ??
    expression.tempo?.text ??
    expression.tempoAlteration?.text ??
    expression.metronome?.tempo.text;
  const text = semantic ?? expression.text?.plain;
  return text?.trim() || undefined;
}

/**
 * The displayed text of an expression as formatted chunks. The formatted
 * payload is preferred because it carries per-run styling and SMuFL glyphs;
 * the semantic string is the fallback for payloads that omit it.
 */
function expressionContent(expression: ExpressionPayload): TextContent | undefined {
  const formatted = formattedTextContent(expression.text);
  if (formatted) return formatted;
  const text = expressionText(expression);
  return text ? [{ text }] : undefined;
}

/** Whether source formatting was lost, for the gap outcome reason. */
function formattingOutcome(expression: ExpressionPayload): GapApplication {
  return hasUnimportedFormatting(expression.text)
    ? outcome("handled-partially", "Preserved text and inline formatting but not the source font or size.")
    : outcome("handled");
}

function gapPosition(gap: AdaptedDenigmaGap): JsonRecord {
  return { fraction: [gap.position?.numerator ?? 0, gap.position?.denominator ?? 1] };
}

function expressionPlacement(gap: AdaptedDenigmaGap): "above" | "below" | undefined {
  if (gap.placements?.some((placement) => placement.kind === "system-bottom")) return "below";
  if (gap.placements?.some((placement) => placement.kind === "system-top")) return "above";
  return undefined;
}

function expressionMeasure(gap: AdaptedDenigmaGap, index: TargetIndex) {
  const direct = index.measure(gap.anchor);
  if (direct?.partMeasure) return direct;
  const staffPlacement = gap.placements?.find((placement) => placement.kind === "staff");
  const placed = staffPlacement ? index.measure(staffPlacement.anchor) : undefined;
  if (placed?.partMeasure) return placed;
  return direct ? index.measure(`P1.m${direct.measureIndex + 1}`) : undefined;
}

/** Native MNX positioned-text chunks; Viritura run styling lives under `_x.viritura`. */
function nativeTextContent(content: TextContent): JsonRecord[] {
  return content.map((chunk) => {
    const native: JsonRecord = "text" in chunk ? { text: chunk.text } : { type: "smufl", glyphs: chunk.glyphs };
    const vendor: JsonRecord = {};
    if (chunk.style) vendor["style"] = chunk.style;
    if ("glyphs" in chunk && chunk.smuflStyle) vendor["smuflStyle"] = chunk.smuflStyle;
    if (Object.keys(vendor).length > 0) native["_x"] = { viritura: vendor };
    return native;
  });
}

function addTextExpression(gap: AdaptedDenigmaGap, expression: ExpressionPayload, index: TargetIndex): GapApplication {
  const existing = index.byId(gap.anchor);
  if (gap.extent === "partial" && Array.isArray(existing?.["text"])) return formattingOutcome(expression);
  const target = expressionMeasure(gap, index);
  const content = expressionContent(expression);
  if (!target?.partMeasure || !content) return outcome("unhandled", "Expression target or plain text is unavailable.");
  const texts = ensureArrayProperty(target.partMeasure, "text");
  const value: JsonRecord = { type: "expression", text: nativeTextContent(content), position: gapPosition(gap) };
  const placement = expressionPlacement(gap);
  if (placement) value["placement"] = placement;
  const staff = gap.staff ?? gap.placements?.find((candidate) => candidate.kind === "staff")?.staff;
  if (staff !== undefined) value["staff"] = staff;
  const duplicate = texts.some(
    (candidate) =>
      isRecord(candidate) &&
      JSON.stringify(candidate["text"]) === JSON.stringify(value["text"]) &&
      JSON.stringify(candidate["position"]) === JSON.stringify(value["position"]) &&
      candidate["staff"] === value["staff"],
  );
  if (!duplicate) texts.push(value);
  return formattingOutcome(expression);
}

function addSystemTextExpression(
  gap: AdaptedDenigmaGap,
  expression: ExpressionPayload,
  index: TargetIndex,
): GapApplication {
  const existing = index.byId(gap.anchor);
  if (gap.extent === "partial" && Array.isArray(existing?.["text"])) {
    return outcome("handled-partially", "Preserved the existing staff text but not its floating system scope.");
  }
  const content = expressionContent(expression);
  if (!content) return outcome("unhandled", "System expression has no displayable text.");

  const scopePlacement = expression.scope === "top-staff" ? "above" : "below";
  const placements = gap.placements?.filter(
    (placement) => placement.kind === "system-top" || placement.kind === "system-bottom",
  );
  const targets =
    placements && placements.length > 0
      ? placements.map((placement) => ({
          anchor: placement.anchor,
          placement:
            placement.placement === "above" || placement.placement === "below"
              ? placement.placement
              : placement.kind === "system-top"
                ? "above"
                : "below",
        }))
      : [{ anchor: gap.anchor, placement: scopePlacement }];
  const hasStaffPlacements = gap.placements?.some((placement) => placement.kind === "staff") === true;
  const placementConflict = targets.some((target) => target.placement !== scopePlacement) && placements !== undefined;
  const resolvedTargets = targets.map((target) => ({ ...target, measure: index.measure(target.anchor) }));
  if (resolvedTargets.some((target) => !target.measure)) {
    return outcome("unhandled", "System expression measure is unavailable.");
  }

  for (const target of resolvedTargets) {
    const measure = target.measure;
    if (!measure) throw new Error("System expression target disappeared after validation.");
    const texts = ensureArrayProperty(ensureViritura(measure.globalMeasure), "systemText");
    const value: JsonRecord = {
      text: content,
      position: gapPosition(gap),
      placement: target.placement,
    };
    const duplicate = texts.some(
      (candidate) =>
        isRecord(candidate) &&
        JSON.stringify(candidate["text"]) === JSON.stringify(value["text"]) &&
        JSON.stringify(candidate["position"]) === JSON.stringify(value["position"]) &&
        candidate["placement"] === value["placement"],
    );
    if (duplicate) continue;

    const identity = JSON.stringify([target.anchor, value["position"], value["placement"], value["text"]]);
    let hash = 2166136261;
    for (let index = 0; index < identity.length; index++) {
      hash = Math.imul(hash ^ identity.charCodeAt(index), 16777619);
    }
    const baseId = `denigma-${(hash >>> 0).toString(16)}`;
    let id = baseId;
    let suffix = 2;
    while (texts.some((candidate) => isRecord(candidate) && candidate["id"] === id)) {
      id = `${baseId}-${suffix++}`;
    }
    texts.push({ id, ...value });
  }

  if (hasStaffPlacements || placementConflict) {
    return outcome(
      "handled-partially",
      "Preserved system text but not all source placements or source vertical position.",
    );
  }
  return outcome(
    "handled-partially",
    hasUnimportedFormatting(expression.text)
      ? "Preserved floating system text but inferred its vertical placement and omitted the source font or size."
      : "Preserved floating system text but inferred its vertical placement.",
  );
}

function applyGenericTextExpression(
  gap: AdaptedDenigmaGap,
  expression: ExpressionPayload,
  index: TargetIndex,
): GapApplication {
  const hasSystemPlacements =
    gap.placements?.some((placement) => placement.kind === "system-top" || placement.kind === "system-bottom") === true;
  if (
    expression.scope === "top-staff" ||
    expression.scope === "bottom-staff" ||
    (expression.scope === "staff" && hasSystemPlacements)
  ) {
    return addSystemTextExpression(gap, expression, index);
  }
  const result = addTextExpression(gap, expression, index);
  if (result.outcome.disposition === "unhandled") return result;
  if (expression.scope === "staff" && !hasSystemPlacements) return result;
  return outcome(
    "handled-partially",
    expression.scope === "staff"
      ? "Preserved staff text but not its conflicting system placement."
      : `Preserved text but not unsupported or unspecified source scope ${JSON.stringify(expression.scope)}.`,
  );
}

function addRehearsalMark(gap: AdaptedDenigmaGap, expression: ExpressionPayload, index: TargetIndex): GapApplication {
  const target = index.measure(gap.anchor);
  const content = expressionContent(expression);
  if (!target || !content) return outcome("unhandled", "Rehearsal-mark target or text is unavailable.");
  const extensions = ensureViritura(target.globalMeasure);
  if (extensions["rehearsalMark"] !== undefined) {
    return outcome(
      "handled-partially",
      "The measure already contains a rehearsal mark; the additional mark was omitted.",
    );
  }
  extensions["rehearsalMark"] = { text: content };
  return formattingOutcome(expression);
}

function markerExists(globalMeasure: JsonRecord, marker: KnownMarkerTextGap["marker"]): boolean {
  const extensions = isRecord(globalMeasure["_x"]) ? globalMeasure["_x"]["viritura"] : undefined;
  const vendor = isRecord(extensions) ? extensions[marker] : undefined;
  return isRecord(globalMeasure[marker]) || isRecord(vendor);
}

/**
 * Finale prints navigation instructions as fully authored text, so imported
 * marker text replaces the generated glyph or label unless the gap says otherwise.
 */
function applyMarkerTextGap(gap: AdaptedDenigmaGap, index: TargetIndex): GapApplication {
  if (!isMarkerTextGap(gap)) {
    return outcome("unhandled", "Expected a partial marker-text gap naming its marker, with plain or formatted text.");
  }
  const target = index.measure(gap.anchor);
  if (!target) return outcome("unhandled", "Marker-text target measure is unavailable.");
  if (!markerExists(target.globalMeasure, gap.marker)) {
    return outcome("unhandled", `Marker-text gap does not target a measure with a ${gap.marker}.`);
  }

  const content =
    typeof gap.text === "string"
      ? gap.text.trim()
        ? [{ text: gap.text }]
        : undefined
      : formattedTextContent(gap.text);
  if (!content) return outcome("unhandled", "Marker-text gap does not contain displayable text.");

  const viritura = ensureViritura(target.globalMeasure);
  const markerText = isRecord(viritura["markerText"]) ? viritura["markerText"] : {};
  if (markerText[gap.marker] !== undefined) {
    return outcome("unhandled", `The ${gap.marker} already has authored text; existing content was preserved.`);
  }
  markerText[gap.marker] = { content, placement: gap.placement ?? "replace" };
  viritura["markerText"] = markerText;
  return typeof gap.text === "string" || !hasUnimportedFormatting(gap.text)
    ? outcome("handled")
    : outcome("handled-partially", "Preserved text and inline formatting but not the source font or size.");
}

function noteValueFromEdu(edu: number): JsonRecord | undefined {
  const values: ReadonlyArray<readonly [number, string]> = [
    [8192, "breve"],
    [4096, "whole"],
    [2048, "half"],
    [1024, "quarter"],
    [512, "eighth"],
    [256, "16th"],
    [128, "32nd"],
    [64, "64th"],
    [32, "128th"],
    [16, "256th"],
    [8, "512th"],
    [4, "1024th"],
    [2, "2048th"],
    [1, "4096th"],
  ];
  const match = values.find(([candidate]) => candidate === edu);
  return match ? { base: match[1] } : undefined;
}

function tempoExtension(tempo: JsonRecord): JsonRecord {
  return ensureViritura(tempo);
}

function findOrCreateTempo(
  gap: AdaptedDenigmaGap,
  expression: ExpressionPayload,
  index: TargetIndex,
): JsonRecord | undefined {
  const direct = index.byId(gap.anchor);
  if (direct && typeof direct["bpm"] === "number") return direct;
  const measure = index.measure(gap.anchor);
  const payload = expression.metronome?.tempo ?? expression.tempo;
  if (!measure || !payload || payload.beatsPerMinute <= 0) return undefined;
  const value = noteValueFromEdu(expression.metronome?.noteTypeEdu || payload.beatUnitEdu);
  if (!value) return undefined;
  const dots = expression.metronome?.augmentationDots;
  if (dots !== undefined && dots > 0) value["dots"] = dots;
  const tempo: JsonRecord = {
    bpm: payload.beatsPerMinute,
    value,
    location: gapPosition(gap),
  };
  const tempos = ensureArrayProperty(measure.globalMeasure, "tempos");
  tempos.push(tempo);
  return tempo;
}

function applyTempoExpression(
  gap: AdaptedDenigmaGap,
  expression: ExpressionPayload,
  index: TargetIndex,
): GapApplication {
  if (expression.type === "tempo-alteration") {
    return addTextExpression(gap, expression, index);
  }
  const tempo = findOrCreateTempo(gap, expression, index);
  if (!tempo) return outcome("unhandled", "No standard tempo target or usable BPM was available.");
  const extensions = tempoExtension(tempo);
  const content = tempoDisplayContent(expression);
  if (content) {
    extensions["text"] = content;
    if (!hasVisibleMetronome(expression)) extensions["showMetronomeMark"] = false;
  }

  const metronome = expression.metronome;
  if (metronome && metronome.displayedBeatsPerMinute !== metronome.tempo.beatsPerMinute) {
    return outcome("handled-partially", "Displayed and playback metronome values differ; playback BPM was retained.");
  }
  return formattingOutcome(expression);
}

function applyExpressionGap(gap: AdaptedDenigmaGap, index: TargetIndex): GapApplication {
  if (!isExpressionGap(gap)) return outcome("unhandled", "Malformed expression payload.");
  switch (gap.expression.type) {
    case "generic-text":
      return applyGenericTextExpression(gap, gap.expression, index);
    case "technique-text": {
      const result = addTextExpression(gap, gap.expression, index);
      return result.outcome.disposition === "unhandled"
        ? result
        : outcome("handled-partially", "Preserved visible text but not performance-technique semantics.");
    }
    case "rehearsal-mark":
      return addRehearsalMark(gap, gap.expression, index);
    case "tempo-mark":
    case "metronome-mark":
    case "tempo-alteration":
      return applyTempoExpression(gap, gap.expression, index);
    default:
      return outcome("unhandled", `Unsupported expression subtype ${gap.expression.type}.`);
  }
}

function applyPlaybackOnlyGap(gap: AdaptedDenigmaGap, index: TargetIndex): GapApplication {
  const tempo = index.byId(gap.anchor);
  if (!tempo || typeof tempo["bpm"] !== "number") {
    return outcome("unhandled", "Playback-only gap does not reference a standard MNX tempo.");
  }
  const extensions = tempoExtension(tempo);
  extensions["showMetronomeMark"] = false;
  extensions["showText"] = false;
  return outcome("handled");
}

function lineText(line: GeneralLinePayload): string | undefined {
  return line.centerFullText?.plain?.trim() || undefined;
}

function lineStyle(line: GeneralLinePayload): { style?: "straight" | "wavy"; partial?: string } {
  if (line.lineStyle === "solid") return { style: "straight" };
  if (line.lineStyle === "char" && line.lineChar?.glyph === "wiggleGlissando") return { style: "wavy" };
  if (line.lineStyle === "char" && line.lineChar?.glyph?.startsWith("wiggle")) {
    return { style: "wavy", partial: "Collapsed a custom waveform to the standard wavy glissando." };
  }
  return { partial: `Unsupported glissando line style ${line.lineStyle}.` };
}

function hasUnsupportedLineDetails(line: GeneralLinePayload): boolean {
  return (
    line.lineVisible === false ||
    line.lineWidth !== undefined ||
    line.dashOn !== undefined ||
    line.dashOff !== undefined ||
    line.startText !== undefined ||
    line.continuationText !== undefined ||
    line.endText !== undefined ||
    line.centerAbbrText !== undefined ||
    (line.startCap?.type !== undefined && line.startCap.type !== "none") ||
    (line.endCap?.type !== undefined && line.endCap.type !== "none")
  );
}

function applyGlissando(gap: AdaptedDenigmaGap, index: TargetIndex): GapApplication {
  if (!isSmartShapeGap(gap) || gap.smartShape.shapeType === "tab-slide") {
    return outcome("unhandled", "Tab slides are not represented by the current Viritura model.");
  }
  const line = gap.smartShape.glissando?.line;
  const source = index.event(gap);
  const target = gap.end ? index.event(gap.end) : undefined;
  const sourceId = source && eventId(source.event);
  const targetId = target && eventId(target.event);
  if (!line || !sourceId || !targetId)
    return outcome("unhandled", "Glissando endpoints or line payload are unavailable.");
  if (line.lineVisible === false) {
    return outcome("unhandled", "Invisible glissando lines are not represented by the current Viritura model.");
  }
  const mappedStyle = lineStyle(line);
  if (!mappedStyle.style) return outcome("unhandled", mappedStyle.partial);

  const extensions = ensureViritura(source.event);
  const glissandos = ensureArrayProperty(extensions, "glissandos");
  const text = lineText(line);
  const value: JsonRecord = {
    target: targetId,
    kind: "glissando",
    style: mappedStyle.style,
    ...(text ? { text } : {}),
  };
  const duplicate = glissandos.some(
    (candidate) => isRecord(candidate) && candidate["target"] === targetId && candidate["kind"] === "glissando",
  );
  if (!duplicate) glissandos.push(value);
  const reason =
    mappedStyle.partial ??
    (line.centerFullText !== undefined || hasUnsupportedLineDetails(line)
      ? "Preserved the semantic line subset and plain center text."
      : gap.end?.anchor !== gap.anchor
        ? "Cross-measure span preserved; cross-system line segmentation is not rendered."
        : undefined);
  return outcome(reason ? "handled-partially" : "handled", reason);
}

function applyTrillLine(gap: AdaptedDenigmaGap, index: TargetIndex): GapApplication {
  if (!isSmartShapeGap(gap)) return outcome("unhandled", "Malformed trill-line payload.");
  const trillLine = gap.smartShape.trillLine;
  const source = index.event(gap);
  const target = gap.end ? index.event(gap.end, true) : undefined;
  const sourceId = source && eventId(source.event);
  const targetId = target && eventId(target.event);
  if (!trillLine || !sourceId || !targetId) return outcome("unhandled", "Trill-line endpoints are unavailable.");

  const markings = ensureRecordProperty(source.event, "markings");
  const extensions = ensureViritura(markings);
  const existing = isRecord(extensions["trill"]) ? extensions["trill"] : {};
  extensions["trill"] = {
    ...existing,
    showSymbol: trillLine.includesTrSymbol,
    extension: { target: targetId, targetEdge: target.edge },
  };
  const reason =
    trillLine.line !== undefined
      ? "Preserved the semantic trill span but not custom line appearance."
      : gap.end?.anchor !== gap.anchor
        ? "Cross-measure span preserved; cross-system line segmentation is not rendered."
        : undefined;
  return outcome(reason ? "handled-partially" : "handled", reason);
}

function applySmartShapeGap(gap: AdaptedDenigmaGap, index: TargetIndex): GapApplication {
  if (!isSmartShapeGap(gap)) return outcome("unhandled", "Malformed smart-shape payload.");
  if (gap.smartShape.kind === "glissando") return applyGlissando(gap, index);
  if (gap.smartShape.kind === "trill-line") return applyTrillLine(gap, index);
  return outcome("unhandled", `Unsupported smart-shape kind ${gap.smartShape.kind}.`);
}

function noteheadShape(payload: NoteheadPayload): {
  shape?: "oval" | "x" | "circleX" | "diamond" | "slash" | "triangle" | "triangleDown";
  reason?: string;
} {
  switch (payload.shape) {
    case "regular":
      return { shape: "oval" };
    case "x":
      return { shape: "x" };
    case "diamond":
      return { shape: "diamond" };
    case "small-slash":
    case "large-slash":
      return { shape: "slash", reason: "Collapsed Finale's small/large slash distinction." };
    case "other": {
      const shape = payload.glyph ? NOTEHEAD_GLYPH_MAP[payload.glyph] : undefined;
      return shape ? { shape, reason: `Mapped the recognized ${payload.glyph} glyph to MNX's ${shape} shape.` } : {};
    }
    default:
      return {};
  }
}

function applyNoteheadGap(gap: AdaptedDenigmaGap, index: TargetIndex): GapApplication {
  if (!isNoteheadGap(gap)) return outcome("unhandled", "Malformed notehead payload.");
  const note = index.byId(gap.anchor);
  if (!note || !isRecord(note["pitch"])) {
    return outcome("unhandled", "Notehead gap does not reference a pitched MNX note.");
  }
  const mapped = noteheadShape(gap.notehead);
  if (!mapped.shape) {
    return outcome(
      "unhandled",
      `Unsupported notehead shape ${gap.notehead.shape}${gap.notehead.glyph ? ` (${gap.notehead.glyph})` : ""}.`,
    );
  }

  const existing = note["notehead"];
  if (existing !== undefined) {
    if (!isRecord(existing) || existing["shape"] !== mapped.shape) {
      return outcome("handled-partially", "An existing MNX notehead override took precedence.");
    }
  } else {
    note["notehead"] = { shape: mapped.shape };
  }

  const reason =
    mapped.reason ??
    (gap.notehead.fill !== "unspecified" ? "Explicit source fill is not represented by Viritura." : undefined);
  return outcome(reason ? "handled-partially" : "handled", reason);
}

type GapAdapter = (gap: AdaptedDenigmaGap, index: TargetIndex) => GapApplication;

const GAP_ADAPTERS: Readonly<Record<string, GapAdapter>> = {
  expression: applyExpressionGap,
  "marker-text": applyMarkerTextGap,
  notehead: applyNoteheadGap,
  "playback-only": applyPlaybackOnlyGap,
  "smart-shape": applySmartShapeGap,
  "text-block": applyTextBlockGap,
};

function applyGap(gap: AdaptedDenigmaGap, index: TargetIndex): GapApplication {
  const adapter = GAP_ADAPTERS[gap.type];
  return adapter ? adapter(gap, index) : outcome("unhandled", `Unsupported Denigma gap type ${gap.type}.`);
}

function assertMnxEnvelope(value: unknown): JsonRecord {
  const document = asDocumentRecord(value);
  if (!document || !isRecord(document["mnx"]) || !isRecord(document["global"]) || !Array.isArray(document["parts"])) {
    throw new Error("Denigma returned invalid MNX: expected mnx, global, and parts at the document root.");
  }
  return document;
}

export function applyDenigmaGapReport(
  mnxJson: string,
  report: DenigmaGapReport,
  indentSpaces?: number,
): GapAdaptationResult {
  const fretboards = report.fretboards === undefined ? {} : report.fretboards;
  const shapes = report.shapes === undefined ? {} : report.shapes;
  if (
    !isDenigmaGapSchemaVersion(report.schemaVersion) ||
    (report.fonts !== undefined && !isRecord(report.fonts)) ||
    !isRecord(fretboards) ||
    !isDenigmaGapShapeTable(shapes) ||
    !Array.isArray(report.gaps) ||
    !Object.values(fretboards).every(isDenigmaFretboardPayload) ||
    !hasKnownFretboardReferences(report.gaps, fretboards) ||
    !hasKnownGapShapeReferences(report.gaps, shapes)
  ) {
    throw new Error(`Unsupported or malformed Denigma gap-report schema version ${String(report.schemaVersion)}.`);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(mnxJson);
  } catch (error) {
    throw new Error(`Denigma returned invalid MNX JSON: ${error instanceof Error ? error.message : String(error)}`);
  }
  const document = assertMnxEnvelope(parsed);
  const index = new TargetIndex(document);
  const diagnostics: DenigmaDiagnostic[] = [];
  const gaps = normalizeGapReport(report);
  const formattingApplications = applyTextFormattingGaps(gaps, index);
  const chordApplications = applyChordSymbolGaps(gaps, index, diagnostics, fretboards);
  // Page text is placed relative to the imported margins and staff size, so formats come first.
  const pageFormats = applyPageFormatGaps(gaps, document);
  diagnostics.push(...pageFormats.diagnostics);
  const outcomes = gaps.map((gap, gapIndex) => {
    let application: GapApplication;
    if (isPageTextGap(gap)) {
      application = applyPageTextGap(gap, gapIndex, index, pageFormats.geometry);
    } else if (isAdaptedDenigmaGap(gap)) {
      application =
        formattingApplications.get(gapIndex) ??
        chordApplications.get(gapIndex) ??
        pageFormats.applications.get(gapIndex) ??
        applyGap(gap, index);
    } else {
      application = outcome("unhandled", "Denigma gap is missing its target anchor.");
    }
    const result: DenigmaGapOutcome = {
      gapIndex,
      type: gap.type,
      ...(subtypeOf(gap) ? { subtype: subtypeOf(gap) } : {}),
      ...(gap.anchor === undefined ? {} : { anchor: gap.anchor }),
      ...application.outcome,
    };
    const isSummarized = isPageFormatGap(gap) && result.disposition === "handled-partially";
    if (result.disposition !== "handled" && !isSummarized) {
      diagnostics.push({
        severity: "warning",
        message: `Denigma gap ${gapIndex + 1} (${result.subtype ?? result.type}) was ${result.disposition}: ${result.reason ?? "no reason provided"}`,
      });
    }
    return result;
  });

  return {
    mnxJson: JSON.stringify(document, null, indentSpaces),
    outcomes,
    diagnostics,
  };
}
