import { CircleX, Info, TriangleExclamationPoint } from "lucide-react";
import type { Severity } from "./report";
import { SEVERITY_LABEL } from "./issueGroups";
import styles from "./IssuesPanel.module.css";

const ICONS = { error: CircleX, warning: TriangleExclamationPoint, info: Info } satisfies Record<Severity, unknown>;

export function SeverityIcon({ severity, size = 14 }: { severity: Severity; size?: number }) {
  const Icon = ICONS[severity];
  return (
    <Icon
      className={styles.severityIcon}
      data-severity={severity}
      size={size}
      role="img"
      aria-label={SEVERITY_LABEL[severity]}
    />
  );
}
