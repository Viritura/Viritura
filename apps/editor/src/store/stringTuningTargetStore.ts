import { create } from "zustand";
import { openDialog } from "./dialogStore";

/** The `score.parts` index whose string tuning the dialog edits. */
export const useStringTuningTargetStore = create<{ partIndex: number | null }>(() => ({ partIndex: null }));

export const openStringTuningEditorForPart = (partIndex: number): void => {
  useStringTuningTargetStore.setState({ partIndex });
  openDialog("stringTuning");
};

export const clearStringTuningTarget = (): void => {
  useStringTuningTargetStore.setState({ partIndex: null });
};
