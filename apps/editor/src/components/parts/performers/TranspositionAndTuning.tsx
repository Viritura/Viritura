import { useCallback, useState } from "react";
import type { Part } from "@viritura/core";
import { Button, SettingsRow } from "@viritura/ui";
import { KitMappingPreview, type KitComponentEdit } from "../../DrumKitDialog";
import { isPercussionPart } from "../../../score/kitInput";
import { canEditStringTuning, partHasStringTuning } from "../../../score/tablature";
import { RosterPartTransposeFields } from "../roster/RosterPartTransposeFields";
import { buildTransposition, partEditBuffersFor, type PartUpdate } from "../roster/transposition";
import { transpositionSummary } from "./transpositionSummary";
import styles from "./Performers.module.css";

export interface TranspositionAndTuningProps {
  part: Part;
  kitRows: readonly KitComponentEdit[] | null;
  onUpdate?: (partId: string, updates: PartUpdate) => void;
  onEditDrumKit?: (partId: string) => void;
  onEditStringTuning?: (partId: string) => void;
  onRemoveStringTuning?: (partId: string) => void;
}

/** "Transposition and tuning" row: a summary, with "Edit" expanding the editor in place. */
export function TranspositionAndTuning({
  part,
  kitRows,
  onUpdate,
  onEditDrumKit,
  onEditStringTuning,
  onRemoveStringTuning,
}: TranspositionAndTuningProps) {
  const [editing, setEditing] = useState(false);
  const initial = partEditBuffersFor(part);
  const [chromatic, setChromatic] = useState(initial.chromatic);
  const [staffDistance, setStaffDistance] = useState(initial.staffDistance);
  const [keyFifthsFlipAt, setKeyFifthsFlipAt] = useState<number | "">(initial.keyFifthsFlipAt);
  const [prefersWritten, setPrefersWritten] = useState(initial.prefersWritten);
  const [prevPart, setPrevPart] = useState(part);
  if (prevPart !== part) {
    const next = partEditBuffersFor(part);
    setPrevPart(part);
    setChromatic(next.chromatic);
    setStaffDistance(next.staffDistance);
    setKeyFifthsFlipAt(next.keyFifthsFlipAt);
    setPrefersWritten(next.prefersWritten);
  }
  const commit = useCallback(() => {
    if (!part.id || !onUpdate) return;
    onUpdate(part.id, { transposition: buildTransposition(chromatic, staffDistance, keyFifthsFlipAt, prefersWritten) });
  }, [part.id, onUpdate, chromatic, staffDistance, keyFifthsFlipAt, prefersWritten]);
  const percussion = isPercussionPart(part);
  const stringTuning = canEditStringTuning(part);
  const partId = part.id;

  return (
    <>
      <SettingsRow label="Transposition and tuning" description={transpositionSummary(part)}>
        <Button size="sm" onClick={() => setEditing((open) => !open)} aria-expanded={editing}>
          {editing ? "Done" : "Edit"}
        </Button>
      </SettingsRow>
      {editing && (
        <div className={styles.editor}>
          {percussion ? (
            <>
              {kitRows && <KitMappingPreview rows={kitRows} />}
              {partId && onEditDrumKit && (
                <div className={styles.editorActions}>
                  <Button size="sm" onClick={() => onEditDrumKit(partId)}>
                    Edit percussion map
                  </Button>
                </div>
              )}
            </>
          ) : (
            <RosterPartTransposeFields
              partId={partId}
              instrumentId={part._x?.viritura?.instrumentId}
              chromatic={chromatic}
              staffDistance={staffDistance}
              keyFifthsFlipAt={keyFifthsFlipAt}
              prefersWritten={prefersWritten}
              setChromatic={setChromatic}
              setStaffDistance={setStaffDistance}
              setKeyFifthsFlipAt={setKeyFifthsFlipAt}
              setPrefersWritten={setPrefersWritten}
              commit={commit}
              onUpdate={onUpdate}
            />
          )}
          {partId && stringTuning && (onEditStringTuning || onRemoveStringTuning) && (
            <div className={styles.editorActions}>
              {onEditStringTuning && (
                <Button size="sm" onClick={() => onEditStringTuning(partId)}>
                  Edit string tuning
                </Button>
              )}
              {onRemoveStringTuning && partHasStringTuning(part) && (
                <Button size="sm" variant="ghost" onClick={() => onRemoveStringTuning(partId)}>
                  Remove string tuning
                </Button>
              )}
            </div>
          )}
        </div>
      )}
    </>
  );
}
