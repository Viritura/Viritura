import { loadFontBytes } from "../fontBytes";
import { exportPdf } from "../pdfPainter";
import { createCachedLayoutEngine, getScoreInfo } from "../wasm";
import type { PdfBatchProgress, PdfBatchRequest, PdfBatchResult } from "./types";

export async function renderPdfBatch(
  { mnxJson, embeddedMnxJson, fonts, jobs }: PdfBatchRequest,
  onProgress: PdfBatchProgress,
): Promise<PdfBatchResult[]> {
  if (!jobs.length) throw new Error("Select at least one layout to export.");
  const sources = new Set([
    fonts.bravuraFont,
    fonts.pdfTextFont,
    fonts.pdfTextFontBold,
    fonts.pdfTextFontItalic,
    fonts.pdfTextFontBoldItalic,
    ...(fonts.serifFont ? [fonts.serifFont] : []),
  ]);
  const loaded = new Map(
    await Promise.all(
      [...sources].map(async (source) => [source, new Uint8Array(await loadFontBytes(source)).buffer] as const),
    ),
  );
  const font = (source: string | ArrayBuffer): ArrayBuffer => {
    const bytes = loaded.get(source);
    if (!bytes) throw new Error("A required PDF font was not loaded.");
    return bytes;
  };
  const assets = {
    bravuraFont: font(fonts.bravuraFont),
    serifFont: fonts.serifFont ? font(fonts.serifFont) : undefined,
    pdfTextFont: font(fonts.pdfTextFont),
    pdfTextFontBold: font(fonts.pdfTextFontBold),
    pdfTextFontItalic: font(fonts.pdfTextFontItalic),
    pdfTextFontBoldItalic: font(fonts.pdfTextFontBoldItalic),
  };
  const info = getScoreInfo(mnxJson);
  const engine = createCachedLayoutEngine();
  const results: PdfBatchResult[] = [];
  try {
    for (const job of jobs) {
      await onProgress(results.length, jobs.length, job.name);
      const { spPixels, pageWidthMm } = job.options;
      const width = Math.round((pageWidthMm / job.options.spatiumMm) * spPixels);
      const dl =
        info.scoreCount === 0 && info.partCount === 1
          ? engine.computeLayout(mnxJson, 0, spPixels, width, job.pageSetupJson)
          : results.length === 0
            ? engine.computeFullScoreLayout(mnxJson, spPixels, width, job.pageSetupJson, job.scoreIndex)
            : engine.relayoutRetainedScore(spPixels, width, job.pageSetupJson, job.scoreIndex);
      if (!dl) throw new Error("The PDF export engine lost its retained score.");
      const bytes = await exportPdf(dl, { ...job.options, ...assets, mnxJson: embeddedMnxJson });
      if (!bytes.length) throw new Error(`PDF export produced no data for "${job.name}".`);
      results.push({ scoreIndex: job.scoreIndex, name: job.name, bytes });
      await onProgress(results.length, jobs.length, job.name);
    }
    return results;
  } finally {
    engine.dispose();
  }
}
