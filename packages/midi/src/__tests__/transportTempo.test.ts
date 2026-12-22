import { describe, expect, it } from "vitest";
import { transportTempoMap } from "../playbackTiming";
import { TempoModel } from "../tempoModel";

describe("transportTempoMap", () => {
  it("carries ramps and holds the position through a caesura", () => {
    const model = TempoModel.build(
      [
        { startBeat: 0, endBeat: 4, startBpm: 120, endBpm: 120 },
        { startBeat: 4, endBeat: 8, startBpm: 120, endBpm: 60 },
        { startBeat: 8, endBeat: Infinity, startBpm: 60, endBpm: 60 },
      ],
      [{ beat: 8, seconds: 1.5 }],
    );

    const { segments } = transportTempoMap({ model, measureStartBeats: [0], measureTimeSignatures: [] });

    expect(segments[1]).toMatchObject({ seconds: 2, quarters: 4, bpm: 120, slope: -15, paused: false });
    const pause = segments.find((segment) => segment.paused)!;
    const resume = segments.at(-1)!;
    expect(pause).toMatchObject({ quarters: 8, slope: 0 });
    expect(pause.bpm).toBeCloseTo(60);
    expect(resume.seconds - pause.seconds).toBeCloseTo(1.5);
    expect(resume).toMatchObject({ quarters: 8, bpm: 60, slope: 0, paused: false });
  });

  it("emits meter changes in host-supported denominators only", () => {
    const model = TempoModel.build([{ startBeat: 0, endBeat: Infinity, startBpm: 60, endBpm: 60 }]);

    const { meters } = transportTempoMap({
      model,
      measureStartBeats: [0, 4, 8, 9, 9.75],
      measureTimeSignatures: [
        { count: 4, unit: 4 },
        { count: 4, unit: 4 },
        { count: 6, unit: 32 },
        { count: 3, unit: 64 },
        { count: 7, unit: 8 },
      ],
    });

    expect(meters).toEqual([
      { seconds: 0, quarters: 0, numerator: 4, denominator: 4 },
      { seconds: 8, quarters: 8, numerator: 3, denominator: 16 },
      { seconds: 9.75, quarters: 9.75, numerator: 7, denominator: 8 },
    ]);
  });
});
