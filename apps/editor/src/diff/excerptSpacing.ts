import type { DisplayList, MeasureBounds } from "@viritura/renderer";

/** Page-mode engine parameters, applied identically to both sides of a comparison. */
export interface PageLayout {
  readonly spatium: number;
  readonly pageWidth: number;
  readonly pageSetupJson: string;
}

/**
 * Lays an excerpt out with the spacing its measures receive in the full score.
 * An excerpt is usually a short, final system, which page layout leaves at its
 * natural (minimum) width; the editor instead justifies those measures across
 * a full system. Fitting the excerpt page width to the measures' justified
 * widths in the full score reproduces the editor's spacing.
 */
export interface ExcerptSpacing {
  /** The score's own page settings, used to find the justified measure widths. */
  readonly page: PageLayout;
  /** Settings for the excerpt itself: the same spacing with narrow margins. */
  readonly excerptPage: PageLayout;
  /** Complete document whose page layout supplies the justified measure widths. */
  readonly referenceText: string;
  /** Inclusive measure range the excerpt covers in the reference document. */
  readonly measures: readonly [start: number, end: number];
  /** Right margin of `excerptPage` in layout pixels. */
  readonly marginRight: number;
}

function firstStaffBounds(bounds: readonly MeasureBounds[]): Map<number, MeasureBounds> {
  const byMeasure = new Map<number, MeasureBounds>();
  for (const bound of bounds) {
    const known = byMeasure.get(bound.index);
    if (!known || bound.staffIndex < known.staffIndex) byMeasure.set(bound.index, bound);
  }
  return byMeasure;
}

/** Justified content width of a measure range, excluding system-start clef, key and time prefixes. */
export function justifiedContentWidth(
  bounds: readonly MeasureBounds[],
  [start, end]: readonly [number, number],
): number | undefined {
  const byMeasure = firstStaffBounds(bounds);
  let width = 0;
  let previous: MeasureBounds | undefined;
  for (let index = start; index <= end; index++) {
    const bound = byMeasure.get(index);
    if (!bound || (bound.multimeasureRestCount ?? 1) > 1) return undefined;
    const startsSystem = !previous || bound.systemIndex !== previous.systemIndex;
    width += bound.width - (startsSystem ? bound.prefixWidth : 0);
    previous = bound;
  }
  return width > 0 ? width : undefined;
}

/**
 * Page width at which an excerpt's single system ends exactly where the
 * reference measures' justified widths place it. `probe` is the excerpt laid
 * out at the real page width, which locates the excerpt's own system start.
 */
export function fittedExcerptPageWidth(
  referenceBounds: readonly MeasureBounds[],
  measures: readonly [number, number],
  probe: DisplayList,
  marginRight: number,
): number | undefined {
  const content = justifiedContentWidth(referenceBounds, measures);
  const first = [...firstStaffBounds(probe.measureBounds ?? []).values()].sort((a, b) => a.index - b.index)[0];
  if (content === undefined || !first) return undefined;
  return Math.ceil(first.x + first.prefixWidth + content + marginRight);
}
