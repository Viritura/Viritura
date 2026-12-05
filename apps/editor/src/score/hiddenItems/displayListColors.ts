import type { DisplayList, RenderCommand } from "@viritura/renderer";
import { composeCommandBounds, hasEraseRect } from "@viritura/renderer";

/** Colors must depend only on the command type and element ID. */
type ElementColor = (command: RenderCommand, elementId: string) => string | undefined;
type RetainedRenderLayer = NonNullable<DisplayList["retainedRenderLayers"]>[number];
type ElementIds = NonNullable<DisplayList["elementIds"]>;

/**
 * A replacement callback that agrees with `from` for every element except
 * `changedIds`. Layers without those elements keep their colored commands.
 */
export interface ColorTransition {
  from: ElementColor;
  changedIds: ReadonlySet<string>;
}

interface ColoredLayer {
  elementIds: DisplayList["elementIds"];
  commandCount: number;
  commands: RenderCommand[];
}

interface ColorPlan {
  commandCount: number;
  indices: number[];
  types: RenderCommand["type"][];
  colors: string[];
}

const coloredLayers = new WeakMap<ElementColor, WeakMap<RenderCommand[], ColoredLayer>>();
const colorPlans = new WeakMap<ElementColor, WeakMap<ElementIds, ColorPlan>>();
const measurePrefixes = new WeakMap<ElementIds, Set<string>>();

/** Recolor immutable commands. Stable callbacks allow retained layers to reuse their colors. */
export function colorDisplayListElements(
  displayList: DisplayList,
  colorForElement: ElementColor,
  transition?: ColorTransition,
): DisplayList {
  const colored: DisplayList = { ...displayList };
  applyColors(colored, displayList, colorForElement, transition);
  const finalizeRetainedFrame = displayList.finalizeRetainedFrame;
  if (finalizeRetainedFrame) {
    Object.defineProperty(colored, "finalizeRetainedFrame", {
      configurable: true,
      writable: true,
      value: () => {
        finalizeRetainedFrame();
        Object.assign(colored, displayList);
        delete colored.finalizeRetainedFrame;
        applyColors(colored, displayList, colorForElement, transition);
      },
    });
  }
  return colored;
}

function cacheFor<K extends object, V>(caches: WeakMap<ElementColor, WeakMap<K, V>>, color: ElementColor) {
  let cache = caches.get(color);
  if (!cache) {
    cache = new WeakMap();
    caches.set(color, cache);
  }
  return cache;
}

function validColoredLayer(cached: ColoredLayer | undefined, list: DisplayList): ColoredLayer | undefined {
  return cached && cached.elementIds === list.elementIds && cached.commandCount === list.commands.length
    ? cached
    : undefined;
}

function applyColors(
  target: DisplayList,
  source: DisplayList,
  colorForElement: ElementColor,
  transition: ColorTransition | undefined,
): void {
  if (!source.retainedRenderLayers) {
    target.commands = colorCommands(source, colorForElement);
    return;
  }
  const layerCache = cacheFor(coloredLayers, colorForElement);
  const retainedRenderLayers = source.retainedRenderLayers.map((layer) => {
    const list = layer.displayList;
    let cached = validColoredLayer(layerCache.get(list.commands), list);
    if (!cached && transition && !containsChangedIds(list.elementIds, transition.changedIds)) {
      cached = validColoredLayer(coloredLayers.get(transition.from)?.get(list.commands), list);
    }
    if (!cached) {
      const commands = colorCommands(list, colorForElement, transition);
      if (commands !== list.commands) composeCommandBounds(commands, [list.commands]);
      cached = { elementIds: list.elementIds, commandCount: list.commands.length, commands };
    }
    layerCache.set(list.commands, cached);
    if (cached.commands === list.commands) return layer;
    return { ...layer, displayList: { ...list, commands: cached.commands } };
  });
  Object.defineProperty(target, "retainedRenderLayers", {
    configurable: true,
    writable: true,
    value: retainedRenderLayers,
  });
  target.commands = colorFlattenedCommands(source, retainedRenderLayers, colorForElement);
}

/**
 * The flattened list is the in-order concatenation of its retained layers
 * unless knockout frames were reordered, so recolored layers are copied into
 * their ranges instead of rescanning every command.
 */
function colorFlattenedCommands(
  source: DisplayList,
  coloredLayers: readonly RetainedRenderLayer[],
  colorForElement: ElementColor,
): RenderCommand[] {
  const sourceLayers = source.retainedRenderLayers!;
  const flattened = source.commands;
  // Deferred retained frames publish their flattened stores on finalization.
  if (flattened.length === 0) return flattened;
  if (coloredLayers.every((layer, index) => layer === sourceLayers[index])) return flattened;
  let length = 0;
  for (const layer of sourceLayers) {
    if (hasEraseRect(layer.displayList.commands)) return colorCommands(source, colorForElement);
    length += layer.displayList.commands.length;
  }
  if (length !== flattened.length) return colorCommands(source, colorForElement);
  const colored = flattened.slice();
  let offset = 0;
  for (let index = 0; index < coloredLayers.length; index++) {
    const commands = coloredLayers[index]!.displayList.commands;
    if (coloredLayers[index] !== sourceLayers[index]) {
      for (let i = 0; i < commands.length; i++) colored[offset + i] = commands[i]!;
    }
    offset += commands.length;
  }
  composeCommandBounds(
    colored,
    coloredLayers.map((layer) => layer.displayList.commands),
  );
  return colored;
}

/** `p<part>/m<measure>` scope of an element ID, or null when it has none. */
function measurePrefix(id: string): string | null {
  const first = id.indexOf("/");
  const second = first < 0 ? -1 : id.indexOf("/", first + 1);
  return second < 0 ? null : id.slice(0, second);
}

function containsChangedIds(elementIds: DisplayList["elementIds"], changedIds: ReadonlySet<string>): boolean {
  if (!elementIds) return false;
  let prefixes = measurePrefixes.get(elementIds);
  if (!prefixes) {
    prefixes = new Set();
    for (const id of elementIds) {
      const prefix = id ? measurePrefix(id) : null;
      if (prefix) prefixes.add(prefix);
    }
    measurePrefixes.set(elementIds, prefixes);
  }
  for (const id of changedIds) {
    const prefix = measurePrefix(id);
    if (prefix === null || prefixes.has(prefix)) return true;
  }
  return false;
}

function validPlan(plan: ColorPlan | undefined, commands: readonly RenderCommand[]): ColorPlan | undefined {
  return plan &&
    plan.commandCount === commands.length &&
    plan.indices.every((index, k) => commands[index]?.type === plan.types[k])
    ? plan
    : undefined;
}

/**
 * Plans are keyed by the ID store, so every translated copy of a segment
 * reapplies its colors without consulting the callback again.
 */
function colorPlanFor(
  displayList: DisplayList,
  colorForElement: ElementColor,
  transition?: ColorTransition,
): ColorPlan | null {
  const { commands, elementIds } = displayList;
  if (!elementIds) return null;
  const plans = cacheFor(colorPlans, colorForElement);
  let plan = validPlan(plans.get(elementIds), commands);
  if (!plan && transition && !containsChangedIds(elementIds, transition.changedIds)) {
    plan = validPlan(colorPlans.get(transition.from)?.get(elementIds), commands);
  }
  if (!plan) {
    plan = { commandCount: commands.length, indices: [], types: [], colors: [] };
    for (let index = 0; index < commands.length; index++) {
      const command = commands[index]!;
      const id = elementIds[index];
      if (!id || !("color" in command)) continue;
      const color = colorForElement(command, id);
      if (!color) continue;
      plan.indices.push(index);
      plan.types.push(command.type);
      plan.colors.push(color);
    }
  }
  plans.set(elementIds, plan);
  return plan;
}

function colorCommands(
  displayList: DisplayList,
  colorForElement: ElementColor,
  transition?: ColorTransition,
): RenderCommand[] {
  const { commands } = displayList;
  const plan = colorPlanFor(displayList, colorForElement, transition);
  if (!plan || plan.indices.length === 0) return commands;
  const colored = commands.slice();
  for (let k = 0; k < plan.indices.length; k++) {
    const index = plan.indices[k]!;
    colored[index] = { ...commands[index]!, color: plan.colors[k]! } as RenderCommand;
  }
  return colored;
}
