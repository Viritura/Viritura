import type { Score } from "@viritura/core";
import type { VstInstrumentProfile } from "@viritura/instrument-profiles";
import type { PartSoundSourceChange } from "../mixerSoundPicker";

export interface MixerPartInfo {
  /** Part display name. */
  name: string;
  /** Index into Score.parts[]. */
  index: number;
}

export interface MixerPanelProps {
  /** Parts to display in the mixer, in order. */
  parts: MixerPartInfo[];
  /** Optional score for layout-based family grouping. */
  score?: Score | null | undefined;
  /** Persist a selected profile source through the canonical document state. */
  onSoundSourceChange: (change: PartSoundSourceChange) => void;
  /** Bulk-assign every part to its matching slot in a chosen VST profile. */
  onAssignAllToProfile?: (profile: VstInstrumentProfile) => void;
}
