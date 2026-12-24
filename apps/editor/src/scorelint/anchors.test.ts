import { expect, it } from "vitest";
import { parseMnx, serializeMnx } from "@viritura/format";
import { resolveIssueAnchor } from "./anchors";

const score = parseMnx({
  mnx: { version: 1 },
  global: { measures: [{ number: 0 }] },
  parts: [
    {
      id: "piano",
      name: "Piano",
      measures: [
        {
          sequences: [
            {
              content: [
                {
                  type: "event",
                  id: "attack",
                  duration: { base: "quarter" },
                  notes: [{ id: "pitch", pitch: { step: "C", octave: 4 } }],
                },
              ],
            },
          ],
        },
      ],
    },
  ],
});
const wire = serializeMnx(score);
const selector = "/parts/0/measures/0/sequences/0/content/0/notes/0";

it("uses the authorized note only when the exact snapshot corroborates the selector", () => {
  const location = { selector, partId: "piano", measureIndex: 0, measure: "0", staff: 1, elementId: "pitch" };
  expect(resolveIssueAnchor(score, wire, location)).toEqual({
    partIndex: 0,
    measureIndex: 0,
    staff: 1,
    elementId: "p0/m0/s0/attack/n0",
  });
  expect(resolveIssueAnchor(score, wire, { ...location, elementId: "other-note" })).toBeNull();
  expect(resolveIssueAnchor(score, wire, { ...location, measureIndex: 3 })).toBeNull();
});

it("distinguishes part and score measures without guessing a location for unknown paths", () => {
  expect(resolveIssueAnchor(score, wire, { selector: "/global/measures/0" })).toEqual({ measureIndex: 0 });
  expect(resolveIssueAnchor(score, wire, { selector: "/parts/0/measures/0", partId: "piano" })).toMatchObject({
    partIndex: 0,
    measureIndex: 0,
  });
  expect(resolveIssueAnchor(score, wire, { selector: "/parts/0", partId: "piano" })).toBeNull();
});
