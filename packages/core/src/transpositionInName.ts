/**
 * Whether an automatic part name states its key ("Trumpet in C").
 *
 * Standard engraving practice: instruments built in several keys state the
 * key in every name, even "in C", because players otherwise assume the usual
 * key (a part for "Trumpet" reads as B♭). Single-key transposing instruments
 * are named without it. Keyed by MusicXML sound-ID prefix; the longest
 * matching prefix wins. Keep in sync with
 * `engine/viritura-engine/src/layout/page/key_in_name.rs`.
 */

import type { Part } from "./model/part";

export const TRANSPOSITION_IN_NAME_CONVENTIONS: readonly (readonly [string, boolean])[] = [
  ["brass.cornet", true],
  ["brass.french-horn", true],
  ["brass.trumpet", true],
  ["brass.wagner-tuba", true],
  ["wind.reed.basset-horn", true],
  ["wind.reed.clarinet", true],
  ["brass.baritone-horn", false],
  ["brass.euphonium", false],
  ["brass.flugelhorn", false],
  ["wind.flutes.flute", false],
  ["wind.reed.clarinet.alto", false],
  ["wind.reed.clarinet.bass", false],
  ["wind.reed.clarinet.contra-alto", false],
  ["wind.reed.clarinet.contrabass", false],
  ["wind.reed.english-horn", false],
  ["wind.reed.oboe-da-caccia", false],
  ["wind.reed.oboe-damore", false],
  ["wind.reed.saxophone", false],
];

/** The convention for an instrument ID, or undefined when it has none. */
function transpositionInNameConvention(instrumentId: string): boolean | undefined {
  let best: readonly [string, boolean] | undefined;
  for (const entry of TRANSPOSITION_IN_NAME_CONVENTIONS) {
    const [prefix] = entry;
    const matches = instrumentId === prefix || instrumentId.startsWith(`${prefix}.`);
    if (matches && (!best || prefix.length > best[0].length)) best = entry;
  }
  return best?.[1];
}

export type TranspositionInNamePart = Pick<Part, "transpositionInName" | "_x">;

/** The initial instrument identity of a part, preferring its doubling definition. */
function initialInstrumentId(part: TranspositionInNamePart): string | undefined {
  const ext = part._x?.viritura;
  const initial = ext?.initialInstrument ? ext.instruments?.[ext.initialInstrument] : undefined;
  return initial?.instrumentId ?? ext?.instrumentId;
}

/**
 * The key an automatic name for `part` states, given the key its
 * transposition implies (null when concert or octave-only). Unknown
 * instruments keep the plain rule: state the key only when transposing.
 */
export function nameKey(part: TranspositionInNamePart, transposingKey: string | null): string | null {
  let show: boolean;
  switch (part.transpositionInName) {
    case "show":
      show = true;
      break;
    case "hide":
      show = false;
      break;
    default: {
      const id = initialInstrumentId(part);
      const convention = id === undefined ? undefined : transpositionInNameConvention(id);
      if (convention === undefined) return transposingKey;
      show = convention;
    }
  }
  return show ? (transposingKey ?? "C") : null;
}
