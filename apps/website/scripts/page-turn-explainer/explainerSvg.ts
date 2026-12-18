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

export function plannerGraph(candidates: RestRun[], chosen: number[]): string {
  // The branches illustrate this example, not the engine's exact search transitions.
  if (candidates.length !== 6 || chosen.length !== 2 || chosen[0] !== 2 || chosen[1] !== 5) {
    throw new Error("Update the illustrative flow graph for the new page-turn example");
  }
  const positions = [
    [205, 38], // A
    [205, 182], // B
    [205, 110], // C
    [355, 38], // D
    [355, 182], // E
    [355, 110], // F
  ];
  const node = (x: number, y: number, label: string, seconds?: number, picked = true): string => {
    const fill = picked ? "#c4edce" : "#234f43";
    const ink = picked ? "#173f35" : "#e2efe6";
    return `<rect x="${x - 52}" y="${y - 28}" width="104" height="56" rx="10" fill="${fill}" stroke="${picked ? fill : "#759889"}"/>
      <text x="${x}" y="${y + (seconds === undefined ? 9 : -2)}" font-weight="700" fill="${ink}">${label}</text>${
        seconds === undefined
          ? ""
          : `\n      <text x="${x}" y="${y + 22}" font-size="22" fill="${ink}">${seconds} sec</text>`
      }`;
  };
  const labels = candidates.map(({ seconds }, index) => {
    const [x, y] = positions[index];
    return node(x, y, candidateLabel(index), Math.round(seconds), chosen.includes(index));
  });
  const alternate = [
    "M107 96 C135 96 124 38 150 38",
    "M257 38 H300",
    "M407 38 C436 38 424 96 450 96",
    "M107 124 C135 124 124 182 150 182",
    "M257 182 H300",
    "M407 182 C436 182 424 124 450 124",
    "M257 168 C282 168 277 129 300 129",
  ];
  const selected = ["M107 110 H150", "M257 110 H300", "M407 110 H450"];
  const arrows = (edges: string[], kind: string, color: string, width: number) =>
    `<g fill="none" stroke="${color}" stroke-width="${width}" marker-end="url(#${kind})">
      ${edges.map((edge) => `<path d="${edge}"/>`).join("\n")}
    </g>`;
  return svg(
    560,
    220,
    "0 0 560 220",
    `<defs>
      <marker id="alternate" viewBox="0 0 10 10" refX="10" refY="5" markerWidth="10" markerHeight="10" markerUnits="userSpaceOnUse" orient="auto"><path d="M0 0 L10 5 0 10Z" fill="#93b3a5"/></marker>
      <marker id="selected" viewBox="0 0 14 14" refX="14" refY="7" markerWidth="14" markerHeight="14" markerUnits="userSpaceOnUse" orient="auto"><path d="M0 0 L14 7 0 14Z" fill="#c4edce"/></marker>
    </defs>
    ${arrows(alternate, "alternate", "#93b3a5", 2.5)}
    ${arrows(selected, "selected", "#c4edce", 5)}
    <g text-anchor="middle" font-family="system-ui, sans-serif" font-size="29">
      ${node(55, 110, "Start")}${labels.join("\n")}${node(505, 110, "End")}
    </g>`,
  );
}
