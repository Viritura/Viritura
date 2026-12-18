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
