import { useRef, useState, type CSSProperties } from "react";
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
  type Modifier,
} from "@dnd-kit/core";
import {
  SortableContext,
  horizontalListSortingStrategy,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { Ellipsis, ListChecks, Pin, Settings } from "lucide-react";
import {
  ContextMenu,
  DockMoveMenu,
  IconButton,
  ListRow,
  useDockGripDrag,
  type ContextMenuState,
  type PanelSide,
} from "@viritura/ui";
import { AccountButton } from "../auth";
import { LiveActivityButton } from "../live/LiveActivityButton";
import { McpActivityButton } from "../mcpSession";
import { useActivityBarLayoutStore } from "../store/activityBarLayoutStore";
import { resolveActivityBarItems, useActivityBarItemsStore } from "../store/activityBarItemsStore";
import { openSettings } from "./SettingsDialog";
import { ActivityBarItem } from "./ActivityBarItem";
import { ActivityRailPopover } from "./ActivityRailPopover";
import type { ActivityDefinition, ActivityView } from "./activityRegistry";
import styles from "./ActivityBar.module.css";

export type { ActivityView } from "./activityRegistry";

const restrictToHorizontalAxis: Modifier = ({ transform }) => ({ ...transform, y: 0 });
const restrictToVerticalAxis: Modifier = ({ transform }) => ({ ...transform, x: 0 });

interface ActivityOverflowProps {
  activities: readonly ActivityDefinition[];
  side: PanelSide;
  onSelect: (view: ActivityView) => void;
  onPin: (view: ActivityView) => void;
}

function ActivityOverflow({ activities, side, onSelect, onPin }: ActivityOverflowProps) {
  const [open, setOpen] = useState(false);
  if (activities.length === 0) return null;
  return (
    <ActivityRailPopover
      open={open}
      onOpenChange={setOpen}
      label="More activities"
      panelLabel="More activities"
      active={open}
      icon={<Ellipsis size={20} aria-hidden="true" />}
      side={side === "left" ? "right" : side === "right" ? "left" : "top"}
      popoverClassName={styles.overflowPanel}
    >
      {activities.map(({ view, label, icon: Icon }) => (
        <div key={view} className={styles.overflowRow}>
          <ListRow
            leading={<Icon size={16} aria-hidden="true" />}
            onClick={() => {
              setOpen(false);
              onSelect(view);
            }}
          >
            {label}
          </ListRow>
          <IconButton
            size="sm"
            variant="ghost"
            tooltip={`Pin ${label} to activity bar`}
            onClick={() => {
              setOpen(false);
              onPin(view);
            }}
          >
            <Pin size={16} aria-hidden="true" />
          </IconButton>
        </div>
      ))}
    </ActivityRailPopover>
  );
}

interface ActivityBarProps {
  hidden?: boolean;
  side: PanelSide;
  onSideChange: (side: PanelSide) => void;
  activeView: ActivityView;
  onViewChange: (view: ActivityView) => void;
  settingsOpen?: boolean;
  onToggleSettings?: () => void;
  onOpenAccountSettings: () => void;
  /** Starts loading an activity's code before it is opened (hover/focus). */
  onPreloadView?: (view: ActivityView) => void;
}

export function ActivityBar({
  hidden = false,
  side,
  onSideChange,
  activeView,
  onViewChange,
  settingsOpen = false,
  onToggleSettings,
  onOpenAccountSettings,
  onPreloadView,
}: ActivityBarProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuPosition, setMenuPosition] = useState<{ x: number; y: number }>();
  const [itemMenu, setItemMenu] = useState<ContextMenuState | null>(null);
  const setStatusSlot = useActivityBarLayoutStore((state) => state.setStatusSlot);
  const order = useActivityBarItemsStore((state) => state.order);
  const hiddenViews = useActivityBarItemsStore((state) => state.hidden);
  const setPinned = useActivityBarItemsStore((state) => state.setPinned);
  const moveActivity = useActivityBarItemsStore((state) => state.moveActivity);
  const items = resolveActivityBarItems(order, hiddenViews);
  const hiddenItems = items.filter((item) => !item.pinned).map((item) => item.definition);
  const pinnedViews = items.filter((item) => item.pinned).map((item) => item.definition.view);
  const sortSensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const horizontal = side === "bottom";
  const openCustomize = () => openSettings("activity-bar");

  function handleSortEnd({ active, over }: DragEndEvent) {
    if (over) moveActivity(active.id, over.id);
  }

  function openItemMenu(x: number, y: number, view: ActivityView, pinned: boolean) {
    setItemMenu({
      x,
      y,
      items: [
        pinned
          ? { label: "Unpin from activity bar", action: () => setPinned(view, false) }
          : { label: "Pin to activity bar", action: () => setPinned(view, true) },
        { separator: true },
        { label: "Customize activity bar", action: openCustomize },
      ],
    });
  }

  function getTarget(x: number, y: number): PanelSide | null {
    const bounds = ref.current?.closest<HTMLElement>("[data-app-row]")?.getBoundingClientRect();
    if (!bounds) return null;
    const edges: readonly [PanelSide, number][] = [
      ["left", x - bounds.left],
      ["right", bounds.right - x],
      ["bottom", bounds.bottom - y],
    ];
    const nearest = edges.reduce((best, edge) => (edge[1] < best[1] ? edge : best));
    return nearest[1] <= 88 ? nearest[0] : null;
  }

  function clearDrag() {
    const row = ref.current?.closest<HTMLElement>("[data-app-row]");
    if (row) delete row.dataset.dockTarget;
    setOffset({ x: 0, y: 0 });
  }

  const { dragging, dragProps } = useDockGripDrag({
    onDrag: (event, position) => {
      const row = ref.current?.closest<HTMLElement>("[data-app-row]");
      if (row) {
        const target = getTarget(event.clientX, event.clientY);
        if (target) row.dataset.dockTarget = target;
        else delete row.dataset.dockTarget;
      }
      setOffset(position);
    },
    onDragEnd: (event, moved) => {
      const target = moved ? getTarget(event.clientX, event.clientY) : null;
      clearDrag();
      if (target) onSideChange(target);
    },
    onDragCancel: clearDrag,
  });

  return (
    <div
      ref={ref}
      className={`${styles.bar} app-chrome ${side === "bottom" ? "app-chrome--bottom" : "app-chrome--side"}`}
      data-side={side}
      data-dock-dragging={dragging || undefined}
      hidden={hidden}
      onContextMenu={(event) => {
        if (event.defaultPrevented || (event.target as Element).closest("[data-dock-item]")) return;
        event.preventDefault();
        const { clientX: x, clientY: y } = event;
        setMenuPosition(x || y ? { x, y } : undefined);
        setMenuOpen(true);
      }}
      style={{ "--activity-drag-x": `${offset.x}px`, "--activity-drag-y": `${offset.y}px` } as CSSProperties}
    >
      <DndContext
        sensors={sortSensors}
        collisionDetection={closestCenter}
        modifiers={[horizontal ? restrictToHorizontalAxis : restrictToVerticalAxis]}
        onDragEnd={handleSortEnd}
        accessibility={{
          screenReaderInstructions: {
            draggable:
              "To reorder this activity, press Shift plus Space. Use the arrow keys to move it, Space to drop it, or Escape to cancel.",
          },
        }}
      >
        <SortableContext
          items={pinnedViews}
          strategy={horizontal ? horizontalListSortingStrategy : verticalListSortingStrategy}
        >
          <div className={styles.items}>
            {items
              .filter(({ definition, pinned }) => pinned || definition.view === activeView)
              .map(({ definition, pinned }) => (
                <ActivityBarItem
                  key={definition.view}
                  definition={definition}
                  pinned={pinned}
                  active={activeView === definition.view}
                  side={side}
                  onSelect={() => onViewChange(definition.view)}
                  onPreload={() => onPreloadView?.(definition.view)}
                  onContextMenu={(event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    const rect = event.currentTarget.getBoundingClientRect();
                    // Keyboard-invoked context menus report 0,0; anchor those beside the button.
                    const fromKeyboard = event.clientX === 0 && event.clientY === 0;
                    openItemMenu(
                      fromKeyboard ? rect.right : event.clientX,
                      fromKeyboard ? rect.top : event.clientY,
                      definition.view,
                      pinned,
                    );
                  }}
                />
              ))}
            <ActivityOverflow
              activities={hiddenItems}
              side={side}
              onSelect={onViewChange}
              onPin={(view) => setPinned(view, true)}
            />
          </div>
        </SortableContext>
      </DndContext>
      <div className={styles.middle} ref={hidden ? undefined : setStatusSlot} data-activity-status-slot>
        <DockMoveMenu
          label="activity bar"
          side={side}
          onMoveSide={onSideChange}
          items={[
            {
              label: "Customize activity bar",
              icon: <ListChecks size={16} />,
              separatorBefore: true,
              onSelect: openCustomize,
            },
          ]}
          open={menuOpen}
          onOpenChange={(open) => {
            if (!open) setMenuPosition(undefined);
            setMenuOpen(open);
          }}
          contextMenuPosition={menuPosition}
          triggerProps={{
            ...dragProps,
            className: styles.dragSurface,
          }}
        />
      </div>
      <div className={styles.bottomActions}>
        <McpActivityButton />
        <LiveActivityButton />
        <AccountButton onOpenSettings={onOpenAccountSettings} />
        <IconButton
          tooltip="Settings"
          tooltipSide={side === "left" ? "right" : side === "right" ? "left" : "top"}
          active={settingsOpen}
          onClick={onToggleSettings}
          className={styles.item}
          size="rail"
          variant="ghost"
        >
          <Settings size={20} />
        </IconButton>
      </div>
      <ContextMenu state={itemMenu} onClose={() => setItemMenu(null)} />
    </div>
  );
}
