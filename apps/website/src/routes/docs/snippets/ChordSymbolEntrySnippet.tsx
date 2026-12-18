import { useState } from "react";
import type { Score } from "@viritura/core";
import { parseMnx } from "@viritura/format";
import { ChordTrackScore, editChordTrackText } from "@viritura/notation-controls";
import { Button } from "@viritura/ui";
import { SCORE_ENGINE_ASSET_BASE_URL } from "../../../scoreEngineAssets";

function quarter(step: string, octave: number) {
  return { duration: { base: "quarter" }, notes: [{ pitch: { step, octave } }] };
}

/** Two bars of a lead-sheet melody; the chords are entered with the chord track's own edits. */
const MELODY = {
  mnx: { version: 1 },
  global: {
    measures: [{ barline: { type: "regular" }, time: { count: 4, unit: 4 } }, { barline: { type: "regular" } }],
  },
  parts: [
    {
      id: "lead",
      name: "Lead",
      measures: [
        {
          clefs: [{ clef: { sign: "G", staffPosition: -2 } }],
          sequences: [{ content: [quarter("E", 4), quarter("G", 4), quarter("C", 5), quarter("B", 4)] }],
        },
        {
          sequences: [
            {
              content: [
                { duration: { base: "half" }, notes: [{ pitch: { step: "A", octave: 4 } }] },
                quarter("F", 4),
                quarter("D", 4),
              ],
            },
          ],
        },
      ],
    },
  ],
};

const SAMPLE_CHORDS = [
  { measureIndex: 0, beat: 0, text: "Cmaj7" },
  { measureIndex: 0, beat: 2, text: "Am7" },
  { measureIndex: 1, beat: 0, text: "Dm7" },
  { measureIndex: 1, beat: 2, text: "G7b9" },
] as const;

function sampleScore(): Score {
  return SAMPLE_CHORDS.reduce(
    (score, { measureIndex, beat, text }) => editChordTrackText(score, { measureIndex, beat, x: 0 }, text),
    parseMnx(MELODY),
  );
}

const SAMPLE = sampleScore();

export default function ChordSymbolEntrySnippet() {
  const [score, setScore] = useState<Score>(SAMPLE);
  const [generation, setGeneration] = useState(0);
  return (
    <section className="docs-ui-example docs-ui-example--score" aria-label="Chord track example">
      <ChordTrackScore
        key={generation}
        score={score}
        onScoreChange={setScore}
        assetBaseUrl={SCORE_ENGINE_ASSET_BASE_URL}
        spatium={9}
        height={150}
      />
      <Button
        variant="ghost"
        size="sm"
        onClick={() => {
          setScore(SAMPLE);
          setGeneration((value) => value + 1);
        }}
      >
        Reset example
      </Button>
    </section>
  );
}
