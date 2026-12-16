/**
 * StatusPopover — status-pill trigger that opens a themed panel of
 * arbitrary controls above the status bar. Use it for small groups of view
 * settings that do not fit a single `StatusSelect` choice.
 */
import { useContext, useState, type ReactNode } from "react";
import * as Popover from "@radix-ui/react-popover";
import { SlidersHorizontal } from "lucide-react";
import { PortalContainer } from "../PortalContainer";
import { Tooltip } from "../Tooltip/Tooltip";
import { useStatusDock } from "../WorkspaceShell";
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
  const { vertical, overlaySide } = useStatusDock();
  const portal = useContext(PortalContainer);
  const [open, setOpen] = useState(false);
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Tooltip content={tooltip ?? ariaLabel} side={overlaySide} open={open ? false : undefined}>
        <Popover.Trigger
          className={selectStyles.trigger}
          aria-label={ariaLabel}
          data-active={active || undefined}
          data-state={open ? "open" : "closed"}
        >
          <SlidersHorizontal size={vertical ? 16 : 12} aria-hidden />
          {!vertical && <span className={selectStyles.label}>{label}</span>}
        </Popover.Trigger>
      </Tooltip>
      <Popover.Portal container={portal}>
        <Popover.Content
          aria-label={ariaLabel}
          side={overlaySide}
          align={vertical ? "center" : "end"}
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
