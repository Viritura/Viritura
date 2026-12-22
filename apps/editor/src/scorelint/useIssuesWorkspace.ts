import { useMemo, useRef, useState, type RefObject } from "react";
import { usePanelState } from "@viritura/ui";
import type { ScoreCanvasHandle } from "../components/ScoreCanvas";
import { useSelectionActions } from "../store/selectionStore";
import { resolveIssueAnchor, type IssueMarker, type ScoreIssue } from "./anchors";
import { scorelintConfigJson } from "./projectConfig";
import { proposalsByFinding } from "./proposals";
import { SEVERITIES } from "./issueGroups";
import type { Severity } from "./report";
import { issuesToggleStep, type HiddenByToggle } from "./issuesPanelToggle";
import { useFixReview } from "./useFixReview";
import { useProjectConfig } from "./useProjectConfig";
import { useScorelint } from "./useScorelint";

const EMPTY_ISSUES: readonly ScoreIssue[] = [];

export function useIssuesWorkspace(available: boolean, canvasRef: RefObject<ScoreCanvasHandle | null>) {
  const config = useProjectConfig();
  const configJson = config.state.kind === "ready" ? scorelintConfigJson(config.state.config) : undefined;
  const { score, documentGeneration, state: analysis, isCurrent } = useScorelint(available, configJson);
  const state = config.state.kind === "error" ? config.state : analysis;
  const fixes = useFixReview({
    score,
    documentGeneration,
    configJson,
    wire: state.kind === "report" ? state.wire : undefined,
  });
  const [open, setOpenState] = useState(false);
  const [severities, setSeverities] = useState<ReadonlySet<Severity>>(() => new Set(SEVERITIES));
  const panel = usePanelState({ storageKey: "viritura.issues.w", defaultWidth: 400, min: 280, max: 640 });
  const hiddenByToggle = useRef<HiddenByToggle | null>(null);
  const { selectElement, selectMeasure } = useSelectionActions();

  function setOpen(next: boolean) {
    hiddenByToggle.current = null;
    setOpenState(next);
  }

  /** Folds the Issues panel into the activity's Ctrl+\ panel toggle. */
  function togglePanels(mode: { leftPanelCollapsed: boolean; onTogglePanels: () => void }) {
    const step = issuesToggleStep(open, hiddenByToggle.current, mode.leftPanelCollapsed);
    hiddenByToggle.current = step.hidden;
    if (step.open !== open) setOpenState(step.open);
    if (step.toggleMode) mode.onTogglePanels();
  }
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

  return {
    score,
    documentGeneration,
    state,
    issues,
    markers,
    open,
    setOpen,
    togglePanels,
    severities,
    setSeverities,
    panel: { width: panel.width, setWidth: panel.setWidth },
    reveal,
    fixes,
    config,
  };
}
