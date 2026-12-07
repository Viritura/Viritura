import { useCallback, useMemo } from "react";
import { usePlaybackActions } from "@viritura/playback";
import { useDocumentActions, useDocumentStore } from "../../store/DocumentContext";
import { clearStringTuningTarget, useStringTuningTargetStore } from "../../store/stringTuningTargetStore";
import { applyStringTuning, partStringTuning, type StringTuningEdit } from "../../score/tablature";
import { StringTuningDialog } from "./StringTuningDialog";
import type { StringTuningTarget } from "./types";

export interface StringTuningDialogHostProps {
  readonly open: boolean;
  readonly onClose: () => void;
}

/** Connects {@link StringTuningDialog} to the targeted part of the live score. */
export function StringTuningDialogHost({ open, onClose }: StringTuningDialogHostProps) {
  const score = useDocumentStore((s) => s.score);
  const { updateScore } = useDocumentActions();
  const { previewNote } = usePlaybackActions();
  const partIndex = useStringTuningTargetStore((s) => s.partIndex);

  const target = useMemo<StringTuningTarget | null>(() => {
    const part = open && partIndex !== null ? score?.parts[partIndex] : undefined;
    if (!part) return null;
    return {
      partName: part.name,
      instrumentId: part._x?.viritura?.instrumentId,
      strings: partStringTuning(part),
    };
  }, [open, partIndex, score]);

  const handleClose = useCallback(() => {
    clearStringTuningTarget();
    onClose();
  }, [onClose]);

  const handleApply = useCallback(
    (edit: StringTuningEdit) => {
      if (!score || partIndex === null) return;
      updateScore(applyStringTuning(score, partIndex, edit));
    },
    [score, partIndex, updateScore],
  );

  const handlePreview = useCallback(
    (midi: number) => previewNote(midi, partIndex ?? undefined, 100, 800),
    [previewNote, partIndex],
  );

  return (
    <StringTuningDialog
      open={open}
      onClose={handleClose}
      target={target}
      onApply={handleApply}
      onPreview={handlePreview}
    />
  );
}
