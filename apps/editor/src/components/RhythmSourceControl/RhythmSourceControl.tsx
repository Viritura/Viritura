import { useId, useMemo, useState } from "react";
import * as Popover from "@radix-ui/react-popover";
import { ListRow, SearchInput, SectionLabel, SelectTrigger, Switch, Text } from "@viritura/ui";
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

// Rhythm is what following means, so its switch stays on and locked.
const keepRhythm = () => {};

// Match the score switcher: short source lists are scanned faster than searched.
const SEARCH_THRESHOLD = 8;

export function RhythmSourceControl() {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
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
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? sources.filter((option) => option.label.toLowerCase().includes(q)) : sources;
  }, [sources, query]);
  const enabled = COPY_OPTIONS.filter(({ key }) => options[key]).map(({ label }) => label.toLowerCase());
  const setOpenState = (next: boolean) => {
    setOpen(next);
    if (!next) setQuery("");
  };
  const choose = (next: typeof source) => {
    noteInputActions.setRhythmSource(next);
    setOpenState(false);
  };

  return (
    <Popover.Root open={open} onOpenChange={setOpenState}>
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
          sideOffset={6}
          collisionPadding={12}
          onKeyDown={(event) => event.stopPropagation()}
        >
          <Text variant="control" as="h2" id={titleId} className={`${styles.band} ${styles.title}`}>
            Follow source
          </Text>
          {sources.length > SEARCH_THRESHOLD && (
            <div className={`${styles.band} ${styles.searchWrap}`}>
              <SearchInput
                value={query}
                onValueChange={setQuery}
                placeholder="Search instruments…"
                size="sm"
                autoFocus
                onKeyDown={(event) => {
                  const first = filtered[0];
                  if (event.key === "Enter" && query.trim() && first) choose(first.source);
                }}
              />
            </div>
          )}
          <div className={styles.list} role="group" aria-label="Rhythm source">
            {!query.trim() && (
              <ListRow
                density="compact"
                selected={!source}
                onClick={() => choose(null)}
                trailing={source ? undefined : <Check size={13} className={styles.check} aria-hidden="true" />}
              >
                Manual entry
              </ListRow>
            )}
            {filtered.length > 0 && <SectionLabel label="Instruments" className={styles.groupLabel} />}
            {filtered.map((option) => (
              <ListRow
                density="compact"
                key={option.value}
                selected={option === selected}
                onClick={() => choose(option.source)}
                trailing={
                  option === selected ? <Check size={13} className={styles.check} aria-hidden="true" /> : undefined
                }
              >
                <span className={styles.rowName}>{option.label}</span>
              </ListRow>
            ))}
            {filtered.length === 0 && (
              <Text variant="small" tone="muted" as="p" className={styles.empty}>
                No matching instruments.
              </Text>
            )}
          </div>
          <section className={`${styles.band} ${styles.copy}`} aria-labelledby={`${titleId}-copy`}>
            <SectionLabel label={<span id={`${titleId}-copy`}>Copy from source</span>} className={styles.groupLabel} />
            <div className={styles.switches}>
              <Switch size="sm" label="Rhythm" checked disabled onCheckedChange={keepRhythm} />
              {COPY_OPTIONS.map(({ key, label }) => (
                <Switch
                  key={key}
                  size="sm"
                  label={label}
                  checked={options[key]}
                  onCheckedChange={(checked) => noteInputActions.setRhythmCopyOption(key, checked)}
                />
              ))}
            </div>
          </section>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
