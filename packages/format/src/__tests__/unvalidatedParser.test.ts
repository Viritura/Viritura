import { describe, expect, it } from "vitest";
import { parseMnx, parseMnxUnvalidated } from "../index";

describe("schema-independent MNX parser", () => {
  it("builds the model without schema validation while parseMnx remains guarded", () => {
    const raw = { mnx: { version: 1 }, global: { measures: [{}] }, parts: [] };
    expect(parseMnxUnvalidated(raw).global.measures).toHaveLength(1);
    expect(() => parseMnx({ ...raw, unexpected: true })).toThrow();
  });

  it("rejects legacy layout changes in both parser entry points", () => {
    const raw = {
      mnx: { version: 1 },
      global: { measures: [{ id: "m" }] },
      parts: [],
      scores: [{ name: "Score", pages: [{ systems: [{ measure: "m", layoutChanges: [] }] }] }],
    };
    for (const parse of [parseMnx, parseMnxUnvalidated]) {
      expect(() => parse(raw)).toThrow(/layoutChanges.*staffChanges/);
    }
  });

  it.each([
    [
      "missing staff",
      { staff: "missing", start: { measure: "m0", position: { fraction: [0, 1] } }, sources: [{ part: "p" }] },
    ],
    [
      "missing part",
      { staff: "s", start: { measure: "m0", position: { fraction: [0, 1] } }, sources: [{ part: "missing" }] },
    ],
    ["no sources", { staff: "s", start: { measure: "m0", position: { fraction: [0, 1] } }, sources: [] }],
    [
      "outside system",
      { staff: "s", start: { measure: "m1", position: { fraction: [0, 1] } }, sources: [{ part: "p" }] },
    ],
    [
      "reversed",
      {
        staff: "s",
        start: { measure: "m0", position: { fraction: [1, 2] } },
        end: { measure: "m0", position: { fraction: [1, 4] } },
        sources: [{ part: "p" }],
      },
    ],
    [
      "outside measure",
      { staff: "s", start: { measure: "m0", position: { fraction: [5, 4] } }, sources: [{ part: "p" }] },
    ],
  ])("rejects a staff change with %s in validated and unvalidated parsing", (_label, change) => {
    const raw = {
      mnx: { version: 1 },
      global: { measures: [{ id: "m0", time: { count: 4, unit: 4 } }, { id: "m1" }] },
      parts: [{ id: "p", measures: [{ sequences: [] }, { sequences: [] }] }],
      layouts: [{ id: "l", content: [{ type: "staff", id: "s", sources: [{ part: "p" }] }] }],
      scores: [
        {
          name: "Score",
          layout: "l",
          pages: [{ systems: [{ measure: "m0", staffChanges: [change] }, { measure: "m1" }] }],
        },
      ],
    };
    for (const parse of [parseMnx, parseMnxUnvalidated]) expect(() => parse(raw)).toThrow(/staff|part|position|end/i);
  });

  it("ignores staff changes on a system whose start measure is absent, as layout does", () => {
    const change = { staff: "s", start: { measure: "m9", position: { fraction: [0, 1] } }, sources: [{ part: "p" }] };
    const raw = {
      mnx: { version: 1 },
      global: { measures: [{ id: "m0", time: { count: 4, unit: 4 } }] },
      parts: [{ id: "p", measures: [{ sequences: [] }] }],
      layouts: [{ id: "l", content: [{ type: "staff", id: "s", sources: [{ part: "p" }] }] }],
      scores: [
        {
          name: "Score",
          layout: "l",
          pages: [{ systems: [{ measure: "m0" }, { measure: "m9", staffChanges: [change] }] }],
        },
      ],
    };
    for (const parse of [parseMnx, parseMnxUnvalidated]) expect(() => parse(raw)).not.toThrow();
  });

  it("rejects overlapping changes to the same staff but permits changes to different staves", () => {
    const change = (staff: string, start: number, end: number) => ({
      staff,
      start: { measure: "m", position: { fraction: [start, 4] } },
      end: { measure: "m", position: { fraction: [end, 4] } },
      sources: [{ part: "p" }],
    });
    const raw = {
      mnx: { version: 1 },
      global: { measures: [{ id: "m", time: { count: 4, unit: 4 } }] },
      parts: [{ id: "p", measures: [{ sequences: [] }] }],
      layouts: [
        {
          id: "l",
          content: [
            { type: "staff", id: "a", sources: [{ part: "p" }] },
            { type: "staff", id: "b", sources: [{ part: "p" }] },
          ],
        },
      ],
      scores: [
        {
          name: "Score",
          layout: "l",
          pages: [
            {
              systems: [
                {
                  measure: "m",
                  staffChanges: [change("a", 0, 3), change("b", 1, 4)],
                },
              ],
            },
          ],
        },
      ],
    };
    expect(() => parseMnx(raw)).not.toThrow();
    raw.scores[0]!.pages[0]!.systems[0]!.staffChanges[1]!.staff = "a";
    for (const parse of [parseMnx, parseMnxUnvalidated]) expect(() => parse(raw)).toThrow(/overlap/);
  });

  it("allows positions past the nominal meter in an open measure", () => {
    const raw = {
      mnx: { version: 1 },
      global: {
        measures: [
          {
            id: "m",
            time: { count: 4, unit: 4 },
            _x: { viritura: { senzaMisura: true } },
          },
        ],
      },
      parts: [
        {
          id: "p",
          measures: [
            {
              sequences: [
                {
                  content: Array.from({ length: 7 }, () => ({
                    type: "event",
                    duration: { base: "quarter" },
                    notes: [{ pitch: { step: "C", octave: 4 } }],
                  })),
                },
              ],
            },
          ],
        },
      ],
      layouts: [{ id: "l", content: [{ type: "staff", id: "s", sources: [{ part: "p" }] }] }],
      scores: [
        {
          name: "Score",
          layout: "l",
          pages: [
            {
              systems: [
                {
                  measure: "m",
                  staffChanges: [
                    {
                      staff: "s",
                      start: { measure: "m", position: { fraction: [5, 4] } },
                      end: { measure: "m", position: { fraction: [6, 4] } },
                      sources: [{ part: "p" }],
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    };
    for (const parse of [parseMnx, parseMnxUnvalidated]) expect(() => parse(raw)).not.toThrow();
    raw.scores[0]!.pages[0]!.systems[0]!.staffChanges[0]!.end!.position.fraction = [2, 1];
    for (const parse of [parseMnx, parseMnxUnvalidated]) expect(() => parse(raw)).toThrow(/within its measure/);
  });

  it("uses the exact written pickup length, including tuplets and fractional spaces", () => {
    const raw = {
      mnx: { version: 1 },
      global: { measures: [{ id: "m", number: 0, time: { count: 4, unit: 4 } }] },
      parts: [
        {
          id: "p",
          measures: [
            {
              sequences: [
                {
                  content: [
                    {
                      type: "tuplet",
                      inner: { duration: { base: "eighth" }, multiple: 3 },
                      outer: { duration: { base: "eighth" }, multiple: 2 },
                      content: Array.from({ length: 3 }, () => ({
                        type: "event",
                        duration: { base: "eighth" },
                        rest: {},
                      })),
                    },
                    { type: "space", duration: [1, 3] },
                  ],
                },
              ],
            },
          ],
        },
      ],
      layouts: [{ id: "l", content: [{ type: "staff", id: "s", sources: [{ part: "p" }] }] }],
      scores: [
        {
          name: "Score",
          layout: "l",
          pages: [
            {
              systems: [
                {
                  measure: "m",
                  staffChanges: [
                    {
                      staff: "s",
                      start: { measure: "m", position: { fraction: [1, 2] } },
                      end: { measure: "m", position: { fraction: [7, 12] } },
                      sources: [{ part: "p" }],
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    };
    for (const parse of [parseMnx, parseMnxUnvalidated]) expect(() => parse(raw)).not.toThrow();
    raw.scores[0]!.pages[0]!.systems[0]!.staffChanges[0]!.start.position.fraction = [7, 12];
    for (const parse of [parseMnx, parseMnxUnvalidated]) expect(() => parse(raw)).toThrow(/within its measure/);
  });

  it("uses the default 4/4 meter when validating staff-change positions", () => {
    const raw = {
      mnx: { version: 1 },
      global: { measures: [{ id: "m" }] },
      parts: [{ id: "p", measures: [{ sequences: [] }] }],
      layouts: [{ id: "l", content: [{ type: "staff", id: "s", sources: [{ part: "p" }] }] }],
      scores: [
        {
          name: "Score",
          layout: "l",
          pages: [
            {
              systems: [
                {
                  measure: "m",
                  staffChanges: [
                    {
                      staff: "s",
                      start: { measure: "m", position: { fraction: [5, 4] } },
                      sources: [{ part: "p" }],
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    };
    for (const parse of [parseMnx, parseMnxUnvalidated]) expect(() => parse(raw)).toThrow(/within its measure/);
  });
});
