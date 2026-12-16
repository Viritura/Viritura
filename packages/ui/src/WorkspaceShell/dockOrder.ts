import type { PanelSide } from "../Panel/Panel";

export const WORKSPACE_STATUS_ID = "$status";
export const WORKSPACE_TRANSPORT_ID = "$transport";
export type WorkspaceBarId = typeof WORKSPACE_STATUS_ID | typeof WORKSPACE_TRANSPORT_ID;

export function isWorkspaceBar(id: string): id is WorkspaceBarId {
  return id === WORKSPACE_STATUS_ID || id === WORKSPACE_TRANSPORT_ID;
}

export type WorkspaceChromeSlotId = "activity" | "navbar";

export type DockOrders = Readonly<Partial<Record<PanelSide, readonly string[]>>>;

export interface DockTarget {
  side: PanelSide;
  anchor?: { id: string; after: boolean };
  /** Targets the host outside the workspace, such as the app's activity bar. */
  slot?: WorkspaceChromeSlotId;
}

export function orderDockItems(ids: readonly string[], saved: readonly string[] = []): string[] {
  const active = new Set(ids);
  return [...saved.filter((id) => active.delete(id)), ...ids.filter((id) => active.has(id))];
}

export function mergeDockOrder(previous: readonly string[], visible: readonly string[], side: PanelSide): string[] {
  const active = new Set(visible);
  let next = 0;
  const merged = previous.map((id) => (active.has(id) ? (visible[next++] ?? id) : id));
  merged.push(...visible.slice(next));
  if (side !== "bottom" || !visible.some(isWorkspaceBar)) return merged;
  const inside = (visible.some((id) => !isWorkspaceBar(id)) ? visible : previous).findIndex(isWorkspaceBar) > 0;
  const panels = merged.filter((id) => !isWorkspaceBar(id));
  const bars = merged.filter(isWorkspaceBar);
  return inside ? [...panels, ...bars] : [...bars, ...panels];
}

export function reorderDockItems(
  ids: readonly string[],
  moving: string,
  { side, anchor }: DockTarget,
  statusInsideBottom: boolean,
): string[] {
  if (anchor?.id === moving) return [...ids];
  const remaining = ids.filter((id) => id !== moving);

  if (side === "bottom") {
    const panels = remaining.filter((id) => !isWorkspaceBar(id));
    const bars = remaining.filter(isWorkspaceBar);
    if (isWorkspaceBar(moving)) {
      if (anchor && isWorkspaceBar(anchor.id)) insertItem(bars, moving, anchor);
      else bars.push(moving);
      const inside = anchor && !isWorkspaceBar(anchor.id) ? anchor.after : statusInsideBottom;
      return inside ? [...panels, ...bars] : [...bars, ...panels];
    }

    insertItem(panels, moving, anchor);
    return statusInsideBottom ? [...panels, ...bars] : [...bars, ...panels];
  }

  const companion = remaining.find(isWorkspaceBar);
  if (isWorkspaceBar(moving) && companion && ids.includes(moving) && anchor && !isWorkspaceBar(anchor.id)) {
    const panels = remaining.filter((id) => !isWorkspaceBar(id));
    const index = panels.indexOf(anchor.id);
    panels.splice(index < 0 ? panels.length : index + Number(anchor.after), 0, ...ids.filter(isWorkspaceBar));
    return panels;
  }
  if (!isWorkspaceBar(moving) && anchor && isWorkspaceBar(anchor.id)) {
    const bars = remaining.filter(isWorkspaceBar);
    insertItem(remaining, moving, { ...anchor, id: (anchor.after ? bars.at(-1) : bars[0]) ?? anchor.id });
    return remaining;
  }
  if (!anchor && isWorkspaceBar(moving)) return [moving, ...remaining];
  insertItem(remaining, moving, anchor);
  return remaining;
}

function insertItem(ids: string[], moving: string, anchor: DockTarget["anchor"]) {
  const index = anchor ? ids.indexOf(anchor.id) : -1;
  ids.splice(index < 0 ? ids.length : index + Number(anchor?.after), 0, moving);
}

export type DockStepDirection = "up" | "down" | "left" | "right";

interface DockStep {
  label: string;
  direction: DockStepDirection;
  target: DockTarget;
}

function bottomBarSteps(ids: readonly string[], id: string): DockStep[] {
  const panel = ids.find((item) => !isWorkspaceBar(item));
  const above = isWorkspaceBar(ids[0] ?? "");
  const neighbor = ids.find((item) => item !== id && isWorkspaceBar(item));
  const first = neighbor !== undefined && ids.indexOf(id) < ids.indexOf(neighbor);
  const steps: DockStep[] = [];
  if (panel) {
    steps.push({
      label: above ? "Move above panels" : "Move below panels",
      direction: above ? "up" : "down",
      target: { side: "bottom", anchor: { id: panel, after: above } },
    });
  }
  if (neighbor) {
    steps.push({
      label: first ? "Move right in dock" : "Move left in dock",
      direction: first ? "right" : "left",
      target: { side: "bottom", anchor: { id: neighbor, after: first } },
    });
  }
  return steps;
}

export function dockSteps(side: PanelSide, ids: readonly string[], id: string): DockStep[] {
  if (side === "bottom" && isWorkspaceBar(id)) return bottomBarSteps(ids, id);
  const neighbors = side === "bottom" ? ids.filter((item) => !isWorkspaceBar(item)) : ids;
  const index = neighbors.indexOf(id);
  if (index < 0) return [];
  const earlier = neighbors[index - 1];
  const later = neighbors[index + 1];
  const steps: DockStep[] = [];
  if (isWorkspaceBar(id)) {
    const neighbor = isWorkspaceBar(earlier ?? "") ? earlier : isWorkspaceBar(later ?? "") ? later : undefined;
    if (neighbor) {
      const after = neighbor === later;
      steps.push({
        label: after ? "Move down in dock" : "Move up in dock",
        direction: after ? "down" : "up",
        target: { side, anchor: { id: neighbor, after } },
      });
    }
  }
  const before = isWorkspaceBar(id) && isWorkspaceBar(earlier ?? "") ? neighbors[index - 2] : earlier;
  const after = isWorkspaceBar(id) && isWorkspaceBar(later ?? "") ? neighbors[index + 2] : later;
  const edgeward: DockStepDirection = side === "right" ? "right" : "left";
  const scoreward: DockStepDirection = side === "right" ? "left" : "right";
  return [
    ...steps,
    ...(before
      ? [
          {
            label: side === "bottom" ? "Move left in dock" : "Move toward edge",
            direction: edgeward,
            target: { side, anchor: { id: before, after: false } },
          },
        ]
      : []),
    ...(after
      ? [
          {
            label: side === "bottom" ? "Move right in dock" : "Move toward score",
            direction: scoreward,
            target: { side, anchor: { id: after, after: true } },
          },
        ]
      : []),
  ];
}
