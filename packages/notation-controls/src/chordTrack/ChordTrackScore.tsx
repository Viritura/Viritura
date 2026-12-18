import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import type { Score } from "@viritura/core";
import { serializeMnx } from "@viritura/format";
import {
  ScoreView,
  useScoreView,
  type DisplayList,
  type Engine,
  type MeasureGeometry,
} from "@viritura/score-viewer-react";
import { ChordTrack } from "./ChordTrack";
import { editChordTrackText, moveChordTrackChord, removeChordTrackChord, scoreTrackChords } from "./chordTrackEdits";
import { pointChord } from "./trackGeometry";
import { CHORD_TRACK_INSET, chordTrackPaintScale, chordTrackScale } from "./trackViewport";
import type { ChordTrackGrid, ChordTrackLayout, ChordTrackMeasure, ChordTrackPosition, TrackPoint } from "./types";
import { useChordTrackEditor, type ChordTrackActions } from "./useChordTrackEditor";
import styles from "./ChordTrackScore.module.css";

const NO_PAN = () => undefined;

function trackMeasure(measure: MeasureGeometry): ChordTrackMeasure {
  return {
    index: measure.index,
    systemIndex: measure.systemIndex,
    x: measure.x,
    y: measure.y,
    width: measure.width,
    height: measure.height,
    prefixWidth: measure.contentX - measure.x,
    totalBeats: measure.totalBeats,
    beatAnchors: measure.beatAnchors.map(([beat, x]) => [beat, x]),
  };
}

function trackLayout(engine: Engine, displayList: DisplayList): ChordTrackLayout {
  return { width: displayList.width, measureBounds: engine.measures(displayList).map(trackMeasure) };
}

interface TrackOverlayProps {
  host: HTMLElement | null;
  inset: number;
  onInsetChange: (inset: number) => void;
  score: Score;
  actions: ChordTrackActions;
  selectedElementId: string | null;
  grid: ChordTrackGrid;
  position: ChordTrackPosition;
}

function TrackOverlay({
  host,
  inset,
  onInsetChange,
  score,
  actions,
  selectedElementId,
  grid,
  position,
}: TrackOverlayProps) {
  const { engine, displayList, zoom, pagePositions } = useScoreView();
  const layout = useMemo(
    () => (engine && displayList ? trackLayout(engine, displayList) : null),
    [engine, displayList],
  );
  const paper = useMemo(() => {
    if (!engine || !displayList) return null;
    const sheet = engine.horizonPaper(displayList);
    // The docs page has no visible paper, so hang the lane two staff spaces above the top staff instead of the paper margin.
    const staff = engine.measures(displayList)[0];
    if (!staff) return sheet;
    const top = staff.y - (staff.height / 4) * 2;
    return top > sheet.y ? { ...sheet, y: top, height: sheet.height - (top - sheet.y) } : sheet;
  }, [engine, displayList]);
  const chords = useMemo(() => scoreTrackChords(score), [score]);
  const editing = useChordTrackEditor(score.global.measures, chords, actions);
  const page = pagePositions[0];
  // Reserve the lane headroom above the music, wherever the viewer placed it.
  const paperTop = paper && page ? paper.y * zoom + page.y : 0;
  const wanted = layout
    ? Math.max(0, CHORD_TRACK_INSET * chordTrackPaintScale(chordTrackScale(layout), zoom) * zoom - paperTop)
    : 0;
  useEffect(() => onInsetChange(wanted), [wanted, onInsetChange]);
  const top = position === "above" ? inset : 0;
  const pageX = page?.x ?? 0;
  const pageY = page?.y ?? 0;
  const viewport = useMemo(
    () => ({ zoom, scrollX: -pageX / zoom, scrollY: -(pageY + top) / zoom }),
    [zoom, pageX, pageY, top],
  );
  if (!host || !layout || !paper || !page) return null;
  return createPortal(
    <ChordTrack
      layout={layout}
      paper={paper}
      viewport={viewport}
      playhead={null}
      editing={editing}
      selectedElementId={selectedElementId}
      grid={grid}
      sticky={false}
      position={position}
      onRevealPoint={NO_PAN}
      onPanBy={NO_PAN}
    />,
    host,
  );
}

export interface ChordTrackScoreProps {
  /** Score whose global chord symbols the track edits. */
  score: Score;
  onScoreChange: (score: Score) => void;
  /** Base URL of the score engine's WASM, fonts and worker. */
  assetBaseUrl?: string;
  /** Engraving staff space in CSS pixels. */
  spatium?: number;
  /** Height of the engraved music, excluding the lane headroom. */
  height: number;
  grid?: ChordTrackGrid;
  position?: ChordTrackPosition;
}

/** A score engraved in Horizon view with its editable concert-pitch chord track. */
export function ChordTrackScore({
  score,
  onScoreChange,
  assetBaseUrl,
  spatium,
  height,
  grid = "quarter",
  position = "above",
}: ChordTrackScoreProps) {
  const [host, setHost] = useState<HTMLDivElement | null>(null);
  const [inset, setInset] = useState(0);
  const [selectedElementId, setSelectedElementId] = useState<string | null>(null);
  const mnx = useMemo(() => serializeMnx(score) as object, [score]);

  function update(next: Score, point: TrackPoint) {
    if (next !== score) onScoreChange(next);
    setSelectedElementId(pointChord(scoreTrackChords(next), point)?.elementId ?? null);
  }

  const actions: ChordTrackActions = {
    select(point) {
      setSelectedElementId(pointChord(scoreTrackChords(score), point)?.elementId ?? null);
      return true;
    },
    commit(point, text) {
      try {
        update(editChordTrackText(score, point, text), point);
        return true;
      } catch (error: unknown) {
        console.warn("Could not enter the chord", error);
        return false;
      }
    },
    move(source, target) {
      try {
        update(moveChordTrackChord(score, source, target), target);
      } catch (error: unknown) {
        console.warn("Could not move the chord", error);
      }
    },
    remove(point) {
      try {
        const next = removeChordTrackChord(score, point);
        if (next !== score) onScoreChange(next);
        setSelectedElementId(null);
        return true;
      } catch (error: unknown) {
        console.warn("Could not remove the chord", error);
        return false;
      }
    },
  };

  const hostStyle: CSSProperties = position === "above" ? { paddingTop: inset } : { paddingBottom: inset };
  const viewStyle: CSSProperties = { height };
  return (
    <div className={styles.root} style={hostStyle}>
      <ScoreView
        mnx={mnx}
        assetBaseUrl={assetBaseUrl}
        spatium={spatium}
        viewMode="horizon"
        bare
        pageBackground="transparent"
        style={viewStyle}
        loadingFallback={<div className={styles.loading}>Loading score</div>}
      >
        <TrackOverlay
          host={host}
          inset={inset}
          onInsetChange={setInset}
          score={score}
          actions={actions}
          selectedElementId={selectedElementId}
          grid={grid}
          position={position}
        />
      </ScoreView>
      <div ref={setHost} className={styles.track} />
    </div>
  );
}
