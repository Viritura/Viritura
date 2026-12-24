import { useId, useState, type MouseEventHandler, type ReactNode } from "react";
import { ChevronRight } from "lucide-react";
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
import type { PerformerRow } from "./performerRows";
import styles from "./Performers.module.css";

const ENTRY_LABEL_NAME_OPTIONS = [
  { value: "long", label: "Long name" },
  { value: "short", label: "Short name" },
];

export interface PerformerDetailsProps {
  row: PerformerRow;
  score: Pick<Score, "parts">;
  houseStyle: InstrumentChangeStyle | undefined;
  instrumentName: (part: Part) => string;
  instruments?: readonly Part[];
  onRename?: (updates: { name?: string; shortName?: string }) => void;
  onSetChangeLabels?: (updates: Partial<PerformerChangeLabels>) => void;
  renderInstrumentDetails: (part: Part) => ReactNode;
  onOpenInstrumentMenu: (part: Part, index: number) => MouseEventHandler<HTMLButtonElement> | undefined;
  onAddInstrument?: () => void;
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
  footer,
}: PerformerDetailsProps) {
  const { performer } = row;
  const [expandedInstrument, setExpandedInstrument] = useState<string>();
  const hasMultipleInstruments = instruments.length > 1;
  const hasSavedEntryText =
    performer?.changeLabelTemplate?.trim() || instruments.some((part) => part.changeLabelText?.trim());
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
          {row.switches && (
            <section className={styles.section} aria-label="Instrument changes">
              <h3 className={styles.sectionLabel}>Instrument changes</h3>
              <div className={styles.nameFields}>
                <div className={styles.section}>
                  <FormField label="Change warning">
                    <Select
                      value={changeLabelVisibilityValue(performer.showAdvanceReminder)}
                      options={changeLabelVisibilityOptions(houseStyle?.showAdvanceReminder ?? true)}
                      disabled={!onSetChangeLabels}
                      onValueChange={(value) =>
                        onSetChangeLabels?.({ showAdvanceReminder: parseChangeLabelVisibility(value) })
                      }
                    />
                  </FormField>
                  <BufferedTextField
                    label="Warning text"
                    value={performer.changeReminderTemplate ?? ""}
                    fallbackValue="To {instrument}"
                    disabled={!onSetChangeLabels}
                    onCommit={(changeReminderTemplate) => onSetChangeLabels?.({ changeReminderTemplate })}
                  />
                </div>
                <div className={styles.section}>
                  <FormField label="Entry label">
                    <Select
                      value={changeLabelVisibilityValue(performer.showChangeLabel)}
                      options={changeLabelVisibilityOptions(houseStyle?.showChangeLabel ?? true)}
                      disabled={!onSetChangeLabels}
                      onValueChange={(value) =>
                        onSetChangeLabels?.({ showChangeLabel: parseChangeLabelVisibility(value) })
                      }
                    />
                  </FormField>
                  <FormField label="Entry label name">
                    <Select
                      value={performer.changeLabelName ?? (hasSavedEntryText ? "" : "long")}
                      placeholder="Saved text"
                      options={ENTRY_LABEL_NAME_OPTIONS}
                      disabled={!onSetChangeLabels}
                      onValueChange={(value) => {
                        if (value === "long" || value === "short") onSetChangeLabels?.({ changeLabelName: value });
                      }}
                    />
                  </FormField>
                </div>
              </div>
              <p className={styles.helper}>
                The warning appears before the switch; the entry label marks where the new instrument takes over. Use{" "}
                <code>{"{instrument}"}</code> in the warning text to insert its name.
              </p>
            </section>
          )}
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
                name={instrumentName(part)}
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
      {footer}
    </div>
  );
}

function InstrumentRow({
  name,
  expanded,
  onToggle,
  onOpenMenu,
  details,
}: {
  name: string;
  expanded: boolean;
  onToggle: () => void;
  onOpenMenu: MouseEventHandler<HTMLButtonElement> | undefined;
  details: ReactNode;
}) {
  const detailsId = useId();
  return (
    <div data-expanded={expanded || undefined}>
      <div className={styles.row}>
        <ListRow
          className={styles.rowButton}
          onClick={onToggle}
          onContextMenu={onOpenMenu}
          aria-expanded={expanded}
          aria-controls={expanded ? detailsId : undefined}
          trailing={
            <ChevronRight
              size={12}
              className={expanded ? `${styles.chevron} ${styles.chevronOpen}` : styles.chevron}
              aria-hidden="true"
            />
          }
        >
          <span className={styles.rowName}>{name}</span>
        </ListRow>
      </div>
      {expanded && (
        <div id={detailsId} role="region" aria-label={`${name} settings`} className={styles.details}>
          {details}
        </div>
      )}
    </div>
  );
}
