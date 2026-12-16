import { Button, ButtonGroup, SettingsRow, Switch } from "@viritura/ui";
import { useThemeStore, setTheme, type Theme } from "../../../store/themeStore";
import { openDialog } from "../../../store/dialogStore";
import { useWorkspaceDockStore } from "../../../store/workspaceDockStore";

const THEME_OPTIONS: Array<{ value: Theme; label: string }> = [
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
  { value: "midnight", label: "Midnight" },
];

export function AppearancePanel() {
  const theme = useThemeStore((s) => s.theme);
  const statusPinned = useWorkspaceDockStore((s) => s.statusPinned);
  const setStatusPinned = useWorkspaceDockStore((s) => s.setStatusPinned);
  const fullscreenFocus = useWorkspaceDockStore((s) => s.fullscreenFocus);
  const setFullscreenFocus = useWorkspaceDockStore((s) => s.setFullscreenFocus);

  return (
    <>
      <SettingsRow
        layout="stacked"
        label="Theme"
        description="Applies immediately across the editor chrome and the score canvas."
      >
        {({ labelId, descriptionId }) => (
          <ButtonGroup
            options={THEME_OPTIONS}
            value={theme}
            onChange={(value) => setTheme(value)}
            ariaLabelledBy={labelId}
            ariaDescribedBy={descriptionId}
          />
        )}
      </SettingsRow>
      <SettingsRow
        label="Keep status bar visible"
        description="When off, the status bar appears when you point near or tap its edge."
      >
        {({ controlId, descriptionId }) => (
          <Switch
            id={controlId}
            aria-describedby={descriptionId}
            checked={statusPinned}
            onCheckedChange={setStatusPinned}
          />
        )}
      </SettingsRow>
      <SettingsRow
        label="Focus in fullscreen"
        description="Hide menus, toolbars, and panels in fullscreen. Point near or tap the status bar's edge to reveal its controls."
      >
        {({ controlId, descriptionId }) => (
          <Switch
            id={controlId}
            aria-describedby={descriptionId}
            checked={fullscreenFocus}
            onCheckedChange={setFullscreenFocus}
          />
        )}
      </SettingsRow>
      <SettingsRow
        label="Display calibration"
        description="Match physical score dimensions to this display for accurate actual-size preview."
      >
        {({ controlId, descriptionId }) => (
          <Button id={controlId} aria-describedby={descriptionId} onClick={() => openDialog("calibration")}>
            Calibrate display…
          </Button>
        )}
      </SettingsRow>
    </>
  );
}
