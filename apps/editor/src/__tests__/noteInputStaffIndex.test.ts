import { describe, expect, it, vi } from "vitest";
import type { Score } from "@viritura/core";
import type { KeyboardHandlerContext } from "../keyboard/types";

import { navigateNoteInputStaffPart } from "../keyboard/noteInputArrows";
import {
  normalizePartLocalStaffIndex,
  resolveActiveClefForStaff,
  resolveStaffPitchAnchor,
} from "../keyboard/noteInputShared";
import { defaultPitchForClef } from "../input/octaveLogic";

function scoreWithLaterTreblePart(): Score {
  return {
    mnx: { version: 1 },
    global: { measures: [{}] },
    parts: [
      {
        name: "Piano",
        staves: 2,
        measures: [
          {
            sequences: [
              { staff: 1, content: [] },
              { staff: 2, content: [] },
            ],
          },
        ],
      },
      {
        name: "Violin",
        measures: [
          {
            clefs: [{ clef: { sign: "G", staffPosition: -2 } }],
            sequences: [{ content: [] }],
          },
        ],
      },
    ],
  };
}

describe("note-input cursor staff normalization", () => {
  it("normalizes a global visual index to staff zero for a later single-staff part", () => {
    const score = scoreWithLaterTreblePart();

    expect(normalizePartLocalStaffIndex(score, 1, 2)).toBe(0);
  });

  it("does not misclassify a later treble part as bass clef", () => {
    const score = scoreWithLaterTreblePart();
    const clef = resolveActiveClefForStaff(score, 1, 2, 0);

    expect(clef.sign).toBe("G");
    expect(defaultPitchForClef(clef)).toEqual({ step: "B", octave: 4 });
  });

  it("preserves a valid lower grand-staff index", () => {
    const score = scoreWithLaterTreblePart();

    expect(normalizePartLocalStaffIndex(score, 0, 1)).toBe(1);
  });

  it("uses the nearest previous pitch in the destination staff and voice", () => {
    const score = scoreWithLaterTreblePart();
    score.parts[0]!.measures[0]!.clefs = [{ staff: 2, clef: { sign: "F", staffPosition: 2 } }];
    score.parts[0]!.measures[0]!.sequences = [
      {
        staff: 1,
        content: [{ type: "event", duration: { base: "quarter" }, notes: [{ pitch: { step: "B", octave: 4 } }] }],
      },
      {
        staff: 2,
        content: [
          { type: "event", duration: { base: "quarter" }, notes: [{ pitch: { step: "E", octave: 2 } }] },
          { type: "event", duration: { base: "quarter" }, rest: {} },
        ],
      },
    ];

    expect(resolveStaffPitchAnchor(score, 0, 1, 0, 2, { lane: 1, staff: 2 })).toEqual({ step: "E", octave: 2 });
  });

  it("seeds octave memory from the destination staff when navigating between staves", () => {
    const score = scoreWithLaterTreblePart();
    score.parts[0]!.measures[0]!.sequences = [
      {
        staff: 1,
        content: [{ type: "event", duration: { base: "quarter" }, notes: [{ pitch: { step: "B", octave: 4 } }] }],
      },
      {
        staff: 2,
        content: [{ type: "event", duration: { base: "quarter" }, notes: [{ pitch: { step: "E", octave: 2 } }] }],
      },
    ];
    const setLastPitch = vi.fn();
    const context = {
      getNoteInput: () => ({ currentVoice: 1 }),
      setCursor: vi.fn(),
      setLastPitch,
    };

    navigateNoteInputStaffPart("down", context as unknown as KeyboardHandlerContext, score, {
      measureIndex: 0,
      beatPosition: 1,
      partIndex: 0,
      staffIndex: 0,
    });

    expect(setLastPitch).toHaveBeenCalledWith({ step: "E", octave: 2 });
  });

  it("does not carry a pitch across a clef change", () => {
    const score = scoreWithLaterTreblePart();
    score.parts[0]!.measures[0]!.clefs = [
      { staff: 2, clef: { sign: "F", staffPosition: 2 } },
      { staff: 2, position: { fraction: [1, 4] }, clef: { sign: "G", staffPosition: -2 } },
    ];
    score.parts[0]!.measures[0]!.sequences[1]!.content = [
      { type: "event", duration: { base: "quarter" }, notes: [{ pitch: { step: "E", octave: 2 } }] },
    ];

    expect(resolveStaffPitchAnchor(score, 0, 1, 0, 2, { lane: 1, staff: 2 })).toEqual({ step: "B", octave: 4 });
  });

  it("uses the most recent pitch across a barline when the destination staff has no local note", () => {
    const score = scoreWithLaterTreblePart();
    score.parts[0]!.measures.push({
      sequences: [
        { staff: 1, content: [] },
        {
          staff: 2,
          content: [{ type: "event", duration: { base: "quarter" }, notes: [{ pitch: { step: "A", octave: 1 } }] }],
        },
      ],
    });

    expect(resolveStaffPitchAnchor(score, 0, 1, 1, 1, { lane: 1, staff: 2 })).toEqual({ step: "A", octave: 1 });
    expect(resolveStaffPitchAnchor(score, 0, 1, 2, 0, { lane: 1, staff: 2 })).toEqual({ step: "A", octave: 1 });
  });
});
