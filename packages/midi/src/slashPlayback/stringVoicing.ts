import type { SupportedChordSymbol } from "@viritura/core";

/** Search a four-fret hand position, permitting open and muted strings. */
export function stringVoicing(
  chord: SupportedChordSymbol,
  degrees: ReadonlyMap<number, readonly number[]>,
  tuning: readonly number[],
): number[] {
  const required = [3, 7].flatMap((degree) =>
    (degrees.get(degree) ?? []).map((interval) => (chord.rootPitchClass + interval) % 12),
  );
  let best: number[] = [];
  let bestScore = -Infinity;
  for (let position = 0; position <= 12; position++) {
    const choices = [...tuning]
      .sort((a, b) => a - b)
      .map((open) => {
        const pitches = [-1];
        for (let fret = 0; fret <= position + 4; fret++) {
          if (fret > 0 && fret < position) continue;
          const pitch = open + fret;
          if (
            pitch >= 12 &&
            pitch <= 127 &&
            (chord.pitchClasses.includes(pitch % 12) || pitch % 12 === chord.bassPitchClass)
          )
            pitches.push(pitch);
        }
        return pitches;
      });
    const visit = (string: number, pitches: number[]): void => {
      if (string < choices.length) {
        for (const pitch of choices[string]!) {
          visit(string + 1, pitch < 0 ? pitches : [...pitches, pitch]);
        }
        return;
      }
      if (pitches.length < 2) return;
      const tones = new Set(pitches.map((pitch) => pitch % 12));
      const bass = Math.min(...pitches);
      if (bass % 12 !== chord.bassPitchClass) return;
      const score =
        required.filter((pitch) => tones.has(pitch)).length * 100 +
        tones.size * 30 +
        Number(bass % 12 === chord.bassPitchClass) * 80 +
        pitches.length * 2 -
        position * 3 -
        (Math.max(...pitches) - bass) * 0.1;
      if (score > bestScore) {
        bestScore = score;
        best = pitches;
      }
    };
    visit(0, []);
  }
  if (best.length === 0) throw new Error("Cannot realize a chord with the configured string tuning.");
  return best;
}
