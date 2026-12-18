import { useMemo } from "react";
import { ChordTrack as SharedChordTrack, type TrackPoint } from "@viritura/notation-controls";
import { computeHorizonPaperGeometry, type DisplayList, type PlayheadPosition } from "@viritura/renderer";
import { useSelection } from "../../store/selectionStore";
import { useThemeStore } from "../../store/themeStore";
import { useViewStateStore } from "../../store/viewStateStore";
import type { ViewportInfo } from "../ScoreCanvas";
import { useChordTrackEditing } from "./useChordTrackEditing";

interface ChordTrackProps {
  displayList: DisplayList;
  viewport: ViewportInfo;
  playhead: PlayheadPosition | null;
  onRevealPoint: (point: TrackPoint) => void;
  onPanBy: (deltaX: number) => void;
  safeAreaLeft?: number;
  safeAreaTop?: number;
  safeAreaBottom?: number;
}

/** The shared chord track, connected to the open document, selection and view settings. */
export function ChordTrack({ displayList, ...props }: ChordTrackProps) {
  const editing = useChordTrackEditing(displayList);
  const selection = useSelection();
  const grid = useViewStateStore((state) => state.chordTrackGrid);
  const sticky = useViewStateStore((state) => state.chordTrackSticky);
  const position = useViewStateStore((state) => state.chordTrackPosition);
  const theme = useThemeStore((state) => state.theme);
  const paper = useMemo(() => computeHorizonPaperGeometry(displayList), [displayList]);
  return (
    <SharedChordTrack
      {...props}
      layout={displayList}
      paper={paper}
      editing={editing}
      selectedElementId={selection.kind === "single" ? selection.elementId : null}
      grid={grid}
      sticky={sticky}
      position={position}
      theme={theme}
    />
  );
}
