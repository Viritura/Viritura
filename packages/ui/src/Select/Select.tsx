import * as RadixSelect from "@radix-ui/react-select";
import { Check } from "lucide-react";
import { useContext, type ReactNode } from "react";
import { PortalContainer } from "../PortalContainer";
import styles from "./Select.module.css";
import { SelectTrigger } from "./SelectTrigger";

export interface SelectOption {
  readonly value: string;
  readonly label: string;
  /** Optional compact label used only in the closed trigger. */
  readonly triggerLabel?: ReactNode;
  /** Optional leading icon rendered next to the label (in trigger and items). */
  readonly icon?: ReactNode;
  /** Optional right-aligned metadata in the option and closed trigger. */
  readonly badge?: ReactNode;
  /** Disable selection for this option (e.g. "coming soon" placeholders). */
  readonly disabled?: boolean;
}

export interface SelectProps {
  readonly value: string;
  readonly onValueChange: (value: string) => void;
  readonly options: readonly SelectOption[];
  readonly disabled?: boolean;
  readonly placeholder?: string;
  /** Visual size — `md` (default, inspector/toolbar) or `lg` (dialogs / FormField stacks). */
  readonly size?: "md" | "lg";
  /** Stretch the trigger to its container width. Defaults to true for form layouts. */
  readonly fullWidth?: boolean;
  /** Accessible name for the select trigger when no associated label is available. */
  readonly "aria-label"?: string;
  /** Id applied to the trigger, so an external `<label htmlFor>` can name it. */
  readonly id?: string;
  /** Id of an element naming this select (e.g. a `SettingsRow` label). */
  readonly "aria-labelledby"?: string;
  /** Id of an element describing this select (e.g. a `SettingsRow` description). */
  readonly "aria-describedby"?: string;
  readonly "data-testid"?: string;
  readonly className?: string;
  /** Whether the trigger represents an enabled mode. */
  readonly active?: boolean;
  /** Trigger affordance override. Defaults according to triggerVariant. */
  readonly indicator?: "chevron" | "corner";
  /** Standard form trigger or compact square toolbar button. */
  readonly triggerVariant?: "default" | "icon-button";
  /** Notified when the option list opens or closes (e.g. to suppress a trigger tooltip). */
  readonly onOpenChange?: (open: boolean) => void;
}

// Radix Select disallows empty-string item values, so we map "" ↔ sentinel.
const EMPTY_SENTINEL = "__empty__";
function toRadix(v: string): string {
  return v === "" ? EMPTY_SENTINEL : v;
}
function fromRadix(v: string): string {
  return v === EMPTY_SENTINEL ? "" : v;
}

export function Select({
  value,
  onValueChange,
  options,
  disabled,
  placeholder = "Select…",
  size = "md",
  fullWidth = true,
  "aria-label": ariaLabel,
  id,
  "aria-labelledby": ariaLabelledBy,
  "aria-describedby": ariaDescribedBy,
  "data-testid": testId,
  className,
  active = false,
  indicator,
  triggerVariant = "default",
  onOpenChange,
}: SelectProps) {
  const portal = useContext(PortalContainer);
  const selected = options.find((o) => o.value === value);
  return (
    <RadixSelect.Root
      value={toRadix(value)}
      onValueChange={(v) => onValueChange(fromRadix(v))}
      disabled={disabled ?? false}
      {...(onOpenChange ? { onOpenChange } : {})}
    >
      <RadixSelect.Trigger asChild>
        <SelectTrigger
          fullWidth={fullWidth}
          size={size}
          className={className}
          id={id}
          aria-label={ariaLabel}
          aria-labelledby={ariaLabelledBy}
          aria-describedby={ariaDescribedBy}
          data-testid={testId}
          data-active={active ? "true" : undefined}
          indicator={indicator}
          variant={triggerVariant}
          leading={selected?.icon}
          trailing={selected?.badge ? <span className={styles.badge}>{selected.badge}</span> : undefined}
        >
          {/*
            Children must never flip between defined and undefined: Radix uses
            that to decide whether the selected item portals its own text into
            this node, and toggling it mid-flight leaves the trigger blank.
          */}
          <RadixSelect.Value placeholder={placeholder}>
            {selected ? (selected.triggerLabel ?? selected.label) : placeholder}
          </RadixSelect.Value>
        </SelectTrigger>
      </RadixSelect.Trigger>
      <RadixSelect.Portal container={portal}>
        <RadixSelect.Content className={styles.content} position="popper" sideOffset={4}>
          <RadixSelect.Viewport className={styles.viewport}>
            {options.map((opt) => (
              <RadixSelect.Item
                key={opt.value}
                value={toRadix(opt.value)}
                className={styles.item}
                disabled={opt.disabled}
              >
                {opt.icon ? <span className={styles.itemIcon}>{opt.icon}</span> : null}
                <RadixSelect.ItemText>{opt.label}</RadixSelect.ItemText>
                {opt.badge ? <span className={styles.badge}>{opt.badge}</span> : null}
                <RadixSelect.ItemIndicator className={styles.indicator}>
                  <Check size={12} />
                </RadixSelect.ItemIndicator>
              </RadixSelect.Item>
            ))}
          </RadixSelect.Viewport>
        </RadixSelect.Content>
      </RadixSelect.Portal>
    </RadixSelect.Root>
  );
}
