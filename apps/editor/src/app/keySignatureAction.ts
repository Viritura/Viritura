import { setKeySignature, type KeySignature, type Score } from "@viritura/core";
import { toast } from "sonner";
import { signatureMeasureIndexFromSelection } from "../commands/signatureCommands";
import type { SelectionState } from "../store/selectionStore";

export function applySelectedKeySignature(
  score: Score,
  selection: SelectionState,
  key: KeySignature,
  updateScore: (score: Score) => void,
): void {
  const index = signatureMeasureIndexFromSelection(selection, score);
  if (index === null && selection.kind !== "none") {
    toast.warning("Select a measure before adding a key signature.");
    return;
  }
  updateScore(setKeySignature(score, index ?? 0, key));
}
