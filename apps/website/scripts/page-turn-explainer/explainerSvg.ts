/** Compose the page-turn explainer around engine-engraved pages. */

import type { Box, EngravedPart, Turn } from "./engravePart";
import { PAGE_HEIGHT, PAGE_VIEWBOX, PAGE_WIDTH } from "./engravePart";
import type { RestRun } from "./restRuns";

export interface ExplainerInput {
  /** Pages filled in order, no planning. */
  readonly typical: EngravedPart;
  /** Viritura's planned part. */
  readonly planned: EngravedPart;
  /** No planning, with a manual page break after the first planned turn. */
  readonly manualBreak: EngravedPart;
  readonly candidates: RestRun[];
  readonly measureCount: number;
  readonly comfortableSeconds: number;
  readonly source: string;
}

const WIDTH = 1200;
const LEFT = 72;
const CONTENT = 1056;
const THUMB_WIDTH = 150;
const THUMB_HEIGHT = (THUMB_WIDTH * PAGE_HEIGHT) / PAGE_WIDTH;
const SCALE = THUMB_WIDTH / PAGE_WIDTH;
const SLOTS = 6;
const SLOT_GAP = (CONTENT - SLOTS * THUMB_WIDTH) / (SLOTS - 1);
const GOOD = "#215e4e";
const BAD = "#8e4821";

const n = (value: number): string => String(Math.round(value * 10) / 10);
const letter = (index: number): string => String.fromCharCode(65 + index);
const seconds = (value: number): string => `${Math.round(value)} sec`;

function symbols(prefix: string, part: EngravedPart, pages: number[]): string {
  return pages
    .map((page) => `<symbol id="${prefix}-${page}" viewBox="${PAGE_VIEWBOX}">${part.pages[page] ?? ""}</symbol>`)
    .join("\n    ");
}

function highlight(box: Box, kind: "candidate" | "chosen", label: string): string {
  const x = box.x * SCALE - 2;
  const y = box.y * SCALE - 3;
  const width = box.width * SCALE + 4;
  const height = box.height * SCALE + 6;
  return (
    `<rect class="${kind}" x="${n(x)}" y="${n(y)}" width="${n(width)}" height="${n(height)}" rx="2"/>` +
    `<circle class="badge-${kind}" cx="${n(x + width)}" cy="${n(y)}" r="6.5"/>` +
    `<text class="badge" x="${n(x + width)}" y="${n(y + 3)}">${label}</text>`
  );
}

interface Mark {
  readonly run: number;
  readonly kind: "candidate" | "chosen";
}

/** Draw pages with their highlighted rests, below-page numbers and turn markers. */
function pageRow(
  prefix: string,
  part: EngravedPart,
  candidates: RestRun[],
  marks: Mark[],
  turnLabel: (turn: Turn) => string,
): string {
  const highlights = new Map<number, string[]>();
  for (const { run, kind } of marks) {
    const rest = candidates[run];
    if (!rest) continue;
    for (const { page, box } of part.boxes(rest.first, rest.last)) {
      highlights.set(page, [...(highlights.get(page) ?? []), highlight(box, kind, letter(run))]);
    }
  }
  const pages = part.pages.map((_, page) => {
    const x = page * (THUMB_WIDTH + SLOT_GAP);
    return `<g transform="translate(${n(x)} 0)">
      <use href="#paper"/>${(highlights.get(page) ?? []).join("")}
      <use href="#${prefix}-${page}" width="${THUMB_WIDTH}" height="${n(THUMB_HEIGHT)}"/>
      <text class="page-no" x="${THUMB_WIDTH / 2}" y="${n(THUMB_HEIGHT + 17)}">${page + 1}</text>
    </g>`;
  });
  const turns = part.turns.map((turn, index) => {
    const x = (turn.afterPage + 1) * (THUMB_WIDTH + SLOT_GAP) - SLOT_GAP / 2;
    const color = turn.seconds >= 5 ? GOOD : BAD;
    return `<g style="color:${color}">
      <path d="M${n(x)} -6V${n(THUMB_HEIGHT + 6)}" stroke="currentColor" stroke-width="2" stroke-dasharray="5 4"/>
      <use href="#turn-arrow" x="${n(x)}" y="${n(THUMB_HEIGHT + 30)}"/>
      <text class="turn" x="${n(x)}" y="${n(THUMB_HEIGHT + 58)}" style="fill:${color}">TURN ${index + 1} · ${turnLabel(turn)}</text>
    </g>`;
  });
  return [...pages, ...turns].join("\n    ");
}

/** The candidate rests as nodes on the part's timeline, with every pairing the planner can weigh. */
function plannerGraph(input: ExplainerInput, chosen: number[]): string {
  const left = 70;
  const right = 986;
  const axis = 222;
  const at = (measure: number): number => left + ((right - left) * measure) / input.measureCount;
  const nodes = [left, ...input.candidates.map((run) => at((run.first + run.last + 1) / 2)), right];
  const path = [0, ...chosen.map((run) => run + 1), nodes.length - 1];
  const arc = (from: number, to: number): string => {
    const x1 = nodes[from] ?? left;
    const x2 = nodes[to] ?? right;
    const lift = Math.min(92, 14 + (x2 - x1) * 0.16);
    return `M${n(x1)} ${axis}Q${n((x1 + x2) / 2)} ${n(axis - 2 * lift)} ${n(x2)} ${axis}`;
  };
  const options: string[] = [];
  for (let from = 0; from < nodes.length; from += 1) {
    for (let to = from + 1; to < nodes.length; to += 1) options.push(arc(from, to));
  }
  const best = path.slice(1).map((to, index) => arc(path[index] ?? 0, to));
  const candidateNodes = input.candidates.map((run, index) => {
    const x = nodes[index + 1] ?? left;
    const picked = chosen.includes(index);
    return `<circle cx="${n(x)}" cy="${axis}" r="11" class="${picked ? "node-chosen" : "node"}"/>
      <text class="node-label${picked ? " picked" : ""}" x="${n(x)}" y="${axis + 4}">${letter(index)}</text>
      <text class="node-time${picked ? " picked" : ""}" x="${n(x)}" y="${axis + 33}">${seconds(run.seconds)}</text>`;
  });
  return `<path d="${options.join("")}" fill="none" stroke="#bdd5c7" stroke-width="1.2" stroke-dasharray="3 5" opacity=".7"/>
    <path d="M${left} ${axis}H${right}" stroke="#759889" stroke-width="1.5"/>
    <path d="${best.join("")}" fill="none" stroke="#c4edce" stroke-width="3.5" stroke-linecap="round"/>
    <circle cx="${left}" cy="${axis}" r="6" fill="#c4edce"/><path d="M${right - 10} ${axis - 6}l10 6-10 6" fill="none" stroke="#c4edce" stroke-width="2.5"/>
    <text x="${left}" y="${axis + 33}" class="label light" text-anchor="middle">START</text>
    <text x="${right}" y="${axis + 33}" class="label light" text-anchor="middle">END</text>
    ${candidateNodes.join("\n    ")}`;
}

function spread(prefix: string, pages: [number, number], label: string, color: string): string {
  const x = (510 - (2 * THUMB_WIDTH + 4)) / 2;
  return `<rect width="510" height="262" rx="10" fill="#fff" fill-opacity=".6" stroke="#becfc5"/>
    <g transform="translate(${n(x)} 20)">
      <use href="#paper"/><use href="#${prefix}-${pages[0]}" width="${THUMB_WIDTH}" height="${n(THUMB_HEIGHT)}"/>
      <g transform="translate(${THUMB_WIDTH + 4} 0)"><use href="#paper"/><use href="#${prefix}-${pages[1]}" width="${THUMB_WIDTH}" height="${n(THUMB_HEIGHT)}"/></g>
    </g>
    <text x="255" y="243" text-anchor="middle" font-size="15" font-weight="700" style="fill:${color}">${label}</text>`;
}

/** Which candidate rest each turn uses: the rest ends the page or opens the next one. */
function chosenRuns(turns: Turn[], candidates: RestRun[]): number[] {
  return turns.flatMap((turn) => {
    const index = candidates.findIndex((run) => run.first <= turn.lastMeasure + 1 && run.last >= turn.lastMeasure);
    return index < 0 ? [] : [index];
  });
}

function typicalTurnLabel(turn: Turn): string {
  if (turn.seconds < 1) return "No time, still playing";
  if (turn.seconds < 5) return `Only ${seconds(turn.seconds)}`;
  return `${seconds(turn.seconds)}, by chance`;
}

export function explainerSvg(input: ExplainerInput): string {
  const { typical, planned, manualBreak, candidates } = input;
  const chosen = chosenRuns(planned.turns, candidates);
  const firstTurn = planned.turns[0];
  if (!firstTurn) throw new Error("The planned part has no page turns to explain");
  const breakTurn = manualBreak.turns.find((turn) => turn.lastMeasure === firstTurn.lastMeasure);
  if (!breakTurn) throw new Error("The manual break does not reproduce the planned turn");
  const typicalSpread: [number, number] = [breakTurn.afterPage - 1, breakTurn.afterPage];
  const plannedSpread: [number, number] = [firstTurn.afterPage - 1, firstTurn.afterPage];
  const all = (part: EngravedPart): number[] => part.pages.map((_, page) => page);
  const height = 1690;
  const rangeLabel = `${letter(0)}–${letter(candidates.length - 1)}`;
  const describeTurns = (turns: Turn[]): string => turns.map((turn) => seconds(turn.seconds)).join(" and ");

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${height}" viewBox="0 0 ${WIDTH} ${height}" role="img" aria-labelledby="title description">
  <title id="title">Automatic page turns that actually make sense</title>
  <desc id="description">${input.source}, engraved by Viritura. Filling each page in order gives turns with ${describeTurns(typical.turns)} to turn. The part has ${candidates.length} rests of at least ${input.comfortableSeconds} seconds at tempo. Viritura weighs combinations of them across the whole part, considering time to turn, which pages face each other, and how full each page is. Its plan adds a title page and gives ${describeTurns(planned.turns)} to turn. A final comparison shows that a manual page break at the same rest leaves a page stretched with only a few systems, while Viritura keeps both facing pages full.</desc>
  <defs>
    <linearGradient id="backdrop" x2="1" y2="1"><stop stop-color="#fbfaf6"/><stop offset="1" stop-color="#eef4ef"/></linearGradient>
    <linearGradient id="planner" x2="1" y2="1"><stop stop-color="#173f35"/><stop offset="1" stop-color="#215e4e"/></linearGradient>
    <pattern id="grid" width="24" height="24" patternUnits="userSpaceOnUse"><circle cx="2" cy="2" r="1" fill="#e7f3ee" opacity=".19"/></pattern>
    <style>
      text { font-family: "Segoe UI", system-ui, sans-serif; fill: #1d2925; }
      .serif { font-family: Georgia, serif; }
      .label { font-size: 13px; font-weight: 700; letter-spacing: 2px; }
      .body { font-size: 17px; fill: #384640; }
      .page-no { font-size: 11px; text-anchor: middle; fill: #53615c; }
      .candidate { fill: #f3c99c; fill-opacity: .55; }
      .chosen { fill: #9fdcc0; fill-opacity: .6; }
      .badge-candidate { fill: #b5651d; }
      .badge-chosen { fill: ${GOOD}; }
      .badge { font-size: 9px; font-weight: 800; text-anchor: middle; fill: #fff; }
      .light { fill: #e7f3ee; }
      .white { fill: #fff; }
      .mint { fill: #c4edce; }
      .turn { font-size: 13px; font-weight: 700; text-anchor: middle; }
      .node { fill: #234f43; stroke: #759889; }
      .node-chosen { fill: #c4edce; }
      .node-label { font-size: 11px; font-weight: 800; text-anchor: middle; fill: #e7f3ee; }
      .node-time { font-size: 12px; text-anchor: middle; fill: #bdd5c7; }
      .picked { fill: #173f35; }
      .node-time.picked { fill: #c4edce; font-weight: 700; }
    </style>
    <g id="paper">
      <rect x="3" y="4" width="${THUMB_WIDTH}" height="${n(THUMB_HEIGHT)}" rx="2" fill="#173f35" opacity=".08"/>
      <rect width="${THUMB_WIDTH}" height="${n(THUMB_HEIGHT)}" rx="2" fill="#fff" stroke="#becfc5"/>
    </g>
    <path id="turn-arrow" d="M-7-9a8 8 0 1 1 0 12m-3-6 3 6 6-3" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
    ${symbols("typical", typical, all(typical))}
    ${symbols("planned", planned, all(planned))}
    ${symbols("manual", manualBreak, typicalSpread)}
  </defs>

  <rect width="${WIDTH}" height="${height}" rx="18" fill="url(#backdrop)"/>
  <path d="M71 54h30" stroke="${GOOD}" stroke-width="2"/>
  <text x="113" y="58" class="label" style="fill:${GOOD}">PARTS THAT PLAY WELL</text>
  <text x="70" y="118" class="serif" font-size="49">Automatic page turns that <tspan style="fill:${GOOD}" font-style="italic">actually</tspan> make sense.</text>
  <text x="72" y="154" class="body">A good turn early in the part shouldn’t cost you a bad one later.</text>

  <text x="${LEFT}" y="209" class="label">01 / START WITH THE WHOLE PART</text>
  <text x="${LEFT}" y="234" class="body">Filling each page in order puts the turns wherever the page runs out.</text>
  <rect x="853" y="221" width="15" height="13" rx="3" class="candidate"/>
  <text x="877" y="233" class="body" font-size="14">${rangeLabel}: rests of ${input.comfortableSeconds}+ sec at tempo</text>
  <g transform="translate(${LEFT} 266)">
    ${pageRow(
      "typical",
      typical,
      candidates,
      candidates.map((_, run) => ({ run, kind: "candidate" })),
      typicalTurnLabel,
    )}
  </g>

  <g transform="translate(${LEFT} 538)">
    <rect width="${CONTENT}" height="340" rx="12" fill="url(#planner)"/>
    <rect width="${CONTENT}" height="340" rx="12" fill="url(#grid)"/>
    <text x="26" y="33" class="label mint">02 / WEIGH EVERY COMBINATION</text>
    <text x="26" y="71" class="serif white" font-size="30">One turn changes what’s possible at the next.</text>
    <text x="27" y="101" font-size="16" class="light">Every long rest could hold a turn. Viritura scores whole sequences of turns across the part and keeps the best.</text>
    ${plannerGraph(input, chosen)}
    <path d="M27 278h1002" stroke="#759889" opacity=".7"/>
    <text x="27" y="306" class="label mint">TIME TO TURN</text>
    <text x="27" y="328" class="light" font-size="14">Seconds at tempo, on every pass</text>
    <text x="369" y="306" class="label mint">FACING PAGES</text>
    <text x="369" y="328" class="light" font-size="14">Only the right-hand page needs a turn</text>
    <text x="711" y="306" class="label mint">ROOM ON THE PAGE</text>
    <text x="711" y="328" class="light" font-size="14">Avoid cramped or needlessly sparse pages</text>
  </g>

  <text x="${LEFT}" y="928" class="label">03 / GIVE THE PLAYER ROOM TO TURN</text>
  <text x="${LEFT}" y="953" class="body">Same music, new breaks. A title page shifts the spreads, and both turns land in long rests.</text>
  <g transform="translate(${LEFT} 985)">
    ${pageRow(
      "planned",
      planned,
      candidates,
      chosen.map((run) => ({ run, kind: "chosen" })),
      (turn) => `${seconds(turn.seconds)} to turn`,
    )}
  </g>

  <text x="${LEFT}" y="1284" class="label">04 / BALANCE EVERY SPREAD</text>
  <text x="${LEFT}" y="1309" class="body">Breaking early for a turn shouldn’t leave a few systems stretched down a page.</text>
  <g transform="translate(${LEFT} 1334)">
    ${spread("manual", typicalSpread, "Typical: break at the rest, stretch what’s left", BAD)}
  </g>
  <g transform="translate(${LEFT + CONTENT - 510} 1334)">
    ${spread("planned", plannedSpread, "Viritura: plan ahead so both pages stay full", GOOD)}
  </g>
  <path d="M${LEFT} 1628h${CONTENT}" stroke="#becfc5"/>
  <text x="${LEFT}" y="1658" class="body">${input.source}. Every page here is engraved by Viritura.</text>
</svg>
`;
}
