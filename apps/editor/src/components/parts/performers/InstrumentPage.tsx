import type { Part } from "@viritura/core";
import { Button, Collapsible, FormField, Select, SettingsRow } from "@viritura/ui";
import type { KitComponentEdit } from "../../DrumKitDialog";
import { getCatalogInstrument } from "../../../score/InstrumentCatalog";
import { isPercussionPart } from "../../../score/kitInput";
import { CHORD_SYMBOL_VISIBILITY_OPTIONS } from "../chordSymbolVisibility";
import { TRANSPOSITION_IN_NAME_OPTIONS } from "../transpositionInName";
import type { PartUpdate } from "../roster/transposition";
import { BufferedTextField } from "./BufferedTextField";
import { TranspositionAndTuning } from "./TranspositionAndTuning";
import styles from "./Performers.module.css";

export interface InstrumentPageProps {
  part: Part;
  /** The player switches to and from this instrument, so its change labels apply. */
  switches: boolean;
  kitRows: readonly KitComponentEdit[] | null;
  onUpdate?: (partId: string, updates: PartUpdate) => void;
  onChangeInstrument: (partId: string) => void;
  onEditDrumKit?: (partId: string) => void;
  onEditStringTuning?: (partId: string) => void;
  onRemoveStringTuning?: (partId: string) => void;
}

function isPolicy(value: string): value is "auto" | "show" | "hide" {
  return value === "auto" || value === "show" || value === "hide";
}

/** One instrument a performer holds: its type, names, transposition and less common options. */
export function InstrumentPage({
  part,
  switches,
  kitRows,
  onUpdate,
  onChangeInstrument,
  onEditDrumKit,
  onEditStringTuning,
  onRemoveStringTuning,
}: InstrumentPageProps) {
  const partId = part.id;
  const update = (updates: PartUpdate) => partId && onUpdate?.(partId, updates);
  const editable = !!partId && !!onUpdate;
  const instrumentId = part._x?.viritura?.instrumentId;
  const catalogName = (instrumentId && getCatalogInstrument(instrumentId)?.name) || part.name;

  return (
    <div className={styles.page}>
      <section className={styles.section}>
        <SettingsRow label="Instrument" description={catalogName}>
          {partId && (
            <Button size="sm" onClick={() => onChangeInstrument(partId)}>
              Replace
            </Button>
          )}
        </SettingsRow>
        <div className={styles.nameFields}>
          <BufferedTextField
            label="Instrument name"
            value={part.name}
            disabled={!editable}
            onCommit={(name) => name.trim() && update({ name })}
          />
          <BufferedTextField
            label="Instrument short name"
            value={part.shortName ?? ""}
            placeholder="e.g. Fl."
            disabled={!editable}
            onCommit={(shortName) => update({ shortName: shortName.trim() || undefined })}
          />
        </div>
        <TranspositionAndTuning
          part={part}
          kitRows={kitRows}
          onUpdate={onUpdate}
          onEditDrumKit={onEditDrumKit}
          onEditStringTuning={onEditStringTuning}
          onRemoveStringTuning={onRemoveStringTuning}
        />
      </section>
      {switches && (
        <section className={styles.section} aria-label="Changes to this instrument">
          <h3 className={styles.sectionLabel}>Changes to this instrument</h3>
          <div className={styles.nameFields}>
            <BufferedTextField
              label="Change label text"
              value={part.changeLabelText ?? ""}
              placeholder="Automatic"
              disabled={!editable}
              onCommit={(text) => update({ changeLabelText: text.trim() || undefined })}
            />
            <BufferedTextField
              label="Reminder text"
              value={part.changeReminderText ?? ""}
              placeholder="Automatic"
              disabled={!editable}
              onCommit={(text) => update({ changeReminderText: text.trim() || undefined })}
            />
          </div>
          <p className={styles.helper}>Used at every change to this instrument.</p>
        </section>
      )}
      <Collapsible title="More">
        <div className={styles.section}>
          <FormField
            label="Chord symbols"
            message="Automatic shows chords for recognized piano, guitar, bass guitar and double bass."
          >
            <Select
              value={part.chordSymbolVisibility ?? "auto"}
              options={CHORD_SYMBOL_VISIBILITY_OPTIONS}
              disabled={!editable}
              onValueChange={(value) => isPolicy(value) && update({ chordSymbolVisibility: value })}
            />
          </FormField>
          {!isPercussionPart(part) && (
            <FormField
              label="Key in name"
              message="Automatic names the key for clarinets, trumpets, horns and other instruments made in several keys."
            >
              <Select
                value={part.transpositionInName ?? "auto"}
                options={TRANSPOSITION_IN_NAME_OPTIONS}
                disabled={!editable}
                onValueChange={(value) => isPolicy(value) && update({ transpositionInName: value })}
              />
            </FormField>
          )}
        </div>
      </Collapsible>
    </div>
  );
}
