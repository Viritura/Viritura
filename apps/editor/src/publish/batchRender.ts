/**
 * Headless batch render + export helpers for Publish mode.
 *
 * These avoid going through the on-screen ScoreCanvas. They drive the
 * WASM layout engine directly with a per-score PageSetup, then hand
 * the resulting DisplayList to `exportPdf` (or analogous helpers).
 *
 * Used by:
 *   - PublishView: to export multiple selected scores in one batch
 *   - File menu / Ctrl+P: to print the active score (one-item batch)
 */

import type { Score, PageSetup } from "@viritura/core";
import { resolveScorePageSetup, pageTurnConfigForLayout } from "@viritura/core";
import {
  exportPdfBatch,
  type PdfBatchJob,
  type PdfFontAssets,
  getScoreInfo,
  wasmComputeMnxScoreLayout,
  wasmComputeFullScoreLayout,
  wasmComputeLayout,
} from "@viritura/renderer";
import type { DisplayList } from "@viritura/renderer";
import { serializeMnx } from "@viritura/format";
import { PDFDocument } from "pdf-lib";

// Must match ScoreCanvas.PX_PER_MM. The Rust layout engine works in
// abstract units; we map mm to pixels at this fixed factor before
// computing layout, then pass the same factor through to PDF export.
const PX_PER_MM = 12;

// ─── Page-setup resolution ─────────────────────────────────────────

/**
 * Resolve the effective PageSetup for a given score index, applying
 * the same layered defaults the canvas uses.
 */
export function resolvePageSetupForScore(score: Score, scoreIndex: number): PageSetup {
  return resolveScorePageSetup(score, scoreIndex);
}

/**
 * Get a human-readable name for a score by index. Falls back to
 * "Full score" for index 0 and "Score N" otherwise — matches what
 * the Parts panel shows.
 */
export function getScoreDisplayName(score: Score, scoreIndex: number): string {
  const sd = score.scores?.[scoreIndex];
  return sd?.name ?? (scoreIndex === 0 ? "Full score" : `Score ${scoreIndex + 1}`);
}

// ─── Headless layout ──────────────────────────────────────────────

/**
 * Compute a DisplayList for one score using the given PageSetup.
 * Render canonical MNX, never the editor's diagnostic-tinted display list.
 * The engine resolves source-part visibility and written-pitch spelling
 * for the requested score definition.
 */
export function renderScoreDisplayList(mnxJson: string, scoreIndex: number, pageSetup: PageSetup): DisplayList {
  const sp = pageSetup.spatiumMm * PX_PER_MM;
  const pageWidthPx = Math.round(pageSetup.width * PX_PER_MM);

  const pageSetupJson = exportPageSetupJson(pageSetup);
  const info = getScoreInfo(mnxJson);
  if (info.scoreCount > 0) {
    return wasmComputeMnxScoreLayout(mnxJson, sp, pageWidthPx, scoreIndex, pageSetupJson);
  }
  if (info.partCount === 1) {
    return wasmComputeLayout(mnxJson, 0, sp, pageWidthPx, pageSetupJson);
  }
  return wasmComputeFullScoreLayout(mnxJson, sp, pageWidthPx, pageSetupJson);
}

function exportPageSetupJson(pageSetup: PageSetup): string {
  return JSON.stringify({
    page_height: pageSetup.height / pageSetup.spatiumMm,
    page_margin_top: pageSetup.margins.top / pageSetup.spatiumMm,
    page_margin_bottom: pageSetup.margins.bottom / pageSetup.spatiumMm,
    page_margin_left: pageSetup.margins.left / pageSetup.spatiumMm,
    page_margin_right: pageSetup.margins.right / pageSetup.spatiumMm,
    ...(pageSetup.pageTurns ? { page_turns: pageTurnConfigForLayout(pageSetup.pageTurns) } : {}),
  });
}

// ─── PDF batch export ─────────────────────────────────────────────

/** Bytes + display name for one rendered score, ready to be saved. */
export interface RenderedScorePdf {
  scoreIndex: number;
  name: string;
  bytes: Uint8Array;
}

/**
 * Build standard font asset URLs from `window.location.origin`. Mirrors
 * how `App.handleExportPdf` constructs them so behavior is identical
 * to the legacy single-score export.
 */
function defaultPdfFontAssets(): PdfFontAssets {
  const origin = window.location.origin;
  return {
    bravuraFont: `${origin}/fonts/Bravura.otf`,
    serifFont: `${origin}/fonts/LibertinusSerif-Regular.otf`,
    pdfTextFont: `${origin}/fonts/LibertinusSerif-Regular.otf`,
    pdfTextFontBold: `${origin}/fonts/LibertinusSerif-Bold.otf`,
    pdfTextFontItalic: `${origin}/fonts/LibertinusSerif-Italic.otf`,
    pdfTextFontBoldItalic: `${origin}/fonts/LibertinusSerif-BoldItalic.otf`,
  };
}

export interface BatchExportOptions {
  /** Score indices to render. Order is preserved in the output. */
  scoreIndices: readonly number[];
  /** Optional progress callback: (index, total, displayName). */
  onProgress?: (done: number, total: number, name: string) => void;
  /** If true, embed serialized MNX in each PDF as an attachment. */
  embedMnx?: boolean;
  /** Font asset URLs (defaults to `defaultPdfFontAssets()`). */
  fonts?: PdfFontAssets;
  signal?: AbortSignal;
}

/**
 * Render in a dedicated worker, retaining the parsed score and font bytes
 * across layouts. Only finished PDFs cross back to the editor.
 */
export async function exportScoresToPdf(score: Score, options: BatchExportOptions): Promise<RenderedScorePdf[]> {
  options.signal?.throwIfAborted();
  if (!options.scoreIndices.length) throw new Error("Select at least one layout to export.");
  if (new Set(options.scoreIndices).size !== options.scoreIndices.length)
    throw new Error("The export selection contains duplicate layouts.");
  for (const index of options.scoreIndices) {
    if (!Number.isInteger(index) || index < 0 || index >= (score.scores?.length || 1))
      throw new Error("A selected layout no longer exists.");
  }
  const fonts = options.fonts ?? defaultPdfFontAssets();
  const canonical = serializeMnx(score);
  const mnxJson = JSON.stringify(canonical);
  const jobs: PdfBatchJob[] = options.scoreIndices.map((scoreIndex) => {
    const name = getScoreDisplayName(score, scoreIndex);
    const ps = resolvePageSetupForScore(score, scoreIndex);
    return {
      scoreIndex,
      name,
      pageSetupJson: exportPageSetupJson(ps),
      options: {
        pageWidthMm: ps.width,
        pageHeightMm: ps.height,
        spatiumMm: ps.spatiumMm,
        spPixels: ps.spatiumMm * PX_PER_MM,
        title: score.metadata?.title ? `${score.metadata.title} — ${name}` : name,
      },
    };
  });
  const embeddedMnxJson = options.embedMnx ? JSON.stringify(canonical, null, 2) : undefined;
  return exportPdfBatch({ mnxJson, embeddedMnxJson, fonts, jobs }, options.onProgress, options.signal);
}

// ─── Filename templating ──────────────────────────────────────────

/**
 * Substitute simple tokens in a filename pattern. Supported:
 *   %TITLE%       — score document title (or "score" if missing)
 *   %PART%        — per-score display name (e.g. "Violin I", "Full Score")
 *   %PART_NUMBER% — padded output position, or "All" for a bundle
 */
export function formatFilename(
  pattern: string,
  ctx: { title: string | undefined; part: string; partNumber: string },
): string {
  const tokens = { "%PART_NUMBER%": ctx.partNumber, "%TITLE%": ctx.title ?? "score", "%PART%": ctx.part };
  const name = pattern
    .replace(/%PART_NUMBER%|%TITLE%|%PART%/g, (token) => tokens[token as keyof typeof tokens])
    .normalize("NFC")
    .replace(/\s+/g, " ")
    // eslint-disable-next-line no-control-regex -- Control characters are invalid Windows filenames and ZIP entries.
    .replace(/[<>:"/\\|?*\u0000-\u001f\u007f]/g, "-")
    .trim()
    .replace(/[. ]+$/g, "");
  if (!name) return "score";
  return /^(con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i.test(name) ? `_${name}` : name;
}

export function uniqueFilename(base: string, extension: string, used: Set<string>): { name: string; renamed: boolean } {
  let name = `${base}.${extension}`;
  let suffix = 2;
  while (used.has(name.normalize("NFC").toLowerCase())) name = `${base} (${suffix++}).${extension}`;
  used.add(name.normalize("NFC").toLowerCase());
  return { name, renamed: suffix !== 2 };
}

// ─── Bundling ────────────────────────────────────────────────────

/**
 * Trigger a single browser download of the given bytes.
 */
export function triggerDownload(bytes: Uint8Array, filename: string, mime: string): void {
  const blob = new Blob([bytes as BlobPart], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

// ─── File System Access API (folder picker) ───────────────────────
//
// Lets the user choose an export folder once, then write all files
// into it without per-file download prompts. Chromium-based browsers
// support this; Firefox / Safari do not. Callers should feature-detect
// with `isDirectoryPickerSupported()` and fall back to `triggerDownload`.

interface FsWritable {
  write(data: Uint8Array<ArrayBuffer> | Blob): Promise<void>;
  close(): Promise<void>;
  abort(): Promise<void>;
}
interface FsFileHandle {
  createWritable(): Promise<FsWritable>;
}
export interface FsDirectoryHandle {
  readonly name: string;
  getFileHandle(name: string, options?: { create?: boolean }): Promise<FsFileHandle>;
}

interface WindowWithDirectoryPicker {
  showDirectoryPicker?: (options?: { mode?: "read" | "readwrite" }) => Promise<FsDirectoryHandle>;
}

/** True if the browser supports `window.showDirectoryPicker`. */
export function isDirectoryPickerSupported(): boolean {
  return (
    typeof window !== "undefined" && typeof (window as WindowWithDirectoryPicker).showDirectoryPicker === "function"
  );
}

/**
 * Prompt the user for a writable export directory. Returns null if
 * the user cancels the picker. Throws if the API is unsupported —
 * callers should `isDirectoryPickerSupported()` first.
 */
export async function pickExportDirectory(): Promise<FsDirectoryHandle | null> {
  const fn = (window as WindowWithDirectoryPicker).showDirectoryPicker;
  if (!fn) throw new Error("Directory picker is not supported in this browser.");
  try {
    return await fn({ mode: "readwrite" });
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") return null;
    throw err;
  }
}

/**
 * Write a file into the picked directory, creating or overwriting it.
 */
export async function writeFileToDirectory(
  dir: FsDirectoryHandle,
  filename: string,
  bytes: Uint8Array,
  signal?: AbortSignal,
): Promise<void> {
  signal?.throwIfAborted();
  const handle = await dir.getFileHandle(filename, { create: true });
  signal?.throwIfAborted();
  const writable = await handle.createWritable();
  try {
    signal?.throwIfAborted();
    await writable.write(new Uint8Array(bytes));
    signal?.throwIfAborted();
  } catch (error) {
    try {
      await writable.abort();
    } catch (abortError) {
      throw new AggregateError([error, abortError], "Failed to write or cancel the export.");
    }
    throw error;
  }
  await writable.close();
}

/**
 * Concatenate multiple PDFs into one and return the merged bytes. Uses
 * pdf-lib (already a transitive dep via the renderer's PDF exporter).
 */
export async function concatPdfs(pdfs: readonly RenderedScorePdf[]): Promise<Uint8Array> {
  const out = await PDFDocument.create();
  for (const p of pdfs) {
    const src = await PDFDocument.load(p.bytes);
    const pages = await out.copyPages(src, src.getPageIndices());
    for (const page of pages) out.addPage(page);
  }
  return out.save();
}

/**
 * Pack generated files into a single ZIP.
 */
export async function zipFiles(files: readonly { name: string; bytes: Uint8Array }[]): Promise<Uint8Array> {
  const { default: JSZip } = await import("jszip");
  const zip = new JSZip();
  for (const file of files) zip.file(file.name, file.bytes);
  const blob = await zip.generateAsync({ type: "uint8array" });
  return blob;
}

export async function zipPdfs(pdfs: readonly { name: string; bytes: Uint8Array }[]): Promise<Uint8Array> {
  return zipFiles(pdfs);
}
