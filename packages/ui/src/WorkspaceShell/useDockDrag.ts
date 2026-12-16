import { useRef, type ButtonHTMLAttributes } from "react";
import type { PanelSide } from "../Panel/Panel";
import { findDockDrop, type DockDragPreview, type DockDropContext } from "./dockDrop";
import type { DockTarget, dockSteps } from "./dockOrder";
import { followPointer, releasePointer } from "./dockMotion";
import { useDockGripDrag } from "./useDockGripDrag";

export interface DockControlProps {
  id: string;
  label: string;
  side: PanelSide;
  steps: ReturnType<typeof dockSteps>;
  onMove: (target: DockTarget) => void;
  onPreview: (preview: DockDragPreview | null) => void;
  onPopOut?: () => void;
  /** Resolves the owning shell and external hosts while dragging a portaled bar. */
  dropContext?: () => DockDropContext;
  /** Offers external hosts, such as the activity bar, as dock destinations. */
  slots?: readonly DockSlotOption[];
}

interface DockSlotOption {
  label: string;
  side: PanelSide;
  current: boolean;
  onSelect: () => void;
}

export function useDockDrag({
  id,
  side,
  onMove,
  onPreview,
  dropContext,
  slots,
}: DockControlProps): ButtonHTMLAttributes<HTMLButtonElement> {
  const item = useRef<HTMLElement | null>(null);
  const { dragProps } = useDockGripDrag({
    onDragStart: (event) => {
      item.current = event.currentTarget.closest<HTMLElement>("[data-dock-item]");
    },
    onDrag: (event, offset) => {
      if (item.current) followPointer(item.current, offset.x, offset.y);
      onPreview({
        from: slots?.some(({ current }) => current) ? null : side,
        moving: id,
        drop: findDockDrop(event, id, dropContext?.()),
      });
    },
    onDragEnd: (event, moved) => {
      if (moved) {
        const target = findDockDrop(event, id, dropContext?.());
        // Moving first lets the shell snapshot the item at the pointer and glide it into its new frame.
        if (target) onMove(target.target);
      }
      if (item.current) releasePointer(item.current);
      item.current = null;
      onPreview(null);
    },
    onDragCancel: () => {
      if (item.current) releasePointer(item.current);
      item.current = null;
      onPreview(null);
    },
  });
  return dragProps;
}
