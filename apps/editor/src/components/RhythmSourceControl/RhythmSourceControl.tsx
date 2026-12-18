import { useId, useMemo, useState } from "react";
import * as Popover from "@radix-ui/react-popover";
import { Checkbox, ListRow, SelectTrigger } from "@viritura/ui";
import { Check, Glasses } from "lucide-react";
import { createRhythmSourceOptionsSelector, type RhythmCopyOptions } from "../../score/rhythmLock";
import { useDocumentStore } from "../../store/DocumentContext";
import { noteInputActions, useNoteInputStore } from "../../store/noteInputStore";
import styles from "./RhythmSourceControl.module.css";

const COPY_OPTIONS = [
  { key: "articulations", label: "Articulations" },
  { key: "dynamics", label: "Written dynamics" },
  { key: "slurs", label: "Slurs" },
] as const satisfies readonly { key: keyof RhythmCopyOptions; label: string }[];

export function RhythmSourceControl() {
  const [open, setOpen] = useState(false);
  const titleId = useId();
  const selectOptions = useMemo(() => createRhythmSourceOptionsSelector(), []);
  const sources = useDocumentStore((store) => selectOptions(store.workingScore));
  const source = useNoteInputStore((state) => state.rhythmSource);
  const options = useNoteInputStore((state) => state.rhythmCopyOptions);
  const selected = sources.find(
    ({ source: candidate }) =>
      source?.partIndex === candidate.partIndex &&
      source.staffIndex === candidate.staffIndex &&
      source.voice === candidate.voice,
  );
  const enabled = COPY_OPTIONS.filter(({ key }) => options[key]).map(({ label }) => label.toLowerCase());
  const choose = (next: typeof source) => {
    noteInputActions.setRhythmSource(next);
    setOpen(false);
  };

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <SelectTrigger
          variant="icon-button"
          data-testid="toolbar-rhythm-source"
          data-active={source ? "true" : undefined}
          onKeyDown={(event) => {
            if (event.key === " " || event.key === "Enter") event.stopPropagation();
          }}
          aria-label={
            source
              ? `Follow source: ${selected?.label ?? "Source unavailable"}${enabled.length ? `; also copying ${enabled.join(", ")}` : ""}`
              : "Follow source: Manual entry"
          }
        >
          <Glasses size={16} aria-hidden="true" />
        </SelectTrigger>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          className={styles.popover}
          aria-labelledby={titleId}
          align="start"
          sideOffset={4}
          collisionPadding={8}
          onKeyDown={(event) => event.stopPropagation()}
        >
          <div className={styles.title} id={titleId}>
            Follow source
          </div>
          <div className={styles.sources} role="group" aria-label="Rhythm source">
            <ListRow
              density="compact"
              aria-pressed={!source}
              onClick={() => choose(null)}
              trailing={source ? undefined : <Check size={14} aria-hidden="true" />}
            >
              Manual entry
            </ListRow>
            {sources.map((option) => (
              <ListRow
                density="compact"
                key={option.value}
                aria-pressed={option === selected}
                onClick={() => choose(option.source)}
                trailing={option === selected ? <Check size={14} aria-hidden="true" /> : undefined}
              >
                {option.label}
              </ListRow>
            ))}
          </div>
          <details className={styles.options}>
            <summary>Copy options{enabled.length > 0 ? ` (${enabled.length})` : ""}</summary>
            <div className={styles.checkboxes}>
              <p>Rhythm is always followed when a source is selected.</p>
              {COPY_OPTIONS.map(({ key, label }) => (
                <Checkbox
                  key={key}
                  label={label}
                  checked={options[key]}
                  onChange={(event) => noteInputActions.setRhythmCopyOption(key, event.currentTarget.checked)}
                />
              ))}
            </div>
          </details>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
