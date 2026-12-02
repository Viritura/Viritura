import type { LayoutContent } from "./layout";

/** Collect part IDs referenced by staff sources in a layout tree. */
export function collectLayoutParts(content: readonly LayoutContent[]): Set<string> {
  const parts = new Set<string>();
  for (const node of content) {
    if (node.type === "staff") {
      for (const source of node.sources) parts.add(source.part);
    } else {
      for (const part of collectLayoutParts(node.content)) parts.add(part);
    }
  }
  return parts;
}
