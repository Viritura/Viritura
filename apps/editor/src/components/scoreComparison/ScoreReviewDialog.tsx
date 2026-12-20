import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Check, X } from "lucide-react";
import {
  ButtonGroup,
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
  const original = useMemo(() => serializeExcerpt(review.before, range?.before), [review.before, range]);
  const modified = useMemo(() => serializeExcerpt(review.after, range?.after), [review.after, range]);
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
  const { originalDl, modifiedDl, fitToContent } = engine;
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
  const contentWidth = Math.max(originalDl?.width ?? 0, modifiedDl?.width ?? 0);
  const arrangement = choice ?? preferredArrangement(areaWidth, contentWidth, getLifeSizeZoom());
  useLayoutEffect(() => {
    if (originalDl || modifiedDl) fitToContent();
  }, [arrangement, areaWidth, originalDl, modifiedDl, fitToContent]);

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
        onResetZoom={fitToContent}
      />
    </>
  );
}
