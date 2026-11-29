import type { Duration, Score } from "@viritura/core";
import { toast } from "sonner";
import { beatsToDuration, durationToBeats } from "../../commands/noteCommands";
import { createTuplet, createTupletFromEvent, createTupletFromRange } from "../../commands/tupletCommands";
import { resolveEventFromSubElement, resolveEventLocation, type EventLocation } from "../../score/ElementPath";
import { produce } from "../../score/scoreClone";
import type { NoteInputState } from "../../store/noteInputStore";
import type { SelectionState } from "../../store/selectionStore";
import { writeToLane } from "../../voiceLanes";

function warnTupletFailure(error: unknown, fallback: string): void {
  const message = error instanceof Error ? error.message : String(error);
  console.warn("[Tuplet]", message);
  toast.warning(message || fallback);
}

export function applyPaletteTuplet(
  score: Score,
  selection: SelectionState,
  noteInput: NoteInputState,
  tupletNumber: number,
  outerMultiple: number,
): Score {
  if (selection.kind !== "single" && selection.kind !== "range" && (!noteInput.active || !noteInput.cursorPosition)) {
    toast.warning("Select a note range or activate note input before creating a tuplet");
    return score;
  }

  let rangeLocations: EventLocation[] = [];
  if (selection.kind === "range") {
    const start =
      resolveEventLocation(selection.startElementId, score) ??
      resolveEventFromSubElement(selection.startElementId, score);
    const end =
      resolveEventLocation(selection.endElementId, score) ?? resolveEventFromSubElement(selection.endElementId, score);
    if (start && end) rangeLocations = [start, end];
  }

  return produce(score, (draft) => {
    if (selection.kind === "range") {
      try {
        createTupletFromRange(draft, { locations: rangeLocations, tupletNumber, outerMultiple });
      } catch (error) {
        warnTupletFailure(error, "Failed to create cross-barline tuplet");
      }
      return;
    }

    if (selection.kind === "single") {
      const location = resolveEventLocation(selection.elementId, draft);
      if (!location) return;
      if (location.tupletIndex !== undefined) {
        toast.warning("Cannot create a tuplet inside another tuplet");
        return;
      }
      try {
        createTupletFromEvent(draft, {
          measureIndex: location.measureIndex,
          partIndex: location.partIndex,
          voice: location.sequenceIndex,
          eventIndex: location.eventIndex,
          tupletNumber,
          outerMultiple,
        });
      } catch (error) {
        warnTupletFailure(error, "Failed to create tuplet");
      }
      return;
    }

    if (noteInput.active && noteInput.cursorPosition) {
      const cursor = noteInput.cursorPosition;
      const totalDuration: Duration = {
        base: noteInput.currentDuration,
        ...(noteInput.dotCount > 0 ? { dots: noteInput.dotCount } : {}),
      };
      const baseDuration = beatsToDuration(durationToBeats(totalDuration) / outerMultiple);
      if (!baseDuration) {
        toast.warning(`${tupletNumber}:${outerMultiple} cannot exactly divide the selected duration`);
        return;
      }

      try {
        writeToLane(
          draft,
          cursor.partIndex,
          cursor.measureIndex,
          { lane: noteInput.currentVoice, staff: (cursor.staffIndex ?? 0) + 1 },
          (voice) =>
            createTuplet(draft, {
              measureIndex: cursor.measureIndex,
              partIndex: cursor.partIndex,
              voice,
              beatPosition: cursor.beatPosition,
              tupletNumber,
              outerMultiple,
              baseDuration,
            }),
        );
      } catch (error) {
        warnTupletFailure(error, "Failed to create tuplet");
      }
    }
  });
}
