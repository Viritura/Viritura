import { useState } from "react";
import { parseChordSymbolText, type ChordSymbol, type Part } from "@viritura/core";
import { ChordSymbolSection, chordSymbolEdits } from "@viritura/notation-controls";
import { Button } from "@viritura/ui";

const GUITAR_ID = "guitar";

const GUITAR: Part = {
  id: GUITAR_ID,
  name: "Guitar",
  _x: { viritura: { instrumentId: "pluck.guitar" } },
  measures: [],
};

const SAMPLE: ChordSymbol = {
  ...parseChordSymbolText("Am7", { fraction: [0, 1] }),
  fretboards: [
    {
      partId: GUITAR_ID,
      frameStrings: 6,
      frameFrets: 4,
      frameNotes: [
        { string: 5, fret: 0 },
        { string: 4, fret: 2 },
        { string: 3, fret: 0 },
        { string: 2, fret: 1 },
        { string: 1, fret: 0 },
      ],
    },
  ],
};

function ChordDiagramSample({ onReset }: { onReset: () => void }) {
  const [chord, setChord] = useState(SAMPLE);
  const edits = chordSymbolEdits(chord, GUITAR_ID, setChord);
  return (
    <>
      <ChordSymbolSection
        chord={chord}
        sourcePart={GUITAR}
        onTextChange={edits.setText}
        onRootStepChange={edits.setRootStep}
        onRootAlterChange={edits.setRootAlter}
        onQualityChange={edits.setQuality}
        onKindTextChange={edits.setKindText}
        onExtensionChange={edits.setExtension}
        onBassStepChange={edits.setBassStep}
        onBassAlterChange={edits.setBassAlter}
        onHiddenChange={edits.setHidden}
        onTextOverrideChange={edits.setTextOverride}
        onFretboardChange={edits.setFretboard}
      />
      <Button variant="ghost" size="sm" onClick={onReset}>
        Reset example
      </Button>
    </>
  );
}

export default function ChordDiagramSnippet() {
  const [generation, setGeneration] = useState(0);
  return (
    <section className="docs-ui-example docs-ui-example--panel" aria-label="Chord symbol and diagram example">
      <ChordDiagramSample key={generation} onReset={() => setGeneration((value) => value + 1)} />
    </section>
  );
}
