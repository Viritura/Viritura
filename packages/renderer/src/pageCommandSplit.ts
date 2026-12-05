/**
 * Split a page-mode display list into per-page command slices, keeping
 * cross-page geometry on every page it crosses.
 */

import type { DisplayList, PageLayout, RenderCommand } from "./wasm";
import { renderCommandBounds } from "./renderCommandBounds";
import { hasEraseRect } from "./inkMask";

interface CommandPartition {
  geometry: string;
  count: number;
  pages: RenderCommand[][];
}

interface PagePartition {
  sources: RenderCommand[][];
  commands: RenderCommand[];
}

interface FrameSplit {
  commands: RenderCommand[];
  count: number;
  pages: PageLayout[];
  result: PageCommands[];
}

interface PageCommands {
  commands: RenderCommand[];
  layout: PageLayout;
}

const commandPartitions = new WeakMap<RenderCommand[], CommandPartition>();
// The frame paint and the tile cache both split each published frame.
const frameSplits = new WeakMap<DisplayList, FrameSplit>();
let previousGeometry = "";
let previousPages: PagePartition[] = [];

function partitionCommands(commands: RenderCommand[], pages: PageLayout[], geometry: string): RenderCommand[][] {
  const cached = commandPartitions.get(commands);
  if (cached && cached.geometry === geometry && cached.count === commands.length) return cached.pages;
  const partitions: RenderCommand[][] = pages.map(() => []);
  for (const command of commands) {
    const [minY, maxY] = getCommandYRange(command);
    let assigned = false;
    for (const [index, page] of pages.entries()) {
      if (maxY >= page.yOffset && minY < page.yOffset + page.height) {
        partitions[index]!.push(command);
        assigned = true;
      }
    }
    if (!assigned) partitions[0]!.push(command);
  }
  commandPartitions.set(commands, { geometry, count: commands.length, pages: partitions });
  return partitions;
}

/**
 * Split a DisplayList into per-page command arrays using the pages metadata.
 * Commands are assigned to a page based on their y-coordinate falling within
 * the page's yOffset..yOffset+height range.
 */
export function splitCommandsByPage(displayList: DisplayList): PageCommands[] {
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

  const cachedFrame = frameSplits.get(displayList);
  if (
    cachedFrame &&
    cachedFrame.pages === pages &&
    cachedFrame.commands === displayList.commands &&
    cachedFrame.count === displayList.commands.length
  ) {
    return cachedFrame.result;
  }

  const geometry = JSON.stringify(pages.map((page) => [page.yOffset, page.height]));
  const layers = displayList.retainedRenderLayers;
  // Knockouts can move across segment boundaries during frame normalization.
  const sources =
    layers && !layers.some((layer) => hasEraseRect(layer.displayList.commands))
      ? layers.map((layer) => layer.displayList.commands)
      : [displayList.commands];
  const partitions = sources.map((commands) => partitionCommands(commands, pages, geometry));
  const nextPages = pages.map((_, index): PagePartition => {
    const sources = partitions.map((partition) => partition[index]!).filter((commands) => commands.length > 0);
    const old = previousGeometry === geometry ? previousPages[index] : undefined;
    if (old && old.sources.length === sources.length && sources.every((commands, i) => commands === old.sources[i])) {
      return old;
    }
    return { sources, commands: sources.flat() };
  });
  previousGeometry = geometry;
  previousPages = nextPages;
  const result = pages.map((layout, index) => ({ commands: nextPages[index]!.commands, layout }));
  frameSplits.set(displayList, {
    commands: displayList.commands,
    count: displayList.commands.length,
    pages,
    result,
  });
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
