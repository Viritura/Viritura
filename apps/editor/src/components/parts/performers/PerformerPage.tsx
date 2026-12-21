import type { MouseEventHandler } from "react";
import { ChevronRight, Ellipsis } from "lucide-react";
import type { InstrumentChangeStyle, Part, Score } from "@viritura/core";
import { Button, FormField, ListRow, Select, SettingsRow } from "@viritura/ui";
import {
  performerDisplayName,
  performerShortDisplayName,
  type PerformerChangeLabels,
} from "../../../score/performerRoster";
import { BufferedTextField } from "./BufferedTextField";
import {
  changeLabelVisibilityOptions,
  changeLabelVisibilityValue,
  parseChangeLabelVisibility,
} from "./changeLabelVisibility";
import type { PerformerRow } from "./performerRows";
import { transpositionSummary } from "./transpositionSummary";
import styles from "./Performers.module.css";

export interface PerformerPageProps {
  row: PerformerRow;
  score: Pick<Score, "parts">;
  houseStyle: InstrumentChangeStyle | undefined;
  instrumentName: (part: Part) => string;
  onRename?: (updates: { name?: string; shortName?: string }) => void;
  onSetChangeLabels?: (updates: Partial<PerformerChangeLabels>) => void;
  onOpenInstrument: (partId: string) => void;
  onOpenInstrumentMenu: (part: Part) => MouseEventHandler<HTMLButtonElement> | undefined;
  onAddInstrument?: () => void;
}

/** A player's page: names, the instruments they hold and how their instrument changes are labelled. */
export function PerformerPage({
  row,
  score,
  houseStyle,
  instrumentName,
  onRename,
  onSetChangeLabels,
  onOpenInstrument,
  onOpenInstrumentMenu,
  onAddInstrument,
}: PerformerPageProps) {
  const { performer } = row;
  return (
    <div className={styles.page}>
      <section className={styles.section}>
        {performer ? (
          <div className={styles.nameFields}>
            <BufferedTextField
              label="Name"
              value={performer.name ?? ""}
              placeholder={performerDisplayName({ ...performer, name: undefined }, score.parts)}
              disabled={!onRename}
              onCommit={(name) => onRename?.({ name })}
            />
            <BufferedTextField
              label="Short name"
              value={performer.shortName ?? ""}
              placeholder={performerShortDisplayName({ ...performer, shortName: undefined }, score.parts)}
              disabled={!onRename}
              onCommit={(shortName) => onRename?.({ shortName })}
            />
          </div>
        ) : (
          <SettingsRow
            label="Name"
            description="Taken from the instrument. A player with more than one instrument can have its own name."
          >
            <span className={styles.value}>{row.name}</span>
          </SettingsRow>
        )}
      </section>
      <section className={styles.section} aria-label="Instruments">
        <h3 className={styles.sectionLabel}>Instruments</h3>
        <div className={styles.instrumentList}>
          {row.parts.map((part) => (
            <InstrumentRow
              key={part.id ?? part.name}
              part={part}
              name={instrumentName(part)}
              onOpen={onOpenInstrument}
              onOpenMenu={onOpenInstrumentMenu(part)}
            />
          ))}
        </div>
        {onAddInstrument && (
          <div>
            <Button size="sm" onClick={onAddInstrument}>
              Add instrument
            </Button>
          </div>
        )}
        {performer && !row.switches && <p className={styles.helper}>Plays these instruments at the same time.</p>}
      </section>
      {performer && row.switches && (
        <section className={styles.section} aria-label="Instrument changes">
          <h3 className={styles.sectionLabel}>Instrument changes</h3>
          <FormField label="Label at each change">
            <Select
              value={changeLabelVisibilityValue(performer.showChangeLabel)}
              options={changeLabelVisibilityOptions(houseStyle?.showChangeLabel ?? true)}
              disabled={!onSetChangeLabels}
              onValueChange={(value) => onSetChangeLabels?.({ showChangeLabel: parseChangeLabelVisibility(value) })}
            />
          </FormField>
          <FormField label="Advance reminder" message="Appears after the last note before each change.">
            <Select
              value={changeLabelVisibilityValue(performer.showAdvanceReminder)}
              options={changeLabelVisibilityOptions(houseStyle?.showAdvanceReminder ?? true)}
              disabled={!onSetChangeLabels}
              onValueChange={(value) => onSetChangeLabels?.({ showAdvanceReminder: parseChangeLabelVisibility(value) })}
            />
          </FormField>
          <p className={styles.helper}>Set the label text for each instrument on its page.</p>
        </section>
      )}
    </div>
  );
}

function InstrumentRow({
  part,
  name,
  onOpen,
  onOpenMenu,
}: {
  part: Part;
  name: string;
  onOpen: (partId: string) => void;
  onOpenMenu: MouseEventHandler<HTMLButtonElement> | undefined;
}) {
  const summary = transpositionSummary(part);
  return (
    <div className={styles.row}>
      <ListRow
        className={styles.rowButton}
        onClick={() => part.id && onOpen(part.id)}
        onContextMenu={onOpenMenu}
        aria-label={`${name}: ${summary}`}
        trailing={<ChevronRight size={12} className={styles.chevron} aria-hidden="true" />}
      >
        <span className={styles.rowText}>
          <span className={styles.rowName}>{name}</span>
          <span className={styles.rowDetail}>{summary}</span>
        </span>
      </ListRow>
      {onOpenMenu && (
        <Button
          size="sm"
          shape="icon"
          variant="ghost"
          className={styles.rowMenu}
          onClick={onOpenMenu}
          ariaLabel={`Actions for ${name}`}
        >
          <Ellipsis size={14} aria-hidden="true" />
        </Button>
      )}
    </div>
  );
}
