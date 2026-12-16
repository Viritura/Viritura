import type { ReactNode } from "react";

export interface CascadingMenuItem {
  readonly id: string;
  readonly label?: string;
  readonly icon?: ReactNode;
  readonly onSelect?: () => void;
  readonly disabled?: boolean;
  readonly separator?: boolean;
  readonly children?: readonly CascadingMenuItem[];
}

export interface CascadingMenuProps {
  /** Accessible name of the menu trigger. */
  readonly ariaLabel: string;
  /** Text shown in the dropdown trigger. Not rendered for the overflow variant. */
  readonly label: string;
  /** Full trigger description, including details omitted from its visible label. */
  readonly tooltip?: string;
  /** Hierarchical choices presented by the menu. */
  readonly items: readonly CascadingMenuItem[];
  /** Additional class for the trigger. */
  readonly className?: string;
  /**
   * Stretch the trigger to fill its container's width. Defaults to `true` (the
   * Mixer sound picker fills its column); pass `false` for a compact,
   * content-sized trigger (e.g. an inline "+ Add" button in a toolbar row).
   */
  readonly triggerFullWidth?: boolean;
  /** Size of the trigger button. Defaults to the Button primitive's medium size. */
  readonly triggerSize?: "xs" | "sm" | "md" | "lg" | "rail";
  /** Preferred side of the trigger on which to open the menu. */
  readonly side?: "top" | "right" | "bottom" | "left";
  /** Dropdown label and arrow, or a compact three-dot action button. Defaults to `dropdown`. */
  readonly triggerVariant?: "dropdown" | "overflow";
}
