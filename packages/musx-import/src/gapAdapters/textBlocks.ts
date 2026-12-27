import type { TextContent, TextFramePageAnchor } from "@viritura/core";
import type { DenigmaGapOutcome } from "../types";
import type { FormattedText } from "./types";
import { ensureArrayProperty, ensureViritura, type TargetIndex } from "./targetIndex";
import { MM_PER_EVPU, roundLength, type PageTextGeometry } from "./pageFormat";
import { formattedTextContent, hasUnimportedFormatting, type FormattedRunFont } from "./textRuns";
import { isFormattedText, isRecord, type AdaptedDenigmaGap, type GapApplication, type JsonRecord } from "./types";
import type { PageTextGap } from "./normalizeReport";

const EVPU_PER_STAFF_SPACE = 24;
const REFERENCE_STAFF_SIZE_EVPU = 96;
const MM_PER_POINT = 25.4 / 72;
/** The engine's body-text size for page frames, in staff spaces; run sizes multiply it. */
const PAGE_TEXT_SIZE_SP = 2;
/** Largest run size the extension schema accepts. */
const MAX_RUN_SIZE = 12;

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function framePresentationReasons(frame: JsonRecord, width: number, height: number): string[] {
  const reasons: string[] = [];
  if (height > 0) reasons.push("The source frame's fixed height is not represented.");
  if (frame["wordWrap"] === false) reasons.push("The source frame disables word wrapping.");
  if (frame["noExpandSingleWord"] === true) reasons.push("Single-word frame expansion is not represented.");
  if (frame["positionFromFrameEdge"] === false) {
    reasons.push("The source frame's handle is not positioned from its edge.");
  }
  if (frame["hasCustomShape"] === true) reasons.push("Custom frame shapes are not represented.");
  if (frame["lineSpacingPercent"] !== undefined && frame["lineSpacingPercent"] !== 100) {
    reasons.push("Source line spacing is not represented.");
  }
  if (frame["borderThickness"] !== undefined && frame["borderThickness"] !== 0) {
    reasons.push("Source border thickness is not represented.");
  }
  if (frame["cornerRadius"] !== undefined && frame["cornerRadius"] !== 0) {
    reasons.push("Rounded source frame corners are not represented.");
  }
  if (width < 0) reasons.push("The source frame width is invalid.");
  return reasons;
}

function framePresentation(
  frame: JsonRecord,
  unit: string,
  evpuPerSpace = EVPU_PER_STAFF_SPACE,
): { value: JsonRecord; reasons: string[] } | undefined {
  if (frame["unit"] !== unit || unit !== "evpu") return undefined;
  const width = frame["width"];
  const height = frame["height"];
  const inset = frame["inset"] ?? 0;
  if (
    !isFiniteNumber(width) ||
    width < 0 ||
    !isFiniteNumber(height) ||
    height < 0 ||
    !isFiniteNumber(inset) ||
    inset < 0
  ) {
    return undefined;
  }

  const value: JsonRecord = {
    paragraphJustification:
      frame["justify"] === "center" || frame["justify"] === "right" || frame["justify"] === "justify"
        ? frame["justify"]
        : "left",
    padding: roundLength(inset / evpuPerSpace),
    // Finale draws nothing for a shown border whose thickness is 0.
    border: frame["showBorder"] === false || frame["borderThickness"] === 0 ? "none" : "solid",
    sourceReference: { unit, referenceStaffSize: REFERENCE_STAFF_SIZE_EVPU },
  };
  if (width > 0) value["width"] = { unit: "staffSpaces", value: roundLength(width / evpuPerSpace) };
  return { value, reasons: framePresentationReasons(frame, width, height) };
}

function outcome(disposition: DenigmaGapOutcome["disposition"], reason?: string): GapApplication {
  return { outcome: { disposition, ...(reason ? { reason } : {}) } };
}

function mergeReasons(reasons: string[]): string | undefined {
  return [...new Set(reasons)].join(" ") || undefined;
}

function hasTextInserts(text: FormattedText | undefined): boolean {
  return text?.runs?.some((run) => run.insert !== undefined) === true;
}

function applyTextBlockOffset(
  vendor: JsonRecord,
  textBlock: JsonRecord,
  frame: JsonRecord,
  target: JsonRecord,
): { horizontalOffset: number; verticalOffset: number; hasMetricPosition: boolean; handleX: number; handleY: number } {
  const handleX = isFiniteNumber(frame["handleOffsetX"]) ? frame["handleOffsetX"] : 0;
  const handleY = isFiniteNumber(frame["handleOffsetY"]) ? frame["handleOffsetY"] : 0;
  const horizontalOffset = (textBlock["horizontalOffset"] as number) + handleX;
  const verticalOffset = (textBlock["verticalOffset"] as number) + handleY;
  const hasMetricPosition = isRecord(target["position"]);
  const existingOffset = vendor["manualOffset"];
  const prior = Array.isArray(existingOffset) && existingOffset.length === 2 ? existingOffset : [0, 0];
  const x = isFiniteNumber(prior[0]) ? prior[0] : 0;
  const y = isFiniteNumber(prior[1]) ? prior[1] : 0;
  const mappedX = hasMetricPosition ? 0 : horizontalOffset / EVPU_PER_STAFF_SPACE;
  if (mappedX !== 0 || verticalOffset !== 0) {
    vendor["manualOffset"] = [x + mappedX, y + verticalOffset / EVPU_PER_STAFF_SPACE];
  }
  return { horizontalOffset, verticalOffset, hasMetricPosition, handleX, handleY };
}

function textBlockReasons(textBlock: JsonRecord, offsets: ReturnType<typeof applyTextBlockOffset>): string[] {
  const reasons: string[] = [];
  if (textBlock["verticalOrigin"] !== "staff-top-line") {
    reasons.push("The source vertical offset origin is not represented.");
  } else if (offsets.verticalOffset !== 0) {
    reasons.push("The source vertical offset is relative to the staff top line, not the text anchor.");
  }
  if (offsets.hasMetricPosition && offsets.horizontalOffset !== 0) {
    reasons.push(
      "The source horizontal offset is measure-relative and cannot be combined exactly with its metric position.",
    );
  }
  if (offsets.handleX !== 0 || offsets.handleY !== 0) {
    reasons.push("Source frame-handle offsets are approximated as text offsets.");
  }
  if (textBlock["unit"] !== "evpu") reasons.push("Source frame units are not supported.");
  return reasons;
}

function applyTextBlockGap(gap: AdaptedDenigmaGap, index: TargetIndex): GapApplication {
  const textBlock = gap["textBlock"];
  const target = index.byId(gap.anchor);
  if (!isRecord(textBlock) || !target || !Array.isArray(target["text"]) || !isRecord(textBlock["frame"])) {
    return outcome("unhandled", "Text-block target or frame payload is unavailable.");
  }
  const presentation = framePresentation(textBlock["frame"], String(textBlock["unit"]));
  if (!presentation || !isFiniteNumber(textBlock["horizontalOffset"]) || !isFiniteNumber(textBlock["verticalOffset"])) {
    return outcome("unhandled", "Text-block frame units or offsets are invalid.");
  }

  const vendor = ensureViritura(target);
  vendor["frame"] = presentation.value;
  const frame = textBlock["frame"];
  const offsets = applyTextBlockOffset(vendor, textBlock, frame, target);
  const reasons = [...presentation.reasons, ...textBlockReasons(textBlock, offsets)];
  return outcome(reasons.length > 0 ? "handled-partially" : "handled", mergeReasons(reasons));
}

function pageAnchor(horizontal: string, vertical: string): TextFramePageAnchor | undefined {
  const names: Record<string, TextFramePageAnchor> = {
    "left:top": "top-left",
    "center:top": "top",
    "right:top": "top-right",
    "left:bottom": "bottom-left",
    "center:bottom": "bottom",
    "right:bottom": "bottom-right",
  };
  return names[`${horizontal}:${vertical}`];
}

function uniqueFrameId(score: JsonRecord, base: string): string {
  const frames =
    isRecord(score["_x"]) && isRecord(score["_x"]["viritura"]) ? score["_x"]["viritura"]["textFrames"] : undefined;
  const used = new Set(
    Array.isArray(frames)
      ? frames.flatMap((frame) => (isRecord(frame) && typeof frame["id"] === "string" ? [frame["id"]] : []))
      : [],
  );
  let candidate = base;
  let suffix = 2;
  while (used.has(candidate)) candidate = `${base}-${suffix++}`;
  return candidate;
}

function placementPosition(
  base: JsonRecord,
  placement: JsonRecord,
  isRightPage: boolean,
): { offsetX: number; offsetY: number } | undefined {
  const override = isRecord(placement["position"]) ? placement["position"] : undefined;
  const position = { ...base, ...override };
  const offsetX =
    isRightPage && position["independentRightPages"] === true && isFiniteNumber(position["rightPageOffsetX"])
      ? position["rightPageOffsetX"]
      : position["offsetX"];
  const offsetY =
    isRightPage && position["independentRightPages"] === true && isFiniteNumber(position["rightPageOffsetY"])
      ? position["rightPageOffsetY"]
      : position["offsetY"];
  if (!isFiniteNumber(offsetX) || !isFiniteNumber(offsetY)) return undefined;
  return { offsetX, offsetY };
}

interface PageTextContext {
  text: FormattedText;
  placements: unknown[];
  frame: JsonRecord;
  alignment: JsonRecord;
  position: JsonRecord;
  unit: string;
}

function pageTextContext(pageText: JsonRecord): PageTextContext | undefined {
  const text = isFormattedText(pageText["text"]) ? pageText["text"] : undefined;
  const placements = pageText["placements"];
  const frame = pageText["frame"];
  const alignment = pageText["alignment"];
  const position = pageText["position"];
  const unit = pageText["unit"];
  if (
    !text ||
    !formattedTextContent(text, true) ||
    !Array.isArray(placements) ||
    placements.length === 0 ||
    !isRecord(frame) ||
    !isRecord(alignment) ||
    !isRecord(position) ||
    typeof unit !== "string" ||
    !framePresentation(frame, unit)
  ) {
    return undefined;
  }
  return { text, placements, frame, alignment, position, unit };
}

/** Source units that make one staff space of the target view, after the page's reduction. */
function evpuPerSpaceOf(geometry: PageTextGeometry | undefined): number {
  return geometry ? geometry.spatiumMm / (MM_PER_EVPU * geometry.pageScaling) : EVPU_PER_STAFF_SPACE;
}

/**
 * How far, in mm right and down, the point Finale aligns text to lies from the
 * printable-area anchor Viritura measures from. The two differ when text is
 * aligned to the page edge, or when the view's margins are not this page's own.
 */
function anchorShift(
  { storedMargins, pageMargins }: PageTextGeometry,
  alignment: JsonRecord,
  horizontal: string,
  vertical: string,
): { x: number; y: number } {
  const fromMargin = (axis: string, margin: number): number => (alignment[axis] === "margin" ? margin : 0);
  const left = fromMargin("horizontalFrom", pageMargins.left) - storedMargins.left;
  const right = storedMargins.right - fromMargin("horizontalFrom", pageMargins.right);
  const top = fromMargin("verticalFrom", pageMargins.top) - storedMargins.top;
  const bottom = storedMargins.bottom - fromMargin("verticalFrom", pageMargins.bottom);
  return {
    x: horizontal === "left" ? left : horizontal === "right" ? right : (left + right) / 2,
    y: vertical === "top" ? top : bottom,
  };
}

/**
 * A run size that prints at the source's point size. Fonts marked absolute
 * ignore Finale's page reduction; Viritura cannot record that, so the size is
 * right on import but follows later staff-size changes.
 */
function pageRunSize(geometry: PageTextGeometry, font: FormattedRunFont, reasons: string[]): number | undefined {
  if (font.size === undefined) return undefined;
  if (font.sizeIsPercent || !isFiniteNumber(font.size) || font.size <= 0) {
    reasons.push("A source font size could not be converted.");
    return undefined;
  }
  if (font.absolute) reasons.push("Absolute font sizes are preserved but will follow later staff-size changes.");
  const points = font.absolute ? font.size : font.size * geometry.pageScaling;
  const size = roundLength((points * MM_PER_POINT) / (PAGE_TEXT_SIZE_SP * geometry.spatiumMm));
  if (size > MAX_RUN_SIZE) {
    reasons.push("A source font size exceeds the supported maximum and was reduced.");
    return MAX_RUN_SIZE;
  }
  return size > 0 ? size : undefined;
}

/** Finale sizes a frame without a width to its text, so page alignment alone places the text. */
function paragraphJustificationOf(
  presentation: JsonRecord,
  horizontal: string,
  text: FormattedText,
  reasons: string[],
): unknown {
  const justification = presentation["paragraphJustification"];
  if (presentation["width"] !== undefined || justification === horizontal) return justification;
  if (/\S[^\S\n]*\n\s*\S/.test(text.plain)) {
    reasons.push("Lines of text in a frame without a width follow the frame's page alignment.");
  }
  return horizontal;
}

function alignedPlacement(
  placement: JsonRecord,
  context: PageTextContext,
  isRightPage: boolean,
  reasons: string[],
):
  | {
      horizontal: string;
      vertical: string;
      anchor: TextFramePageAnchor;
      position: { offsetX: number; offsetY: number };
    }
  | undefined {
  const horizontal =
    isRightPage && typeof context.alignment["rightPageHorizontal"] === "string"
      ? context.alignment["rightPageHorizontal"]
      : context.alignment["horizontal"];
  const vertical = context.alignment["vertical"];
  if (typeof horizontal !== "string" || typeof vertical !== "string") {
    reasons.push("A page-text placement has unsupported alignment.");
    return undefined;
  }
  const anchor = pageAnchor(horizontal, vertical);
  const position = placementPosition(context.position, placement, isRightPage);
  if (!anchor || !position) {
    reasons.push("A page-text placement has unsupported alignment or position.");
    return undefined;
  }
  return { horizontal, vertical, anchor, position };
}

function applyPageTextPlacement(
  value: unknown,
  placementIndex: number,
  gapIndex: number,
  context: PageTextContext,
  index: TargetIndex,
  geometries: ReadonlyMap<string, PageTextGeometry>,
  reasons: string[],
): boolean {
  if (!isRecord(value) || value["kind"] !== "page" || typeof value["anchor"] !== "string") {
    reasons.push("A page-text placement has an unsupported target.");
    return false;
  }
  const target = index.scorePage(value["anchor"]);
  if (!target) {
    reasons.push(`Page-text target ${value["anchor"]} is not present in the MNX score views.`);
    return false;
  }
  const placed = alignedPlacement(value, context, (target.pageIndex + 1) % 2 === 1, reasons);
  if (!placed) return false;
  const { horizontal, vertical, anchor, position } = placed;
  const geometry = geometries.get(value["anchor"]);
  const evpuPerSpace = evpuPerSpaceOf(geometry);
  const presentation = framePresentation(context.frame, context.unit, evpuPerSpace)?.value;
  const content: TextContent | undefined = formattedTextContent(
    context.text,
    true,
    geometry && ((font) => pageRunSize(geometry, font, reasons)),
  );
  if (!presentation || !content) return false;

  const isFromMargins =
    context.alignment["horizontalFrom"] === "margin" && context.alignment["verticalFrom"] === "margin";
  if (!geometry && !isFromMargins) reasons.push("Page-edge alignment is approximated using the printable margin.");
  const shift = geometry ? anchorShift(geometry, context.alignment, horizontal, vertical) : { x: 0, y: 0 };
  const spatiumMm = geometry?.spatiumMm ?? 1;
  const handleX = isFiniteNumber(context.frame["handleOffsetX"]) ? context.frame["handleOffsetX"] : 0;
  const handleY = isFiniteNumber(context.frame["handleOffsetY"]) ? context.frame["handleOffsetY"] : 0;
  if (handleX !== 0 || handleY !== 0) reasons.push("Source frame-handle offsets are approximated.");
  const scoreFrames = ensureArrayProperty(ensureViritura(target.score), "textFrames");
  const id = uniqueFrameId(target.score, `denigma-page-text-${gapIndex}-${placementIndex}`);
  scoreFrames.push({
    id,
    locator: { type: "page", pageIndex: target.pageIndex },
    placement: {
      anchor,
      offset: {
        x: roundLength((position.offsetX + handleX) / evpuPerSpace + shift.x / spatiumMm),
        y: roundLength(-(position.offsetY + handleY) / evpuPerSpace + shift.y / spatiumMm),
      },
    },
    width: presentation["width"] ?? { unit: "textColumnFraction", value: 1 },
    content,
    horizontalAlignment: horizontal,
    paragraphJustification: paragraphJustificationOf(presentation, horizontal, context.text, reasons),
    padding: presentation["padding"],
    border: presentation["border"],
    sourceReference: presentation["sourceReference"],
  });
  return true;
}

function fontReason(context: PageTextContext, geometries: ReadonlyMap<string, PageTextGeometry>): string | undefined {
  if (!hasUnimportedFormatting(context.text)) return undefined;
  const sizesImported = context.placements.every(
    (placement) =>
      isRecord(placement) && typeof placement["anchor"] === "string" && geometries.has(placement["anchor"]),
  );
  return sizesImported ? "Source font names are not represented." : "Source font names and sizes are not represented.";
}

function applyPageTextGap(
  gap: PageTextGap,
  gapIndex: number,
  index: TargetIndex,
  geometries: ReadonlyMap<string, PageTextGeometry> = new Map(),
): GapApplication {
  const context = pageTextContext(gap.pageText);
  if (!context) return outcome("unhandled", "Page-text content, placements, or frame data are unavailable.");

  const reasons = [...(framePresentation(context.frame, context.unit)?.reasons ?? [])];
  const fonts = fontReason(context, geometries);
  if (fonts) reasons.push(fonts);
  if (hasTextInserts(context.text)) reasons.push("Dynamic text inserts retain only their visible source fallback.");
  const created = context.placements.reduce<number>(
    (count, placement, placementIndex) =>
      count + Number(applyPageTextPlacement(placement, placementIndex, gapIndex, context, index, geometries, reasons)),
    0,
  );
  if (created === 0) return outcome("unhandled", mergeReasons(reasons) ?? "No page-text placements were imported.");
  if (gap.pageText["assignment"] !== undefined) {
    reasons.push("Page assignments are preserved for exported pages only; future-page repetition is not modeled.");
  }
  return outcome(reasons.length > 0 ? "handled-partially" : "handled", mergeReasons(reasons));
}

export { applyPageTextGap, applyTextBlockGap };
