import { useCallback, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Check, X } from "lucide-react";
import {
  ButtonGroup,
  Checkbox,
  Dialog,
  DialogCancelButton,
  DialogPrimaryButton,
  DialogTitle,
  PanelActionButton,
  PreviewStatusBar,
} from "@viritura/ui";
import { useDiffEngine } from "../../hooks/useDiffEngine";
import { MAX_ZOOM, MIN_ZOOM } from "../../viewport";
import { formatZoomPercent, getLifeSizeZoom } from "../../zoomScale";
import { preferredArrangement, type Arrangement } from "./comparisonArrangement";
import { excerptRegion, excerptZoomLimits } from "./excerptFit";
import { NotationComparison } from "./NotationComparison";
import type { ExcerptSpacing } from "../../diff/excerptSpacing";
import { describeRange, excerptSpacing, prepareReview, serializeExcerpt, type ReviewChange } from "./reviewRanges";
import styles from "./ScoreReviewDialog.module.css";

interface ScoreReviewDialogProps {
  readonly title: string;
  readonly summary: string;
  readonly change: ReviewChange;
  readonly changeDetails?: readonly string[];
  /** When set, Accept is disabled and this reason is announced (for example, a stale proposal). */
  readonly blockedReason?: string;
  readonly onAccept: () => void;
  readonly onReject: () => void;
}

export function ScoreReviewDialog({
  title,
  summary,
  change,
  changeDetails,
  blockedReason,
  onAccept,
  onReject,
}: ScoreReviewDialogProps) {
  const review = useMemo(() => {
    try {
      return prepareReview(change);
    } catch (error) {
      console.error("Could not prepare score review:", error);
      return null;
    }
  }, [change]);

  return (
    <Dialog open onClose={onReject} size="full" dismissOnOutsideClick={false}>
      <div className={styles.root}>
        <header className={styles.header}>
          <div>
            <DialogTitle>{title}</DialogTitle>
            <p>{summary}</p>
          </div>
          <div className={styles.actions}>
            <DialogCancelButton>
              <X size={14} /> Reject
            </DialogCancelButton>
            <DialogPrimaryButton onClick={onAccept} disabled={!review || blockedReason !== undefined}>
              <Check size={14} /> Accept
            </DialogPrimaryButton>
          </div>
        </header>
        {blockedReason !== undefined && (
          <p className={styles.details} role="alert">
            {blockedReason}
          </p>
        )}
        {review ? (
          <ReviewExcerpts review={review} changeDetails={changeDetails} />
        ) : (
          <p className={styles.details} role="alert">
            This change cannot be previewed against the current score.
          </p>
        )}
      </div>
    </Dialog>
  );
}

function ReviewExcerpts({
  review,
  changeDetails,
}: {
  review: ReturnType<typeof prepareReview>;
  changeDetails?: readonly string[];
}) {
  const [selected, setSelected] = useState(0);
  const index = Math.min(selected, Math.max(0, review.ranges.length - 1));
  const range = review.ranges[index];
  const [showAllStaves, setShowAllStaves] = useState(false);
  const parts = showAllStaves ? undefined : range?.parts;
  const original = useMemo(() => serializeExcerpt(review.before, range?.before, parts), [review.before, range, parts]);
  const modified = useMemo(() => serializeExcerpt(review.after, range?.after, parts), [review.after, range, parts]);
  const referenceSide = range?.before ? "before" : "after";
  const referenceText = useMemo(() => {
    const score = review[referenceSide];
    return serializeExcerpt(score, [0, score.global.measures.length - 1]);
  }, [review, referenceSide]);
  const spacing = useMemo(() => {
    const measures = range?.[referenceSide];
    return measures && excerptSpacing(review[referenceSide], referenceText, measures);
  }, [review, range, referenceSide, referenceText]);
  const contextMeasures = useMemo(() => {
    const local = (indexes: readonly number[] | undefined, start: number | undefined) =>
      new Set((indexes ?? []).map((index) => index - (start ?? 0)));
    return {
      original: local(range?.context.before, range?.before?.[0]),
      modified: local(range?.context.after, range?.after?.[0]),
    };
  }, [range]);
  const details = [
    review.changedMeasures === 0
      ? "No measure content changes."
      : `${review.changedMeasures} changed measure${review.changedMeasures === 1 ? "" : "s"}.`,
    ...(review.metadataChanged ? ["Score information changed."] : []),
    ...(review.scoreWide ? ["Score or part settings changed; some changes may not appear in notation."] : []),
    ...(changeDetails ?? []),
  ];
  return (
    <>
      <p className={styles.details}>{details.join(" ")}</p>
      {range && (
        <ExcerptComparison
          original={original}
          modified={modified}
          spacing={spacing}
          contextMeasures={contextMeasures}
          navigation={
            <>
              <span aria-live="polite">
                Before: {describeRange(range.before)} · After: {describeRange(range.after)}
              </span>
              {range.parts && (
                <Checkbox
                  label="Show all staves"
                  checked={showAllStaves}
                  onChange={(event) => setShowAllStaves(event.target.checked)}
                />
              )}
              {review.ranges.length > 1 && (
                <div className={styles.actions}>
                  <PanelActionButton disabled={index === 0} onClick={() => setSelected(index - 1)}>
                    Previous excerpt
                  </PanelActionButton>
                  <span>
                    Excerpt {index + 1} of {review.ranges.length}
                  </span>
                  <PanelActionButton
                    disabled={index === review.ranges.length - 1}
                    onClick={() => setSelected(index + 1)}
                  >
                    Next excerpt
                  </PanelActionButton>
                </div>
              )}
            </>
          }
        />
      )}
    </>
  );
}

/** Breathing room around the fitted music, in staff spaces. */
const EXCERPT_PADDING_SP = 1;
/** Spatium of the horizon layout used when an excerpt has no page spacing. */
const FALLBACK_SPATIUM = 12;

const ARRANGEMENTS: { value: Arrangement; label: string }[] = [
  { value: "side", label: "Side by side" },
  { value: "stacked", label: "Stacked" },
];

function ExcerptComparison({
  original,
  modified,
  spacing,
  contextMeasures,
  navigation,
}: {
  original: string;
  modified: string;
  spacing: ExcerptSpacing | undefined;
  contextMeasures: { original: ReadonlySet<number>; modified: ReadonlySet<number> };
  navigation: ReactNode;
}) {
  const engine = useDiffEngine({
    originalJson: original,
    modifiedJson: modified,
    showSource: false,
    spacing,
    contextMeasures,
  });
  const { originalDl, modifiedDl, fitToRegion } = engine;
  const spatium = spacing?.page.spatium;
  const region = useMemo(
    () => excerptRegion([originalDl, modifiedDl], (spatium ?? 0) * EXCERPT_PADDING_SP),
    [originalDl, modifiedDl, spatium],
  );
  const fit = useCallback(() => {
    if (!region) return;
    const limits = excerptZoomLimits(spatium ?? FALLBACK_SPATIUM, getLifeSizeZoom());
    fitToRegion(region, limits.min, limits.max);
  }, [region, spatium, fitToRegion]);
  const [choice, setChoice] = useState<Arrangement | null>(null);
  const [areaWidth, setAreaWidth] = useState(0);
  const areaRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const area = areaRef.current;
    if (!area) return;
    setAreaWidth(area.clientWidth);
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => setAreaWidth(area.clientWidth));
    observer.observe(area);
    return () => observer.disconnect();
  }, [engine.oversized]);
  const contentWidth = region ? region.right - region.left : 0;
  const arrangement = choice ?? preferredArrangement(areaWidth, contentWidth, getLifeSizeZoom());
  useLayoutEffect(fit, [arrangement, areaWidth, fit]);

  if (engine.oversized) {
    return (
      <p className={styles.details} role="status">
        This excerpt is too large to preview.
      </p>
    );
  }
  return (
    <>
      <div className={styles.navigation}>
        {navigation}
        <ButtonGroup
          className={styles.arrangement}
          ariaLabel="Comparison layout"
          options={ARRANGEMENTS}
          value={arrangement}
          onChange={setChoice}
        />
      </div>
      <div className={styles.comparison} ref={areaRef}>
        <NotationComparison engine={engine} layout={arrangement} />
      </div>
      <PreviewStatusBar
        zoom={engine.viewport.zoom}
        zoomLabel={formatZoomPercent(engine.viewport.zoom)}
        minZoom={MIN_ZOOM}
        maxZoom={MAX_ZOOM}
        onZoomChange={engine.setZoom}
        onResetZoom={fit}
      />
    </>
  );
}
