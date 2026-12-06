import { formatMs, type EditScenario, type EditStages } from "./editStages";

const CHART_SCENARIOS: [EditScenario, string][] = [
  ["horizon-articulation", "H articulation"],
  ["horizon-pitch", "H pitch"],
  ["horizon-insertion", "H insertion"],
  ["horizon-deletion", "H deletion"],
  ["page-articulation", "P articulation"],
  ["page-pitch", "P pitch"],
  ["page-insertion", "P insertion"],
  ["page-deletion", "P deletion"],
];

type Segment = "input" | "engine" | "encode" | "finalize" | "firstPaint" | "repaints" | "residual";

const SEGMENTS: [Segment, string, string][] = [
  ["input", "Input and patch build", "#3794ff"],
  ["engine", "Layout engine (WASM)", "#b180d7"],
  ["encode", "Encode and return", "#9a9a9a"],
  ["finalize", "Main-thread finalize", "#e0952a"],
  ["firstPaint", "First paint", "#89d185"],
  ["repaints", "Extra repaints", "#4e9a4a"],
  ["residual", "Unmarked", "url(#hatch)"],
];

const AXIS_MAXIMA = [100, 200, 400, 800, 1000, 2000, 4000, 8000, 10_000, 20_000];
const escapeXml = (text: string): string => text.replace(/&/g, "&amp;").replace(/</g, "&lt;");

/**
 * Stacked bars of the stage medians, one row per edit scenario, as a
 * GitHub-friendly SVG that follows the reader's light or dark theme. The
 * unmarked segment is the total minus the other medians, so each bar ends at
 * the median total.
 */
export function stageChart(label: string, medians: ReadonlyMap<EditScenario, EditStages>): string {
  const rows = CHART_SCENARIOS.filter(([scenario]) => medians.has(scenario));
  const largest = Math.max(...rows.map(([scenario]) => medians.get(scenario)!.total));
  const max = AXIS_MAXIMA.find((value) => value >= largest) ?? Math.ceil(largest / 1000) * 1000;
  const step = max / 8;
  const title = `${label}: keydown to presented frame, median ms, axis 0 to ${max}`;
  const [W, L, R, top, rowH, gap] = [900, 118, 70, 78, 26, 10];
  const H = top + rows.length * (rowH + gap) + 12;
  const x = (value: number): number => L + (value / max) * (W - L - R);
  let svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif" font-size="12">
<title>${escapeXml(title)}</title>
<style>
.t{fill:#1f2328}.m{fill:#59636e}.g{stroke:#d1d9e0}.in{fill:#000}
@media (prefers-color-scheme:dark){.t{fill:#e6edf3}.m{fill:#9198a1}.g{stroke:#3d444d}}
</style>
<defs><pattern id="hatch" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="8" height="8" fill="#e4e4e4"/><line x1="0" y1="0" x2="0" y2="8" stroke="#b4b4b4" stroke-width="3"/></pattern></defs>
<text class="t" x="0" y="16" font-size="14" font-weight="600">${escapeXml(title)}</text>\n`;
  let legendX = 0;
  for (const [, name, fill] of SEGMENTS) {
    svg += `<rect x="${legendX}" y="28" width="12" height="12" rx="2" fill="${fill}"/><text class="t" x="${legendX + 16}" y="38">${escapeXml(name)}</text>\n`;
    legendX += 26 + name.length * 6.4;
  }
  for (let value = 0; value <= max; value += step) {
    svg += `<line class="g" x1="${x(value)}" y1="${top - 6}" x2="${x(value)}" y2="${H - 8}"/><text class="m" x="${x(value)}" y="${top - 10}" text-anchor="middle">${value}${value === max ? " ms" : ""}</text>\n`;
  }
  rows.forEach(([scenario, rowLabel], index) => {
    const m = medians.get(scenario)!;
    const y = top + index * (rowH + gap);
    const residual = Math.max(0, m.total - (m.input + m.engine + m.encode + m.finalize + m.firstPaint + m.repaints));
    const values: Record<Segment, number> = { ...m, residual };
    svg += `<text class="t" x="0" y="${y + rowH / 2 + 4}">${rowLabel}</text>\n`;
    let cursor = 0;
    for (const [segment, name, fill] of SEGMENTS) {
      const value = values[segment];
      if (value <= 0.05) continue;
      const x0 = x(cursor);
      const width = x(cursor + value) - x0;
      svg += `<rect x="${x0.toFixed(2)}" y="${y}" width="${width.toFixed(2)}" height="${rowH}" fill="${fill}"><title>${escapeXml(name)}: ${formatMs(value)} ms</title></rect>`;
      const text = formatMs(value);
      if (width > text.length * 7 + 8) {
        svg += `<text class="in" x="${(x0 + width / 2).toFixed(2)}" y="${y + rowH / 2 + 4}" text-anchor="middle">${text}</text>`;
      }
      svg += "\n";
      cursor += value;
    }
    svg += `<text class="t" x="${W}" y="${y + rowH / 2 + 4}" text-anchor="end" font-weight="600">${formatMs(m.total)} ms</text>\n`;
  });
  return `${svg}</svg>\n`;
}
