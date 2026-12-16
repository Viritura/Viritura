import { ButtonGroup } from "../ButtonGroup/ButtonGroup";
import { Button } from "../Button/Button";
import { useStatusDock } from "../WorkspaceShell";
import { useCompactPitchToggle } from "./useCompactPitchToggle";
import styles from "./StatusPitchToggle.module.css";

interface StatusPitchToggleProps {
  useWritten: boolean | undefined;
  onChange: (useWritten: boolean) => void;
}

export function StatusPitchToggle({ useWritten = false, onChange }: StatusPitchToggleProps) {
  const { vertical } = useStatusDock();
  const { ref, expandedRef, compact } = useCompactPitchToggle(vertical);
  const label = useWritten ? "Written" : "Concert";

  return (
    <span ref={ref} className={styles.toggle} data-compact={compact || undefined} data-vertical={vertical || undefined}>
      <span ref={expandedRef} className={styles.expanded} aria-hidden={compact || undefined} inert={compact}>
        <ButtonGroup
          ariaLabel="Pitch display"
          orientation={vertical ? "vertical" : "horizontal"}
          options={[
            { value: "concert", label: vertical ? <span className={styles.label}>Concert</span> : "Concert" },
            { value: "written", label: vertical ? <span className={styles.label}>Written</span> : "Written" },
          ]}
          value={useWritten ? "written" : "concert"}
          onChange={(value) => onChange(value === "written")}
        />
      </span>
      {compact && (
        <Button
          size="sm"
          className={styles.compact}
          ariaLabel={`Pitch display: ${label}`}
          tooltip={`Switch to ${useWritten ? "concert" : "written"} pitch`}
          onClick={() => onChange(!useWritten)}
        >
          {label}
        </Button>
      )}
    </span>
  );
}
