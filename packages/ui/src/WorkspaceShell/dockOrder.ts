import type { PanelSide } from "../Panel/Panel";

export const WORKSPACE_STATUS_ID = "$status";

export type DockOrders = Readonly<Partial<Record<PanelSide, readonly string[]>>>;

export interface DockTarget {
  side: PanelSide;
  anchor?: { id: string; after: boolean };
}

export function orderDockItems(ids: readonly string[], saved: readonly string[] = []): string[] {
  const active = new Set(ids);
  return [...saved.filter((id) => active.delete(id)), ...ids.filter((id) => active.has(id))];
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
    if (moving === WORKSPACE_STATUS_ID) {
      return anchor?.after ? [...remaining, moving] : [moving, ...remaining];
    }

    const panels = remaining.filter((id) => id !== WORKSPACE_STATUS_ID);
    insertItem(panels, moving, anchor);
    if (!remaining.includes(WORKSPACE_STATUS_ID)) return panels;
    return statusInsideBottom ? [...panels, WORKSPACE_STATUS_ID] : [WORKSPACE_STATUS_ID, ...panels];
  }

  if (!anchor && moving === WORKSPACE_STATUS_ID) return [moving, ...remaining];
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

export function dockSteps(side: PanelSide, ids: readonly string[], id: string): DockStep[] {
  if (side === "bottom" && id === WORKSPACE_STATUS_ID) {
    const panel = ids.find((item) => item !== id);
    if (!panel) return [];
    const above = ids[0] === id;
    return [
      {
        label: above ? "Move above panels" : "Move below panels",
        direction: above ? "up" : "down",
        target: { side, anchor: { id: panel, after: above } },
      },
    ];
  }
  const neighbors = side === "bottom" ? ids.filter((item) => item !== WORKSPACE_STATUS_ID) : ids;
  const index = neighbors.indexOf(id);
  if (index < 0) return [];
  const earlier = neighbors[index - 1];
  const later = neighbors[index + 1];
  const edgeward: DockStepDirection = side === "right" ? "right" : "left";
  const scoreward: DockStepDirection = side === "right" ? "left" : "right";
  return [
    ...(earlier
      ? [
          {
            label: side === "bottom" ? "Move left in dock" : "Move toward edge",
            direction: edgeward,
            target: { side, anchor: { id: earlier, after: false } },
          },
        ]
      : []),
    ...(later
      ? [
          {
            label: side === "bottom" ? "Move right in dock" : "Move toward score",
            direction: scoreward,
            target: { side, anchor: { id: later, after: true } },
          },
        ]
      : []),
  ];
}
