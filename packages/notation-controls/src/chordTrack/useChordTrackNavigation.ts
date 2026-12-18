import { useEffect, type KeyboardEvent, type RefObject } from "react";
import type { TextPopoverNavigationCommand } from "@viritura/ui";
import type { ChordTrackViewport, TrackPoint } from "./types";
import type { ChordTrackEditing } from "./useChordTrackEditor";
import { LANE_HEIGHT, trackPositionEqual } from "./trackGeometry";

interface NavigationArgs {
  root: RefObject<HTMLDivElement | null>;
  viewport: ChordTrackViewport;
  railY: number;
  laneZoom: number;
  points: TrackPoint[];
  beatPoints: TrackPoint[];
  editing: ChordTrackEditing;
  onRevealPoint: (point: TrackPoint) => void;
}

export function useChordTrackNavigation({
  root,
  viewport,
  railY,
  laneZoom,
  points,
  beatPoints,
  editing,
  onRevealPoint,
}: NavigationArgs) {
  const { editor, setEditor, globalMeasures } = editing;
  function targetButton(point: TrackPoint) {
    return root.current?.querySelector<HTMLButtonElement>(
      `[data-track-measure="${point.measureIndex}"][data-track-beat="${point.beat}"]`,
    );
  }
  function targetRect(point: TrackPoint) {
    const rect = targetButton(point)?.getBoundingClientRect();
    if (rect) return rect;
    const container = root.current?.getBoundingClientRect();
    return new DOMRect(
      (container?.left ?? 0) + (point.x - viewport.scrollX) * viewport.zoom,
      (container?.top ?? 0) + railY + LANE_HEIGHT * laneZoom,
      0,
      0,
    );
  }
  useEffect(() => {
    const point = editor?.point;
    if (!point) return;
    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled) return;
      const rect = targetRect(point);
      const x = rect.x + rect.width / 2;
      const y = rect.bottom + 8;
      // Keep the same state when the anchor has not moved; a fresh object would re-run this effect forever.
      setEditor((current) =>
        current && trackPositionEqual(current.point, point) && (current.position.x !== x || current.position.y !== y)
          ? { ...current, position: { x, y } }
          : current,
      );
    });
    return () => {
      cancelled = true;
    };
  }, [viewport.zoom, viewport.scrollX, viewport.scrollY, editor?.point, railY, laneZoom, root, setEditor]);

  function close() {
    const point = editor?.point;
    setEditor(null);
    if (point) queueMicrotask(() => targetButton(point)?.focus({ preventScroll: true }));
  }
  function navigate(value: string, command: TextPopoverNavigationCommand): boolean {
    if (!editor || !globalMeasures || !editing.commit(value)) return false;
    const backwards = command === "previous" || command === "previousBeat" || command === "previousMeasure";
    const stepping = command === "nextBeat" || command === "previousBeat" ? beatPoints : points;
    const candidates = backwards ? [...stepping].reverse() : stepping;
    const next = candidates.find((point) => {
      const order = point.measureIndex - editor.point.measureIndex || point.beat - editor.point.beat;
      if (backwards ? order >= 0 : order <= 0) return false;
      if (command === "nextMeasure" || command === "previousMeasure")
        return point.measureIndex !== editor.point.measureIndex && point.beat === 0;
      return true;
    });
    if (!next) {
      close();
      return true;
    }
    const button = targetButton(next);
    if (!button) onRevealPoint(next);
    editing.open(next, targetRect(next));
    return true;
  }
  function keyDown(event: KeyboardEvent<HTMLButtonElement>, point: TrackPoint, existing: boolean) {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      event.stopPropagation();
      if (event.key === " " && existing) editing.select(point);
      else editing.open(point, event.currentTarget.getBoundingClientRect());
    } else if (event.key === "Delete" || event.key === "Backspace") {
      event.preventDefault();
      event.stopPropagation();
      editing.remove(point);
    } else if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      event.preventDefault();
      event.stopPropagation();
      const index = points.findIndex((candidate) => trackPositionEqual(candidate, point));
      const next = points[index + (event.key === "ArrowLeft" ? -1 : 1)];
      if (next) {
        if (!targetButton(next)) onRevealPoint(next);
        queueMicrotask(() => targetButton(next)?.focus());
      }
    }
  }
  return { close, navigate, keyDown };
}
