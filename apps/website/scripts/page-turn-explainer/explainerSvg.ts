import { PAGE_HEIGHT, PAGE_VIEWBOX, PAGE_WIDTH, type EngravedPart } from "./engravePart";
import type { RestRun } from "./restRuns";

export const candidateLabel = (index: number): string => String.fromCharCode(65 + index);
const n = (value: number): number => Math.round(value * 10) / 10;

function svg(width: number, height: number, viewBox: string, content: string): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="${viewBox}">${content}</svg>\n`;
}

export function scorePages(part: EngravedPart, candidates: RestRun[], marked: number[], planned: boolean): string[] {
  const marks = new Map<number, string>();
  const color = planned ? "#215e4e" : "#8e4821";
  for (const index of marked) {
    const rest = candidates[index];
    if (!rest) throw new Error(`Unknown rest candidate ${index}`);
    for (const { page, box } of part.boxes(rest.first, rest.last)) {
      const x = n(box.x + box.width);
      const y = n(box.y - 10);
      const mark = `<rect x="${n(box.x - 8)}" y="${y}" width="${n(box.width + 16)}" height="${n(box.height + 22)}" rx="8" fill="${planned ? "#c4edce" : "#f3dbc1"}"/>
      <circle cx="${x}" cy="${y}" r="22" fill="${color}"/>
      <text x="${x}" y="${y + 10}" text-anchor="middle" font-family="system-ui, sans-serif" font-size="29" font-weight="700" fill="#fff">${candidateLabel(index)}</text>`;
      marks.set(page, (marks.get(page) ?? "") + mark);
    }
  }
  return part.pages.map((ink, page) =>
    svg(
      PAGE_WIDTH,
      PAGE_HEIGHT,
      `0 0 ${PAGE_WIDTH} ${PAGE_HEIGHT}`,
      `<rect width="100%" height="100%" fill="#fff"/>${marks.get(page) ?? ""}
      <svg width="${PAGE_WIDTH}" height="${PAGE_HEIGHT}" viewBox="${PAGE_VIEWBOX}">${ink}</svg>`,
    ),
  );
}

export function plannerGraph(candidates: RestRun[], chosen: number[], measureCount: number): string {
  const left = 32;
  const right = 744;
  const axis = 101;
  const nodes = [
    left,
    ...candidates.map((run) => left + ((right - left) * (run.first + run.last + 1)) / (2 * measureCount)),
    right,
  ];
  const path = [left, ...chosen.map((index) => nodes[index + 1]), right];
  const arc = (x1: number, x2: number): string => {
    const lift = Math.min(87, 12 + (x2 - x1) * 0.19);
    return `M${n(x1)} ${axis}Q${n((x1 + x2) / 2)} ${n(axis - 2 * lift)} ${n(x2)} ${axis}`;
  };
  const options = nodes.flatMap((from, index) => nodes.slice(index + 1).map((to) => arc(from, to)));
  const best = path.slice(1).map((to, index) => arc(path[index], to));
  const labels = candidates.map((_, index) => {
    const x = n(nodes[index + 1]);
    const picked = chosen.includes(index);
    return `<circle cx="${x}" cy="${axis}" r="13" fill="${picked ? "#c4edce" : "#234f43"}" stroke="#bdd5c7"/>
      <text x="${x}" y="${axis + 5}" text-anchor="middle" font-family="system-ui, sans-serif" font-size="15" font-weight="700" fill="${picked ? "#173f35" : "#fff"}">${candidateLabel(index)}</text>`;
  });
  return svg(
    776,
    124,
    "0 0 776 124",
    `<path d="${options.join("")}" fill="none" stroke="#bdd5c7" stroke-width="1.2" stroke-dasharray="3 5" opacity=".7"/>
    <path d="M${left} ${axis}H${right}" stroke="#759889"/>
    <path d="${best.join("")}" fill="none" stroke="#c4edce" stroke-width="3.5"/>
    <circle cx="${left}" cy="${axis}" r="5" fill="#c4edce"/>
    <path d="M${right - 9} ${axis - 6}l9 6-9 6" fill="none" stroke="#c4edce" stroke-width="2.5"/>
    ${labels.join("\n")}`,
  );
}
