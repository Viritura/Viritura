import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { median } from "./editStages";

interface Phase {
  firstPaint: number;
}

interface GridResult {
  horizon: number[];
  pageEdits: number[];
  toPage: Phase;
  toHorizon: Phase;
}

interface SampleResult {
  toPage: Phase[];
  toHorizon: Phase[];
}

interface OpenResult {
  anyPaint: number | null;
  targetPaint: number;
}

const ORDINALS = ["1st", "2nd", "3rd"];
const SAMPLE_NAMES: Record<string, string> = { rhapsody: "Rhapsody", beethoven5: "Beethoven 5" };

export function markdownTable(header: string[], rows: string[][]): string {
  const widths = header.map((cell, column) => Math.max(cell.length, ...rows.map((row) => row[column]!.length)));
  const line = (cells: string[]): string =>
    `| ${cells.map((cell, column) => cell.padEnd(widths[column]!)).join(" | ")} |`;
  return [line(header), line(widths.map((width) => "-".repeat(width))), ...rows.map(line)].join("\n");
}

function readJson<T>(dir: string, file: string): T | undefined {
  const full = path.join(dir, file);
  return existsSync(full) ? (JSON.parse(readFileSync(full, "utf8")) as T) : undefined;
}

function gridNames(dirs: string[]): string[] {
  const names = new Set<string>();
  for (const dir of dirs) {
    if (!existsSync(dir)) continue;
    for (const file of readdirSync(dir)) {
      const match = /^(grid-\d+x\d+)\.json$/.exec(file);
      if (match) names.add(match[1]!);
    }
  }
  const size = (name: string): number[] => name.slice(5).split("x").map(Number);
  return [...names].sort((left, right) => {
    const [leftBars, leftParts] = size(left);
    const [rightBars, rightParts] = size(right);
    return leftBars! - rightBars! || leftParts! - rightParts!;
  });
}

const gridLabel = (name: string): string => name.slice(5).replace("x", " × ");
const whole = (value: number | undefined): string => (value === undefined ? "n/a" : Math.round(value).toString());

/** Median pitch-edit latency per synthetic score, from `<root>/scaling/grid-*.json`. */
export function scalingTable(before: string, after: string): string | undefined {
  const dirs = [path.join(before, "scaling"), path.join(after, "scaling")];
  const names = gridNames(dirs);
  if (!names.length) return undefined;
  const rows = names.map((name) => {
    const [b, a] = dirs.map((dir) => readJson<GridResult>(dir, `${name}.json`));
    return [
      gridLabel(name),
      whole(b && median(b.horizon)),
      whole(a && median(a.horizon)),
      whole(b && median(b.pageEdits)),
      whole(a && median(a.pageEdits)),
    ];
  });
  return markdownTable(["Score", "H before", "H after", "P before", "P after"], rows);
}

/** First paint after a view switch: median of the sample-score rounds, single runs for grids. */
export function viewSwitchTable(before: string, after: string): string | undefined {
  const dirs = [path.join(before, "scaling"), path.join(after, "scaling")];
  const rows: string[][] = [];
  for (const [sample, label] of Object.entries(SAMPLE_NAMES)) {
    const [b, a] = dirs.map((dir) => readJson<SampleResult>(dir, `sample-${sample}.json`));
    if (!b && !a) continue;
    const firstPaint = (phases: Phase[] | undefined): number | undefined =>
      phases && median(phases.map((phase) => phase.firstPaint));
    rows.push([
      label,
      whole(firstPaint(b?.toPage)),
      whole(firstPaint(a?.toPage)),
      whole(firstPaint(b?.toHorizon)),
      whole(firstPaint(a?.toHorizon)),
    ]);
  }
  for (const name of gridNames(dirs)) {
    const [b, a] = dirs.map((dir) => readJson<GridResult>(dir, `${name}.json`));
    rows.push([
      gridLabel(name),
      whole(b?.toPage.firstPaint),
      whole(a?.toPage.firstPaint),
      whole(b?.toHorizon.firstPaint),
      whole(a?.toHorizon.firstPaint),
    ]);
  }
  if (!rows.length) return undefined;
  return markdownTable(["Score", "To Page before", "To Page after", "To Horizon before", "To Horizon after"], rows);
}

/** Opened-score first paint per round; a differing first paint of anything follows in parentheses. */
function openCell(result: OpenResult | undefined): string {
  if (!result) return "n/a";
  const target = Math.round(result.targetPaint);
  const any = result.anyPaint === null ? target : Math.round(result.anyPaint);
  return any === target ? `${target}` : `${target} (${any})`;
}

/** Time to the opened score's first paint, from `<root>/open/target-*.json`. */
export function openTable(before: string, after: string): string | undefined {
  const dirs = [path.join(before, "open"), path.join(after, "open")];
  const names = new Set<string>();
  for (const dir of dirs) {
    if (!existsSync(dir)) continue;
    for (const file of readdirSync(dir)) {
      const match = /^target-(.+)\.json$/.exec(file);
      if (match) names.add(match[1]!);
    }
  }
  const rows: string[][] = [];
  for (const name of [...names].sort()) {
    const [b, a] = dirs.map((dir) => readJson<{ loads: OpenResult[] }>(dir, `target-${name}.json`)?.loads ?? []);
    for (let round = 0; round < Math.max(b!.length, a!.length); round += 1) {
      const label = SAMPLE_NAMES[name] ?? gridLabel(name);
      rows.push([label, ORDINALS[round] ?? `${round + 1}th`, openCell(b![round]), openCell(a![round])]);
    }
  }
  if (!rows.length) return undefined;
  return markdownTable(["Score", "Open", "Before", "After"], rows);
}
