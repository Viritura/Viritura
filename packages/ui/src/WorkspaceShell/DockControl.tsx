import { useRef, useState, type PointerEvent } from "react";
import * as Popover from "@radix-ui/react-popover";
import { Grip } from "lucide-react";
import type { PanelSide } from "../Panel/Panel";
import { findDockDrop, type DockDrop } from "./dockDrop";
import type { DockTarget, dockSteps } from "./dockOrder";
import styles from "./WorkspaceShell.module.css";

const SIDES = ["left", "right", "bottom"] as const;

interface DockControlProps {
  id: string;
  label: string;
  side: PanelSide;
  steps: ReturnType<typeof dockSteps>;
  onMove: (target: DockTarget) => void;
  onPreview: (drop: DockDrop | null) => void;
  onPopOut?: () => void;
}

export function DockControl({ id, label, side, steps, onMove, onPreview, onPopOut }: DockControlProps) {
  const [open, setOpen] = useState(false);
  const drag = useRef<{ id: number; x: number; y: number; moved: boolean } | null>(null);

  function finishDrag(e: PointerEvent<HTMLButtonElement>, drop: boolean) {
    if (drag.current?.id !== e.pointerId) return;
    if (drag.current.moved && drop) {
      const drop = findDockDrop(e, id);
      if (drop) onMove(drop.target);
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
          if (active.moved) onPreview(findDockDrop(e, id));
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
                if (side !== target) onMove({ side: target });
                setOpen(false);
              }}
            >
              Dock {target}
            </button>
          ))}
          {steps.map(({ label: stepLabel, target }) => (
            <button
              key={stepLabel}
              type="button"
              onClick={() => {
                onMove(target);
                setOpen(false);
              }}
            >
              {stepLabel}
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
