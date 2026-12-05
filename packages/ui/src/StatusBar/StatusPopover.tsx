/**
 * StatusPopover — status-pill trigger that opens a themed panel of
 * arbitrary controls above the status bar. Use it for small groups of view
 * settings that do not fit a single `StatusSelect` choice.
 */
import { useState, type ReactNode } from "react";
import * as Popover from "@radix-ui/react-popover";
import { SlidersHorizontal } from "lucide-react";
import { withTooltip } from "../Tooltip/withTooltip";
import selectStyles from "./StatusSelect.module.css";
import styles from "./StatusPopover.module.css";

export interface StatusPopoverProps {
  /** Visible trigger label. */
  label: string;
  /** Accessible name for the trigger and the panel. */
  ariaLabel: string;
  /** Tooltip text. Defaults to `ariaLabel`. */
  tooltip?: string;
  /** Highlight the trigger while the settings differ from their defaults. */
  active?: boolean;
  /** Panel content. */
  children: ReactNode;
}

export function StatusPopover({ label, ariaLabel, tooltip, active = false, children }: StatusPopoverProps) {
  const [open, setOpen] = useState(false);
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      {withTooltip(
        <Popover.Trigger asChild>
          <button
            type="button"
            className={selectStyles.trigger}
            aria-label={ariaLabel}
            data-active={active || undefined}
          >
            <SlidersHorizontal size={12} aria-hidden />
            <span className={selectStyles.label}>{label}</span>
          </button>
        </Popover.Trigger>,
        tooltip ?? ariaLabel,
      )}
      <Popover.Portal>
        <Popover.Content
          aria-label={ariaLabel}
          side="top"
          align="end"
          sideOffset={6}
          collisionPadding={8}
          className={styles.content}
        >
          {children}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
