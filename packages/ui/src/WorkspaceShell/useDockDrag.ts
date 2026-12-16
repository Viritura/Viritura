import { useRef, type ButtonHTMLAttributes, type PointerEvent } from "react";
import type { PanelSide } from "../Panel/Panel";
import { findDockDrop, type DockDrop } from "./dockDrop";
import type { DockTarget, dockSteps } from "./dockOrder";
import { followPointer, releasePointer } from "./dockMotion";

export interface DockControlProps {
  id: string;
  label: string;
  side: PanelSide;
  steps: ReturnType<typeof dockSteps>;
  onMove: (target: DockTarget) => void;
  onPreview: (drop: DockDrop | null) => void;
  onPopOut?: () => void;
}

export function useDockDrag({ id, onMove, onPreview }: DockControlProps): ButtonHTMLAttributes<HTMLButtonElement> {
  const drag = useRef<{ id: number; x: number; y: number; moved: boolean; item: HTMLElement | null } | null>(null);
  const suppressClick = useRef(false);

  function endDrag() {
    if (drag.current?.item) releasePointer(drag.current.item);
    drag.current = null;
    onPreview(null);
  }

  function finishDrag(e: PointerEvent<HTMLButtonElement>, drop: boolean) {
    if (drag.current?.id !== e.pointerId) return;
    if (drag.current.moved && drop) {
      const target = findDockDrop(e, id);
      // Moving first lets the shell snapshot the item at the pointer and glide it into its new frame.
      if (target) onMove(target.target);
    }
    endDrag();
  }

  return {
    onPointerDown: (e) => {
      if (e.button !== 0 || !e.isPrimary) return;
      suppressClick.current = false;
      const item = e.currentTarget.closest<HTMLElement>("[data-dock-item]");
      drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: false, item };
      e.currentTarget.setPointerCapture(e.pointerId);
    },
    onPointerMove: (e) => {
      const active = drag.current;
      if (active?.id !== e.pointerId || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
      if (Math.hypot(e.clientX - active.x, e.clientY - active.y) > 6) active.moved = true;
      if (!active.moved) return;
      suppressClick.current = true;
      if (active.item) followPointer(active.item, e.clientX - active.x, e.clientY - active.y);
      onPreview(findDockDrop(e, id));
    },
    onPointerUp: (e) => finishDrag(e, true),
    onPointerCancel: (e) => finishDrag(e, false),
    onLostPointerCapture: endDrag,
    onClick: (e) => {
      // A captured pointer can click the trigger even after dropping elsewhere.
      if (e.detail !== 0 && suppressClick.current) e.preventDefault();
      suppressClick.current = false;
    },
  };
}
