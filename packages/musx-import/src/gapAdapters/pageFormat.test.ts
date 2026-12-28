import { describe, expect, it } from "vitest";
import type { DenigmaGap, DenigmaGapReport } from "../types";
import { applyDenigmaGapReport } from "./applyGapReport";
import type { JsonRecord } from "./types";

/** EVPU lengths chosen to convert to whole millimetres or inches: 288 EVPU = 25.4 mm. */
const INCH = 288;

interface PageSpec {
  width?: number;
  height?: number;
  margins?: { top: number; right: number; bottom: number; left: number };
  scaling?: number;
}

interface SystemSpec {
  left?: number;
  right?: number;
  staffSpace?: number;
}

interface ViewSpec {
  pages: Array<{ format?: PageSpec; systems: SystemSpec[] }>;
  /** Parts drawn by the view, all of them by default. */
  parts?: string[];
  /** Zero-based systems whose staves carry names. */
  namedSystems?: number[];
}

const INCH_MARGINS = { top: INCH, right: INCH, bottom: INCH, left: INCH };

function pageFormat(anchor: string, spec: PageSpec = {}): DenigmaGap {
  return {
    anchor,
    extent: "complete",
    type: "page-format",
    pageFormat: { unit: "evpu", width: 2448, height: 3168, margins: INCH_MARGINS, scaling: 1, ...spec },
  };
}

function systemFormat(anchor: string, { left = 0, right = 0, staffSpace = 24 }: SystemSpec = {}): DenigmaGap {
  return {
    anchor,
    extent: "complete",
    type: "system-format",
    systemFormat: { unit: "evpu", margins: { left, right }, scaling: staffSpace / 24, staffSpace },
  };
}

function build(views: ViewSpec[], extraGaps: DenigmaGap[] = [], schemaVersion: 8 | 10 = 10) {
  const gaps: DenigmaGap[] = [];
  const layouts: JsonRecord[] = [];
  const allParts = ["P1", "P2"];
  const scores = views.map((view, viewIndex) => {
    const id = `score${viewIndex}`;
    const parts = view.parts ?? allParts;
    const layout = (layoutId: string, named: boolean): string => {
      layouts.push({
        id: layoutId,
        content: parts.map((part) => ({
          type: "staff",
          sources: [{ part }],
          ...(named ? { labelRef: { ref: "name" } } : {}),
        })),
      });
      return layoutId;
    };
    let systemIndex = 0;
    return {
      id,
      name: `View ${viewIndex}`,
      layout: layout(`${id}-scroll`, true),
      pages: view.pages.map((page, pageIndex) => {
        const pageId = `${id}.page${pageIndex + 1}`;
        gaps.push(pageFormat(pageId, page.format));
        return {
          id: pageId,
          systems: page.systems.map((system) => {
            const index = systemIndex++;
            const systemId = `${id}.system${index + 1}`;
            gaps.push(systemFormat(systemId, system));
            return {
              id: systemId,
              measure: "m1",
              layout: layout(`${id}-sys${index}`, view.namedSystems?.includes(index) ?? false),
            };
          }),
        };
      }),
    };
  });
  const source = {
    mnx: { version: 67 },
    global: { measures: [{}] },
    parts: allParts.map((id) => ({ id, measures: [{ sequences: [] }] })),
    layouts,
    scores,
  };
  const report: DenigmaGapReport = {
    schemaVersion,
    producer: { name: "denigma", version: "4.0.0", commit: "38230fae" },
    gaps: [...(schemaVersion === 10 ? gaps : []), ...extraGaps],
    fonts: { "1": { name: "Times", size: 12, absolute: true }, "2": { name: "Times", size: 12 } },
  };
  const result = applyDenigmaGapReport(JSON.stringify(source), report);
  const document = JSON.parse(result.mnxJson) as JsonRecord & { scores: JsonRecord[] };
  const vendor = (value: JsonRecord): JsonRecord =>
    ((value["_x"] as JsonRecord | undefined)?.["viritura"] as JsonRecord | undefined) ?? {};
  return {
    ...result,
    defaults: vendor(document)["pageSetupDefaults"] as Record<"score" | "part", JsonRecord> | undefined,
    overrides: document.scores.map((score) => vendor(score)["pageSetup"]),
    frames: document.scores.map((score) => (vendor(score)["textFrames"] ?? []) as JsonRecord[]),
  };
}

const margins = (result: ReturnType<typeof build>) => result.defaults?.score["margins"];

describe("page and system formats", () => {
  it("converts drawn EVPU lengths to page size, margins and spatium", () => {
    const result = build([{ pages: [{ systems: [{ staffSpace: 16.8 }, { staffSpace: 16.8 }] }] }]);
    expect(result.defaults).toEqual({
      score: {
        width: 215.9,
        height: 279.4,
        orientation: "portrait",
        margins: { top: 25.4, right: 25.4, bottom: 25.4, left: 25.4 },
        // 16.8 EVPU x 25.4 / 288, with no further scaling.
        spatiumMm: 1.4817,
      },
    });
    expect(result.outcomes.every((entry) => entry.disposition === "handled")).toBe(true);
    expect(result.diagnostics).toEqual([]);
  });

  it("marks wide pages as landscape", () => {
    const result = build([{ pages: [{ format: { width: 3168, height: 2448 }, systems: [{}] }] }]);
    expect(result.defaults?.score).toMatchObject({ width: 279.4, height: 215.9, orientation: "landscape" });
  });

  it("uses what most pages and systems share and reports the rest in one warning", () => {
    const wide = { margins: { ...INCH_MARGINS, top: 2 * INCH } };
    const result = build([
      { pages: [{ format: wide, systems: [{ staffSpace: 12 }] }, { systems: [{}, {}] }, { systems: [{}] }] },
    ]);
    expect(margins(result)).toMatchObject({ top: 25.4 });
    expect(result.defaults?.score["spatiumMm"]).toBe(2.1167);
    const partial = result.outcomes.filter((entry) => entry.disposition === "handled-partially");
    expect(partial.map((entry) => entry.anchor)).toEqual(["score0.page1", "score0.system1"]);
    expect(result.diagnostics).toHaveLength(1);
    expect(result.diagnostics[0]?.message).toContain('Page layout of "View 0"');
  });

  it("does not let blank pages decide the format", () => {
    const blank = { format: { width: 1000 }, systems: [] };
    const result = build([{ pages: [blank, blank, { systems: [{}] }] }]);
    expect(result.defaults?.score["width"]).toBe(215.9);
  });

  it("adds shared system margins to the page margins when no names are shown", () => {
    const result = build([
      { pages: [{ systems: [{ left: 144, right: 72 }, ...Array(2).fill({ left: 144, right: 72 })] }] },
    ]);
    expect(margins(result)).toEqual({ top: 25.4, right: 31.75, bottom: 25.4, left: 38.1 });
    expect(result.outcomes.every((entry) => entry.disposition === "handled")).toBe(true);
  });

  it("leaves the left margin to the name gutter, even when only the first system is named", () => {
    const result = build([
      { namedSystems: [0], pages: [{ systems: [{ left: 288 }, { left: 144, right: 72 }, { left: 144, right: 72 }] }] },
    ]);
    expect(margins(result)).toMatchObject({ left: 25.4, right: 31.75 });
    expect(result.diagnostics[0]?.message).toContain("reserves for instrument names");
  });

  it("accepts a first-system indent equal to Viritura's single-part indent and reports others", () => {
    const part = (left: number): ViewSpec => ({ parts: ["P1"], pages: [{ systems: [{ left }, {}, {}] }] });
    expect(build([part(96)]).diagnostics).toEqual([]);
    expect(build([part(288)]).diagnostics[0]?.message).toContain("first system's indent");
  });

  it("clamps margins that would be negative", () => {
    const result = build([{ pages: [{ systems: [{}, { right: -2 * INCH }, { right: -2 * INCH }] }] }]);
    expect(margins(result)).toMatchObject({ right: 0 });
    expect(result.diagnostics[0]?.message).toContain("Negative margins");
  });

  it("stores profiles for score and parts and overrides only differing fields", () => {
    const part = (staffSpace: number): ViewSpec => ({
      parts: ["P1"],
      pages: [{ systems: [{ left: staffSpace * 4, staffSpace }, { staffSpace }] }],
    });
    const result = build([{ pages: [{ systems: [{ staffSpace: 12 }] }] }, part(18), part(24), part(24)]);
    expect(result.defaults?.score["spatiumMm"]).toBe(1.0583);
    expect(result.defaults?.part["spatiumMm"]).toBe(2.1167);
    expect(result.overrides).toEqual([undefined, { spatiumMm: 1.5875 }, undefined, undefined]);
  });

  it("reports malformed formats and leaves older reports without page setup", () => {
    const malformed = { ...pageFormat("score0.page9"), pageFormat: { unit: "mm" } };
    const result = build([{ pages: [{ systems: [{}] }] }], [malformed]);
    expect(result.outcomes.at(-1)?.disposition).toBe("unhandled");
    expect(result.diagnostics).toHaveLength(1);
    expect(build([{ pages: [{ systems: [{}] }] }], [], 8).defaults).toBeUndefined();
  });
});

describe("page text on imported pages", () => {
  const pageText = (overrides: JsonRecord = {}, anchors = ["score0.page1"], font = "1"): DenigmaGap => ({
    type: "page-text",
    extent: "complete",
    pageText: {
      text: { plain: "Title", runs: [{ text: "Title", font }] },
      unit: "evpu",
      alignment: { horizontal: "left", vertical: "top", horizontalFrom: "margin", verticalFrom: "margin" },
      position: { offsetX: 288, offsetY: -144, independentRightPages: false },
      frame: { unit: "evpu", width: 576, height: 0, justify: "left", inset: 0, showBorder: false },
      placements: anchors.map((anchor) => ({ kind: "page", anchor })),
      ...overrides,
    },
  });

  /** Drawn position in mm from the page's top-left corner, for text anchored top left. */
  function drawn(result: ReturnType<typeof build>, view = 0) {
    const setup = { ...result.defaults!.score, ...(result.overrides[view] as JsonRecord | undefined) } as {
      margins: { left: number; top: number };
      spatiumMm: number;
    };
    const frame = result.frames[view]![0] as {
      placement: { offset: { x: number; y: number } };
      width: { value: number };
      content: Array<{ style?: { size?: number } }>;
    };
    return {
      x: setup.margins.left + frame.placement.offset.x * setup.spatiumMm,
      y: setup.margins.top + frame.placement.offset.y * setup.spatiumMm,
      width: frame.width.value * setup.spatiumMm,
      points: ((frame.content[0]?.style?.size ?? 1) * 2 * setup.spatiumMm * 72) / 25.4,
    };
  }

  it.each([12, 24])("keeps text in place with a staff space of %d EVPU", (staffSpace) => {
    const system = { staffSpace, left: 144 };
    const result = build([{ pages: [{ systems: [system, system] }] }], [pageText()]);
    const text = drawn(result);
    // One inch in from the page's own margin, although 144 EVPU was folded into the stored margin.
    expect(text.x).toBeCloseTo(50.8, 2);
    expect(text.y).toBeCloseTo(38.1, 2);
    expect(text.width).toBeCloseTo(50.8, 2);
  });

  it("applies the page reduction to lengths and relative sizes but not absolute sizes", () => {
    const view = { pages: [{ format: { scaling: 0.5 }, systems: [{ staffSpace: 12 }] }] };
    const absolute = drawn(build([view], [pageText()]));
    expect(absolute.x).toBeCloseTo(38.1, 2);
    expect(absolute.points).toBeCloseTo(12, 2);
    expect(drawn(build([view], [pageText({}, undefined, "2")])).points).toBeCloseTo(6, 2);
  });

  it("prints one absolute size in views with different staff sizes", () => {
    const views = [16.8, 20.5].map((staffSpace) => ({ pages: [{ systems: [{ staffSpace }] }] }));
    const result = build(views, [pageText({}, ["score0.page1", "score1.page1"])]);
    expect(drawn(result, 0).points).toBeCloseTo(12, 2);
    expect(drawn(result, 1).points).toBeCloseTo(12, 2);
    expect(result.outcomes.at(-1)?.reason).toContain("Absolute font sizes");
  });

  it("aligns to the page edge exactly", () => {
    const alignment = { horizontal: "left", vertical: "top", horizontalFrom: "page-edge", verticalFrom: "page-edge" };
    const result = build([{ pages: [{ systems: [{}] }] }], [pageText({ alignment })]);
    expect(drawn(result).x).toBeCloseTo(25.4, 2);
    expect(drawn(result).y).toBeCloseTo(12.7, 2);
    expect(result.outcomes.at(-1)?.reason).not.toContain("approximated using the printable margin");
  });

  it("puts text without a frame width at its page alignment", () => {
    const alignment = { horizontal: "right", vertical: "top", horizontalFrom: "margin", verticalFrom: "margin" };
    const frame = { unit: "evpu", width: 0, height: 0, justify: "center", inset: 0, showBorder: false };
    const result = build([{ pages: [{ systems: [{}] }] }], [pageText({ alignment, frame })]);
    expect(result.frames[0]![0]).toMatchObject({ horizontalAlignment: "right", paragraphJustification: "right" });
  });

  it("keeps default geometry and omits sizes for reports without page formats", () => {
    const result = build([{ pages: [{ systems: [{}] }] }], [pageText()], 8);
    expect(result.frames[0]![0]).toMatchObject({
      placement: { offset: { x: 12, y: 6 } },
      content: [{ text: "Title" }],
    });
  });
});
