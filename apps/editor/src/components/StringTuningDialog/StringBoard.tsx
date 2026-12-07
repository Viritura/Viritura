import type { Pitch } from "@viritura/core";
import { pitchToMidi } from "@viritura/core";
import { Button, IconButton } from "@viritura/ui";
import { ChevronDown, ChevronUp, X } from "lucide-react";
import { MAX_STRING_MIDI, MIN_STRING_MIDI, tuningPitchLabel } from "../../score/tablature";
import styles from "./StringTuningDialog.module.css";
import { useStrum } from "./useStrum";

export interface StringBoardProps {
  strings: readonly Pitch[];
  onRetune: (index: number, semitones: number) => void;
  onRemove: (index: number) => void;
  onPreview?: (midi: number) => void;
}

/** Thinner lines for higher strings, as on the instrument. */
function gauge(pitch: Pitch): number {
  const t = (MAX_STRING_MIDI - pitchToMidi(pitch)) / (MAX_STRING_MIDI - MIN_STRING_MIDI);
  return 1 + Math.round(t * 4 * 2) / 2;
}

/**
 * The tuning drawn as the player sees the neck in tablature: string 1 on top,
 * the nut at the left and the lowest string at the bottom.
 */
export function StringBoard({ strings, onRetune, onRemove, onPreview }: StringBoardProps) {
  const strum = useStrum((index) => {
    const pitch = strings[index];
    if (pitch) onPreview?.(pitchToMidi(pitch));
  });
  return (
    <ol className={styles.board} aria-label="Strings, highest first" {...strum}>
      {strings.map((pitch, index) => {
        const midi = pitchToMidi(pitch);
        const label = tuningPitchLabel(pitch);
        const stringStyle = { height: gauge(pitch) };
        return (
          <li key={index} className={styles.stringRow}>
            <span className={styles.stringNumber} aria-hidden>
              {index + 1}
            </span>
            <div className={styles.stepper}>
              <IconButton
                size="sm"
                tooltip={`Lower string ${index + 1} a semitone`}
                disabled={midi <= MIN_STRING_MIDI}
                onClick={() => onRetune(index, -1)}
              >
                <ChevronDown size={14} />
              </IconButton>
              <Button
                size="sm"
                className={styles.pitch}
                aria-label={`String ${index + 1}: ${label}. Play open string`}
                onClick={() => onPreview?.(midi)}
              >
                {label}
              </Button>
              <IconButton
                size="sm"
                tooltip={`Raise string ${index + 1} a semitone`}
                disabled={midi >= MAX_STRING_MIDI}
                onClick={() => onRetune(index, 1)}
              >
                <ChevronUp size={14} />
              </IconButton>
            </div>
            <div className={styles.neck} data-string-index={index} aria-hidden>
              <span className={styles.string} style={stringStyle} data-string-line />
            </div>
            <IconButton
              size="sm"
              tooltip={`Remove string ${index + 1}`}
              disabled={strings.length <= 1}
              onClick={() => onRemove(index)}
            >
              <X size={14} />
            </IconButton>
          </li>
        );
      })}
    </ol>
  );
}
