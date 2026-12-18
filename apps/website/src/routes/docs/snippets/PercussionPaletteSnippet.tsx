import { useState } from "react";
import { DrumKitDialog, getPercussionPreset, presetToEdits, type DrumKitTarget } from "@viritura/percussion-workbench";
import { usePercussionAudition } from "@viritura/playback";
import { SCORE_ENGINE_ASSET_BASE_URL } from "../../../scoreEngineAssets";

const preset = getPercussionPreset("full-drum-kit");
if (!preset) throw new Error("Missing the Full Drum Kit preset for the percussion example");

const SAMPLE: DrumKitTarget = {
  partIndex: 0,
  partName: "Percussion",
  components: presetToEdits(preset),
};

function ignoreSampleChanges() {
  // The guide only edits a disposable kit; there is no document to save.
}

export default function PercussionPaletteSnippet() {
  const audition = usePercussionAudition();
  const [audioStatus, setAudioStatus] = useState<"idle" | "loading" | "ready" | "error">("idle");

  function preview(midiKey: number, program?: number) {
    setAudioStatus((status) => (status === "ready" ? status : "loading"));
    void audition(midiKey, program).then(
      () => setAudioStatus("ready"),
      (error: unknown) => {
        console.warn("Could not audition the percussion sound", error);
        setAudioStatus("error");
      },
    );
  }

  return (
    <section className="docs-percussion-example" aria-label="Percussion mapping example">
      <DrumKitDialog
        open
        embedded
        target={SAMPLE}
        onClose={ignoreSampleChanges}
        onApply={ignoreSampleChanges}
        onPreview={preview}
        assetBaseUrl={SCORE_ENGINE_ASSET_BASE_URL}
      />
      {audioStatus === "loading" && <p role="status">Loading percussion sounds…</p>}
      {audioStatus === "error" && <p role="status">Sound preview is unavailable. Try selecting a drum again.</p>}
    </section>
  );
}
