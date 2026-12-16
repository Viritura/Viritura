import type { CSSProperties, MouseEvent } from "react";
import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { Button, type PanelSide } from "@viritura/ui";
import type { ActivityDefinition } from "./activityRegistry";
import styles from "./ActivityBar.module.css";

interface ActivityBarItemProps {
  definition: ActivityDefinition;
  pinned: boolean;
  active: boolean;
  side: PanelSide;
  onSelect: () => void;
  onPreload?: () => void;
  onContextMenu: (event: MouseEvent<HTMLButtonElement>) => void;
}

/** An activity button that can be dragged along the bar to reorder it. */
export function ActivityBarItem({
  definition,
  pinned,
  active,
  side,
  onSelect,
  onPreload,
  onContextMenu,
}: ActivityBarItemProps) {
  const { attributes, listeners, setActivatorNodeRef, setNodeRef, transform, transition, isDragging } = useSortable({
    id: definition.view,
    disabled: !pinned,
  });
  const Icon = definition.icon;
  const style: CSSProperties = {
    transform: CSS.Translate.toString(transform),
    transition,
  };

  return (
    <div
      ref={setNodeRef}
      className={styles.itemSlot}
      style={style}
      data-dragging={isDragging || undefined}
      data-unpinned={pinned ? undefined : true}
    >
      <Button
        ref={setActivatorNodeRef}
        shape="icon"
        active={active}
        onClick={onSelect}
        onPointerDown={(event) => listeners?.onPointerDown?.(event)}
        onKeyDown={(event) => {
          if (event.shiftKey && event.code === "Space") listeners?.onKeyDown?.(event);
        }}
        onPointerEnter={onPreload}
        onFocus={onPreload}
        onContextMenu={onContextMenu}
        tooltip={pinned ? definition.label : `${definition.label} (not pinned)`}
        tooltipSide={side === "left" ? "right" : side === "right" ? "left" : "top"}
        ariaLabel={definition.label}
        aria-describedby={pinned ? attributes["aria-describedby"] : undefined}
        className={styles.item}
        size="rail"
        variant="ghost"
      >
        <Icon size={20} />
      </Button>
    </div>
  );
}
