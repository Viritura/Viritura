import { describe, expect, it } from "vitest";
import { collectLeaves, semanticDiff } from "../../diff/semanticDiff";
import { computeAllMeasureRects, computeDiffFocusRect } from "../useDiffEngineHelpers";

describe("computeDiffFocusRect", () => {
  it("includes a changed note's accidental without including a sibling note or accidental", () => {
    const original = {
      parts: [
        {
          measures: [
            {
              sequences: [
                {
                  content: [
                    {
                      id: "chord",
                      notes: [
                        { pitch: { step: "C", octave: 4, alter: 1 } },
                        { pitch: { step: "E", octave: 4, alter: 1 } },
                      ],
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    };
    const modified = structuredClone(original);
    modified.parts[0]!.measures[0]!.sequences[0]!.content[0]!.notes[0]!.pitch.alter = -1;
    const selectedNote = collectLeaves(semanticDiff(original, modified)).find((node) => node.summary.includes("Pitch"));
    const dl = {
      width: 100,
      height: 100,
      commands: [],
      elementBboxes: [
        { elementId: "p0/m0/s0/chord/n0", bbox: { x: 20, y: 20, width: 5, height: 5 } },
        { elementId: "p0/m0/s0/chord/acc0", bbox: { x: 10, y: 20, width: 5, height: 5 } },
        { elementId: "p0/m0/s0/chord/n1", bbox: { x: 70, y: 70, width: 5, height: 5 } },
        { elementId: "p0/m0/s0/chord/acc1", bbox: { x: 60, y: 70, width: 5, height: 5 } },
      ],
    };

    expect(computeDiffFocusRect(selectedNote ?? null, dl, [], original, dl, "original")).toEqual({
      x: 6,
      y: 16,
      w: 23,
      h: 13,
    });
    expect(computeDiffFocusRect(selectedNote ?? null, dl, [], modified, dl, "modified")).toEqual({
      x: 6,
      y: 16,
      w: 23,
      h: 13,
    });
  });

  it("uses side-specific paths and isolates the selected chord note", () => {
    const original = {
      parts: [
        {
          measures: [
            {
              sequences: [
                {
                  content: [
                    {
                      id: "target",
                      duration: { base: "quarter" },
                      notes: [{ pitch: { step: "C", octave: 4 } }, { pitch: { step: "E", octave: 4 } }],
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    };
    const modified = structuredClone(original);
    modified.parts[0]!.measures[0]!.sequences[0]!.content.unshift({
      id: "inserted",
      duration: { base: "quarter" },
      notes: [{ pitch: { step: "G", octave: 4 } }],
    });
    modified.parts[0]!.measures[0]!.sequences[0]!.content[1]!.notes[0]!.pitch = { step: "D", octave: 4 };

    const diffTree = semanticDiff(original, modified);
    const selectedNote = collectLeaves(diffTree).find((node) => node.summary.includes("Pitch C4 → D4"));
    expect(selectedNote?.beforePath).toContain("content[0].notes[0]");
    expect(selectedNote?.afterPath).toContain("content[1].notes[0]");

    const originalDl = {
      width: 100,
      height: 100,
      commands: [],
      elementBboxes: [
        { elementId: "p0/m0/s0/target/n0", bbox: { x: 10, y: 11, width: 5, height: 7 } },
        { elementId: "p0/m0/s0/target/n1", bbox: { x: 80, y: 81, width: 15, height: 17 } },
      ],
    };
    const modifiedDl = {
      ...originalDl,
      elementBboxes: [
        { elementId: "p0/m0/s0/inserted", bbox: { x: 4, y: 5, width: 3, height: 4 } },
        { elementId: "p0/m0/s0/target/n0", bbox: { x: 20, y: 21, width: 5, height: 7 } },
        { elementId: "p0/m0/s0/target/n1", bbox: { x: 80, y: 81, width: 15, height: 17 } },
      ],
    };

    expect(computeDiffFocusRect(selectedNote ?? null, originalDl, [], original, modifiedDl, "original")).toEqual({
      x: 6,
      y: 7,
      w: 13,
      h: 15,
    });
    expect(computeDiffFocusRect(selectedNote ?? null, modifiedDl, [], modified, originalDl, "modified")).toEqual({
      x: 16,
      y: 17,
      w: 13,
      h: 15,
    });
    expect(computeAllMeasureRects(diffTree, modifiedDl, [], modified, originalDl, "modified").get(0)).toEqual({
      x: 0,
      y: 1,
      w: 29,
      h: 31,
    });
  });
});
