import { useRef, useState, type ButtonHTMLAttributes, type PointerEvent } from "react";

interface DragOffset {
  x: number;
  y: number;
}

interface DockGripDragOptions {
  onDragStart?: (event: PointerEvent<HTMLButtonElement>) => void;
  onDrag?: (event: PointerEvent<HTMLButtonElement>, offset: DragOffset) => void;
  onDragEnd?: (event: PointerEvent<HTMLButtonElement>, moved: boolean) => void;
  onDragCancel?: (event: PointerEvent<HTMLButtonElement>, moved: boolean) => void;
}

interface ActiveDrag extends DragOffset {
  pointerId: number;
  moved: boolean;
}

export function useDockGripDrag({ onDragStart, onDrag, onDragEnd, onDragCancel }: DockGripDragOptions): {
  dragging: boolean;
  dragProps: ButtonHTMLAttributes<HTMLButtonElement>;
} {
  const active = useRef<ActiveDrag | null>(null);
  const suppressClick = useRef(false);
  const [dragging, setDragging] = useState(false);

  function finish(event: PointerEvent<HTMLButtonElement>, cancelled: boolean) {
    const gesture = active.current;
    if (gesture?.pointerId !== event.pointerId) return;
    active.current = null;
    setDragging(false);
    if (cancelled) onDragCancel?.(event, gesture.moved);
    else onDragEnd?.(event, gesture.moved);
  }

  const dragProps: ButtonHTMLAttributes<HTMLButtonElement> = {
    onPointerDown: (event) => {
      if (event.button !== 0 || !event.isPrimary) return;
      suppressClick.current = false;
      active.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, moved: false };
      event.currentTarget.setPointerCapture(event.pointerId);
      onDragStart?.(event);
    },
    onPointerMove: (event) => {
      const gesture = active.current;
      if (gesture?.pointerId !== event.pointerId || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
      const offset = { x: event.clientX - gesture.x, y: event.clientY - gesture.y };
      if (!gesture.moved && Math.hypot(offset.x, offset.y) > 6) {
        gesture.moved = true;
        suppressClick.current = true;
        setDragging(true);
      }
      if (gesture.moved) onDrag?.(event, offset);
    },
    onPointerUp: (event) => finish(event, false),
    onPointerCancel: (event) => finish(event, true),
    onLostPointerCapture: (event) => finish(event, true),
    onClick: (event) => {
      if (event.detail !== 0 && suppressClick.current) event.preventDefault();
      suppressClick.current = false;
    },
  };

  return { dragging, dragProps };
}
