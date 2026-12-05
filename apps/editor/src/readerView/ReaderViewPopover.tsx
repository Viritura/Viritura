import { resolveScorePageSetup } from "@viritura/core";
import { Button, SettingsRow, Slider, StatusPopover, Switch } from "@viritura/ui";
import { useDocument } from "../store/DocumentContext";
import {
  ENGINE_NOTE_SPACING,
  ENGINE_SYSTEM_SPACING,
  READER_NOTE_SPACING_RANGE,
  READER_STAFF_SIZE_RANGE,
  READER_SYSTEM_SPACING_RANGE,
  isReaderViewActive,
} from "./readerViewSettings";
import { useReaderViewStore } from "./readerViewStore";

interface ReaderViewPopoverProps {
  /** Score view whose publisher staff size is shown while no override is set. */
  readonly scoreIndex: number;
}

function formatSpaces(value: number): string {
  return `${value.toFixed(1)} sp`;
}

/** Status-bar popover for per-device reader view overrides. */
export function ReaderViewPopover({ scoreIndex }: ReaderViewPopoverProps) {
  const settings = useReaderViewStore((state) => state.settings);
  const updateSettings = useReaderViewStore((state) => state.updateSettings);
  const resetSettings = useReaderViewStore((state) => state.resetSettings);
  const { score } = useDocument();
  const publisherStaffSizeMm = resolveScorePageSetup(score, scoreIndex).spatiumMm * 4;
  const staffSizeMm = settings.staffSizeMm ?? publisherStaffSizeMm;
  const systemSpacing = settings.systemSpacing ?? ENGINE_SYSTEM_SPACING;
  const noteSpacing = settings.noteSpacing ?? ENGINE_NOTE_SPACING;

  return (
    <StatusPopover
      label="Reader"
      ariaLabel="Reader view settings"
      tooltip="Reader view settings (this device only)"
      active={isReaderViewActive(settings)}
    >
      <SettingsRow label="Fit pages to window" description="Page and spread views reflow to the visible area.">
        {({ controlId, descriptionId }) => (
          <Switch
            id={controlId}
            size="sm"
            aria-describedby={descriptionId}
            checked={settings.fitToWindow}
            onCheckedChange={(fitToWindow) => updateSettings({ fitToWindow })}
          />
        )}
      </SettingsRow>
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
        label="System spacing"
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
      <Button
        variant="ghost"
        size="sm"
        label="Reset to score"
        onClick={resetSettings}
        disabled={!isReaderViewActive(settings)}
      />
    </StatusPopover>
  );
}
