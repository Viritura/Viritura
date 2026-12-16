/**
 * StatusSelect — custom dropdown for the dark "status pill" surfaces.
 *
 * Replaces native <select> on the editor's Write StatusBar and the
 * Engrave/Publish PreviewStatusBar so the trigger matches the pill
 * aesthetic and the chevron stays put (native selects render a
 * platform chevron that drifts on Windows/Linux). The menu floats
 * outside the scrollable status rail. The wrapper's open state keeps
 * WorkspaceShell's status zone visible while the dropdown is in use.
 *
 * This is a dark-pill primitive; for general light-surface dropdowns
 * use `Select` / `Menu` instead.
 */
import { useContext, useState } from "react";
import * as Popover from "@radix-ui/react-popover";
import type { LucideIcon } from "lucide-react";
import { PortalContainer } from "../PortalContainer";
import { Tooltip } from "../Tooltip/Tooltip";
import { useStatusDock } from "../WorkspaceShell";
import styles from "./StatusSelect.module.css";

export interface StatusSelectOption {
  value: string;
  label: string;
  /** Icon shown before the option label and in the compact side-dock trigger. */
  icon?: LucideIcon;
}

export interface StatusSelectProps {
  value: string;
  onChange: (value: string) => void;
  options: ReadonlyArray<StatusSelectOption>;
  ariaLabel: string;
  /** Tooltip text. Rendered through `<Tooltip>` (not the native browser title). */
  tooltip?: string;
}

export function StatusSelect({ value, onChange, options, ariaLabel, tooltip }: StatusSelectProps) {
  const { vertical, overlaySide } = useStatusDock();
  const portal = useContext(PortalContainer);
  const [open, setOpen] = useState(false);
  const current = options.find((o) => o.value === value) ?? options[0];
  const Icon = vertical ? current?.icon : undefined;
  const label = current?.label ?? value;

  return (
    <span className={styles.wrap} data-state={open ? "open" : "closed"}>
      <Popover.Root open={open} onOpenChange={setOpen}>
        <Tooltip
          content={Icon ? `${ariaLabel}: ${label}` : (tooltip ?? ariaLabel)}
          side={overlaySide}
          open={open ? false : undefined}
        >
          <Popover.Trigger
            className={styles.trigger}
            data-compact={Icon ? "" : undefined}
            aria-haspopup="listbox"
            aria-label={ariaLabel}
          >
            {Icon ? <Icon size={16} aria-hidden /> : <span className={styles.label}>{label}</span>}
            <svg
              className={styles.chevron}
              width="10"
              height="10"
              viewBox="0 0 12 12"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden
            >
              <polyline points="3,4.5 6,7.5 9,4.5" />
            </svg>
          </Popover.Trigger>
        </Tooltip>
        <Popover.Portal container={portal}>
          <Popover.Content
            className={styles.popup}
            role="listbox"
            aria-label={ariaLabel}
            side={overlaySide}
            align={vertical ? "center" : "end"}
            sideOffset={6}
            collisionPadding={8}
          >
            {options.map(({ value: optionValue, label: optionLabel, icon: OptionIcon }) => (
              <button
                key={optionValue}
                type="button"
                role="option"
                aria-selected={optionValue === value}
                className={styles.option}
                onClick={() => {
                  onChange(optionValue);
                  setOpen(false);
                }}
              >
                {OptionIcon && <OptionIcon size={16} className={styles.optionIcon} aria-hidden />}
                {optionLabel}
              </button>
            ))}
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
    </span>
  );
}
