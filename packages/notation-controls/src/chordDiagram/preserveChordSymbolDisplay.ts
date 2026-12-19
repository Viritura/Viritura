import type { ChordSymbol } from "@viritura/core";

export function preserveChordSymbolDisplay(chord: ChordSymbol, existing: ChordSymbol | undefined): ChordSymbol {
  return {
    ...chord,
    ...(existing?.textOverride !== undefined && { textOverride: existing.textOverride }),
    ...(existing?.fretboards !== undefined && { fretboards: existing.fretboards }),
  };
}
