import { useState } from "react";
import type { Score, SystemText } from "@viritura/core";
import { parseMnx } from "@viritura/format";
import { SystemInstructionFields, resolveInstructionSwing } from "@viritura/notation-controls";
import { Button } from "@viritura/ui";

const TIME = { count: 4, unit: 4 } as const;

/** One empty 4/4 bar, so the shared resolver can report the effective rhythm. */
const SCORE: Score = parseMnx({
  mnx: { version: 1 },
  global: { measures: [{ barline: { type: "regular" }, time: TIME }] },
  parts: [{ id: "piano", measures: [{ sequences: [{ content: [{ duration: { base: "whole" }, rest: {} }] }] }] }],
});

const SAMPLE: SystemText = {
  id: "sample-tempo",
  text: [{ text: "Medium swing" }],
  position: { fraction: [0, 1] },
  placement: "above",
  tempo: { bpm: 132, value: { base: "quarter" }, swing: { mode: "swing", subdivision: "eighth", ratio: [2, 1] } },
};

export default function TempoInspectorSnippet() {
  const [instruction, setInstruction] = useState(SAMPLE);
  const [generation, setGeneration] = useState(0);
  return (
    <section className="docs-ui-example docs-ui-example--panel" aria-label="Tempo properties example">
      <fieldset>
        <SystemInstructionFields
          key={generation}
          instruction={instruction}
          effectiveSwing={resolveInstructionSwing(SCORE, 0, instruction)}
          timeSignature={TIME}
          onChange={setInstruction}
        />
      </fieldset>
      <Button
        variant="ghost"
        size="sm"
        onClick={() => {
          setInstruction(SAMPLE);
          setGeneration((value) => value + 1);
        }}
      >
        Reset example
      </Button>
    </section>
  );
}
