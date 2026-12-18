/**
 * Regenerate `public/page-turns-explainer.svg` from a real part engraved by the
 * website's pinned engine. Run with `pnpm --filter @viritura/website generate:page-turn-explainer`.
 */

import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { engravePart } from "./page-turn-explainer/engravePart";
import { explainerSvg } from "./page-turn-explainer/explainerSvg";
import { type MnxDocument, restRuns } from "./page-turn-explainer/restRuns";

const websiteRoot = resolve(import.meta.dirname, "..");
const scorePath = resolve(websiteRoot, "../../mnx/scores/beethoven-symphony-5-movement-1.mnx");
const outputPath = resolve(websiteRoot, "public/page-turns-explainer.svg");
const PART_NAME = "Horn in E♭ 1";
// Matches the engine's comfortable turn window.
const COMFORTABLE_SECONDS = 5;

const mnx = readFileSync(scorePath, "utf8");
const doc = JSON.parse(mnx) as MnxDocument & {
  scores: { name: string; layout?: string; _x?: { viritura?: Record<string, unknown> } }[];
  layouts: { id: string; content: { sources?: { part: string }[] }[] }[];
};
const scoreIndex = doc.scores.findIndex((score) => score.name === PART_NAME);
const score = doc.scores[scoreIndex];
const partId = doc.layouts.find((layout) => layout.id === score?.layout)?.content[0]?.sources?.[0]?.part;
if (!score || !partId) throw new Error(`No single-part score named ${PART_NAME}`);

const typical = await engravePart(mnx, scoreIndex, { planTurns: false });
const planned = await engravePart(mnx, scoreIndex, { planTurns: true });
const firstTurn = planned.turns[0];
const breakBefore = firstTurn && doc.global.measures[firstTurn.lastMeasure + 1];
if (!breakBefore) throw new Error("The planned part has no turn to reproduce");

// What a copyist does elsewhere: force a page break at the same rest, then let
// the short page stretch to the bottom margin.
score._x = {
  ...score._x,
  viritura: { ...score._x?.viritura, layoutBreaks: [{ measure: breakBefore.id, kind: "page" }] },
};
const manualBreak = await engravePart(JSON.stringify(doc), scoreIndex, { planTurns: false, justifyEveryPage: true });

writeFileSync(
  outputPath,
  explainerSvg({
    typical,
    planned,
    manualBreak,
    candidates: restRuns(doc, partId, COMFORTABLE_SECONDS),
    measureCount: doc.global.measures.length,
    comfortableSeconds: COMFORTABLE_SECONDS,
    source: `Beethoven, Symphony No. 5, first movement: ${PART_NAME} on Letter pages`,
  }),
);
console.log(`Wrote ${outputPath}`);
