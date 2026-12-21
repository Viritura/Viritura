export interface MenuItemDef {
  readonly label?: string;
  readonly shortcut?: string;
  readonly action?: (() => void) | undefined;
  readonly disabled?: boolean;
  readonly separator?: boolean;
  /** Marks a checkable item; a check mark shows when true. */
  readonly checked?: boolean;
  readonly children?: readonly MenuItemDef[];
}

export { MenuItem, type MenuItemProps } from "./MenuItem";
export { ContextMenu, type ContextMenuProps, type ContextMenuState } from "./ContextMenu";
