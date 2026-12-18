import { useMemo, useState } from "react";
import {
  PickerEmpty,
  PickerGroup,
  PickerOption,
  PickerPopover,
  PickerSection,
  SelectTrigger,
  Switch,
} from "@viritura/ui";
import { Glasses } from "lucide-react";
import { createRhythmSourceOptionsSelector, type RhythmCopyOptions } from "../../score/rhythmLock";
import { useDocumentStore } from "../../store/DocumentContext";
import { noteInputActions, useNoteInputStore } from "../../store/noteInputStore";

const COPY_OPTIONS = [
  { key: "articulations", label: "Articulations" },
  { key: "dynamics", label: "Written dynamics" },
  { key: "slurs", label: "Slurs" },
] as const satisfies readonly { key: keyof RhythmCopyOptions; label: string }[];

// Rhythm is what following means, so its switch stays on and locked.
const keepRhythm = () => {};

export function RhythmSourceControl() {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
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
    <PickerPopover
      open={open}
      onOpenChange={setOpenState}
      title="Follow source"
      listLabel="Rhythm source"
      search={{ value: query, onValueChange: setQuery, placeholder: "Search instruments…", itemCount: sources.length }}
      trigger={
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
      }
      footer={
        <PickerSection label="Copy from source">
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
        </PickerSection>
      }
    >
      {!query.trim() && (
        <PickerGroup>
          <PickerOption selected={!source} onSelect={() => choose(null)}>
            Manual entry
          </PickerOption>
        </PickerGroup>
      )}
      {filtered.length > 0 && (
        <PickerGroup label="Instruments">
          {filtered.map((option) => (
            <PickerOption key={option.value} selected={option === selected} onSelect={() => choose(option.source)}>
              {option.label}
            </PickerOption>
          ))}
        </PickerGroup>
      )}
      {filtered.length === 0 && <PickerEmpty>No matching instruments.</PickerEmpty>}
    </PickerPopover>
  );
}
