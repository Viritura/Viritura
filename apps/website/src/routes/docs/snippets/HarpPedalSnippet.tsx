import { useState } from "react";
import type { HarpPedalTuning } from "@viritura/core";
import { HarpPedalEntryPopover, formatHarpPedalText, parseHarpPedalText } from "@viritura/notation-controls";
import { Button } from "@viritura/ui";

function sampleTuning(): HarpPedalTuning {
  const tuning = parseHarpPedalText("--^|^---");
  if (!tuning) throw new Error("Invalid harp pedal sample");
  return tuning;
}

const SAMPLE = sampleTuning();

const LETTERS = ["D", "C", "B", "E", "F", "G", "A"] as const;
const ACCIDENTALS = { "-1": "♭", "0": "♮", "1": "♯" } as const;

function describe(tuning: HarpPedalTuning): string {
  return LETTERS.map((letter) => `${letter}${ACCIDENTALS[tuning[letter]]}`).join(" ");
}

export default function HarpPedalSnippet() {
  const [tuning, setTuning] = useState<HarpPedalTuning>(SAMPLE);
  const [position, setPosition] = useState<{ x: number; y: number } | null>(null);

  return (
    <section className="docs-ui-example" aria-label="Harp pedal entry example">
      <div className="docs-harp-setting">
        <Button
          onClick={(event) => {
            const rect = event.currentTarget.getBoundingClientRect();
            setPosition({ x: rect.left + rect.width / 2, y: rect.bottom + 8 });
          }}
        >
          Edit harp pedals
        </Button>
        <code aria-label="Pedal diagram">{formatHarpPedalText(tuning)}</code>
        <span>{describe(tuning)}</span>
      </div>
      <Button variant="ghost" size="sm" onClick={() => setTuning(SAMPLE)}>
        Reset example
      </Button>
      {position && (
        <HarpPedalEntryPopover
          open
          onClose={() => setPosition(null)}
          position={position}
          initialTuning={tuning}
          onSubmit={(next) => {
            setTuning(next);
            return true;
          }}
        />
      )}
    </section>
  );
}
