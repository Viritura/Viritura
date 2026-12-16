import type { ButtonHTMLAttributes, PointerEvent, ReactNode } from "react";
import { useMemo, useRef, useState } from "react";
import * as Popover from "@radix-ui/react-popover";
import { Check, PanelBottom, PanelLeft, PanelRight } from "lucide-react";
import type { PanelSide } from "../Panel/Panel";
import { Tooltip } from "../Tooltip/Tooltip";
import styles from "./WorkspaceShell.module.css";

const SIDES = [
  { side: "left", label: "Dock left", icon: PanelLeft },
  { side: "right", label: "Dock right", icon: PanelRight },
  { side: "bottom", label: "Dock bottom", icon: PanelBottom },
] as const;

const ICON_SIZE = 16;
const LONG_PRESS_MS = 500;
const LONG_PRESS_SLOP = 6;

interface MenuPosition {
  x: number;
  y: number;
}

interface PendingLongPress extends MenuPosition {
  pointerId: number;
  timer: ReturnType<typeof setTimeout>;
}

export interface DockMoveMenuItem {
  label: string;
  onSelect: () => void;
  icon?: ReactNode;
  separatorBefore?: boolean;
  current?: boolean;
}

export interface DockMoveMenuProps {
  label: string;
  side: PanelSide;
  onMoveSide: (side: PanelSide) => void;
  items?: readonly DockMoveMenuItem[];
  /** Native trigger props; the hover hint is the design-system tooltip, so native `title` is excluded. */
  triggerProps?: Omit<ButtonHTMLAttributes<HTMLButtonElement>, "title">;
  menuSide?: "top" | "right" | "bottom" | "left";
  /** Dock marked as current; null when the item lives outside the workspace docks. Defaults to `side`. */
  currentSide?: PanelSide | null;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** Viewport position for a context menu opened outside the grip. */
  contextMenuPosition?: MenuPosition;
}

interface DockMenuItemProps {
  icon?: ReactNode;
  children: ReactNode;
  current?: boolean;
  onSelect: () => void;
}

function DockMenuItem({ icon, children, current, onSelect }: DockMenuItemProps) {
  return (
    <button type="button" className={styles.dockMenuItem} aria-pressed={current} onClick={onSelect}>
      <span className={styles.dockMenuIcon} aria-hidden="true">
        {icon}
      </span>
      <span className={styles.dockMenuLabel}>{children}</span>
      {current && <Check className={styles.dockMenuCheck} size={ICON_SIZE} aria-hidden="true" />}
    </button>
  );
}

export function DockMoveMenu({
  label,
  side,
  onMoveSide,
  items = [],
  triggerProps,
  menuSide,
  currentSide = side,
  open,
  onOpenChange,
  contextMenuPosition,
}: DockMoveMenuProps) {
  const [uncontrolledOpen, setUncontrolledOpen] = useState(false);
  const [pointerPosition, setPointerPosition] = useState<MenuPosition>();
  const isOpen = open ?? uncontrolledOpen;
  const setOpen = (nextOpen: boolean) => {
    if (!nextOpen) setPointerPosition(undefined);
    if (open === undefined) setUncontrolledOpen(nextOpen);
    onOpenChange?.(nextOpen);
  };
  const { className: triggerClassName, ...buttonProps } = triggerProps ?? {};
  const contentSide = menuSide ?? (side === "left" ? "right" : side === "right" ? "left" : "top");
  const longPress = useRef<PendingLongPress | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const position = contextMenuPosition ?? pointerPosition;
  const anchor = useMemo(
    () => ({
      current: {
        get contextElement() {
          return triggerRef.current ?? undefined;
        },
        getBoundingClientRect: () =>
          position
            ? new DOMRect(position.x, position.y)
            : (triggerRef.current?.getBoundingClientRect() ?? new DOMRect()),
      },
    }),
    [position],
  );

  function cancelLongPress(pointerId?: number) {
    const pending = longPress.current;
    if (!pending || (pointerId !== undefined && pending.pointerId !== pointerId)) return;
    clearTimeout(pending.timer);
    longPress.current = null;
  }

  // iOS Safari never fires contextmenu for touch, so touch and pen get an explicit long press.
  function startLongPress(event: PointerEvent<HTMLButtonElement>) {
    cancelLongPress();
    if (event.pointerType === "mouse" || !event.isPrimary) return;
    const target = event.currentTarget;
    const { pointerId, clientX: x, clientY: y } = event;
    longPress.current = {
      pointerId,
      x,
      y,
      timer: setTimeout(() => {
        longPress.current = null;
        // Releasing capture ends the pending drag so lifting the finger leaves the menu open.
        if (target.hasPointerCapture(pointerId)) target.releasePointerCapture(pointerId);
        setPointerPosition({ x, y });
        setOpen(true);
      }, LONG_PRESS_MS),
    };
  }

  const trigger = (
    <button
      {...buttonProps}
      ref={triggerRef}
      type="button"
      className={`${styles.grabBar}${triggerClassName ? ` ${triggerClassName}` : ""}`}
      aria-label={`Move ${label}`}
      aria-haspopup="dialog"
      aria-expanded={isOpen}
      data-side={side}
      onPointerDown={(event) => {
        buttonProps.onPointerDown?.(event);
        startLongPress(event);
      }}
      onPointerMove={(event) => {
        buttonProps.onPointerMove?.(event);
        const pending = longPress.current;
        if (
          pending?.pointerId === event.pointerId &&
          Math.hypot(event.clientX - pending.x, event.clientY - pending.y) > LONG_PRESS_SLOP
        ) {
          cancelLongPress();
        }
      }}
      onPointerUp={(event) => {
        buttonProps.onPointerUp?.(event);
        cancelLongPress(event.pointerId);
      }}
      onPointerCancel={(event) => {
        buttonProps.onPointerCancel?.(event);
        cancelLongPress(event.pointerId);
      }}
      onContextMenu={(event) => {
        buttonProps.onContextMenu?.(event);
        event.preventDefault();
        cancelLongPress();
        const { clientX: x, clientY: y } = event;
        setPointerPosition(x || y ? { x, y } : undefined);
        setOpen(true);
      }}
      onClick={(event) => {
        buttonProps.onClick?.(event);
        // Pointer clicks start drags only; Enter and Space (detail 0) still open the menu.
        if (!event.defaultPrevented && event.detail === 0) {
          setPointerPosition(undefined);
          setOpen(true);
        }
      }}
    >
      <span className={styles.grabBarMark} aria-hidden="true" />
    </button>
  );

  return (
    <Popover.Root open={isOpen} onOpenChange={setOpen}>
      <Popover.Anchor virtualRef={anchor} />
      <Tooltip
        content={`Drag to move ${label}; right-click or long-press for options`}
        side={contentSide}
        open={isOpen ? false : undefined}
      >
        {trigger}
      </Tooltip>
      <Popover.Portal>
        <Popover.Content
          className={styles.dockMenu}
          aria-label={`Move ${label}`}
          side={contentSide}
          align={position ? "start" : "center"}
          sideOffset={6}
          collisionPadding={8}
        >
          <div className={styles.dockMenuHeading} aria-hidden="true">
            {label}
          </div>
          {SIDES.map(({ side: target, label: sideLabel, icon: Icon }) => (
            <DockMenuItem
              key={target}
              icon={<Icon size={ICON_SIZE} />}
              current={currentSide === target}
              onSelect={() => {
                if (currentSide !== target) onMoveSide(target);
                setOpen(false);
              }}
            >
              {sideLabel}
            </DockMenuItem>
          ))}
          {items.map(({ label: itemLabel, icon, onSelect, separatorBefore, current }) => (
            <div key={itemLabel}>
              {separatorBefore && <div role="separator" className={styles.dockMenuSeparator} />}
              <DockMenuItem
                icon={icon}
                current={current}
                onSelect={() => {
                  if (!current) onSelect();
                  setOpen(false);
                }}
              >
                {itemLabel}
              </DockMenuItem>
            </div>
          ))}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
