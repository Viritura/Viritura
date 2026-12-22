import type { LegatoSpeed, PlaybackConnection, PlaybackTechnique } from "@viritura/core";
import type { SelectOption } from "@viritura/ui";

/** Select value for "use the notation default". */
export const FROM_NOTATION = "";
/** Select value shown when the selection disagrees; never written. */
export const MIXED = "mixed";

interface TypedOption<T extends string> extends SelectOption {
  readonly value: T;
}

export const TECHNIQUE_OPTIONS: readonly TypedOption<PlaybackTechnique>[] = [
  { value: "sustain", label: "Sustain", badge: "Long" },
  { value: "marcato", label: "Marcato", badge: "Long" },
  { value: "tremolo", label: "Tremolo", badge: "Long" },
  { value: "measuredTremolo", label: "Measured tremolo", badge: "Long" },
  { value: "trill", label: "Trill", badge: "Long" },
  { value: "harmonic", label: "Harmonics", badge: "Long" },
  { value: "staccato", label: "Staccato", badge: "Short" },
  { value: "spiccato", label: "Spiccato", badge: "Short" },
  { value: "staccatissimo", label: "Staccatissimo", badge: "Short" },
  { value: "sfz", label: "Sforzando", badge: "Short" },
  { value: "pizzicato", label: "Pizzicato", badge: "Short" },
  { value: "bartok", label: "Bartók pizzicato", badge: "Short" },
  { value: "colLegno", label: "Col legno", badge: "Short" },
];

export const CONNECTION_OPTIONS: readonly TypedOption<PlaybackConnection>[] = [
  { value: "attack", label: "New attack" },
  { value: "legato", label: "Legato" },
  { value: "portamento", label: "Portamento" },
  { value: "rebow", label: "Re-bow" },
  { value: "detached", label: "Detached" },
];

export const LEGATO_SPEED_OPTIONS: readonly TypedOption<LegatoSpeed>[] = [
  { value: "slow", label: "Slow" },
  { value: "medium", label: "Medium" },
  { value: "fast", label: "Fast" },
];
