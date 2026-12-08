import { hasEraseRect } from "./inkMask";
import type { RenderBounds } from "./renderCommandBounds";
import type { DisplayList } from "./wasm";

/** Null means that no safe segment correspondence exists. */
export function changedLayerBounds(previous: DisplayList, current: DisplayList): RenderBounds[] | null {
  const oldLayers = previous.retainedRenderLayers;
  const newLayers = current.retainedRenderLayers;
  if (
    !oldLayers ||
    !newLayers ||
    oldLayers.length !== newLayers.length ||
    previous.width !== current.width ||
    previous.height !== current.height ||
    JSON.stringify(previous.pages) !== JSON.stringify(current.pages)
  ) {
    return null;
  }
  const dirty: RenderBounds[] = [];
  for (let index = 0; index < newLayers.length; index++) {
    const old = oldLayers[index]!;
    const next = newLayers[index]!;
    const oldCommands = old.displayList.commands;
    const nextCommands = next.displayList.commands;
    // Erase frames can reorder ink across segment boundaries when flattened.
    if (hasEraseRect(oldCommands) || hasEraseRect(nextCommands)) return null;
    if (oldCommands === nextCommands) continue;
    // A changed opacity can affect later layers outside this layer's bounds.
    if (JSON.stringify(old.stateCommands) !== JSON.stringify(next.stateCommands)) return null;
    if (old.bounds) dirty.push(old.bounds);
    if (next.bounds) dirty.push(next.bounds);
  }
  return dirty;
}

/** Clip engine-space dirty ink to each paper sheet before adding stack gaps. */
export function stackedDirtyBounds(
  bounds: readonly RenderBounds[],
  displayList: DisplayList,
  gap: number,
): RenderBounds[] {
  if (!displayList.pages?.length) return [...bounds];
  const result: RenderBounds[] = [];
  for (const bound of bounds) {
    for (const [index, page] of displayList.pages.entries()) {
      const y = Math.max(bound.y, page.yOffset);
      const y2 = Math.min(bound.y2, page.yOffset + page.height);
      if (y > y2) continue;
      result.push({ ...bound, y: y + index * gap, y2: y2 + index * gap });
    }
  }
  return result;
}
