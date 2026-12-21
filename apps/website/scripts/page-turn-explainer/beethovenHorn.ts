import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { MnxDocument } from "./restRuns";

const PART_NAME = "Horn in E♭ 1";

export function readBeethovenHorn(websiteRoot: string) {
  const mnx = readFileSync(resolve(websiteRoot, "../../mnx/scores/beethoven-symphony-5-movement-1.mnx"), "utf8");
  const doc = JSON.parse(mnx) as MnxDocument & {
    scores: { name: string; layout?: string; _x?: { viritura?: Record<string, unknown> } }[];
    layouts: { id: string; content: { sources?: { part: string }[] }[] }[];
  };
  const scoreIndex = doc.scores.findIndex((score) => score.name === PART_NAME);
  const score = doc.scores[scoreIndex];
  const partId = doc.layouts.find((layout) => layout.id === score?.layout)?.content[0]?.sources?.[0]?.part;
  if (!score || !partId) throw new Error(`No single-part score named ${PART_NAME}`);
  return { mnx, doc, scoreIndex, score, partId };
}

/**
 * The horn part alone, small enough to engrave in the browser. Other parts stay
 * as measure-less stubs so the engine still labels this as an extracted part.
 */
export function hornPartMnx(websiteRoot: string): string {
  const { doc, score, partId } = readBeethovenHorn(websiteRoot);
  return JSON.stringify({
    ...doc,
    parts: doc.parts.map((part) => (part.id === partId ? part : { ...part, measures: [] })),
    scores: [score],
    layouts: doc.layouts.filter((layout) => layout.id === score.layout),
  });
}
