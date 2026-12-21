import type { Dispatch, MouseEventHandler, SetStateAction } from "react";
import type { Part, Score } from "@viritura/core";
import type { ContextMenuState } from "@viritura/ui";
import { isPercussionPart } from "../../../score/kitInput";
import { canEditStringTuning, partHasStringTuning } from "../../../score/tablature";
import { createInstrumentContextMenuHandler, createPlayerContextMenuHandler } from "../instrumentContextMenu";
import type { PerformerRow } from "./performerRows";

export interface PerformerMenuArgs {
  score: Score;
  setContextMenu: Dispatch<SetStateAction<ContextMenuState | null>>;
  onAddInstrumentToPlayer: (hostPartId: string) => void;
  onRemovePlayer: (partIds: readonly string[]) => void;
  onChangeInstrument: (partId: string) => void;
  onEditDrumKit?: (partId: string) => void;
  onEditStringTuning?: (partId: string) => void;
  onRemoveStringTuning?: (partId: string) => void;
  onRemoveInstrument?: (partId: string) => void;
}

/** Actions menu for a player's row in the Performers list. */
export function playerMenuFor(row: PerformerRow, args: PerformerMenuArgs): MouseEventHandler<HTMLButtonElement> {
  const host = row.partIds[0];
  return createPlayerContextMenuHandler(
    {
      onAddInstrument: () => host && args.onAddInstrumentToPlayer(host),
      onRemovePlayer: row.partIds.length < args.score.parts.length ? () => args.onRemovePlayer(row.partIds) : undefined,
    },
    args.setContextMenu,
  );
}

/** Actions menu for one instrument on a performer page. */
export function instrumentMenuFor(
  part: Part,
  args: PerformerMenuArgs,
): MouseEventHandler<HTMLButtonElement> | undefined {
  if (!part.id) return undefined;
  return createInstrumentContextMenuHandler(
    {
      partId: part.id,
      isPercussion: isPercussionPart(part),
      canRemove: args.score.parts.length > 1,
      onChangeInstrument: args.onChangeInstrument,
      onEditDrumKit: args.onEditDrumKit,
      canEditStringTuning: canEditStringTuning(part),
      onEditStringTuning: args.onEditStringTuning,
      hasStringTuning: partHasStringTuning(part),
      onRemoveStringTuning: args.onRemoveStringTuning,
      onRemove: args.onRemoveInstrument,
    },
    args.setContextMenu,
  );
}
