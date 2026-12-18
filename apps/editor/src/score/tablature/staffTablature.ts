import type { LayoutContent, LayoutSource, TablatureDisplay } from "@viritura/core";
import { hasDefaultStringTuning } from "@viritura/notation-controls";

/**
 * A newly created fretted catalog instrument pairs notation with TAB. Parts
 * that already exist keep their own choice, so imported tunings stay
 * notation-only until the musician asks for TAB.
 */
export function seedStaffTablature(node: LayoutContent, instrumentId: string | undefined): LayoutContent {
  if (node.type !== "staff" || !hasDefaultStringTuning(instrumentId)) return node;
  return { ...node, tablature: "both" };
}

function sourceKey(source: LayoutSource): string {
  return `${source.part}\u0000${source.staff ?? 1}`;
}

function collectChoices(
  content: readonly LayoutContent[],
  out: Map<string, TablatureDisplay | undefined>,
): Map<string, TablatureDisplay | undefined> {
  for (const node of content) {
    if (node.type === "group") collectChoices(node.content, out);
    else if (node.sources.length === 1) out.set(sourceKey(node.sources[0]!), node.tablature);
  }
  return out;
}

/**
 * Restore each single-source staff's TAB choice from the layout content it
 * was regenerated from. Staves for parts absent from `previous` keep the
 * value they were built with.
 */
export function carryStaffTablature(
  rebuilt: readonly LayoutContent[],
  previous: readonly LayoutContent[] | undefined,
): LayoutContent[] {
  const choices = collectChoices(previous ?? [], new Map());
  if (choices.size === 0) return [...rebuilt];
  const apply = (content: readonly LayoutContent[]): LayoutContent[] =>
    content.map((node) => {
      if (node.type === "group") return { ...node, content: apply(node.content) };
      const key = node.sources.length === 1 ? sourceKey(node.sources[0]!) : undefined;
      if (key === undefined || !choices.has(key)) return node;
      const { tablature: _rebuilt, ...rest } = node;
      const choice = choices.get(key);
      return choice ? { ...rest, tablature: choice } : rest;
    });
  return apply(rebuilt);
}
