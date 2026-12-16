import { useState, type ReactNode } from "react";
import * as Popover from "@radix-ui/react-popover";
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Check,
  ExternalLink,
  PanelBottom,
  PanelLeft,
  PanelRight,
} from "lucide-react";
import { useDockDrag, type DockControlProps } from "./useDockDrag";
import type { DockStepDirection } from "./dockOrder";
import styles from "./WorkspaceShell.module.css";

const SIDES = [
  { side: "left", label: "Dock left", icon: PanelLeft },
  { side: "right", label: "Dock right", icon: PanelRight },
  { side: "bottom", label: "Dock bottom", icon: PanelBottom },
] as const;

const STEP_ICONS: Record<DockStepDirection, typeof ArrowUp> = {
  up: ArrowUp,
  down: ArrowDown,
  left: ArrowLeft,
  right: ArrowRight,
};

const ICON_SIZE = 16;

interface DockMenuItemProps {
  readonly icon: ReactNode;
  readonly children: ReactNode;
  readonly current?: boolean;
  readonly onSelect: () => void;
}

function DockMenuItem({ icon, children, current, onSelect }: DockMenuItemProps) {
  return (
    <button type="button" className={styles.dockMenuItem} aria-pressed={current} onClick={onSelect}>
      <span className={styles.dockMenuIcon} aria-hidden="true">
        {icon}
      </span>
      <span className={styles.dockMenuLabel}>{children}</span>
      {current && <Check className={styles.dockMenuCheck} size={ICON_SIZE} aria-hidden="true" />}
    </button>
  );
}

export function DockControl(props: DockControlProps) {
  const { label, side, steps, onMove, onPopOut } = props;
  const [open, setOpen] = useState(false);
  const dragProps = useDockDrag(props);
  const select = (action: () => void) => () => {
    action();
    setOpen(false);
  };
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger
        {...dragProps}
        className={styles.grabBar}
        aria-label={`Move ${label}`}
        title={`Drag to move ${label}; click for options`}
      />
      <Popover.Portal>
        <Popover.Content className={styles.dockMenu} aria-label={`Move ${label}`} sideOffset={6} collisionPadding={8}>
          <div className={styles.dockMenuHeading} aria-hidden="true">
            {label}
          </div>
          {SIDES.map(({ side: target, label: sideLabel, icon: Icon }) => (
            <DockMenuItem
              key={target}
              icon={<Icon size={ICON_SIZE} />}
              current={side === target}
              onSelect={select(() => {
                if (side !== target) onMove({ side: target });
              })}
            >
              {sideLabel}
            </DockMenuItem>
          ))}
          {steps.length > 0 && <div role="separator" className={styles.dockMenuSeparator} />}
          {steps.map(({ label: stepLabel, direction, target }) => {
            const Icon = STEP_ICONS[direction];
            return (
              <DockMenuItem key={stepLabel} icon={<Icon size={ICON_SIZE} />} onSelect={select(() => onMove(target))}>
                {stepLabel}
              </DockMenuItem>
            );
          })}
          {onPopOut && (
            <>
              <div role="separator" className={styles.dockMenuSeparator} />
              <DockMenuItem icon={<ExternalLink size={ICON_SIZE} />} onSelect={select(onPopOut)}>
                Open in separate window
              </DockMenuItem>
            </>
          )}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
