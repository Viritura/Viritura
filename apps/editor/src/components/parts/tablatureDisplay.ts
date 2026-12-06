import type { LayoutContent, LayoutStaff, Part, TablatureDisplay } from "@viritura/core";
import type { MenuItemDef } from "@viritura/ui";
import { partHasStringTuning } from "../../score/tablature";
import { cloneContent, getNodeAt, type NodePath } from "./treeOps";

/** Set (or clear, with undefined) a layout staff's tablature presentation. */
export type StaffTablatureUpdate = (path: NodePath, value: TablatureDisplay | undefined) => void;

const TABLATURE_DISPLAY_OPTIONS: readonly { value: TablatureDisplay | undefined; label: string }[] = [
  { value: undefined, label: "Automatic" },
  { value: "notation", label: "Notation only" },
  { value: "tab", label: "TAB only" },
  { value: "both", label: "Notation and TAB" },
];

export function setStaffTablature(
  content: LayoutContent[],
  path: NodePath,
  value: TablatureDisplay | undefined,
): LayoutContent[] {
  const current = getNodeAt(content, path);
  if (current?.type !== "staff" || current.tablature === value) return content;
  const tree = cloneContent(content);
  const node = getNodeAt(tree, path) as LayoutStaff;
  if (value === undefined) delete node.tablature;
  else node.tablature = value;
  return tree;
}

/**
 * Per-layout choice between notation, TAB, or both, offered only when a
 * source part has a string tuning. Each score keeps its own choice, so a part
 * can be duplicated into TAB-only and notation-only variants.
 */
export function tablatureDisplayMenu(
  node: LayoutStaff,
  path: NodePath,
  sourceParts: readonly Part[],
  update: StaffTablatureUpdate | undefined,
): MenuItemDef | null {
  const tuned = node.sources.some((s) => partHasStringTuning(sourceParts.find((p) => p.id === s.part)));
  if (!tuned) return null;
  return {
    label: "Tablature",
    disabled: !update,
    children: TABLATURE_DISPLAY_OPTIONS.map(({ value, label }) => ({
      label,
      action: update ? () => update(path, value) : undefined,
      disabled: !update || node.tablature === value,
    })),
  };
}
