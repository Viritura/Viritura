import { useId, useState, type MouseEventHandler, type ReactNode } from "react";
import { ChevronRight, Ellipsis, LocateFixed } from "lucide-react";
import type { InstrumentChangeStyle, Part, Score } from "@viritura/core";
import { Button, FormField, ListRow, Select } from "@viritura/ui";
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
import { performerChangeList, type PerformerChangeEntry, type PerformerRow } from "./performerRows";
import { transpositionSummary } from "./transpositionSummary";
import styles from "./Performers.module.css";

export interface PerformerDetailsProps {
  row: PerformerRow;
  score: Pick<Score, "parts" | "global">;
  houseStyle: InstrumentChangeStyle | undefined;
  instrumentName: (part: Part) => string;
  instruments?: readonly Part[];
  onRename?: (updates: { name?: string; shortName?: string }) => void;
  onSetChangeLabels?: (updates: Partial<PerformerChangeLabels>) => void;
  renderInstrumentDetails: (part: Part) => ReactNode;
  onOpenInstrumentMenu: (part: Part, index: number) => MouseEventHandler<HTMLButtonElement> | undefined;
  onAddInstrument?: () => void;
  /** Show a bar in the score beside the panel. */
  onGoToMeasure?: (measureIndex: number) => void;
  /** Player-level actions shown below the settings. */
  footer?: ReactNode;
}

export function PerformerDetails({
  row,
  score,
  houseStyle,
  instrumentName,
  instruments = row.parts,
  onRename,
  onSetChangeLabels,
  renderInstrumentDetails,
  onOpenInstrumentMenu,
  onAddInstrument,
  onGoToMeasure,
  footer,
}: PerformerDetailsProps) {
  const { performer } = row;
  const [expandedInstrument, setExpandedInstrument] = useState<string>();
  const hasMultipleInstruments = instruments.length > 1;
  const changes = performerChangeList(score, performer);
  return (
    <div className={styles.page}>
      {performer && hasMultipleInstruments && (
        <section className={styles.section}>
          <div className={styles.nameFields}>
            <BufferedTextField
              label="Performer name"
              value={performer.name ?? ""}
              placeholder={performerDisplayName({ ...performer, name: undefined }, score.parts)}
              disabled={!onRename}
              onCommit={(name) => onRename?.({ name })}
            />
            <BufferedTextField
              label="Performer short name"
              value={performer.shortName ?? ""}
              placeholder={performerShortDisplayName({ ...performer, shortName: undefined }, score.parts)}
              disabled={!onRename}
              onCommit={(shortName) => onRename?.({ shortName })}
            />
          </div>
        </section>
      )}
      <section className={styles.section} aria-label="Instruments">
        <h3 className={styles.sectionLabel}>Instruments</h3>
        <div className={styles.instrumentList}>
          {instruments.map((part, index) => {
            const key = part.id ?? part.name;
            const expanded = key === expandedInstrument;
            return (
              <InstrumentRow
                key={key}
                part={part}
                name={instrumentName(part)}
                showChangeLabel={row.switches}
                expanded={expanded}
                onToggle={() => setExpandedInstrument(expanded ? undefined : key)}
                onOpenMenu={onOpenInstrumentMenu(part, index)}
                details={expanded ? renderInstrumentDetails(part) : null}
              />
            );
          })}
        </div>
        {onAddInstrument && (
          <div>
            <Button size="sm" onClick={onAddInstrument}>
              Add instrument for this player
            </Button>
          </div>
        )}
        {performer && hasMultipleInstruments && !row.switches && (
          <p className={styles.helper}>Plays these instruments at the same time.</p>
        )}
      </section>
      {performer && row.switches && (
        <section className={styles.section} aria-label="Instrument changes">
          <h3 className={styles.sectionLabel}>Instrument changes</h3>
          <ChangeList changes={changes} instrumentName={instrumentName} onGoToMeasure={onGoToMeasure} />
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
          <p className={styles.helper}>Set the label text in the settings for each instrument.</p>
        </section>
      )}
      {footer}
    </div>
  );
}

function ChangeList({
  changes,
  instrumentName,
  onGoToMeasure,
}: {
  changes: readonly PerformerChangeEntry[];
  instrumentName: (part: Part) => string;
  onGoToMeasure?: (measureIndex: number) => void;
}) {
  if (changes.length === 0) {
    return (
      <p className={styles.helper}>
        No changes yet. In the score, right-click the bar where the player switches and choose Switch instrument.
      </p>
    );
  }
  return (
    <div className={styles.instrumentList} role="list" aria-label="Changes">
      {changes.map((change) => {
        const name = instrumentName(change.part);
        const bar = `Bar ${change.barNumber}${change.midBar ? " (mid-bar)" : ""}`;
        return (
          <div key={`${change.measureIndex}-${change.part.id ?? name}`} role="listitem" className={styles.row}>
            {onGoToMeasure ? (
              <ListRow
                className={styles.rowButton}
                onClick={() => onGoToMeasure(change.measureIndex)}
                aria-label={`${bar}: ${name}. Show in score`}
                trailing={<LocateFixed size={12} className={styles.chevron} aria-hidden="true" />}
              >
                <ChangeText bar={bar} name={name} />
              </ListRow>
            ) : (
              <ChangeText bar={bar} name={name} />
            )}
          </div>
        );
      })}
    </div>
  );
}

function ChangeText({ bar, name }: { bar: string; name: string }) {
  return (
    <span className={styles.rowText}>
      <span className={styles.rowName}>{name}</span>
      <span className={styles.rowDetail}>{bar}</span>
    </span>
  );
}

function InstrumentRow({
  part,
  name,
  showChangeLabel,
  expanded,
  onToggle,
  onOpenMenu,
  details,
}: {
  part: Part;
  name: string;
  showChangeLabel: boolean;
  expanded: boolean;
  onToggle: () => void;
  onOpenMenu: MouseEventHandler<HTMLButtonElement> | undefined;
  details: ReactNode;
}) {
  const detailsId = useId();
  const summary = transpositionSummary(part);
  const changeLabel = showChangeLabel ? `Change label: ${part.changeLabelText?.trim() || "Automatic"}` : undefined;
  return (
    <div data-expanded={expanded || undefined}>
      <div className={styles.row}>
        <ListRow
          className={styles.rowButton}
          onClick={onToggle}
          onContextMenu={onOpenMenu}
          aria-expanded={expanded}
          aria-controls={expanded ? detailsId : undefined}
          aria-label={[`${name}: ${summary}`, changeLabel].filter(Boolean).join(". ")}
          trailing={
            <ChevronRight
              size={12}
              className={expanded ? `${styles.chevron} ${styles.chevronOpen}` : styles.chevron}
              aria-hidden="true"
            />
          }
        >
          <span className={styles.rowText}>
            <span className={styles.rowName}>{name}</span>
            <span className={styles.rowDetail}>{summary}</span>
            {changeLabel && <span className={styles.changeLabel}>{changeLabel}</span>}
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
      {expanded && (
        <div id={detailsId} role="region" aria-label={`${name} settings`} className={styles.details}>
          {details}
        </div>
      )}
    </div>
  );
}
