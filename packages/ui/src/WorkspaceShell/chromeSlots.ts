import { useLayoutEffect, useState, type ReactNode, type RefObject } from "react";
import type { PanelSide } from "../Panel/Panel";
import type { DockDragPreview } from "./dockDrop";
import { isWorkspaceBar, type WorkspaceBarId, type WorkspaceChromeSlotId } from "./dockOrder";

/** App chrome that can host one or more bars outside the workspace. */
export interface WorkspaceChromeSlot {
  id: WorkspaceChromeSlotId;
  element: HTMLElement;
  side: PanelSide;
  label: string;
  bars: readonly WorkspaceBarId[];
}

export interface BarPlacement {
  content: ReactNode;
  side: PanelSide;
  host: WorkspaceChromeSlot | undefined;
  visible: boolean;
}

export function resolveBarPlacement(
  slots: readonly WorkspaceChromeSlot[],
  id: WorkspaceBarId,
  side: PanelSide = "bottom",
  content: ReactNode,
  visible: boolean,
  peek = false,
) {
  const host = slots.find(({ bars }) => bars.includes(id));
  const edge = content != null && !host && (visible || peek) ? side : undefined;
  return { content, side, host, visible, edge };
}

const EMPTY_SLOTS: readonly WorkspaceChromeSlot[] = [];

export function useWorkspaceChromeSlots(
  shell: RefObject<HTMLElement | null>,
  candidates: readonly WorkspaceChromeSlot[] | undefined,
  preview: DockDragPreview | null,
): readonly WorkspaceChromeSlot[] {
  const [visible, setVisible] = useState(false);
  const enabled = Boolean(candidates?.length);
  useLayoutEffect(() => {
    const element = shell.current;
    if (!element || !enabled) return;
    const measure = () => setVisible(element.getClientRects().length > 0);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [shell, enabled]);
  // Inactive modes can stay mounted under display:none. Only the visible shell owns the shared hosts.
  const slots = (visible && candidates) || EMPTY_SLOTS;
  useLayoutEffect(() => {
    if (!preview || !isWorkspaceBar(preview.moving)) return;
    const moving = preview.moving;
    const destinations = slots.filter((slot) => !slot.bars.includes(moving));
    for (const { id, element } of destinations) {
      element.dataset.barDrop = preview.drop?.target.slot === id ? "active" : "available";
    }
    return () => {
      for (const { element } of destinations) delete element.dataset.barDrop;
    };
  }, [preview, slots]);
  return slots;
}
