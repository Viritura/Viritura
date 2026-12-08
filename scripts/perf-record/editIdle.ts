import { EDIT_SCENARIOS, formatMs, loadEditSamples, median, p95, type EditSample } from "./editStages";
import { markdownTable } from "./scoreTables";

const STAGES = ["score-publication", "display-list-commit", "playback-timeline", "index-prepare", "idle-warmup"];

/** Execution time after the headline frame, not debounce or idle scheduling delay. */
export function postFrameStage(sample: EditSample, stage: string): number {
  if (!sample.idle) return 0;
  const idleEnd = sample.idle.end;
  const frame = sample.entries.findLast((entry) => entry.name === "viritura:next-frame-after")!.start;
  const seen = new Set<string>();
  return sample.log.reduce((total, entry) => {
    const key = `${entry.start}:${entry.duration}`;
    if (entry.name !== `viritura:deferred-${stage}` || seen.has(key)) return total;
    seen.add(key);
    return total + Math.max(0, Math.min(idleEnd, entry.start + entry.duration) - Math.max(frame, entry.start));
  }, 0);
}

export function idleTables(before: string, after: string): [string, string | undefined][] {
  const sources = [loadEditSamples(before), loadEditSamples(after)];
  const columns = EDIT_SCENARIOS.filter(([scenario]) =>
    sources.some((source) => source.get(scenario)?.some((sample) => sample.idle)),
  );
  if (!columns.length) return [];
  const summary = columns.map(([scenario, label]) => {
    const row: string[] = [label];
    for (const source of sources) {
      const samples = source.get(scenario)?.filter((sample) => sample.idle);
      const values = samples?.map((sample) => sample.idle!.end);
      row.push(values?.length ? `${formatMs(median(values))} / ${formatMs(p95(values))} (${values.length})` : "n/a");
    }
    return row;
  });
  const header = ["Post-frame execution (median ms)"];
  for (const [, label] of columns) header.push(`Before ${label}`, `After ${label}`);
  const stages = STAGES.map((stage) => {
    const row = [stage];
    for (const [scenario] of columns) {
      for (const source of sources) {
        const samples = source.get(scenario)?.filter((sample) => sample.idle);
        row.push(samples?.length ? formatMs(median(samples.map((sample) => postFrameStage(sample, stage)))) : "n/a");
      }
    }
    return row;
  });
  return [
    ["Rhapsody edits, keydown to idle, p50 / p95 ms (samples)", markdownTable(["Edit", "Before", "After"], summary)],
    ["Post-frame stages (execution only)", markdownTable(header, stages)],
  ];
}
