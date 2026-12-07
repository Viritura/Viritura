import type { PdfExportOptions } from "../pdfPainter";

export type PdfFontAssets = Pick<
  PdfExportOptions,
  "bravuraFont" | "serifFont" | "pdfTextFont" | "pdfTextFontBold" | "pdfTextFontItalic" | "pdfTextFontBoldItalic"
>;

export interface PdfBatchJob {
  scoreIndex: number;
  name: string;
  pageSetupJson: string;
  options: Omit<PdfExportOptions, keyof PdfFontAssets | "mnxJson">;
}

export interface PdfBatchRequest {
  mnxJson: string;
  embeddedMnxJson?: string;
  fonts: PdfFontAssets;
  jobs: readonly PdfBatchJob[];
}

export interface PdfBatchResult {
  scoreIndex: number;
  name: string;
  bytes: Uint8Array;
}

export type PdfBatchProgress = (done: number, total: number, name: string) => void;

export interface PdfBatchWorkerApi {
  render(basePath: string, request: PdfBatchRequest, onProgress: PdfBatchProgress): Promise<PdfBatchResult[]>;
}
