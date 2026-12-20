import { useMemo } from "react";
import { ScoreReviewDialog } from "../components/scoreComparison";
import { STALE_FIX_MESSAGE, type FixReview } from "./useFixReview";

interface FixReviewDialogProps {
  review: FixReview | undefined;
  stale: boolean;
  onAccept: () => void;
  onReject: () => void;
}

/** Visual before/after review of Scorelint fixes; nothing changes until Accept. */
export function FixReviewDialog({ review, stale, onAccept, onReject }: FixReviewDialogProps) {
  const change = useMemo(
    () => (review ? { current: review.analyzed, proposed: review.commit.proposed } : undefined),
    [review],
  );
  if (!review || !change) return null;
  return (
    <ScoreReviewDialog
      title={review.title}
      summary={review.summary}
      change={change}
      changeDetails={review.details}
      acceptDisabledReason={stale ? STALE_FIX_MESSAGE : undefined}
      onAccept={onAccept}
      onReject={onReject}
    />
  );
}
