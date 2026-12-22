import { useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent, type RefObject } from "react";
import type { Score } from "@viritura/core";
import type { DisplayList } from "@viritura/renderer";
import { Tooltip, type WriteViewMode } from "@viritura/ui";
import { SeverityIcon, type IssueMarker } from "../../scorelint";
import { SCORELINT_COLORS, scorelintPlacements } from "./scorelintMarkers";
import { markerSummary, overviewAxis, overviewTicks } from "./scorelintOverview";
import styles from "./ScorelintMarkerLayer.module.css";

export interface ScorelintMarkerLayerProps {
  displayList: DisplayList | null;
  displayListVersion: number;
  score: Score | null;
  selectedScoreIndex: number;
  markers: readonly IssueMarker[];
  viewMode: WriteViewMode;
  viewport: { zoom: number; scrollX: number; scrollY: number };
  /** Visual extent of the scrollable score. */
  contentSize: { width: number; height: number };
  /** Screen-pixel insets covered by docked panels and bars. */
  safeArea?: { left?: number; right?: number; top?: number; bottom?: number };
  /** Selects a finding. `scroll` is true when the finding may be off screen. */
  onSelect: (marker: IssueMarker, options: { scroll: boolean }) => void;
  onScroll: (x: number, y: number) => void;
}

const RAIL_INSET = 4;
/** Screen room kept around the visible area so markers at its edge still show. */
const MARKER_MARGIN = 24;

function useElementSize(ref: RefObject<HTMLElement | null>) {
  const [size, setSize] = useState({ width: 0, height: 0 });
  useEffect(() => {
    const element = ref.current;
    if (!element || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => setSize({ width: element.clientWidth, height: element.clientHeight }));
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref]);
  return size;
}

const colorStyle = (marker: IssueMarker): CSSProperties =>
  ({ "--marker-color": SCORELINT_COLORS[marker.severity] }) as CSSProperties;

/**
 * Screen-space Scorelint markers over the score canvas. Each flagged spot gets
 * a small severity badge that names the finding on hover and selects it in
 * the Issues panel on click. A rail along the scrolling edge gives an overview
 * of where findings sit in the whole score, as in a code editor.
 */
export function ScorelintMarkerLayer({
  displayList,
  displayListVersion,
  score,
  selectedScoreIndex,
  markers,
  viewMode,
  viewport,
  contentSize,
  safeArea,
  onSelect,
  onScroll,
}: ScorelintMarkerLayerProps) {
  const layerRef = useRef<HTMLDivElement>(null);
  const size = useElementSize(layerRef);
  const placements = useMemo(
    () =>
      displayList && score ? scorelintPlacements(displayList, score, selectedScoreIndex, markers, viewMode) : [],
    // eslint-disable-next-line react-hooks/exhaustive-deps -- displayListVersion invalidates the reused display list
    [displayList, displayListVersion, score, selectedScoreIndex, markers, viewMode],
  );
  const { left = 0, right = 0, top = 0, bottom = 0 } = safeArea ?? {};
  const { zoom, scrollX, scrollY } = viewport;
  const axis = overviewAxis(viewMode);
  const vertical = axis === "vertical";
  const railLength = vertical ? size.height - top - bottom - RAIL_INSET * 2 : size.width - left - right - RAIL_INSET * 2;
  const contentLength = vertical ? contentSize.height : contentSize.width;
  const ticks = useMemo(
    () => overviewTicks(placements, axis, contentLength, railLength),
    [placements, axis, contentLength, railLength],
  );

  const visible = placements.flatMap((placement) => {
    const x = (placement.x - scrollX) * zoom;
    const y = (placement.y - scrollY) * zoom;
    const inside =
      x >= left - MARKER_MARGIN &&
      x <= size.width - right + MARKER_MARGIN &&
      y >= top &&
      y <= size.height - bottom + MARKER_MARGIN;
    return inside ? [{ placement, x, y }] : [];
  });

  const visibleStart = (vertical ? scrollY : scrollX) / Math.max(1, contentLength);
  const visibleSpan = (vertical ? size.height : size.width) / zoom / Math.max(1, contentLength);
  const railStyle: CSSProperties = vertical
    ? { top: top + RAIL_INSET, bottom: bottom + RAIL_INSET, right: right + 2 }
    : { left: left + RAIL_INSET, right: right + RAIL_INSET, bottom: bottom + 2 };
  const along = (fraction: number) => `${Math.min(1, Math.max(0, fraction)) * 100}%`;
  const thumbStyle: CSSProperties = vertical
    ? { top: along(visibleStart), height: along(visibleSpan) }
    : { left: along(visibleStart), width: along(visibleSpan) };

  const scrollToRail = (event: PointerEvent<HTMLDivElement>) => {
    if (event.target !== event.currentTarget) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const fraction = vertical ? (event.clientY - rect.top) / rect.height : (event.clientX - rect.left) / rect.width;
    const target = fraction * contentLength;
    if (vertical) onScroll(scrollX, Math.max(0, target - size.height / zoom / 2));
    else onScroll(Math.max(0, target - size.width / zoom / 2), scrollY);
  };

  return (
    <div ref={layerRef} className={styles.layer}>
      {visible.map(({ placement, x, y }) => {
        const [lead] = placement.markers;
        if (!lead) return null;
        const count = placement.markers.length;
        const summary = markerSummary(lead, count);
        return (
          <Tooltip key={placement.key} content={summary} side="top">
            <button
              type="button"
              className={styles.marker}
              style={{ ...colorStyle(lead), left: x, top: y }}
              aria-label={`${summary}. Show in Issues`}
              onClick={() => onSelect(lead, { scroll: false })}
            >
              <SeverityIcon severity={lead.severity} size={11} />
              {count > 1 && count}
            </button>
          </Tooltip>
        );
      })}
      {ticks.length > 0 && railLength > 0 && (
        <div
          className={styles.rail}
          data-axis={axis}
          style={railStyle}
          role="group"
          aria-label="Findings overview"
          onPointerDown={scrollToRail}
        >
          <div className={styles.thumb} style={thumbStyle} />
          {ticks.map((tick) => {
            const summary = markerSummary(tick.marker, tick.count);
            return (
              <button
                key={tick.key}
                type="button"
                tabIndex={-1}
                className={styles.tick}
                style={{ ...colorStyle(tick.marker), [vertical ? "top" : "left"]: along(tick.fraction) }}
                title={summary}
                aria-label={summary}
                onClick={() => onSelect(tick.marker, { scroll: true })}
              />
            );
          })}
        </div>
      )}
    </div>
  );
}
