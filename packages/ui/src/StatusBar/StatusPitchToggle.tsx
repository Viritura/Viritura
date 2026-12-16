import { ButtonGroup } from "../ButtonGroup/ButtonGroup";
import { Button } from "../Button/Button";
import { useStatusDock } from "../WorkspaceShell";

interface StatusPitchToggleProps {
  useWritten: boolean | undefined;
  onChange: (useWritten: boolean) => void;
}

export function StatusPitchToggle({ useWritten = false, onChange }: StatusPitchToggleProps) {
  const { vertical } = useStatusDock();
  if (vertical) {
    return (
      <Button
        variant="ghost"
        size="sm"
        label={useWritten ? "W" : "C"}
        ariaLabel="Written pitch"
        aria-pressed={useWritten}
        tooltip={useWritten ? "Written pitch. Switch to concert pitch" : "Concert pitch. Switch to written pitch"}
        onClick={() => onChange(!useWritten)}
      />
    );
  }

  return (
    <ButtonGroup
      ariaLabel="Pitch display"
      options={[
        { value: "concert", label: "Concert" },
        { value: "written", label: "Written" },
      ]}
      value={useWritten ? "written" : "concert"}
      onChange={(value) => onChange(value === "written")}
    />
  );
}
