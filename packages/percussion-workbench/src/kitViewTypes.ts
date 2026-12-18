import type { KitComponentEdit } from "./types";

/**
 * Shared props for the drum-kit workbench and its sub-components (staff, pad
 * grid, inspector). The dialog shell owns the editable rows + selection and
 * passes the same handler set down, so every surface stays in sync.
 */
export interface KitViewProps {
  readonly assetBaseUrl?: string;
  /** Components in staff order (top of staff first). */
  readonly rows: readonly KitComponentEdit[];
  readonly selectedId: string | null;
  /** Select a component (and audition it). */
  readonly onSelect: (id: string) => void;
  /** Add a component at the given MNX staff position. */
  readonly onAdd: (staffPosition: number) => void;
  /** Remove a component. */
  readonly onRemove: (id: string) => void;
  /** Patch a component's fields. */
  readonly onUpdate: (id: string, patch: Partial<KitComponentEdit>) => void;
  /** Audition a sound without changing selection. */
  readonly onPreview: (midiKey: number, drumKit: number | undefined) => void;
}
