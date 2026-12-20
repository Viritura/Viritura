import { useMemo, useState, type RefObject } from "react";
import type { ScoreCanvasHandle } from "../components/ScoreCanvas";
import { useSelection, useSelectionActions } from "../store/selectionStore";
import { resolveSelectionScope } from "../store/selectionUtils";
import { resolveIssueAnchor, type IssueMarker, type ScoreIssue } from "./anchors";
import { proposalsByFinding } from "./proposals";
import { useFixReview } from "./useFixReview";
import { useScorelint } from "./useScorelint";

const EMPTY_ISSUES: readonly ScoreIssue[] = [];

export function useIssuesWorkspace(available: boolean, canvasRef: RefObject<ScoreCanvasHandle | null>) {
  const { score, documentGeneration, state, isCurrent } = useScorelint(available);
  const fixes = useFixReview({ score, documentGeneration, wire: state.kind === "report" ? state.wire : undefined });
  const [open, setOpen] = useState(false);
  const selection = useSelection();
  const { selectElement, selectMeasure } = useSelectionActions();
  const scope = useMemo(
    () => (score && open ? resolveSelectionScope(selection, score) : null),
    [open, score, selection],
  );
  const issues = useMemo(() => {
    if (state.kind !== "report" || !score) return EMPTY_ISSUES;
    const proposals =
      state.proposals.kind === "ready"
        ? proposalsByFinding(state.report.findings, state.proposals.set.proposals)
        : undefined;
    return state.report.findings.map((finding) => ({
      finding,
      anchor: resolveIssueAnchor(score, state.wire, finding.location),
      proposal: proposals?.get(finding),
    }));
  }, [score, state]);
  const markers = useMemo(
    () =>
      issues.flatMap(({ anchor, finding }): IssueMarker[] => (anchor ? [{ anchor, severity: finding.severity }] : [])),
    [issues],
  );

  function reveal(issue: ScoreIssue): string | undefined {
    if (!isCurrent()) return "The score changed. Wait for the updated findings.";
    const { anchor } = issue;
    if (!anchor) return "This finding has no reliable position in the score.";
    const point = canvasRef.current?.revealIssue(anchor);
    if (!point) return "This passage is not visible in the current layout.";
    if (anchor.elementId) selectElement(anchor.elementId, { ...point, sourceStaff: anchor.staff });
    else if (anchor.partIndex !== undefined) {
      selectMeasure(point.partIndex, point.staffIndex, point.measureIndex, point.localStaffIndex);
    }
    return undefined;
  }

  return { score, documentGeneration, state, issues, markers, scope, open, setOpen, reveal, fixes };
}
