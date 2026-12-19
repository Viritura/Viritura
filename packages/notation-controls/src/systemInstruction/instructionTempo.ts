import {
  measureTempoInstructions,
  resolveTempoSwing,
  type ResolvedTempoSwing,
  type Score,
  type SystemText,
  type Tempo,
} from "@viritura/core";

export function withInstructionBpm(instruction: SystemText, bpm: number | undefined): SystemText {
  const current = instruction.tempo;
  if (bpm !== undefined) {
    if (!Number.isFinite(bpm) || bpm <= 0) throw new RangeError("BPM must be greater than zero.");
    return {
      ...instruction,
      tempo: {
        bpm,
        value: current?.value ?? { base: "quarter" },
        swing: current?.swing,
        showMetronomeMark: current?.showMetronomeMark,
        clickSubdivision: current?.clickSubdivision,
        clickGrouping: current?.clickGrouping,
      },
    };
  }
  const { tempo: _tempo, ...text } = instruction;
  if (current?.swing)
    return {
      ...text,
      tempo: { swing: current.swing, clickSubdivision: current.clickSubdivision, clickGrouping: current.clickGrouping },
    };
  return current?.clickSubdivision !== undefined
    ? { ...text, tempo: { clickSubdivision: current.clickSubdivision, clickGrouping: current.clickGrouping } }
    : text;
}

export function resolveInstructionSwing(
  score: Score,
  measureIndex: number,
  instruction: SystemText,
  legacyTempoIndex?: number,
): ResolvedTempoSwing {
  const measure = score.global.measures[measureIndex];
  if (!measure) throw new RangeError("The instruction's bar no longer exists.");
  const tempos: Tempo[] = measureTempoInstructions({
    ...measure,
    tempos: measure.tempos?.filter((_, index) => index !== legacyTempoIndex),
    systemText: measure.systemText?.filter((text) => text.id !== instruction.id),
  });
  tempos.push({ ...instruction.tempo, text: instruction.text, location: instruction.position });
  const measures = [...score.global.measures];
  measures[measureIndex] = { ...measure, tempos, systemText: undefined };
  return resolveTempoSwing(measures, measureIndex, tempos.length - 1);
}
