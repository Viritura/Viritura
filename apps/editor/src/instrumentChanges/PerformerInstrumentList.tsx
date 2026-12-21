import { Button } from "@viritura/ui";
import type { PerformerChoice } from "./barChanges";
import styles from "./BarInstrumentChangeDialog.module.css";

interface Props {
  choices: readonly PerformerChoice[];
  onPick: (partIndex: number) => void;
  onAddInstrument: () => void;
}

/** The instruments a player already plays, ending with a way to add another. */
export function PerformerInstrumentList({ choices, onPick, onAddInstrument }: Props) {
  return (
    <div className={styles.fields}>
      <ul className={styles.choices} aria-label="Instruments this player plays">
        {choices.map((choice) => (
          <li key={choice.partIndex}>
            <Button disabled={choice.active || !!choice.blocked} onClick={() => onPick(choice.partIndex)}>
              {choice.displayName}
            </Button>
            {choice.active && <span className={styles.status}>Playing here</span>}
            {choice.blocked && <span className={styles.status}>{choice.blocked}</span>}
          </li>
        ))}
      </ul>
      <Button onClick={onAddInstrument}>Add another instrument</Button>
    </div>
  );
}
