import type { LayoutContent, LayoutGroup, LayoutStaff, Part, PartDisplayInfo, Performer } from "@viritura/core";
import type { MenuItemDef } from "@viritura/ui";
import { type NodePath, type GroupPropertyUpdate, getNodeAt } from "./treeOps";
import { collectPartIdsInLayout } from "../../score/ScoreMutations";
import { partHasStringTuning } from "../../score/tablature";
import { doublingPartOnStaff } from "../../score/performerRoster";
import { SYMBOL_OPTIONS } from "./styles";
import { CHORD_SYMBOL_VISIBILITY_OPTIONS, type PartChordSymbolUpdate } from "./chordSymbolVisibility";
import { tablatureDisplayMenu, type StaffTablatureUpdate } from "./tablatureDisplay";

function getPartDisplayName(displayMap: Map<string, PartDisplayInfo>, partId: string): string {
  return displayMap.get(partId)?.displayName ?? partId;
}

export interface GroupContextMenuDeps {
  removeGroup: (path: NodePath) => void;
  updateGroupProp: GroupPropertyUpdate;
  setEditingGroup: (key: string | null) => void;
  setEditingGroupLabel: (label: string) => void;
}

export function buildGroupContextMenuItems(
  node: LayoutGroup,
  path: NodePath,
  deps: GroupContextMenuDeps,
): MenuItemDef[] {
  const { removeGroup, updateGroupProp, setEditingGroup, setEditingGroupLabel } = deps;
  const pathKey = path.join("-");
  return [
    {
      label: "Rename",
      action: () => {
        setEditingGroup(pathKey);
        setEditingGroupLabel(node.label ?? "");
      },
    },
    {
      label: "Symbol",
      children: SYMBOL_OPTIONS.map((opt) => ({
        label: opt.label,
        action: () => updateGroupProp(path, "symbol", opt.value),
        disabled: node.symbol === opt.value,
      })),
    },
    {
      label: "Group name",
      disabled: collectPartIdsInLayout(node.content).size <= 1,
      children: [
        {
          label: "Automatic",
          disabled: node.showGroupName === undefined,
          action: () => updateGroupProp(path, "showGroupName", undefined),
        },
        {
          label: "Hidden",
          disabled: node.showGroupName === false,
          action: () => updateGroupProp(path, "showGroupName", false),
        },
        {
          label: "Show",
          disabled: node.showGroupName === true,
          action: () => updateGroupProp(path, "showGroupName", true),
        },
      ],
    },
    { separator: true },
    { label: "Ungroup", action: () => removeGroup(path) },
  ];
}

export interface StaffContextMenuDeps {
  partIdToScoreIndex: Map<string, number>;
  onSelectScore: (i: number) => void;
  ungroupStaff: (path: NodePath) => void;
  sourceParts: readonly Part[];
  onPartUpdate?: (partId: string, updates: PartChordSymbolUpdate) => void;
  onAddDoubling?: (path: NodePath, instrumentId: string) => void;
  onRemoveDoubling?: (path: NodePath, sourceIndex: number) => void;
  onRemoveInstrument?: (partId: string) => void;
  /** The score currently shown in the Layouts panel. */
  selectedScoreIndex: number;
  /** True when the active score is a multi-staff conductor score (can shed a part). */
  activeScoreIsConductor: boolean;
  /** Remove the part from the active score's layout, keeping it in the document. */
  onRemoveInstrumentFromScore?: (scoreIndex: number, partId: string) => void;
  /** Open the Drum Kit editor for this part (only offered for percussion). */
  onEditDrumKit?: (partId: string) => void;
  /** True when the part is unpitched percussion (has a kit to edit). */
  isPercussionPartId?: (partId: string) => boolean;
  /** Open the String Tuning editor for this part (only offered for fretted parts). */
  onEditStringTuning?: (partId: string) => void;
  canEditStringTuningPartId?: (partId: string) => boolean;
  /** Remove this source part's tuning throughout the document. */
  onRemoveStringTuning?: (partId: string) => void;
  /** Choose notation, TAB, or both for this staff in the active score. */
  updateStaffTablature?: StaffTablatureUpdate;
  layoutContent: LayoutContent[];
  partDisplayMap: Map<string, PartDisplayInfo>;
  setDoublingStaffPath: (path: NodePath) => void;
  /** Performers in the document; only a source sharing one with another source is a removable doubling. */
  performers?: Performer[];
}

function chordSymbolVisibilityMenu(
  node: LayoutStaff,
  sourceParts: readonly Part[],
  displayMap: Map<string, PartDisplayInfo>,
  update: StaffContextMenuDeps["onPartUpdate"],
): MenuItemDef {
  const sourceIds = [...new Set(node.sources.map((source) => source.part))];
  const sources = sourceIds.map((id) => {
    const part = sourceParts.find((source) => source.id === id);
    const current = part?.chordSymbolVisibility ?? "auto";
    return {
      label: `${displayMap.get(id)?.displayName ?? part?.name ?? id} (${id})`,
      disabled: !part || !update,
      children: part
        ? CHORD_SYMBOL_VISIBILITY_OPTIONS.map(({ label, value }) => ({
            label,
            action: update ? () => update(id, { chordSymbolVisibility: value }) : undefined,
            disabled: !update || current === value,
          }))
        : undefined,
    };
  });
  return {
    label: "Chord Symbols",
    disabled: !update || sources.length === 0 || sources.every((source) => source.disabled),
    children: sources.length === 1 ? sources[0]?.children : sources,
  };
}

function partSetupMenuItems(
  partId: string,
  node: LayoutContent | undefined,
  deps: StaffContextMenuDeps,
): MenuItemDef[] {
  const { onEditDrumKit, isPercussionPartId, onEditStringTuning, canEditStringTuningPartId, onRemoveStringTuning } =
    deps;
  const items: MenuItemDef[] = [];
  if (onEditDrumKit && isPercussionPartId?.(partId)) {
    items.push({ label: "Edit Percussion Map", action: () => onEditDrumKit(partId) });
  }
  if (onEditStringTuning && canEditStringTuningPartId?.(partId)) {
    items.push({ label: "Edit String Tuning", action: () => onEditStringTuning(partId) });
  }
  if (
    onRemoveStringTuning &&
    canEditStringTuningPartId?.(partId) &&
    node?.type === "staff" &&
    node.sources.some((source) => source.part === partId) &&
    partHasStringTuning(deps.sourceParts.find((part) => part.id === partId))
  ) {
    const suffix = node.sources.some((source) => source.part !== partId)
      ? ` (${getPartDisplayName(deps.partDisplayMap, partId)})`
      : "";
    items.push({ label: `Remove String Tuning${suffix}`, action: () => onRemoveStringTuning(partId) });
  }
  return items;
}

export function buildStaffContextMenuItems(
  partId: string,
  path: NodePath,
  depth: number,
  deps: StaffContextMenuDeps,
): MenuItemDef[] {
  const {
    partIdToScoreIndex,
    onSelectScore,
    ungroupStaff,
    sourceParts,
    onPartUpdate,
    onAddDoubling,
    onRemoveDoubling,
    onRemoveInstrument,
    selectedScoreIndex,
    activeScoreIsConductor,
    onRemoveInstrumentFromScore,
    updateStaffTablature,
    layoutContent,
    partDisplayMap,
    setDoublingStaffPath,
  } = deps;
  const items: MenuItemDef[] = [];
  const scoreIndex = partIdToScoreIndex.get(partId);
  if (scoreIndex !== undefined) {
    items.push({ label: "Select Part", action: () => onSelectScore(scoreIndex) });
  }
  const node = getNodeAt(layoutContent, path);
  items.push(...partSetupMenuItems(partId, node, deps));
  if (node?.type === "staff") {
    items.push(chordSymbolVisibilityMenu(node, sourceParts, partDisplayMap, onPartUpdate));
    const tablature = tablatureDisplayMenu(node, path, sourceParts, updateStaffTablature);
    if (tablature) items.push(tablature);
  }
  if (depth > 0) {
    items.push({ label: "Move to Root", action: () => ungroupStaff(path) });
  }
  if (onAddDoubling) {
    if (items.length > 0) items.push({ separator: true });
    items.push({ label: "Add Doubling", action: () => setDoublingStaffPath(path) });
  }
  const doublings =
    node?.type === "staff"
      ? node.sources.flatMap((src, idx) =>
          doublingPartOnStaff({ performers: deps.performers }, node, idx) ? [{ src, idx }] : [],
        )
      : [];
  if (onRemoveDoubling && doublings.length > 0) {
    items.push({
      label: "Remove Doubling",
      children: doublings.map(({ src, idx }) => ({
        label: getPartDisplayName(partDisplayMap, src.part),
        action: () => onRemoveDoubling(path, idx),
      })),
    });
  }
  if (onRemoveInstrumentFromScore && activeScoreIsConductor && partId) {
    if (items.length > 0 && !items[items.length - 1]?.separator) items.push({ separator: true });
    items.push({
      label: "Remove from this Score",
      action: () => onRemoveInstrumentFromScore(selectedScoreIndex, partId),
    });
  }
  if (onRemoveInstrument && partId) {
    if (items.length > 0 && !items[items.length - 1]?.separator) items.push({ separator: true });
    items.push({ label: "Remove Instrument", action: () => onRemoveInstrument(partId) });
  }
  return items;
}
