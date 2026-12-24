import type { Dispatch, MouseEventHandler, SetStateAction } from "react";
import type { Part, Score } from "@viritura/core";
import type { ContextMenuState, MenuItemDef } from "@viritura/ui";
import { isPercussionPart } from "../../../score/kitInput";
import { canEditStringTuning, partHasStringTuning } from "../../../score/tablature";
import { createInstrumentContextMenuHandler, createPlayerContextMenuHandler } from "../instrumentContextMenu";
import type { PerformerRow } from "./performerRows";

export interface PerformerMenuArgs {
  score: Score;
  playerCount: number;
  setContextMenu: Dispatch<SetStateAction<ContextMenuState | null>>;
  onAddInstrumentToPlayer: (hostPartId: string) => void;
  onRemovePlayer: (partIds: readonly string[]) => void;
  onChangeInstrument: (partId: string) => void;
  onEditDrumKit?: (partId: string) => void;
  onEditStringTuning?: (partId: string) => void;
  onRemoveStringTuning?: (partId: string) => void;
  onRemoveInstrument?: (partId: string) => void;
}

export function moveMenuItems(
  ids: readonly (string | undefined)[],
  index: number,
  move: ((from: string, to: string, after: boolean) => void) | undefined,
): MenuItemDef[] {
  const from = ids[index];
  if (!move || !from) return [];
  return (
    [
      [-1, "Move up"],
      [1, "Move down"],
    ] as const
  ).map(([offset, label]) => {
    const to = ids[index + offset];
    return to ? { label, action: () => move(from, to, offset > 0) } : { label, disabled: true };
  });
}

/** Actions menu for a player's row in the Performers list. */
export function playerMenuFor(
  row: PerformerRow,
  args: PerformerMenuArgs,
  moveItems: readonly MenuItemDef[],
): MouseEventHandler<HTMLButtonElement> {
  const host = row.partIds[0];
  return createPlayerContextMenuHandler(
    {
      onAddInstrument: () => host && args.onAddInstrumentToPlayer(host),
      onRemovePlayer: args.playerCount > 1 && host ? () => args.onRemovePlayer(row.partIds) : undefined,
      removeDisabledReason: args.playerCount === 1 ? "A score needs at least one player" : undefined,
      moveItems,
    },
    args.setContextMenu,
  );
}

/** Actions menu for one instrument on a performer page. */
export function instrumentMenuFor(
  part: Part,
  args: PerformerMenuArgs,
  moveItems: readonly MenuItemDef[],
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
      moveItems,
    },
    args.setContextMenu,
  );
}
