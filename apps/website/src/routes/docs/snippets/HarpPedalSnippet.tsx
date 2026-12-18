import { useState } from "react";
import type { Score } from "@viritura/core";
import { parseMnx } from "@viritura/format";
import { HarpPedalScore, parseHarpPedalText, type HarpPedalTarget } from "@viritura/notation-controls";
import { Button } from "@viritura/ui";
import { SCORE_ENGINE_ASSET_BASE_URL } from "../../../scoreEngineAssets";

function quarter(step: string, octave: number, alter?: number) {
  return { duration: { base: "quarter" }, notes: [{ pitch: { step, octave, ...(alter ? { alter } : {}) } }] };
}

/** One bar of harp in B-flat major, with its pedal setting at the downbeat. */
const HARP = {
  mnx: { version: 1 },
  global: { measures: [{ barline: { type: "regular" }, time: { count: 4, unit: 4 } }] },
  parts: [
    {
      id: "harp",
      name: "Harp",
      staves: 2,
      _x: { viritura: { instrumentId: "pluck.harp" } },
      measures: [
        {
          clefs: [
            { clef: { sign: "G", staffPosition: -2 }, staff: 1 },
            { clef: { sign: "F", staffPosition: 2 }, staff: 2 },
          ],
          _x: {
            viritura: {
              harpPedals: [
                {
                  id: "pedals",
                  position: { fraction: [0, 1] },
                  tuning: parseHarpPedalText("--^|^---"),
                  source: "manual",
                },
              ],
            },
          },
          sequences: [
            {
              staff: 1,
              content: [quarter("B", 4, -1), quarter("D", 5), quarter("F", 5), quarter("E", 5, -1)],
            },
            {
              staff: 2,
              content: [{ duration: { base: "whole" }, notes: [{ pitch: { step: "B", octave: 2, alter: -1 } }] }],
            },
          ],
        },
      ],
    },
  ],
};

const SAMPLE: Score = parseMnx(HARP);
const TARGET: HarpPedalTarget = { partIndex: 0, measureIndex: 0, position: { fraction: [0, 1] } };

export default function HarpPedalSnippet() {
  const [score, setScore] = useState(SAMPLE);
  const [editorPosition, setEditorPosition] = useState<{ x: number; y: number } | null>(null);
  return (
    <section className="docs-ui-example docs-ui-example--score" aria-label="Harp pedal example">
      <HarpPedalScore
        score={score}
        onScoreChange={setScore}
        target={TARGET}
        editorPosition={editorPosition}
        onEditorClose={() => setEditorPosition(null)}
        assetBaseUrl={SCORE_ENGINE_ASSET_BASE_URL}
        spatium={8}
        height={330}
      />
      <div className="docs-ui-example-actions">
        <Button
          onClick={(event) => {
            const rect = event.currentTarget.getBoundingClientRect();
            setEditorPosition({ x: rect.left + rect.width / 2, y: rect.bottom + 8 });
          }}
        >
          Edit harp pedals
        </Button>
        <Button variant="ghost" size="sm" onClick={() => setScore(SAMPLE)}>
          Reset example
        </Button>
      </div>
    </section>
  );
}
