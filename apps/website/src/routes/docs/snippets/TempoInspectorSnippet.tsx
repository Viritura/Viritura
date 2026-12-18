import { useState } from "react";
import { withTempoSwing, withTempoText, type Tempo } from "@viritura/core";
import { TempoSection } from "@viritura/notation-controls";
import { Button } from "@viritura/ui";

const SAMPLE: Tempo = {
  bpm: 132,
  value: { base: "quarter" },
  text: [{ text: "Medium swing" }],
  swing: { mode: "swing", subdivision: "eighth", ratio: [2, 1] },
};

function TempoInspectorSample({ onReset }: { onReset: () => void }) {
  const [tempo, setTempo] = useState<Tempo | null>(SAMPLE);
  if (!tempo)
    return (
      <Button variant="ghost" size="sm" onClick={onReset}>
        Restore the tempo marking
      </Button>
    );
  return (
    <>
      <TempoSection
        tempo={tempo}
        effectiveSwing={
          tempo.swing
            ? { swing: tempo.swing, source: { measureIndex: 0, tempoIndex: 0 } }
            : { swing: { mode: "straight" } }
        }
        onSwingChange={(swing) => setTempo(withTempoSwing(tempo, swing))}
        onClickSubdivisionChange={(clickSubdivision) =>
          setTempo({ ...tempo, clickSubdivision, clickGrouping: undefined })
        }
        onClickGroupingChange={(settings) => setTempo({ ...tempo, ...settings })}
        onBpmChange={(bpm) => {
          if (tempo.bpm !== undefined) setTempo({ ...tempo, bpm });
        }}
        onValueBaseChange={(base) => {
          if (tempo.value) setTempo({ ...tempo, value: { ...tempo.value, base } });
        }}
        onDotsChange={(dots) => {
          if (tempo.value) setTempo({ ...tempo, value: { ...tempo.value, dots } });
        }}
        onTextChange={(text) => setTempo(withTempoText(tempo, text))}
        onShowTextChange={(showText) => setTempo({ ...tempo, showText })}
        onShowMetronomeChange={(showMetronomeMark) => setTempo({ ...tempo, showMetronomeMark })}
      />
      <Button variant="ghost" size="sm" onClick={onReset}>
        Reset example
      </Button>
    </>
  );
}

export default function TempoInspectorSnippet() {
  const [generation, setGeneration] = useState(0);
  return (
    <section className="docs-ui-example docs-ui-example--panel" aria-label="Tempo properties example">
      <TempoInspectorSample key={generation} onReset={() => setGeneration((value) => value + 1)} />
    </section>
  );
}
