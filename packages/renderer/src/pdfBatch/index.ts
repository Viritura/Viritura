import * as Comlink from "comlink";
import { resolveBasePath } from "../basePath";
import type { PdfBatchProgress, PdfBatchRequest, PdfBatchResult, PdfBatchWorkerApi } from "./types";

export type { PdfBatchJob, PdfBatchResult, PdfFontAssets } from "./types";

/** One worker per batch bounds WASM memory and never disturbs the editor's retained score. */
export async function exportPdfBatch(
  request: PdfBatchRequest,
  onProgress: PdfBatchProgress = () => {},
  signal?: AbortSignal,
): Promise<PdfBatchResult[]> {
  signal?.throwIfAborted();
  const worker = new Worker(new URL("./pdf.worker.ts", import.meta.url), {
    type: "module",
    name: "viritura-pdf-export",
  });
  const remote = Comlink.wrap<PdfBatchWorkerApi>(worker);
  let onAbort: () => void = () => {};
  let onError: (event: ErrorEvent) => void = () => {};
  const interrupted = new Promise<never>((_resolve, reject) => {
    onAbort = () => reject(signal?.reason ?? new DOMException("PDF export cancelled.", "AbortError"));
    onError = (event) => reject(new Error(event.message || "The PDF export worker failed."));
    signal?.addEventListener("abort", onAbort, { once: true });
    worker.addEventListener("error", onError);
  });
  try {
    return await Promise.race([remote.render(resolveBasePath(), request, Comlink.proxy(onProgress)), interrupted]);
  } finally {
    signal?.removeEventListener("abort", onAbort);
    worker.removeEventListener("error", onError);
    remote[Comlink.releaseProxy]();
    worker.terminate();
  }
}
