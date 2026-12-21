import { useState } from "react";
import type { Transposition } from "@viritura/core";
import { Button, Checkbox, Collapsible, FormField, FormInput } from "@viritura/ui";
import {
  TranspositionPitchFields,
  TranspositionPreview,
  soundingPitchLabel,
} from "../components/parts/transpositionPitch";
import { buildTransposition } from "../components/parts/roster/transposition";
import styles from "./BarInstrumentChangeDialog.module.css";

interface Props {
  instrumentId: string;
  instrumentName: string;
  transposition: Transposition | undefined;
  onSwitch: (transposition: Transposition | undefined) => void;
}

function numberFieldValue(value: string): number | "" {
  return value === "" ? "" : Number(value);
}

/** Another tuning of the instrument played at the bar, such as a horn crook. */
export function TuningChangeFields({ instrumentId, instrumentName, transposition, onSwitch }: Props) {
  const [halfSteps, setHalfSteps] = useState(transposition?.interval.halfSteps ?? 0);
  const [staffDistance, setStaffDistance] = useState(transposition?.interval.staffDistance ?? 0);
  const [flipAt, setFlipAt] = useState<number | "">(transposition?.keyFifthsFlipAt ?? "");
  const [prefersWritten, setPrefersWritten] = useState(transposition?.prefersWrittenPitches ?? false);
  const validNumbers = [halfSteps, staffDistance, flipAt === "" ? 0 : flipAt].every(Number.isSafeInteger);
  return (
    <div className={styles.fields}>
      <p>
        {instrumentName}: written C4 sounds as {soundingPitchLabel(halfSteps, staffDistance)}. Switching tuning uses the
        player&apos;s part in that tuning, or adds one.
      </p>
      <TranspositionPitchFields
        instrumentId={instrumentId}
        halfSteps={halfSteps}
        staffDistance={staffDistance}
        onChange={(chromatic, diatonic) => {
          setHalfSteps(chromatic);
          setStaffDistance(diatonic);
        }}
      />
      <Collapsible title="Notation options">
        <FormField label="Key signature flip threshold">
          <FormInput
            type="number"
            value={flipAt}
            placeholder="No enharmonic flip"
            onChange={(event) => setFlipAt(numberFieldValue(event.target.value))}
          />
        </FormField>
        <Checkbox
          label="Display written pitches even in concert-pitch scores"
          checked={prefersWritten}
          onChange={(event) => setPrefersWritten(event.target.checked)}
        />
      </Collapsible>
      {validNumbers && (
        <TranspositionPreview
          instrumentId={instrumentId}
          halfSteps={halfSteps}
          staffDistance={staffDistance}
          keyFifthsFlipAt={flipAt === "" ? undefined : flipAt}
        />
      )}
      <Button
        disabled={!validNumbers}
        onClick={() => onSwitch(buildTransposition(halfSteps, staffDistance, flipAt, prefersWritten))}
      >
        Switch to this tuning
      </Button>
    </div>
  );
}
