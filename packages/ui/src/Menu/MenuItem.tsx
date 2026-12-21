import { useCallback, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import type { MenuItemDef } from "./index";
import styles from "./Menu.module.css";
import { DEFAULT_PLACEMENT, placeSubmenu, submenuStyle, type SubmenuPlacement } from "./submenuPlacement";

const MENU_ITEM_ROOT_STYLE: CSSProperties = { position: "relative" };
export interface MenuItemProps {
  readonly item: MenuItemDef;
  readonly onClose: () => void;
}

const SUBMENU_CLOSE_DELAY_MS = 200;

export function MenuItem({ item, onClose }: MenuItemProps) {
  const handleClick = useCallback(() => {
    if (item.disabled || !item.action) return;
    item.action();
    onClose();
  }, [item, onClose]);

  const [submenuOpen, setSubmenuOpen] = useState(false);
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const cancelClose = useCallback(() => {
    if (closeTimerRef.current) {
      clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  }, []);

  const scheduleClose = useCallback(() => {
    cancelClose();
    closeTimerRef.current = setTimeout(() => setSubmenuOpen(false), SUBMENU_CLOSE_DELAY_MS);
  }, [cancelClose]);

  const openSubmenu = useCallback(() => {
    cancelClose();
    setSubmenuOpen(true);
  }, [cancelClose]);

  const rootRef = useRef<HTMLDivElement>(null);
  const submenuRef = useRef<HTMLDivElement>(null);
  const [placement, setPlacement] = useState<SubmenuPlacement>(DEFAULT_PLACEMENT);

  useLayoutEffect(() => {
    const root = rootRef.current;
    const submenu = submenuRef.current;
    const view = root?.ownerDocument.defaultView;
    if (!submenuOpen || !root || !submenu || !view) {
      setPlacement(DEFAULT_PLACEMENT);
      return;
    }
    const size = submenu.getBoundingClientRect();
    setPlacement(
      placeSubmenu(
        root.getBoundingClientRect(),
        { width: size.width, height: size.height },
        { width: view.innerWidth, height: view.innerHeight },
      ),
    );
  }, [submenuOpen]);

  if (item.separator) {
    return <div role="separator" className={styles.separator} />;
  }

  const hasSubmenu = item.children && item.children.length > 0;

  return (
    <div
      ref={rootRef}
      style={MENU_ITEM_ROOT_STYLE}
      onMouseEnter={hasSubmenu ? openSubmenu : undefined}
      onMouseLeave={hasSubmenu ? scheduleClose : undefined}
    >
      <button
        role={item.checked === undefined ? "menuitem" : "menuitemcheckbox"}
        aria-checked={item.checked}
        onClick={hasSubmenu ? undefined : handleClick}
        disabled={item.disabled}
        className={styles.menuItem}
        aria-disabled={item.disabled}
        aria-haspopup={hasSubmenu ? "menu" : undefined}
        aria-expanded={hasSubmenu ? submenuOpen : undefined}
        tabIndex={-1}
      >
        <span>{item.label}</span>
        {item.shortcut && <span className={styles.shortcut}>{item.shortcut}</span>}
        {item.checked && (
          <span className={styles.shortcut} aria-hidden="true">
            &#x2713;
          </span>
        )}
        {hasSubmenu && <span className={styles.submenuArrow}>&#x25B8;</span>}
      </button>
      {hasSubmenu && submenuOpen && (
        <div
          ref={submenuRef}
          className={`viritura-submenu ${styles.submenu}`}
          style={submenuStyle(placement)}
          onMouseEnter={cancelClose}
          onMouseLeave={scheduleClose}
        >
          {item.children!.map((child, i) => (
            <MenuItem key={i} item={child} onClose={onClose} />
          ))}
        </div>
      )}
    </div>
  );
}
