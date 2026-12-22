import type { Part } from "@viritura/core";
import { Button, FormField, Select, SettingsRow } from "@viritura/ui";
import type { KitComponentEdit } from "../../DrumKitDialog";
import { getCatalogInstrument } from "../../../score/InstrumentCatalog";
import { isPercussionPart } from "../../../score/kitInput";
import { CHORD_SYMBOL_VISIBILITY_OPTIONS } from "../chordSymbolVisibility";
import { TRANSPOSITION_IN_NAME_OPTIONS } from "../transpositionInName";
import type { PartUpdate } from "../roster/transposition";
import { BufferedTextField } from "./BufferedTextField";
import { TranspositionAndTuning } from "./TranspositionAndTuning";
import styles from "./Performers.module.css";

export interface InstrumentDetailsProps {
  part: Part;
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

export function InstrumentDetails({
  part,
  kitRows,
  onUpdate,
  onChangeInstrument,
  onEditDrumKit,
  onEditStringTuning,
  onRemoveStringTuning,
}: InstrumentDetailsProps) {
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
    </div>
  );
}
