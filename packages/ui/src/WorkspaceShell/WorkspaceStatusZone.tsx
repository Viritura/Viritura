import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import type { PanelSide } from "../Panel/Panel";
import type { BarPlacement, WorkspaceChromeSlot } from "./chromeSlots";
import { DockControl } from "./DockControl";
import { BOTTOM_DROP_ZONE, DOCK_SIDES, type DockDragPreview, type DockDropContext } from "./dockDrop";
import type { layoutPanels } from "./dockLayout";
import {
  dockSteps,
  isWorkspaceBar,
  WORKSPACE_STATUS_ID,
  WORKSPACE_TRANSPORT_ID,
  type DockTarget,
  type WorkspaceBarId,
} from "./dockOrder";
import { StatusDock } from "./statusDock";
import type { DockControlProps } from "./useDockDrag";
import styles from "./WorkspaceShell.module.css";

interface WorkspaceStatusZoneProps {
  id: WorkspaceBarId;
  side: PanelSide;
  hosted?: boolean;
  visible: boolean;
  dock?: Omit<DockControlProps, "id" | "label">;
  children: ReactNode;
}

function WorkspaceStatusZone({ id, side, hosted, visible, dock, children }: WorkspaceStatusZoneProps) {
  const status = id === WORKSPACE_STATUS_ID;
  return (
    <div
      className={hosted ? styles.statusSlotZone : styles.barZone}
      data-workspace-status-zone={status ? "" : undefined}
      data-workspace-transport-zone={status ? undefined : ""}
      data-bar-visible={visible ? "" : undefined}
      data-dock-item={id}
      data-side={side}
    >
      {dock ? (
        <div
          className={styles.barContent}
          data-workspace-bar-content
          data-workspace-status-content={status ? "" : undefined}
        >
          <DockControl id={id} label={status ? "status bar" : "transport controls"} {...dock} />
          <StatusDock.Provider value={side}>{children}</StatusDock.Provider>
        </div>
      ) : (
        children
      )}
    </div>
  );
}

interface WorkspaceBarsProps {
  layout: ReturnType<typeof layoutPanels>;
  slots: readonly WorkspaceChromeSlot[];
  status: BarPlacement;
  transport: BarPlacement;
  onMove?: (id: WorkspaceBarId, target: DockTarget) => void;
  onPreview: (preview: DockDragPreview | null) => void;
  dropContext: () => DockDropContext;
}

export function WorkspaceBars({
  layout,
  slots,
  status,
  transport,
  onMove,
  onPreview,
  dropContext,
}: WorkspaceBarsProps) {
  const bars = { [WORKSPACE_STATUS_ID]: status, [WORKSPACE_TRANSPORT_ID]: transport };
  const renderBar = (id: WorkspaceBarId) => {
    const { content, side, host, visible } = bars[id];
    return (
      <WorkspaceStatusZone
        key={id}
        id={id}
        side={host?.side ?? side}
        hosted={Boolean(host)}
        visible={Boolean(host) || visible}
        dock={
          onMove && {
            side,
            steps: host ? [] : dockSteps(side, layout.orders[side], id),
            onMove: (target) => onMove(id, target),
            onPreview,
            dropContext,
            slots: slots.map(({ id: slot, side, label, bars }) => ({
              label,
              side,
              current: bars.includes(id),
              onSelect: () => onMove(id, { side, slot }),
            })),
          }
        }
      >
        {content}
      </WorkspaceStatusZone>
    );
  };
  return (
    <>
      {DOCK_SIDES.filter((side) => layout.rails[side] > 0).map((side) => (
        <div
          key={side}
          className={styles.statusZone}
          data-workspace-bar-rail
          data-side={side}
          style={layout.barStyles[side]}
        >
          {layout.orders[side].filter(isWorkspaceBar).map(renderBar)}
        </div>
      ))}
      {status.host && status.content != null && createPortal(renderBar(WORKSPACE_STATUS_ID), status.host.element)}
      {transport.host &&
        transport.content != null &&
        transport.visible &&
        createPortal(renderBar(WORKSPACE_TRANSPORT_ID), transport.host.element)}
    </>
  );
}

/** Highlights the docks the dragged item can land in, plus the insertion point. */
export function DockDropPreviews({ preview }: { preview: DockDragPreview }) {
  const { drop } = preview;
  const lands = (side: PanelSide, target?: DockTarget) => target?.side === side && !target.slot;
  return (
    <>
      {DOCK_SIDES.filter((side) => side !== preview.from || (lands(side, drop?.target) && !drop?.marker)).map(
        (side) => (
          <div
            key={side}
            className={styles.dropPreview}
            data-workspace-drop-preview
            data-side={side}
            data-active={lands(side, drop?.target) ? "" : undefined}
            style={side === "bottom" ? BOTTOM_DROP_ZONE : undefined}
            aria-hidden
          />
        ),
      )}
      {drop?.marker && (
        <div
          className={styles.dropPreview}
          data-workspace-drop-preview
          data-side={drop.target.side}
          data-insertion
          style={drop.marker}
          aria-hidden
        />
      )}
    </>
  );
}
