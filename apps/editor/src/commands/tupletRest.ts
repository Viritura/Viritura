import type { Sequence, TimeSignature, Tuplet } from "@viritura/core";
import { createRest, decomposeRestsAtPosition, sequenceContentBeats } from "./noteCommandsDurations";

export function replaceTupletWithRests(sequence: Sequence, index: number, tuplet: Tuplet, time: TimeSignature): void {
  const startBeat = sequence.content.slice(0, index).reduce((sum, item) => sum + sequenceContentBeats(item), 0);
  const rests = decomposeRestsAtPosition(sequenceContentBeats(tuplet), startBeat, time).map(createRest);
  sequence.content.splice(index, 1, ...rests);
}
