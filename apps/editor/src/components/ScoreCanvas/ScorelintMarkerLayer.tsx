import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import type { Score } from "@viritura/core";
import type { DisplayList } from "@viritura/renderer";
import { Tooltip, type WriteViewMode } from "@viritura/ui";
import { Wrench } from "lucide-react";
import { SeverityIcon, type IssueMarker } from "../../scorelint";
import { SCORELINT_COLORS, placementAt, scorelintPlacements } from "./scorelintMarkers";
import styles from "./ScorelintMarkerLayer.module.css";

export interface ScorelintMarkerLayerProps {
  displayList: DisplayList | null;
  displayListVersion: number;
  score: Score | null;
  selectedScoreIndex: number;
  markers: readonly IssueMarker[];
  viewMode: WriteViewMode;
  viewport: { zoom: number; scrollX: number; scrollY: number };
  /** Selects a finding in the Issues panel. */
  onSelect: (marker: IssueMarker, options: { scroll: boolean }) => void;
  /** Opens the fix review for a fixable finding. */
  onFix?: (marker: IssueMarker) => void;
}

/** Screen pixels above a highlight that still count as over it, covering its marker. */
const MARKER_REACH = 26;

/** Tooltip text for a group of findings: the lead message, and how many more share the spot. */
function markerSummary(lead: IssueMarker, count: number): string {
  return count > 1 ? `${lead.finding.message} (+${count - 1} more)` : lead.finding.message;
}

/**
 * Screen-space Scorelint marker over the score canvas. The highlight itself is
 * painted on the canvas; hovering it reveals a small severity badge above it
 * that names the finding and opens it in the Issues panel on click.
 */
export function ScorelintMarkerLayer({
  displayList,
  displayListVersion,
  score,
  selectedScoreIndex,
  markers,
  viewMode,
  viewport,
  onSelect,
  onFix,
}: ScorelintMarkerLayerProps) {
  const layerRef = useRef<HTMLDivElement>(null);
  const [hovered, setHovered] = useState<string>();
  const placements = useMemo(
    () => (displayList && score ? scorelintPlacements(displayList, score, selectedScoreIndex, markers, viewMode) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- displayListVersion invalidates the reused display list
    [displayList, displayListVersion, score, selectedScoreIndex, markers, viewMode],
  );
  const { zoom, scrollX, scrollY } = viewport;

  // The layer lets pointer events through to the canvas, so hover is tracked on its host.
  useEffect(() => {
    const layer = layerRef.current;
    const host = layer?.parentElement;
    if (!layer || !host) return;
    const move = (event: PointerEvent) => {
      // Moving from the highlight onto its badge keeps the badge, so it can be clicked.
      if (event.target instanceof Element && event.target.closest("[data-scorelint-marker]")) return;
      const rect = layer.getBoundingClientRect();
      const point = { x: (event.clientX - rect.left) / zoom + scrollX, y: (event.clientY - rect.top) / zoom + scrollY };
      setHovered(placementAt(placements, point, MARKER_REACH / zoom)?.key);
    };
    const leave = () => setHovered(undefined);
    host.addEventListener("pointermove", move);
    host.addEventListener("pointerleave", leave);
    return () => {
      host.removeEventListener("pointermove", move);
      host.removeEventListener("pointerleave", leave);
    };
  }, [placements, zoom, scrollX, scrollY]);

  const placement = hovered === undefined ? undefined : placements.find(({ key }) => key === hovered);
  const [lead] = placement?.markers ?? [];
  if (!placement || !lead) return <div ref={layerRef} className={styles.layer} />;
  const count = placement.markers.length;
  const summary = markerSummary(lead, count);
  const style = {
    "--marker-color": SCORELINT_COLORS[lead.severity],
    left: (placement.x - scrollX) * zoom,
    top: (placement.y - scrollY) * zoom,
  } as CSSProperties;
  return (
    <div ref={layerRef} className={styles.layer}>
      <div className={styles.markerGroup} data-scorelint-marker="" style={style}>
        <Tooltip content={summary} side="top">
          {/* eslint-disable-next-line no-restricted-syntax -- positional canvas trigger: a severity badge placed over the score at the finding's coordinates */}
          <button
            type="button"
            className={styles.marker}
            aria-label={`${summary}. Show in Issues`}
            onClick={() => onSelect(lead, { scroll: false })}
          >
            <SeverityIcon severity={lead.severity} size={11} />
            {count > 1 && count}
          </button>
        </Tooltip>
        {onFix && lead.fixable && (
          <Tooltip content="Preview Scorelint's fix" side="top">
            {/* eslint-disable-next-line no-restricted-syntax -- positional canvas trigger: sits beside the finding's badge over the score */}
            <button
              type="button"
              className={`${styles.marker} ${styles.fix}`}
              aria-label={`Fix: ${lead.finding.message}`}
              onClick={() => onFix(lead)}
            >
              <Wrench size={11} aria-hidden="true" />
              Fix
            </button>
          </Tooltip>
        )}
      </div>
    </div>
  );
}
