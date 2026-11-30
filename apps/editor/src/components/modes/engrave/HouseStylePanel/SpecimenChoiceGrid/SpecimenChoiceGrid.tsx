import type { ReactNode } from "react";
import { PaletteButton } from "@viritura/ui";
import styles from "./SpecimenChoiceGrid.module.css";

export interface SpecimenChoice<T extends string> {
  value: T;
  label: string;
  preview: ReactNode;
}

interface SpecimenChoiceGridProps<T extends string> {
  value: T;
  choices: readonly SpecimenChoice<T>[];
  onChange: (value: T) => void;
  /** Column layout for the grid. */
  className?: string;
  /** Typography for the rendered specimens. */
  specimenClassName?: string;
  labelClassName?: string;
  /** Labelling props, forwarded to the radiogroup (also injected by `FormField`). */
  id?: string;
  "aria-label"?: string;
  "aria-labelledby"?: string;
  "aria-describedby"?: string;
  "aria-invalid"?: boolean | "false" | "true";
}

/** Radio group of vertical palette buttons, each showing a rendered specimen above its label. */
export function SpecimenChoiceGrid<T extends string>({
  value,
  choices,
  onChange,
  className,
  specimenClassName,
  labelClassName,
  ...labelling
}: SpecimenChoiceGridProps<T>) {
  return (
    <div {...labelling} className={joinClasses(styles.grid, className)} role="radiogroup">
      {choices.map((choice) => (
        <PaletteButton
          key={choice.value}
          shape="vertical"
          selectionMode="radio"
          active={value === choice.value}
          title={choice.label}
          onClick={() => onChange(choice.value)}
          className={styles.button}
        >
          <span className={styles.content}>
            <span className={joinClasses(styles.specimen, specimenClassName)}>{choice.preview}</span>
            <span className={joinClasses(styles.label, labelClassName)}>{choice.label}</span>
          </span>
        </PaletteButton>
      ))}
    </div>
  );
}

function joinClasses(...classNames: (string | undefined)[]): string {
  return classNames.filter(Boolean).join(" ");
}
