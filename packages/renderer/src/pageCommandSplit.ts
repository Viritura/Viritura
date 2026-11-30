/**
 * Split a page-mode display list into per-page command slices, keeping
 * cross-page geometry on every page it crosses.
 */

import type { DisplayList, PageLayout, RenderCommand } from "./wasm";
import { renderCommandBounds } from "./renderCommandBounds";

/**
 * Split a DisplayList into per-page command arrays using the pages metadata.
 * Commands are assigned to a page based on their y-coordinate falling within
 * the page's yOffset..yOffset+height range.
 */
export function splitCommandsByPage(displayList: DisplayList): { commands: RenderCommand[]; layout: PageLayout }[] {
  const pages = displayList.pages;
  if (!pages || pages.length === 0) {
    // No page info — treat entire displayList as one page
    return [
      {
        commands: displayList.commands,
        layout: {
          pageNumber: 1,
          systemIndices: [],
          yOffset: 0,
          height: displayList.height,
        },
      },
    ];
  }

  const result: { commands: RenderCommand[]; layout: PageLayout }[] = pages.map((p) => ({ commands: [], layout: p }));

  for (const cmd of displayList.commands) {
    const [cmdMinY, cmdMaxY] = getCommandYRange(cmd);
    // Assign to every page whose vertical extent overlaps the command's
    // y-range. This is what makes cross-page geometry (slurs that bridge a
    // page break, brackets that span systems, long beam lines, etc.) render
    // correctly: each page's OffscreenCanvas paints its slice, and the
    // out-of-bounds remainder is silently clipped by Canvas 2D.
    let assigned = false;
    for (let i = 0; i < pages.length; i++) {
      const page = pages[i];
      if (!page) continue;
      const pageTop = page.yOffset;
      const pageBottom = page.yOffset + page.height;
      if (cmdMaxY >= pageTop && cmdMinY < pageBottom) {
        const entry = result[i];
        if (entry) entry.commands.push(cmd);
        assigned = true;
      }
    }
    // If no page matched (e.g. global background), assign to first visible page
    if (!assigned && pages.length > 0) {
      const first = result[0];
      if (first) first.commands.push(cmd);
    }
  }

  return result;
}

/**
 * Extract the [minY, maxY] vertical extent of a render command. Used to
 * decide which page(s) a command belongs to so cross-page geometry (slurs,
 * brackets, long beams) renders on every page it crosses.
 */
function getCommandYRange(cmd: RenderCommand): [number, number] {
  switch (cmd.type) {
    case "DrawLine":
      return [Math.min(cmd.y1, cmd.y2), Math.max(cmd.y1, cmd.y2)];
    case "DrawRect":
    case "EraseRect":
      return [cmd.y, cmd.y + cmd.h];
    case "DrawCircle":
      return [cmd.cy - cmd.r, cmd.cy + cmd.r];
    case "DrawEllipse":
      return [cmd.cy - cmd.ry, cmd.cy + cmd.ry];
    case "DrawText":
      return [cmd.y, cmd.y];
    case "DrawRotatedText": {
      const bounds = renderCommandBounds(cmd);
      return bounds ? [bounds.y, bounds.y2] : [cmd.y, cmd.y];
    }
    case "DrawGlyph":
      return [cmd.y, cmd.y];
    case "DrawStretchedGlyph":
      // A brace hangs from its baseline, so the span it covers is the `size`
      // above `y` — a page it crosses has to keep it.
      return [cmd.y - cmd.size, cmd.y];
    case "DrawBezier":
      return [Math.min(cmd.y1, cmd.y2, cmd.cy1, cmd.cy2), Math.max(cmd.y1, cmd.y2, cmd.cy1, cmd.cy2)];
    case "DrawQuadratic":
      return [Math.min(cmd.y1, cmd.y2, cmd.cy), Math.max(cmd.y1, cmd.y2, cmd.cy)];
    case "DrawFilledBezier":
      return [
        Math.min(cmd.y1, cmd.y2, cmd.ocy1, cmd.ocy2, cmd.icy1, cmd.icy2),
        Math.max(cmd.y1, cmd.y2, cmd.ocy1, cmd.ocy2, cmd.icy1, cmd.icy2),
      ];
    case "DrawPolygon": {
      if (cmd.points.length === 0) return [0, 0];
      const ys = cmd.points.map((p) => p[1]);
      return [Math.min(...ys), Math.max(...ys)];
    }
    case "SetOpacity":
      return [0, 0];
  }
}
