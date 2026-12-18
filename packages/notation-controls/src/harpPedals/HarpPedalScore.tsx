import { useMemo, type CSSProperties } from "react";
import type { HarpPedalTuning, Score } from "@viritura/core";
import { serializeMnx } from "@viritura/format";
import { ScoreView } from "@viritura/score-viewer-react";
import { HarpPedalEntryPopover } from "./HarpPedalEntryPopover";
import { applyHarpPedalEdit, beginHarpPedalEdit, harpPedalEditError, type HarpPedalTarget } from "./harpPedalEdits";
import { harpPedalTextError } from "./harpPedalText";
import styles from "./HarpPedalScore.module.css";

export interface HarpPedalScoreProps {
  /** Score containing a harp part; the pedal editor writes to it through the editor's own edits. */
  score: Score;
  onScoreChange: (score: Score) => void;
  target: HarpPedalTarget;
  /** Viewport point where the pedal editor opens, or null while it is closed. */
  editorPosition: { x: number; y: number } | null;
  onEditorClose: () => void;
  /** Base URL of the score engine's WASM, fonts and worker. */
  assetBaseUrl?: string;
  /** Engraving staff space in CSS pixels. */
  spatium?: number;
  height: number;
}

/** A harp score engraved in Horizon view, with the editor's pedal entry for one position. */
export function HarpPedalScore({
  score,
  onScoreChange,
  target,
  editorPosition,
  onEditorClose,
  assetBaseUrl,
  spatium,
  height,
}: HarpPedalScoreProps) {
  const mnx = useMemo(() => serializeMnx(score) as object, [score]);
  const edit = useMemo(() => beginHarpPedalEdit(score, target), [score, target]);
  const viewStyle: CSSProperties = { height };

  function submit(tuning: HarpPedalTuning): boolean {
    if (harpPedalEditError(score, edit)) return false;
    onScoreChange(applyHarpPedalEdit(score, edit, tuning));
    return true;
  }

  return (
    <div className={styles.root}>
      <ScoreView
        mnx={mnx}
        assetBaseUrl={assetBaseUrl}
        spatium={spatium}
        viewMode="horizon"
        bare
        pageBackground="transparent"
        style={viewStyle}
        loadingFallback={<div className={styles.loading}>Loading score</div>}
      />
      {editorPosition && (
        <HarpPedalEntryPopover
          open
          onClose={onEditorClose}
          position={editorPosition}
          initialTuning={edit.original?.tuning ?? edit.inherited?.tuning}
          validate={(value) => harpPedalTextError(value) ?? harpPedalEditError(score, edit)}
          onSubmit={submit}
        />
      )}
    </div>
  );
}
