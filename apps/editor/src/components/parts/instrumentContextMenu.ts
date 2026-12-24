import type { MouseEvent, MouseEventHandler } from "react";
import type { ContextMenuState, MenuItemDef } from "@viritura/ui";

export interface InstrumentContextMenuArgs {
  partId: string;
  isPercussion: boolean;
  canRemove: boolean;
  onChangeInstrument: (partId: string) => void;
  onEditDrumKit?: (partId: string) => void;
  /** Offer string tuning setup for this part (fretted or already tuned). */
  canEditStringTuning?: boolean;
  onEditStringTuning?: (partId: string) => void;
  hasStringTuning?: boolean;
  onRemoveStringTuning?: (partId: string) => void;
  onRemove?: (partId: string) => void;
  moveItems?: readonly MenuItemDef[];
  /** Add another instrument played by this part's player (a doubling). */
  onAddDoubling?: (partId: string) => void;
}

function instrumentContextMenuState(
  event: MouseEvent<HTMLButtonElement>,
  args: InstrumentContextMenuArgs,
): ContextMenuState {
  event.preventDefault();
  event.stopPropagation();
  const triggerBounds = event.currentTarget.getBoundingClientRect();
  return {
    x: event.clientX || triggerBounds.right,
    y: event.clientY || triggerBounds.bottom,
    items: buildInstrumentContextMenuItems(args),
  };
}

export function createInstrumentContextMenuHandler(
  args: InstrumentContextMenuArgs,
  setState: (state: ContextMenuState) => void,
): MouseEventHandler<HTMLButtonElement> {
  return (event) => setState(instrumentContextMenuState(event, args));
}

export function buildInstrumentContextMenuItems({
  partId,
  isPercussion,
  canRemove,
  onChangeInstrument,
  onEditDrumKit,
  canEditStringTuning,
  onEditStringTuning,
  hasStringTuning,
  onRemoveStringTuning,
  onRemove,
  moveItems,
  onAddDoubling,
}: InstrumentContextMenuArgs): MenuItemDef[] {
  const items: MenuItemDef[] = [
    {
      label: "Replace instrument",
      action: () => onChangeInstrument(partId),
    },
  ];
  if (onAddDoubling) {
    items.push({ label: "Add instrument for this player", action: () => onAddDoubling(partId) });
  }
  if (isPercussion && onEditDrumKit) {
    items.push({
      label: "Edit percussion map",
      action: () => onEditDrumKit(partId),
    });
  }
  if (canEditStringTuning && onEditStringTuning) {
    items.push({
      label: "Edit string tuning",
      action: () => onEditStringTuning(partId),
    });
  }
  if (canEditStringTuning && hasStringTuning && onRemoveStringTuning) {
    items.push({
      label: "Remove string tuning",
      action: () => onRemoveStringTuning(partId),
    });
  }
  if (moveItems?.length) items.push({ separator: true }, ...moveItems);
  if (canRemove && onRemove) {
    items.push(
      { separator: true },
      {
        label: "Remove instrument",
        action: () => onRemove(partId),
      },
    );
  }
  return items;
}

export interface PlayerContextMenuArgs {
  onAddInstrument: () => void;
  onRemovePlayer?: () => void;
  removeDisabledReason?: string;
  moveItems?: readonly MenuItemDef[];
}

export function buildPlayerContextMenuItems({
  onAddInstrument,
  onRemovePlayer,
  removeDisabledReason,
  moveItems,
}: PlayerContextMenuArgs): MenuItemDef[] {
  const items: MenuItemDef[] = [{ label: "Add instrument for this player", action: onAddInstrument }];
  if (moveItems?.length) items.push({ separator: true }, ...moveItems);
  if (removeDisabledReason) {
    items.push({ separator: true }, { label: `Remove player (${removeDisabledReason})`, disabled: true });
  } else if (onRemovePlayer) {
    items.push({ separator: true }, { label: "Remove player", action: onRemovePlayer });
  }
  return items;
}

export function createPlayerContextMenuHandler(
  args: PlayerContextMenuArgs,
  setState: (state: ContextMenuState) => void,
): MouseEventHandler<HTMLButtonElement> {
  return (event) => {
    event.preventDefault();
    event.stopPropagation();
    const triggerBounds = event.currentTarget.getBoundingClientRect();
    setState({
      x: event.clientX || triggerBounds.right,
      y: event.clientY || triggerBounds.bottom,
      items: buildPlayerContextMenuItems(args),
    });
  };
}
