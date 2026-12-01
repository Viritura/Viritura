import type { DisplayList, RenderCommand } from "@viritura/renderer";

type ElementColor = (command: RenderCommand, elementId: string) => string | undefined;

interface ColoredLayer {
  elementIds: DisplayList["elementIds"];
  commandCount: number;
  commands: RenderCommand[];
}

const coloredLayers = new WeakMap<ElementColor, WeakMap<RenderCommand[], ColoredLayer>>();

/** Recolor immutable commands. Stable callbacks allow retained layers to reuse their colors. */
export function colorDisplayListElements(displayList: DisplayList, colorForElement: ElementColor): DisplayList {
  const colored: DisplayList = { ...displayList };
  applyColors(colored, displayList, colorForElement);
  const finalizeRetainedFrame = displayList.finalizeRetainedFrame;
  if (finalizeRetainedFrame) {
    Object.defineProperty(colored, "finalizeRetainedFrame", {
      configurable: true,
      writable: true,
      value: () => {
        finalizeRetainedFrame();
        Object.assign(colored, displayList);
        delete colored.finalizeRetainedFrame;
        applyColors(colored, displayList, colorForElement);
      },
    });
  }
  return colored;
}

function applyColors(target: DisplayList, source: DisplayList, colorForElement: ElementColor): void {
  target.commands = colorCommands(source, colorForElement);
  if (!source.retainedRenderLayers) return;
  let cache = coloredLayers.get(colorForElement);
  if (!cache) {
    cache = new WeakMap();
    coloredLayers.set(colorForElement, cache);
  }
  const layerCache = cache;
  const retainedRenderLayers = source.retainedRenderLayers.map((layer) => {
    const list = layer.displayList;
    const cached = layerCache.get(list.commands);
    let commands: RenderCommand[];
    if (cached && cached.elementIds === list.elementIds && cached.commandCount === list.commands.length) {
      commands = cached.commands;
    } else {
      commands = colorCommands(list, colorForElement);
      layerCache.set(list.commands, { elementIds: list.elementIds, commandCount: list.commands.length, commands });
    }
    if (commands === list.commands) return layer;
    return { ...layer, displayList: { ...list, commands } };
  });
  Object.defineProperty(target, "retainedRenderLayers", {
    configurable: true,
    writable: true,
    value: retainedRenderLayers,
  });
}

function colorCommands(displayList: DisplayList, colorForElement: ElementColor): RenderCommand[] {
  const { commands, elementIds } = displayList;
  if (!elementIds) return commands;
  let colored = commands;
  for (let index = 0; index < commands.length; index++) {
    const command = commands[index]!;
    const id = elementIds[index];
    if (!id || !("color" in command)) continue;
    const color = colorForElement(command, id);
    if (!color) continue;
    if (colored === commands) colored = commands.slice();
    colored[index] = { ...command, color };
  }
  return colored;
}
