import { ButtonGroup } from "../ButtonGroup/ButtonGroup";
import { useStatusDock } from "../WorkspaceShell";
import styles from "./StatusPitchToggle.module.css";

interface StatusPitchToggleProps {
  useWritten: boolean | undefined;
  onChange: (useWritten: boolean) => void;
}

export function StatusPitchToggle({ useWritten = false, onChange }: StatusPitchToggleProps) {
  const { vertical } = useStatusDock();

  return (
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
  );
}
