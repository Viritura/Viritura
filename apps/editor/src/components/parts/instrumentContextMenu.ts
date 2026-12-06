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
}: InstrumentContextMenuArgs): MenuItemDef[] {
  const items: MenuItemDef[] = [
    {
      label: "Change instrument",
      action: () => onChangeInstrument(partId),
    },
  ];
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
