import type { ReactNode } from "react";
import { useStatusDock } from "../WorkspaceShell";
import styles from "./StatusBar.module.css";

export interface StatusBarProps {
  /** Left slot — typically selection / cursor info. */
  left?: ReactNode;
  /** Center slot — typically title or transient warnings. */
  center?: ReactNode;
  /** Right slot — typically view-mode / zoom / theme controls. */
  right?: ReactNode;
  /** Additional className applied to the bar root. */
  className?: string;
  /** Accessible label. Defaults to "Status bar". */
  ariaLabel?: string;
  /** Forwarded to data-testid on the bar root. */
  testId?: string;
}

/**
 * StatusBar — the command pill shell used across editor modes.
 *
 * Exposes three slots for mode-specific controls. The workspace supplies the
 * pill surface when dockable so the drag handle shares it with the controls.
 * Render `StatusSelect` / `StatusZoomControls`
 * (siblings in this folder) inside the right slot to match the editor's
 * Write / Engrave / Publish surfaces.
 */
export function StatusBar({ left, center, right, className, ariaLabel = "Status bar", testId }: StatusBarProps) {
  const { docked } = useStatusDock();
  return (
    <div
      className={[styles.bar, !docked && styles.standalone, className].filter(Boolean).join(" ")}
      role="status"
      aria-label={ariaLabel}
      data-testid={testId}
    >
      {left !== undefined && <div className={styles.left}>{left}</div>}
      {center !== undefined && <div className={styles.center}>{center}</div>}
      {right !== undefined && <div className={styles.right}>{right}</div>}
    </div>
  );
}
