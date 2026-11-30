import type { DisplayList, RenderCommand } from "@viritura/renderer";

type ElementColor = (command: RenderCommand, elementId: string) => string | undefined;

/** Recolor immutable commands, including deferred patch-frame layers used by Horizon painting. */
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
  const retainedRenderLayers = source.retainedRenderLayers.map((layer) => {
    const commands = colorCommands(layer.displayList, colorForElement);
    if (commands === layer.displayList.commands) return layer;
    return { ...layer, displayList: { ...layer.displayList, commands } };
  });
  Object.defineProperty(target, "retainedRenderLayers", {
    configurable: true,
    writable: true,
    value: retainedRenderLayers,
  });
}

function colorCommands(displayList: DisplayList, colorForElement: ElementColor): RenderCommand[] {
  let changed = false;
  const commands = displayList.commands.map((command, index) => {
    const color = colorForElement(command, displayList.elementIds?.[index] ?? "");
    if (!color || !("color" in command)) return command;
    changed = true;
    return { ...command, color };
  });
  return changed ? commands : displayList.commands;
}
