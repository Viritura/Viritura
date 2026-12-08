import type { CSSProperties } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { StringTuningDialog, type StringTuningTarget } from "../../components/StringTuningDialog";
import { getStringTuningPreset, type StringTuningEdit } from "../../score/tablature";

const PAGE_STYLE: CSSProperties = { padding: "1rem", color: "var(--text)", minHeight: "100vh" };
const OPEN_BUTTON_STYLE: CSSProperties = {
  padding: "0.5rem 1rem",
  background: "var(--accent)",
  color: "#fff",
  border: "none",
  borderRadius: 6,
  cursor: "pointer",
};
const PRE_STYLE: CSSProperties = {
  marginTop: "1rem",
  padding: "0.75rem",
  background: "var(--surface-dim)",
  borderRadius: 6,
  fontSize: "var(--type-eyebrow-size)",
  overflow: "auto",
  maxHeight: "40vh",
};

const UNTUNED_GUITAR: StringTuningTarget = { partName: "Guitar", instrumentId: "pluck.guitar", strings: null };
const DROP_D_GUITAR: StringTuningTarget = {
  partName: "Guitar",
  instrumentId: "pluck.guitar",
  strings: getStringTuningPreset("guitar-drop-d")!.strings,
};
const FIVE_STRING_BASS: StringTuningTarget = {
  partName: "Bass Guitar",
  instrumentId: "pluck.bass.electric",
  strings: getStringTuningPreset("bass-5")!.strings,
};

/**
 * String tuning editor opened from Setup mode or the Project panel. Strings are
 * drawn as on a tablature staff: string 1 on top, nut at the left, thicker lines
 * for lower strings. Each pitch can be stepped a semitone or auditioned, and
 * Apply can place untabbed notes on strings so a TAB view shows frets.
 */
const meta: Meta<typeof StringTuningDialog> = {
  title: "App/Editing/String Tuning",
  component: StringTuningDialog,
  parameters: { layout: "fullscreen" },
};
export default meta;
type Story = StoryObj<typeof StringTuningDialog>;

function Harness({ target }: { target: StringTuningTarget }) {
  const [open, setOpen] = useState(true);
  const [applied, setApplied] = useState<StringTuningEdit | null>(null);
  return (
    <div style={PAGE_STYLE}>
      <button onClick={() => setOpen(true)} style={OPEN_BUTTON_STYLE}>
        Open String Tuning
      </button>
      <StringTuningDialog
        open={open}
        onClose={() => setOpen(false)}
        target={target}
        onApply={(edit) => {
          setApplied(edit);
          setOpen(false);
        }}
        // Storybook has no sampler; log the audition request instead.
        onPreview={(midi) => console.log(`audition MIDI ${midi}`)}
      />
      {applied ? <pre style={PRE_STYLE}>{JSON.stringify(applied, null, 2)}</pre> : null}
    </div>
  );
}

export const NewGuitarTuning: Story = {
  render: () => <Harness target={UNTUNED_GUITAR} />,
};

export const ExistingDropD: Story = {
  render: () => <Harness target={DROP_D_GUITAR} />,
};

export const FiveStringBass: Story = {
  render: () => <Harness target={FIVE_STRING_BASS} />,
};
