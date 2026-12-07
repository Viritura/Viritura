import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderPdfBatch } from "../pdfBatch/render";
import { exportPdf } from "../pdfPainter";
import { createCachedLayoutEngine, getScoreInfo } from "../wasm";
import type { PdfBatchRequest } from "../pdfBatch/types";
import { exportPdfBatch } from "../pdfBatch";

vi.mock("../pdfPainter", () => ({ exportPdf: vi.fn() }));
vi.mock("../wasm", () => ({ createCachedLayoutEngine: vi.fn(), getScoreInfo: vi.fn() }));
const client = vi.hoisted(() => ({ render: vi.fn(), release: vi.fn(), terminate: vi.fn() }));
vi.mock("comlink", () => {
  const releaseProxy = Symbol("releaseProxy");
  return {
    releaseProxy,
    wrap: () => ({ render: client.render, [releaseProxy]: client.release }),
    proxy: (callback: unknown) => callback,
  };
});

const dl = { width: 2000, height: 3000, commands: [] };
const engine = {
  computeFullScoreLayout: vi.fn(),
  relayoutRetainedScore: vi.fn(),
  computeLayout: vi.fn(),
  computeFullScoreLayoutBinary: vi.fn(),
  relayoutRetainedScoreBinary: vi.fn(),
  applyPatchAndLayout: vi.fn(),
  applyPatchAndLayoutBinary: vi.fn(),
  applyPatchAndLayoutPatchFrameBinary: vi.fn(),
  fullLayout: vi.fn(),
  invalidateCache: vi.fn(),
  cacheStats: vi.fn(),
  layoutMetrics: vi.fn(),
  takeTimings: vi.fn(),
  hasRetainedScore: vi.fn(),
  dispose: vi.fn(),
};

function request(): PdfBatchRequest {
  return {
    mnxJson: '{"mnx":{"version":1}}',
    embeddedMnxJson: "embedded source",
    fonts: {
      bravuraFont: "/bravura.otf",
      serifFont: "/serif.otf",
      pdfTextFont: "/serif.otf",
      pdfTextFontBold: "/bold.otf",
      pdfTextFontItalic: "/italic.otf",
      pdfTextFontBoldItalic: "/bold-italic.otf",
    },
    jobs: [2, 0, 1].map((scoreIndex) => ({
      scoreIndex,
      name: `Part ${scoreIndex}`,
      pageSetupJson: `{"page_height":${scoreIndex + 100}}`,
      options: {
        pageWidthMm: 210 + scoreIndex,
        pageHeightMm: 297,
        spatiumMm: 1.5,
        spPixels: 18,
      },
    })),
  };
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal(
    "fetch",
    vi.fn().mockImplementation(async () => new Response(new Uint8Array([1, 2, 3]))),
  );
  vi.mocked(createCachedLayoutEngine).mockReturnValue(engine);
  vi.mocked(getScoreInfo).mockReturnValue({
    scoreCount: 3,
    partCount: 2,
    measureCount: 1,
    layoutCount: 3,
    partNames: [],
    partIds: [],
    scoreNames: [],
  });
  engine.computeFullScoreLayout.mockReturnValue(dl);
  engine.relayoutRetainedScore.mockReturnValue(dl);
  engine.computeLayout.mockReturnValue(dl);
  vi.mocked(exportPdf).mockResolvedValue(new Uint8Array([37, 80, 68, 70]));
});

afterEach(() => vi.unstubAllGlobals());

describe("PDF batch reuse", () => {
  it("parses once, retains the engine across ordered views and fetches each font once", async () => {
    const input = request();
    const progress = vi.fn();
    const results = await renderPdfBatch(input, progress);
    expect(results.map((result) => result.scoreIndex)).toEqual([2, 0, 1]);
    expect(getScoreInfo).toHaveBeenCalledExactlyOnceWith(input.mnxJson);
    expect(engine.computeFullScoreLayout).toHaveBeenCalledExactlyOnceWith(
      input.mnxJson,
      18,
      2544,
      input.jobs[0]!.pageSetupJson,
      2,
    );
    expect(engine.relayoutRetainedScore.mock.calls).toEqual([
      [18, 2520, input.jobs[1]!.pageSetupJson, 0],
      [18, 2532, input.jobs[2]!.pageSetupJson, 1],
    ]);
    expect(fetch).toHaveBeenCalledTimes(5);
    const options = vi.mocked(exportPdf).mock.calls.map((call) => call[1]);
    expect(options[0]!.pdfTextFont).toBe(options[1]!.pdfTextFont);
    expect(options[0]!.serifFont).toBe(options[0]!.pdfTextFont);
    expect(options[0]!.mnxJson).toBe("embedded source");
    expect(progress.mock.calls).toEqual([
      [0, 3, "Part 2"],
      [1, 3, "Part 2"],
      [1, 3, "Part 0"],
      [2, 3, "Part 0"],
      [2, 3, "Part 1"],
      [3, 3, "Part 1"],
    ]);
    expect(engine.dispose).toHaveBeenCalledOnce();
  });

  describe("PDF worker lifecycle", () => {
    class TestWorker extends EventTarget {
      terminate = client.terminate;
    }

    it("releases and terminates the worker after success", async () => {
      vi.stubGlobal("Worker", TestWorker);
      client.render.mockResolvedValue([]);
      await exportPdfBatch(request());
      expect(client.release).toHaveBeenCalledOnce();
      expect(client.terminate).toHaveBeenCalledOnce();
    });

    it("terminates an in-flight render when cancelled", async () => {
      vi.stubGlobal("Worker", TestWorker);
      client.render.mockReturnValue(new Promise(() => {}));
      const controller = new AbortController();
      const promise = exportPdfBatch(request(), vi.fn(), controller.signal);
      controller.abort();
      await expect(promise).rejects.toThrow();
      expect(client.terminate).toHaveBeenCalledOnce();
    });

    it("surfaces worker startup errors instead of leaving export stuck", async () => {
      const worker = new TestWorker();
      vi.stubGlobal(
        "Worker",
        class {
          constructor() {
            return worker;
          }
        },
      );
      client.render.mockReturnValue(new Promise(() => {}));
      const promise = exportPdfBatch(request());
      const error = new Event("error");
      Object.defineProperty(error, "message", { value: "Worker module failed to load" });
      worker.dispatchEvent(error);
      await expect(promise).rejects.toThrow("Worker module failed to load");
      expect(client.terminate).toHaveBeenCalledOnce();
    });
  });

  it("preserves standalone single-instrument routing", async () => {
    vi.mocked(getScoreInfo).mockReturnValue({
      scoreCount: 0,
      partCount: 1,
      measureCount: 1,
      layoutCount: 0,
      partNames: [],
      partIds: [],
      scoreNames: [],
    });
    const input = request();
    input.jobs = [input.jobs[1]!];
    await renderPdfBatch(input, vi.fn());
    expect(engine.computeLayout).toHaveBeenCalledExactlyOnceWith(
      input.mnxJson,
      0,
      18,
      2520,
      input.jobs[0]!.pageSetupJson,
    );
    expect(engine.computeFullScoreLayout).not.toHaveBeenCalled();
  });

  it("releases the engine and stops instead of returning partial output on a render failure", async () => {
    vi.mocked(exportPdf).mockRejectedValueOnce(new Error("Unsupported text"));
    await expect(renderPdfBatch(request(), vi.fn())).rejects.toThrow("Unsupported text");
    expect(engine.relayoutRetainedScore).not.toHaveBeenCalled();
    expect(engine.dispose).toHaveBeenCalledOnce();
  });

  it("reports missing fonts without starting layout", async () => {
    vi.mocked(fetch).mockResolvedValue(new Response(null, { status: 404 }));
    await expect(renderPdfBatch(request(), vi.fn())).rejects.toThrow(/Failed to fetch font: 404/);
    expect(createCachedLayoutEngine).not.toHaveBeenCalled();
  });
});
