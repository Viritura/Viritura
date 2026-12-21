import { useCallback, useState, type Dispatch, type DragEventHandler, type SetStateAction } from "react";
import type { Part } from "@viritura/core";

interface InstrumentDropTarget {
  partId: string;
  after: boolean;
}

export interface PlayerDragProps {
  draggable: boolean;
  isDragging: boolean;
  dropIndicator: "before" | "after" | null;
  onDragStart: DragEventHandler<HTMLElement>;
  onDragOver?: DragEventHandler<HTMLElement>;
  onDrop?: DragEventHandler<HTMLElement>;
  onDragEnd: DragEventHandler<HTMLElement>;
}

export interface RosterDrag {
  dragPartId: string | null;
  dropTarget: InstrumentDropTarget | null;
  setDragPartId: Dispatch<SetStateAction<string | null>>;
  setDropTarget: Dispatch<SetStateAction<InstrumentDropTarget | null>>;
  handleDrop: () => void;
  /** Drag props for a multi-instrument player, which moves as one block. */
  playerDragProps: (partIds: readonly string[], locked: boolean) => PlayerDragProps;
}

/**
 * Drag-to-reorder state for the Performers list. A player's row drags by
 * its first part id and accepts
 * drops before its first or after its last part, so the score's reorder
 * moves the player's parts together.
 */
export function useRosterDrag(
  parts: readonly Part[],
  reorderable: boolean,
  onReorderInstrument: ((fromPartId: string, toPartId: string, placeAfter: boolean) => void) | undefined,
): RosterDrag {
  const [dragPartId, setDragPartId] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<InstrumentDropTarget | null>(null);

  const handleDrop = useCallback(() => {
    if (!dragPartId || !dropTarget || !onReorderInstrument) return;
    if (dragPartId === dropTarget.partId) return;
    // Skip moves that resolve to the part's current slot (no-op).
    const fromIdx = parts.findIndex((p) => p.id === dragPartId);
    const toIdx = parts.findIndex((p) => p.id === dropTarget.partId);
    if (fromIdx < 0 || toIdx < 0) return;
    const insertIdx = dropTarget.after ? toIdx + 1 : toIdx;
    const finalIdx = fromIdx < insertIdx ? insertIdx - 1 : insertIdx;
    if (finalIdx !== fromIdx) {
      onReorderInstrument(dragPartId, dropTarget.partId, dropTarget.after);
    }
    setDragPartId(null);
    setDropTarget(null);
  }, [parts, dragPartId, dropTarget, onReorderInstrument]);

  const playerDragProps = (partIds: readonly string[], locked: boolean): PlayerDragProps => {
    const first = partIds[0];
    const last = partIds.at(-1);
    const isDragging = !!dragPartId && partIds.includes(dragPartId);
    const targetSide = dropTarget?.after ? "after" : "before";
    const targetsThis = !!dropTarget && !isDragging && dropTarget.partId === (dropTarget.after ? last : first);
    return {
      draggable: reorderable && !!first && !locked,
      isDragging,
      dropIndicator: targetsThis ? targetSide : null,
      onDragStart: (event) => {
        event.dataTransfer.effectAllowed = "move";
        event.dataTransfer.setData("text/plain", first ?? "");
        setDragPartId(first ?? null);
      },
      onDragOver: reorderable
        ? (event) => {
            if (!dragPartId || partIds.includes(dragPartId) || !first || !last) return;
            event.preventDefault();
            event.dataTransfer.dropEffect = "move";
            const rect = event.currentTarget.getBoundingClientRect();
            const after = event.clientY - rect.top > rect.height / 2;
            setDropTarget({ partId: after ? last : first, after });
          }
        : undefined,
      onDrop: reorderable
        ? (event) => {
            event.preventDefault();
            handleDrop();
          }
        : undefined,
      onDragEnd: () => {
        setDragPartId(null);
        setDropTarget(null);
      },
    };
  };

  return { dragPartId, dropTarget, setDragPartId, setDropTarget, handleDrop, playerDragProps };
}
