import type { ReactNode } from "react";
import * as Popover from "@radix-ui/react-popover";
import { IconButton, Tooltip } from "@viritura/ui";
import styles from "./ActivityRailPopover.module.css";

export interface ActivityRailPopoverProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  /** Tooltip text and accessible name of the rail button. */
  readonly label: string;
  /** Rail icon plus any status indicator overlaid on it. */
  readonly icon: ReactNode;
  readonly active: boolean;
  readonly triggerClassName?: string;
  /** Sizing and padding for the popover panel. */
  readonly popoverClassName?: string;
  /** Accessible name of the popover panel. */
  readonly panelLabel: string;
  readonly children: ReactNode;
}

/** Activity-bar button that opens its panel in a popover to the right of the rail. */
export function ActivityRailPopover({
  open,
  onOpenChange,
  label,
  icon,
  active,
  triggerClassName,
  popoverClassName,
  panelLabel,
  children,
}: ActivityRailPopoverProps) {
  return (
    <Popover.Root open={open} onOpenChange={onOpenChange}>
      {/* Opens to the right: the activity bar is a vertical strip, so a
       *  bottom-opening tooltip would cover the next button down. Suppressed
       *  while the popover is open, or it would sit over the panel. */}
      <Tooltip content={label} side="right" open={open ? false : undefined}>
        <Popover.Trigger asChild>
          <IconButton
            size="rail"
            variant="ghost"
            className={triggerClassName ? `${styles.trigger} ${triggerClassName}` : styles.trigger}
            active={active}
            tooltipSide="right"
            aria-label={label}
          >
            {icon}
          </IconButton>
        </Popover.Trigger>
      </Tooltip>
      <Popover.Portal>
        <Popover.Content
          className={popoverClassName ? `${styles.popover} ${popoverClassName}` : styles.popover}
          side="right"
          align="end"
          sideOffset={8}
          collisionPadding={12}
          aria-label={panelLabel}
        >
          {children}
          <Popover.Arrow className={styles.arrow} />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
