import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import {
  EDIT_SCENARIOS,
  STAGE_NAMES,
  disturbedSamples,
  formatMs,
  loadEditStages,
  p95,
  stageMedians,
  type EditScenario,
  type EditStages,
} from "./perf-record/editStages";
import { stageChart } from "./perf-record/stageCharts";
import { idleTables } from "./perf-record/editIdle";
import { markdownTable, openTable, scalingTable, viewSwitchTable } from "./perf-record/scoreTables";

// Summarizes two runs of the performance record harness (e2e/performance/record)
// as the tables used in docs/spec/performance-records, and optionally writes the
// stage charts. Each root holds the harness's edits/, scaling/ and open/ output.

const USAGE = `Usage: pnpm perf:record --before <dir> --after <dir> [--before-label <text>] [--after-label <text>] [--charts <dir>]`;

const { values } = parseArgs({
  options: {
    before: { type: "string" },
    after: { type: "string" },
    "before-label": { type: "string", default: "Before" },
    "after-label": { type: "string", default: "After" },
    charts: { type: "string" },
  },
});
if (!values.before || !values.after) {
  console.error(USAGE);
  process.exit(1);
}
const before = path.resolve(values.before);
const after = path.resolve(values.after);

const beforeEdits = loadEditStages(before);
const afterEdits = loadEditStages(after);
const medians = (edits: Map<EditScenario, EditStages[]>): Map<EditScenario, EditStages> =>
  new Map([...edits].map(([scenario, samples]) => [scenario, stageMedians(samples)]));
const beforeMedians = medians(beforeEdits);
const afterMedians = medians(afterEdits);

function headlineTable(): string | undefined {
  const cell = (samples: EditStages[] | undefined): string => {
    if (!samples) return "n/a";
    // Same 0.1 ms median as the stage table, so both tables show the same total.
    return `${Math.round(stageMedians(samples).total)} / ${Math.round(p95(samples.map((sample) => sample.total)))}`;
  };
  const speedUp = (scenario: EditScenario): string => {
    const [b, a] = [beforeMedians.get(scenario), afterMedians.get(scenario)];
    return b && a ? `${Math.round(b.total / a.total)}×` : "n/a";
  };
  const edits = ["pitch", "articulation", "insertion", "deletion"] as const;
  const rows = edits
    .filter((edit) =>
      [beforeEdits, afterEdits].some((source) => source.has(`horizon-${edit}`) || source.has(`page-${edit}`)),
    )
    .map((edit) => {
      const [horizon, page] = [`horizon-${edit}`, `page-${edit}`] as const;
      return [
        edit[0]!.toUpperCase() + edit.slice(1),
        cell(beforeEdits.get(horizon)),
        cell(afterEdits.get(horizon)),
        speedUp(horizon),
        cell(beforeEdits.get(page)),
        cell(afterEdits.get(page)),
        speedUp(page),
      ];
    });
  if (!rows.length) return undefined;
  return markdownTable(["Edit", "H before", "H after", "Speed-up", "P before", "P after", "Speed-up"], rows);
}

function stagesTable(): string | undefined {
  const columns = EDIT_SCENARIOS.filter(([scenario]) => beforeMedians.has(scenario) || afterMedians.has(scenario));
  if (!columns.length) return undefined;
  const header = ["Stage (median ms)"];
  for (const [, label] of columns) header.push(`Before ${label}`, `After ${label}`);
  const row = (name: string, key: keyof EditStages): string[] => {
    const cells = [name];
    for (const [scenario] of columns) {
      for (const source of [beforeMedians, afterMedians]) {
        const stages = source.get(scenario);
        cells.push(stages ? formatMs(stages[key]) : "n/a");
      }
    }
    return cells;
  };
  return markdownTable(header, [...STAGE_NAMES.map(([key, name]) => row(name, key)), row("Total", "total")]);
}

for (const [label, root] of [
  [values["before-label"], before],
  [values["after-label"], after],
] as const) {
  for (const [scenario, indices] of disturbedSamples(root)) {
    console.warn(
      `Warning: ${label} ${scenario} samples ${indices.join(", ")} lost page focus or visibility; rerun them on a quiet host.`,
    );
  }
}

const sections: [string, string | undefined][] = [
  ["Rhapsody edits, keydown to presented frame, p50 / p95 ms", headlineTable()],
  ["Edit stages", stagesTable()],
  ...idleTables(before, after),
  ["Pitch-edit scaling, median ms", scalingTable(before, after)],
  ["View switch, first paint, ms", viewSwitchTable(before, after)],
  ["Opening, first paint of the opened score (first paint of anything), ms", openTable(before, after)],
];
for (const [title, table] of sections) {
  if (table) console.log(`## ${title}\n\n${table}\n`);
}

if (values.charts) {
  const dir = path.resolve(values.charts);
  mkdirSync(dir, { recursive: true });
  for (const [file, label, source] of [
    ["edit-stages-before.svg", values["before-label"], beforeMedians],
    ["edit-stages-after.svg", values["after-label"], afterMedians],
  ] as const) {
    if (!source.size) continue;
    writeFileSync(path.join(dir, file), stageChart(label, source));
    console.log(`Wrote ${path.join(dir, file)}`);
  }
}
