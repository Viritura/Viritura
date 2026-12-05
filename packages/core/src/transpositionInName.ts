/**
 * Whether an automatic part name states its key ("Trumpet in C").
 *
 * Standard engraving practice: instruments built in several keys state the
 * key in every name, even "in C", because players otherwise assume the usual
 * key (a part for "Trumpet" reads as B♭). Other named conventions omit only
 * their usual key and state any unusual key. Keyed by MusicXML sound-ID prefix;
 * the longest matching prefix wins. Keep in sync with
 * `engine/viritura-engine/src/layout/page/key_in_name.rs`.
 */

import type { Part } from "./model/part";

/** null always states the key; a key string omits only that usual key. */
export const TRANSPOSITION_IN_NAME_CONVENTIONS: readonly (readonly [string, string | null])[] = [
  ["brass.cornet", null],
  ["brass.french-horn", null],
  ["brass.trumpet", null],
  ["brass.wagner-tuba", null],
  ["wind.reed.basset-horn", null],
  ["wind.reed.clarinet", null],
  ["brass.baritone-horn", "B♭"],
  ["brass.euphonium", "C"],
  ["brass.flugelhorn", "B♭"],
  ["wind.flutes.flute", "C"],
  ["wind.flutes.flute.alto", "G"],
  ["wind.reed.clarinet.alto", "E♭"],
  ["wind.reed.clarinet.bass", "B♭"],
  ["wind.reed.clarinet.contra-alto", "E♭"],
  ["wind.reed.clarinet.contrabass", "B♭"],
  ["wind.reed.english-horn", "F"],
  ["wind.reed.oboe-da-caccia", "F"],
  ["wind.reed.oboe-damore", "A"],
  ["wind.reed.saxophone.sopranino", "E♭"],
  ["wind.reed.saxophone.soprano", "B♭"],
  ["wind.reed.saxophone.alto", "E♭"],
  ["wind.reed.saxophone.tenor", "B♭"],
  ["wind.reed.saxophone.baritone", "E♭"],
  ["wind.reed.saxophone.bass", "B♭"],
  ["wind.reed.saxophone.contrabass", "E♭"],
];

/** The convention for an instrument ID, or undefined when it has none. */
function transpositionInNameConvention(instrumentId: string): string | null | undefined {
  let best: readonly [string, string | null] | undefined;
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
      show = convention === null || convention !== (transposingKey ?? "C");
    }
  }
  return show ? (transposingKey ?? "C") : null;
}
