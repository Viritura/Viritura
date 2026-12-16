import { useState } from "react";
import * as Popover from "@radix-ui/react-popover";
import { useDockDrag, type DockControlProps } from "./useDockDrag";
import styles from "./WorkspaceShell.module.css";

const SIDES = ["left", "right", "bottom"] as const;

export function DockControl(props: DockControlProps) {
  const { label, side, steps, onMove, onPopOut } = props;
  const [open, setOpen] = useState(false);
  const dragProps = useDockDrag(props);
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger
        {...dragProps}
        className={styles.grabBar}
        aria-label={`Move ${label}`}
        title={`Drag to move ${label}; click for options`}
      />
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
