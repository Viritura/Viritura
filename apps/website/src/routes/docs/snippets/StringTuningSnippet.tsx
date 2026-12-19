import { useState } from "react";
import { StringTuningDialog, getStringTuningPreset, type StringTuningTarget } from "@viritura/notation-controls";
import { useInstrumentAudition } from "@viritura/playback";
import { Button } from "@viritura/ui";

/** General MIDI Acoustic Guitar (steel), zero-based. */
const STEEL_GUITAR_PROGRAM = 25;

const standard = getStringTuningPreset("guitar-standard");
if (!standard) throw new Error("Missing the standard guitar tuning for the string tuning example");

const SAMPLE: StringTuningTarget = { partName: "Guitar", instrumentId: "pluck.guitar", strings: standard.strings };

function ignoreSampleChanges() {
  // The guide only edits a disposable tuning; there is no document to save.
}

export default function StringTuningSnippet() {
  const audition = useInstrumentAudition(STEEL_GUITAR_PROGRAM);
  const [generation, setGeneration] = useState(0);
  const [audioError, setAudioError] = useState(false);

  function preview(midi: number) {
    void audition(midi).then(
      () => setAudioError(false),
      (error: unknown) => {
        console.warn("Could not audition the string", error);
        setAudioError(true);
      },
    );
  }

  return (
    <section className="docs-ui-example" aria-label="String tuning example">
      <StringTuningDialog
        key={generation}
        open
        embedded
        target={SAMPLE}
        onClose={ignoreSampleChanges}
        onApply={ignoreSampleChanges}
        onPreview={preview}
      />
      <Button variant="ghost" size="sm" onClick={() => setGeneration((value) => value + 1)}>
        Reset example
      </Button>
      {audioError && <p role="status">Sound preview is unavailable. Try selecting a string again.</p>}
    </section>
  );
}
