/**
 * Render the condensing spec examples next to their MNX sources.
 * Run with `pnpm --filter @viritura/website generate:condensing-examples`.
 */

import { readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { engraveReader } from "./page-turn-explainer/engravePart";

const examples = resolve(import.meta.dirname, "../../../mnx/fixtures/condensing");
// The first score is the spec view: the hand-written condensed staff above the players.
const SPEC_SCORE = 0;
const WIDTH = 440;
const SPATIUM = 6;

for (const name of readdirSync(examples)) {
  if (name.endsWith(".svg")) rmSync(resolve(examples, name));
}
for (const file of readdirSync(examples).filter((name) => name.endsWith(".mnx"))) {
  const mnx = readFileSync(resolve(examples, file), "utf8");
  const { svg } = await engraveReader(mnx, SPEC_SCORE, WIDTH, 2000, SPATIUM);
  writeFileSync(resolve(examples, `${file.slice(0, -".mnx".length)}.svg`), `${svg}\n`);
}
