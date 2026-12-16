import type { ReactNode } from "react";
import * as Popover from "@radix-ui/react-popover";
import { Button, Tooltip } from "@viritura/ui";
import styles from "./ActivityRailPopover.module.css";

export interface ActivityRailPopoverProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  /** Tooltip text and accessible name of the rail button. */
  readonly label: string;
  /** Rail icon plus any status indicator overlaid on it. */
  readonly icon: ReactNode;
  readonly active: boolean;
  readonly side?: "right" | "left" | "top";
  readonly triggerClassName?: string;
  /** Sizing and padding for the popover panel. */
  readonly popoverClassName?: string;
  /** Accessible name of the popover panel. */
  readonly panelLabel: string;
  readonly children: ReactNode;
}

/** Activity-bar button that opens a popover beside the rail. */
export function ActivityRailPopover({
  open,
  onOpenChange,
  label,
  icon,
  active,
  side = "right",
  triggerClassName,
  popoverClassName,
  panelLabel,
  children,
}: ActivityRailPopoverProps) {
  return (
    <Popover.Root open={open} onOpenChange={onOpenChange}>
      <Tooltip content={label} side={side} open={open ? false : undefined}>
        <Popover.Trigger asChild>
          <Button
            shape="icon"
            size="rail"
            variant="ghost"
            className={triggerClassName ? `${styles.trigger} ${triggerClassName}` : styles.trigger}
            active={active}
            ariaLabel={label}
          >
            {icon}
          </Button>
        </Popover.Trigger>
      </Tooltip>
      <Popover.Portal>
        <Popover.Content
          className={popoverClassName ? `${styles.popover} ${popoverClassName}` : styles.popover}
          side={side}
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
