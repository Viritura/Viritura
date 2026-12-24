import { useMemo, useRef, useState, type RefObject } from "react";
import { usePanelState } from "@viritura/ui";
import type { ScoreCanvasHandle } from "../components/ScoreCanvas";
import { useSelection, useSelectionActions, useSelectionStore } from "../store/selectionStore";
import { resolveIssueAnchor, type FocusedIssue, type IssueMarker, type ScoreIssue } from "./anchors";
import { proposalsByFinding } from "./proposals";
import { SEVERITIES } from "./issueGroups";
import type { Severity } from "./report";
import { issuesToggleStep, type HiddenByToggle } from "./issuesPanelToggle";
import { highlightsSeverity, storeScoreHighlight, storedScoreHighlight, type ScoreHighlight } from "./scoreHighlight";
import { selectionFixTitle, selectionFixes } from "./selectionFixes";
import { useFixReview } from "./useFixReview";
import { useProjectConfig } from "./useProjectConfig";
import { useScorelint } from "./useScorelint";

const EMPTY_ISSUES: readonly ScoreIssue[] = [];
const EMPTY_MARKERS: readonly IssueMarker[] = [];
export function useIssuesWorkspace(available: boolean, canvasRef: RefObject<ScoreCanvasHandle | null>) {
  const config = useProjectConfig();
  const configJson = config.state.kind === "ready" ? (config.state.config.source ?? "{}") : undefined;
  const { score, documentGeneration, state: analysis, isCurrent } = useScorelint(available, configJson);
  const state = config.state.kind === "error" ? config.state : analysis;
  const fixes = useFixReview({
    score,
    documentGeneration,
    configJson,
    wire: state.kind === "report" ? state.wire : undefined,
    order: state.kind === "report" && state.proposals.kind === "ready" ? state.proposals.set.proposals : undefined,
  });
  const [open, setOpenState] = useState(false);
  const [severities, setSeverities] = useState<ReadonlySet<Severity>>(() => new Set(SEVERITIES));
  const [highlight, setHighlightState] = useState<ScoreHighlight>(storedScoreHighlight);
  const [focus, setFocus] = useState<FocusedIssue>();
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
      highlight === "off"
        ? EMPTY_MARKERS
        : issues.flatMap(({ anchor, finding, proposal }): IssueMarker[] =>
            anchor && severities.has(finding.severity) && highlightsSeverity(highlight, finding.severity)
              ? [{ anchor, severity: finding.severity, finding, fixable: proposal !== undefined }]
              : [],
          ),
    [issues, severities, highlight],
  );
  const selection = useSelection();
  const inSelection = useMemo(() => selectionFixes(issues, selection, score), [issues, selection, score]);

  /**
   * The right-click command for the fixable findings in the current selection,
   * read at menu-open time. Findings from an older revision of the score are not offered.
   */
  function selectionFixCommand(): { count: number; action: () => void } | undefined {
    if (!isCurrent()) return undefined;
    const proposals = selectionFixes(issues, useSelectionStore.getState().selection, score);
    if (!proposals.length) return undefined;
    return {
      count: proposals.length,
      action: () => fixes.preview(selectionFixTitle(proposals.length), proposals),
    };
  }

  /** Opens the fix review for a score marker's finding. */
  function fixMarker(marker: IssueMarker): void {
    const proposal = issues.find(({ finding }) => finding === marker.finding)?.proposal;
    if (proposal) fixes.preview(`Preview fix: ${proposal.ruleId}`, [proposal]);
  }

  function reveal(issue: ScoreIssue, scroll = true): string | undefined {
    if (!isCurrent()) return "The score changed. Wait for the updated findings.";
    const { anchor } = issue;
    if (!anchor) return "This finding has no reliable position in the score.";
    const point = canvasRef.current?.revealIssue(anchor, { scroll });
    if (!point) return "This passage is not visible in the current layout.";
    if (anchor.elementId) selectElement(anchor.elementId, { ...point, sourceStaff: anchor.staff });
    else if (anchor.partIndex !== undefined) {
      selectMeasure(point.partIndex, point.staffIndex, point.measureIndex, point.localStaffIndex);
    }
    return undefined;
  }

  /** Selects a score marker's finding: opens the panel on its row and selects its notation. */
  function selectMarker(marker: IssueMarker, options: { scroll: boolean }) {
    const issue = issues.find(({ finding }) => finding === marker.finding);
    if (!issue) return;
    const navigation = reveal(issue, options.scroll);
    setOpen(true);
    setFocus({ finding: issue.finding, navigation });
  }

  function setHighlight(next: ScoreHighlight) {
    setHighlightState(next);
    storeScoreHighlight(next);
  }

  return {
    score,
    documentGeneration,
    state,
    issues,
    markers,
    selectMarker,
    fixMarker,
    selectionFixes: inSelection,
    selectionFixCommand,
    focus,
    highlight,
    setHighlight,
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
