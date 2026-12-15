import { useRef, useState, type PointerEvent } from "react";
import * as Popover from "@radix-ui/react-popover";
import { Grip } from "lucide-react";
import type { PanelSide } from "../Panel/Panel";
import styles from "./WorkspaceShell.module.css";

const SIDES = ["left", "right", "bottom"] as const;
const TARGET_SIZE = 80;

function dropSide({ clientX: x, clientY: y, currentTarget }: PointerEvent): PanelSide | null {
  const bounds = currentTarget.closest("[data-workspace-shell]")?.getBoundingClientRect();
  if (!bounds || x < bounds.left || x > bounds.right || y < bounds.top || y > bounds.bottom) return null;
  const distances = [x - bounds.left, bounds.right - x, bounds.bottom - y];
  const nearest = Math.min(...distances);
  return nearest <= TARGET_SIZE ? (SIDES[distances.indexOf(nearest)] ?? null) : null;
}

interface DockControlProps {
  label: string;
  side: PanelSide;
  onMove: (side: PanelSide) => void;
  onPreview: (side: PanelSide | null) => void;
  onPopOut?: () => void;
}

export function DockControl({ label, side, onMove, onPreview, onPopOut }: DockControlProps) {
  const [open, setOpen] = useState(false);
  const drag = useRef<{ id: number; x: number; y: number; moved: boolean } | null>(null);

  function finishDrag(e: PointerEvent<HTMLButtonElement>, drop: boolean) {
    if (drag.current?.id !== e.pointerId) return;
    if (drag.current.moved && drop) {
      const target = dropSide(e);
      if (target) onMove(target);
    }
    if (!drop) drag.current = null;
    onPreview(null);
  }

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger
        className={styles.dockGrip}
        aria-label={`Move ${label}`}
        title={`Move ${label}`}
        onPointerDown={(e) => {
          if (e.button !== 0 || !e.isPrimary) return;
          drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: false };
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          const active = drag.current;
          if (active?.id !== e.pointerId || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
          if (Math.hypot(e.clientX - active.x, e.clientY - active.y) > 6) active.moved = true;
          if (active.moved) onPreview(dropSide(e));
        }}
        onPointerUp={(e) => finishDrag(e, true)}
        onPointerCancel={(e) => finishDrag(e, false)}
        onLostPointerCapture={() => onPreview(null)}
        onClick={(e) => {
          if (e.detail !== 0 && drag.current?.moved) e.preventDefault();
          drag.current = null;
        }}
      >
        <Grip size={15} aria-hidden />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content className={styles.dockMenu} aria-label={`Move ${label}`} sideOffset={4} collisionPadding={8}>
          {SIDES.map((target) => (
            <button
              key={target}
              type="button"
              aria-pressed={side === target}
              onClick={() => {
                onMove(target);
                setOpen(false);
              }}
            >
              Dock {target}
            </button>
          ))}
          {onPopOut && (
            <button
              type="button"
              onClick={() => {
                onPopOut();
                setOpen(false);
              }}
            >
              Open in separate window
            </button>
          )}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
