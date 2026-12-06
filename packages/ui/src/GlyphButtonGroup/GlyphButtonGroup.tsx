import { PaletteButton } from "../PaletteButton";
import styles from "./GlyphButtonGroup.module.css";

export interface GlyphButtonGroupOption<T extends string = string> {
  readonly value: T;
  readonly glyph: string;
  readonly label: string;
}

export interface GlyphButtonGroupProps<T extends string = string> {
  readonly options: readonly GlyphButtonGroupOption<T>[];
  readonly value: T;
  readonly onChange: (value: T) => void;
  readonly ariaLabel: string;
  readonly disabled?: boolean;
  readonly "data-testid"?: string;
}

/** Single-select palette tiles for Bravura/SMuFL glyph choices. */
export function GlyphButtonGroup<T extends string = string>({
  options,
  value,
  onChange,
  ariaLabel,
  disabled = false,
  "data-testid": testId,
}: GlyphButtonGroupProps<T>) {
  const selectedIndex = Math.max(
    0,
    options.findIndex((option) => option.value === value),
  );
  return (
    <div
      className={styles.group}
      role="radiogroup"
      aria-orientation="horizontal"
      aria-label={ariaLabel}
      aria-disabled={disabled}
      data-testid={testId}
    >
      {options.map((option, index) => (
        <PaletteButton
          key={option.value}
          selectionMode="radio"
          active={option.value === value}
          title={option.label}
          label={option.glyph}
          useBravura
          disabled={disabled}
          tabIndex={!disabled && index === selectedIndex ? 0 : -1}
          onClick={() => onChange(option.value)}
        />
      ))}
    </div>
  );
}
