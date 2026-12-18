/**
 * Regenerate the homepage diagrams and their data from a real part engraved by the
 * website's pinned engine. Run with `pnpm --filter @viritura/website generate:page-turn-explainer`.
 */

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { engravePart } from "./page-turn-explainer/engravePart";
import { candidateLabel, plannerGraph, scorePages } from "./page-turn-explainer/explainerSvg";
import { type MnxDocument, restRuns } from "./page-turn-explainer/restRuns";

const websiteRoot = resolve(import.meta.dirname, "..");
const scorePath = resolve(websiteRoot, "../../mnx/scores/beethoven-symphony-5-movement-1.mnx");
const outputPath = resolve(websiteRoot, "public/page-turns");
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

const candidates = restRuns(doc, partId, COMFORTABLE_SECONDS);
const chosen = planned.turns.map((turn) => {
  const index = candidates.findIndex((run) => run.first <= turn.lastMeasure + 1 && run.last >= turn.lastMeasure);
  if (index < 0) throw new Error(`No candidate rest at the turn after measure ${turn.lastMeasure + 1}`);
  return index;
});
const manualTurn = manualBreak.turns.find((turn) => turn.lastMeasure === firstTurn.lastMeasure);
if (!manualTurn || manualTurn.afterPage < 1 || firstTurn.afterPage < 1) {
  throw new Error("Cannot compare facing pages at the first planned turn");
}

mkdirSync(outputPath, { recursive: true });
const writeSvg = (name: string, svg: string): string => {
  writeFileSync(resolve(outputPath, `${name}.svg`), svg);
  return `/page-turns/${name}.svg`;
};
const baseline = scorePages(
  typical,
  candidates,
  candidates.map((_, index) => index),
  false,
);
const optimized = scorePages(planned, candidates, chosen, true);
const manual = scorePages(manualBreak, [], [], false);
const turnWindows = (part: typeof typical) =>
  part.turns.map(({ afterPage, seconds }) => ({ page: afterPage + 1, seconds: Math.round(seconds) }));
const metadata = {
  comfortableSeconds: COMFORTABLE_SECONDS,
  candidates: candidates.map((run, index) => ({
    label: candidateLabel(index),
    seconds: Math.round(run.seconds),
    chosen: chosen.includes(index),
  })),
  baseline: {
    pages: baseline.map((svg, index) => writeSvg(`baseline-${index + 1}`, svg)),
    turns: turnWindows(typical),
  },
  planned: { pages: optimized.map((svg, index) => writeSvg(`planned-${index + 1}`, svg)), turns: turnWindows(planned) },
  planner: writeSvg("planner", plannerGraph(candidates, chosen, doc.global.measures.length)),
  manualSpread: [manualTurn.afterPage - 1, manualTurn.afterPage].map((page, index) =>
    writeSvg(`manual-${index + 1}`, manual[page]),
  ),
  plannedSpread: [firstTurn.afterPage - 1, firstTurn.afterPage].map((page) => page + 1),
};
writeFileSync(resolve(websiteRoot, "src/pageTurnExample.json"), `${JSON.stringify(metadata, null, 2)}\n`);
console.log(`Wrote diagrams to ${outputPath} and src/pageTurnExample.json`);
