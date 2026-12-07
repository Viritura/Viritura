import { describe, expect, it, afterEach, beforeEach, vi } from "vitest";
import type { Score } from "@viritura/core";
import { DEFAULT_PAGE_SETUP, DEFAULT_PART_PAGE_SETUP } from "@viritura/core";
import { serializeMnx } from "@viritura/format";
import {
  type DisplayList,
  exportPdfBatch,
  getScoreInfo,
  wasmComputeMnxScoreLayout,
  wasmComputeFullScoreLayout,
  wasmComputeLayout,
} from "@viritura/renderer";
import {
  exportScoresToPdf,
  formatFilename,
  resolvePageSetupForScore,
  getScoreDisplayName,
  isDirectoryPickerSupported,
  renderScoreDisplayList,
} from "../publish/batchRender";

vi.mock("@viritura/renderer", () => ({
  exportPdfBatch: vi.fn(),
  getScoreInfo: vi.fn(),
  wasmComputeMnxScoreLayout: vi.fn(),
  wasmComputeFullScoreLayout: vi.fn(),
  wasmComputeLayout: vi.fn(),
}));

const baseScore = (): Score =>
  ({
    metadata: { title: "My Étude" },
    parts: [{ id: "p1", name: "Violin I" }],
    scores: [
      { id: "s0", name: "Full Score", layout: undefined as unknown as string },
      {
        id: "s1",
        name: "Violin I Part",
        layout: undefined as unknown as string,
        pageSetup: { ...DEFAULT_PART_PAGE_SETUP, spatiumMm: 1.5 },
      },
    ],
    layouts: [],
  }) as unknown as Score;

describe("exportScoresToPdf layout routing", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 200 })));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it.each([
    { scoreCount: 0, partCount: 0, scoreIndex: 0, route: "full" },
    { scoreCount: 0, partCount: 1, scoreIndex: 0, route: "part" },
    { scoreCount: 0, partCount: 2, scoreIndex: 0, route: "full" },
    { scoreCount: 1, partCount: 0, scoreIndex: 0, route: "mnx" },
    { scoreCount: 1, partCount: 1, scoreIndex: 0, route: "mnx" },
    { scoreCount: 1, partCount: 2, scoreIndex: 0, route: "mnx" },
    { scoreCount: 2, partCount: 0, scoreIndex: 1, route: "mnx" },
    { scoreCount: 2, partCount: 1, scoreIndex: 1, route: "mnx" },
    { scoreCount: 2, partCount: 2, scoreIndex: 1, route: "mnx" },
  ] as const)(
    "exports score $scoreIndex with $scoreCount scores and $partCount parts via $route layout",
    async ({ scoreCount, partCount, scoreIndex, route }) => {
      const score: Score = {
        mnx: { version: 1 },
        metadata: { title: "My Étude" },
        global: { measures: [] },
        parts: Array.from({ length: partCount }, (_, i) => ({
          id: `p${i}`,
          name: `Part ${i + 1}`,
          measures: [],
        })),
        scores: Array.from({ length: scoreCount }, (_, i) => ({
          name: `Edition ${i + 1}`,
          pageSetup: { ...DEFAULT_PAGE_SETUP, width: 200, spatiumMm: 1.5 },
        })),
      };
      const mnxJson = JSON.stringify(serializeMnx(score));
      vi.mocked(getScoreInfo).mockReturnValue({
        scoreCount,
        partCount,
        scoreNames: score.scores!.map((sd) => sd.name!),
        partNames: score.parts.map((part) => part.name),
        partIds: score.parts.map((part) => part.id),
        measureCount: 0,
        layoutCount: 0,
      });
      const renderers = {
        full: vi.mocked(wasmComputeFullScoreLayout),
        part: vi.mocked(wasmComputeLayout),
        mnx: vi.mocked(wasmComputeMnxScoreLayout),
      };
      const displayList: DisplayList = { commands: [], width: 2400, height: 3500 };
      renderers[route].mockReturnValue(displayList);
      const bytes = new Uint8Array([37, 80, 68, 70]);
      const onProgress = vi.fn();
      const name = scoreCount === 0 ? "Full score" : `Edition ${scoreIndex + 1}`;
      const ps = resolvePageSetupForScore(score, scoreIndex);
      expect(renderScoreDisplayList(mnxJson, scoreIndex, ps)).toBe(displayList);
      expect(getScoreInfo).toHaveBeenCalledExactlyOnceWith(mnxJson);
      vi.mocked(exportPdfBatch).mockResolvedValue([{ scoreIndex, name, bytes }]);
      const results = await exportScoresToPdf(score, { scoreIndices: [scoreIndex], embedMnx: true, onProgress });
      expect(results).toEqual([{ scoreIndex, name, bytes }]);
      const pageSetupJson = JSON.stringify({
        page_height: ps.height / ps.spatiumMm,
        page_margin_top: ps.margins.top / ps.spatiumMm,
        page_margin_bottom: ps.margins.bottom / ps.spatiumMm,
        page_margin_left: ps.margins.left / ps.spatiumMm,
        page_margin_right: ps.margins.right / ps.spatiumMm,
      });
      const sp = ps.spatiumMm * 12;
      const width = Math.round(ps.width * 12);
      const expectedArgs = {
        full: [mnxJson, sp, width, pageSetupJson],
        part: [mnxJson, 0, sp, width, pageSetupJson],
        mnx: [mnxJson, sp, width, scoreIndex, pageSetupJson],
      };
      expect(renderers[route]).toHaveBeenCalledExactlyOnceWith(...expectedArgs[route]);
      for (const [key, renderer] of Object.entries(renderers)) {
        if (key !== route) expect(renderer).not.toHaveBeenCalled();
      }
      expect(exportPdfBatch).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
          mnxJson,
          embeddedMnxJson: JSON.stringify(serializeMnx(score), null, 2),
          jobs: [
            {
              scoreIndex,
              name,
              pageSetupJson,
              options: {
                pageWidthMm: ps.width,
                pageHeightMm: ps.height,
                spatiumMm: ps.spatiumMm,
                spPixels: sp,
                title: `My Étude — ${name}`,
              },
            },
          ],
        }),
        onProgress,
        undefined,
      );
    },
  );

  it.each([
    { visibility: "auto", useWritten: false },
    { visibility: "show", useWritten: false },
    { visibility: "hide", useWritten: false },
    { visibility: "auto", useWritten: true },
    { visibility: "show", useWritten: true },
    { visibility: "hide", useWritten: true },
  ] as const)(
    "uses a single explicit source layout with $visibility chords and useWritten=$useWritten",
    async ({ visibility, useWritten }) => {
      const score: Score = {
        mnx: { version: 1 },
        global: {
          measures: [
            {
              chordSymbols: [
                {
                  position: { fraction: [0, 1] },
                  root: { step: "F", alter: 1 },
                  bass: { step: "B", alter: -1 },
                  quality: "major",
                },
                { position: { fraction: [1, 2] }, rawText: "C7(" },
              ],
            },
          ],
        },
        parts: [
          { id: "wind.flutes.flute", name: "Flute", chordSymbolVisibility: "hide", measures: [{ sequences: [] }] },
          {
            id: "clarinet",
            name: "Clarinet",
            chordSymbolVisibility: visibility,
            transposition: { interval: { halfSteps: 2, staffDistance: 1 } },
            measures: [{ sequences: [] }],
          },
        ],
        layouts: [{ id: "part", content: [{ type: "staff", sources: [{ part: "clarinet" }] }] }],
        scores: [{ name: "Clarinet part", layout: "part", useWritten }],
      };
      const before = structuredClone(score);
      const canonical = serializeMnx(score);
      vi.mocked(getScoreInfo).mockReturnValue({
        scoreCount: 1,
        partCount: 2,
        scoreNames: ["Clarinet part"],
        partNames: ["Flute", "Clarinet"],
        partIds: ["wind.flutes.flute", "clarinet"],
        measureCount: 1,
        layoutCount: 1,
      });
      const displayList: DisplayList = {
        width: 2400,
        height: 3500,
        commands: [{ type: "DrawText", x: 10, y: 20, text: "C7(", font: "serif", size: 12, color: "#000000" }],
      };
      vi.mocked(wasmComputeMnxScoreLayout).mockReturnValue(displayList);
      vi.mocked(exportPdfBatch).mockResolvedValue([]);

      await exportScoresToPdf(score, { scoreIndices: [0], embedMnx: true });
      expect(canonical).toMatchObject({
        global: {
          measures: [
            {
              _x: {
                viritura: {
                  chordSymbols: [{ root: { step: "F", alter: 1 }, bass: { step: "B", alter: -1 } }, { rawText: "C7(" }],
                },
              },
            },
          ],
        },
        parts: [
          { _x: { viritura: { chordSymbolVisibility: "hide" } } },
          {
            _x: { viritura: { chordSymbolVisibility: visibility } },
            transposition: { interval: { halfSteps: 2, staffDistance: 1 } },
          },
        ],
        layouts: score.layouts,
        scores: [{ layout: "part", useWritten }],
      });
      expect(wasmComputeLayout).not.toHaveBeenCalled();
      expect(wasmComputeFullScoreLayout).not.toHaveBeenCalled();
      expect(exportPdfBatch).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
          mnxJson: JSON.stringify(canonical),
          embeddedMnxJson: JSON.stringify(canonical, null, 2),
          jobs: [
            expect.objectContaining({
              scoreIndex: 0,
            }),
          ],
        }),
        undefined,
        undefined,
      );
      expect(score).toEqual(before);
    },
  );
});

describe("publish/batchRender helpers", () => {
  describe("formatFilename", () => {
    it("substitutes %TITLE% and %PART%", () => {
      const out = formatFilename("%TITLE% — %PART%", { title: "Sonata", part: "Violin I", partNumber: "" });
      expect(out).toBe("Sonata — Violin I");
    });

    it("falls back to 'score' when title is undefined", () => {
      const out = formatFilename("%TITLE% — %PART%", { title: undefined, part: "Cello", partNumber: "" });
      expect(out).toBe("score — Cello");
    });

    it("strips OS-illegal characters", () => {
      const out = formatFilename("%TITLE%/%PART%:bad?", { title: "A<B>C", part: "1|2", partNumber: "" });
      // Every reserved char becomes "-"
      expect(out).not.toMatch(/[<>:"/\\|?*]/);
      expect(out).toContain("A-B-C");
    });

    it("supports patterns with no tokens", () => {
      expect(formatFilename("export", { title: "X", part: "Y", partNumber: "" })).toBe("export");
    });

    it("substitutes repeated tokens", () => {
      const out = formatFilename("%PART%-%PART%", { title: "T", part: "Vn", partNumber: "" });
      expect(out).toBe("Vn-Vn");
    });

    it("substitutes repeated part numbers without changing token-like text in names", () => {
      const out = formatFilename("%PART_NUMBER%-%PART%-%PART_NUMBER%", {
        title: "T",
        part: "Part %PART_NUMBER%",
        partNumber: "03",
      });
      expect(out).toBe("03-Part %PART_NUMBER%-03");
    });

    it.each([
      ["Battle Medley\n", "Battle Medley"],
      [" A\r\nB\tC\u0000 ", "A B C-"],
      ["CON", "_CON"],
      ["LPT1.part", "_LPT1.part"],
      [" ... ", "score"],
      ["", "score"],
      ["Sonata. ", "Sonata"],
      ["$& %PART%", "$& %PART%"],
    ])("makes %j a portable filename without changing literal tokens", (title, expected) => {
      expect(formatFilename("%TITLE%", { title, part: "Flute", partNumber: "01" })).toBe(expected);
    });
  });

  describe("getScoreDisplayName", () => {
    it("returns the score's name when set", () => {
      const score = baseScore();
      expect(getScoreDisplayName(score, 0)).toBe("Full Score");
      expect(getScoreDisplayName(score, 1)).toBe("Violin I Part");
    });

    it("falls back to 'Full score' for index 0 with no name", () => {
      const score = { ...baseScore(), scores: [{ id: "s0" } as never] };
      expect(getScoreDisplayName(score as Score, 0)).toBe("Full score");
    });

    it("falls back to 'Score N' for higher indices with no name", () => {
      const score = { ...baseScore(), scores: [{ id: "s0" }, { id: "s1" }] as never };
      expect(getScoreDisplayName(score as Score, 1)).toBe("Score 2");
    });
  });

  describe("resolvePageSetupForScore", () => {
    it("returns the override when one is set on the score", () => {
      const score = baseScore();
      const ps = resolvePageSetupForScore(score, 1);
      expect(ps.spatiumMm).toBe(1.5);
    });

    it("falls back to defaults when no override is set", () => {
      const score = baseScore();
      const ps = resolvePageSetupForScore(score, 0);
      // First score is the conductor/full-score variant — uses DEFAULT_PAGE_SETUP spatium
      expect(ps.width).toBe(DEFAULT_PAGE_SETUP.width);
      expect(ps.height).toBe(DEFAULT_PAGE_SETUP.height);
    });

    it("merges overridden margins with default margins", () => {
      const score = baseScore();
      score.scores![1]!.pageSetup = {
        ...DEFAULT_PART_PAGE_SETUP,
        margins: { ...DEFAULT_PART_PAGE_SETUP.margins, top: 99 },
      };
      const ps = resolvePageSetupForScore(score, 1);
      expect(ps.margins.top).toBe(99);
      expect(ps.margins.bottom).toBe(DEFAULT_PART_PAGE_SETUP.margins.bottom);
    });
  });

  describe("isDirectoryPickerSupported", () => {
    const w = globalThis as unknown as { showDirectoryPicker?: unknown };
    const original = w.showDirectoryPicker;
    afterEach(() => {
      if (original === undefined) delete w.showDirectoryPicker;
      else w.showDirectoryPicker = original;
    });

    it("returns true when window.showDirectoryPicker is a function", () => {
      w.showDirectoryPicker = () => Promise.resolve({});
      expect(isDirectoryPickerSupported()).toBe(true);
    });

    it("returns false when window.showDirectoryPicker is missing", () => {
      delete w.showDirectoryPicker;
      expect(isDirectoryPickerSupported()).toBe(false);
    });
  });
});
