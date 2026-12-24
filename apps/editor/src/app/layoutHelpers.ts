import type { LayoutContent, LayoutStaff } from "@viritura/core";
import { collectPartIdsInLayout } from "../score/scoreMembership";

/** Get the staff node at a given path (searches the first layout that contains any content). */
export function getStaffNodeAt(layouts: { content: LayoutContent[] }[], path: number[]): LayoutStaff | undefined {
  for (const layout of layouts) {
    let current: LayoutContent[] = layout.content;
    for (let i = 0; i < path.length - 1; i++) {
      const node = current[path[i]!];
      if (!node || node.type !== "group") break;
      current = node.content;
    }
    const node = current[path[path.length - 1]!];
    if (node?.type === "staff") return node as LayoutStaff;
  }
  return undefined;
}

/** Collect all part IDs referenced in layout content. */
export function collectPartIds(content: LayoutContent[], ids: Set<string>): void {
  for (const id of collectPartIdsInLayout(content)) ids.add(id);
}
