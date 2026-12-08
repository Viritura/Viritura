import { resolveScorePageSetup } from "@viritura/core";
import { Button, ButtonGroup, SettingsRow, Slider, StatusPopover } from "@viritura/ui";
import { useDocument } from "../store/DocumentContext";
import {
  ENGINE_NOTE_SPACING,
  ENGINE_SYSTEM_SPACING,
  READER_NOTE_SPACING_RANGE,
  READER_STAFF_SIZE_RANGE,
  READER_SYSTEM_SPACING_RANGE,
  hasReaderOverrides,
} from "./readerViewSettings";
import { useReaderViewStore } from "./readerViewStore";

interface ReaderViewPopoverProps {
  /** Score view whose publisher staff size is shown while no override is set. */
  readonly scoreIndex: number;
}

function formatSpaces(value: number): string {
  return `${value.toFixed(1)} sp`;
}

/** Status-bar popover for per-device reader overrides, shown while Responsive mode is on. */
export function ReaderViewPopover({ scoreIndex }: ReaderViewPopoverProps) {
  const settings = useReaderViewStore((state) => state.settings);
  const updateSettings = useReaderViewStore((state) => state.updateSettings);
  const resetOverrides = useReaderViewStore((state) => state.resetOverrides);
  const { score } = useDocument();
  const publisherStaffSizeMm = resolveScorePageSetup(score, scoreIndex).spatiumMm * 4;
  const staffSizeMm = settings.staffSizeMm ?? publisherStaffSizeMm;
  const systemSpacing = settings.systemSpacing ?? ENGINE_SYSTEM_SPACING;
  const noteSpacing = settings.noteSpacing ?? ENGINE_NOTE_SPACING;
  const overridden = hasReaderOverrides(settings);

  return (
    <StatusPopover
      label="Reader"
      ariaLabel="Reader view settings"
      tooltip="Reader view settings (this device only)"
      active={overridden}
    >
      <SettingsRow label="Columns" layout="stacked">
        <ButtonGroup
          ariaLabel="Reader columns"
          options={[
            { value: "1", label: "One" },
            { value: "2", label: "Two" },
          ]}
          value={String(settings.columns ?? 1)}
          onChange={(value) => updateSettings({ columns: value === "2" ? 2 : 1 })}
        />
      </SettingsRow>
      <SettingsRow
        label="Navigation"
        description={settings.columns === 2 ? "Two columns use screen turns." : undefined}
        layout="stacked"
      >
        <ButtonGroup
          ariaLabel="Reader navigation"
          disabled={settings.columns === 2}
          options={[
            { value: "turn", label: "Screen turns" },
            { value: "scroll", label: "Vertical scroll" },
          ]}
          value={settings.columns === 2 ? "turn" : (settings.navigation ?? "turn")}
          onChange={(value) => updateSettings({ navigation: value === "scroll" ? "scroll" : "turn" })}
        />
      </SettingsRow>
      {settings.columns === 2 && (
        <SettingsRow
          label="Cover page"
          description="Auto detects a separate cover in the reflowed layout. On shows the first page alone."
          layout="stacked"
        >
          <ButtonGroup
            ariaLabel="Reader cover page"
            options={[
              { value: "auto", label: "Auto" },
              { value: "on", label: "On" },
              { value: "off", label: "Off" },
            ]}
            value={settings.coverPage ?? "auto"}
            onChange={(value) => updateSettings({ coverPage: value })}
          />
        </SettingsRow>
      )}
      {settings.columns !== 2 && settings.navigation !== "scroll" && (
        <Button
          size="sm"
          active={settings.preview !== false}
          label="Half-page preview"
          onClick={() => updateSettings({ preview: settings.preview === false })}
        />
      )}
      <SettingsRow
        label="Staff size"
        description={`${staffSizeMm.toFixed(2)} mm${settings.staffSizeMm === undefined ? " (score)" : ""}`}
        layout="stacked"
      >
        {({ controlId, labelId, descriptionId }) => (
          <Slider
            id={controlId}
            ariaLabelledBy={labelId}
            ariaDescribedBy={descriptionId}
            {...READER_STAFF_SIZE_RANGE}
            value={staffSizeMm}
            onChange={(value) => updateSettings({ staffSizeMm: value })}
          />
        )}
      </SettingsRow>
      <SettingsRow
        label="Minimum system spacing"
        description={`${formatSpaces(systemSpacing)}${settings.systemSpacing === undefined ? " (default)" : ""}`}
        layout="stacked"
      >
        {({ controlId, labelId, descriptionId }) => (
          <Slider
            id={controlId}
            ariaLabelledBy={labelId}
            ariaDescribedBy={descriptionId}
            {...READER_SYSTEM_SPACING_RANGE}
            value={systemSpacing}
            onChange={(value) => updateSettings({ systemSpacing: value })}
          />
        )}
      </SettingsRow>
      <SettingsRow
        label="Note spacing"
        description={`${formatSpaces(noteSpacing)} per quarter note${settings.noteSpacing === undefined ? " (default)" : ""}`}
        layout="stacked"
      >
        {({ controlId, labelId, descriptionId }) => (
          <Slider
            id={controlId}
            ariaLabelledBy={labelId}
            ariaDescribedBy={descriptionId}
            {...READER_NOTE_SPACING_RANGE}
            value={noteSpacing}
            onChange={(value) => updateSettings({ noteSpacing: value })}
          />
        )}
      </SettingsRow>
      <Button variant="ghost" size="sm" label="Reset to score" onClick={resetOverrides} disabled={!overridden} />
    </StatusPopover>
  );
}
