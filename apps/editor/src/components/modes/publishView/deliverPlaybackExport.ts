import type { Score } from "@viritura/core";
import {
  formatFilename,
  triggerDownload,
  writeFileToDirectory,
  type FsDirectoryHandle,
} from "../../../publish/batchRender";
import type { RunExportResult } from "./runPublishExport";

export async function deliverPlaybackExport(
  score: Score,
  filenamePattern: string,
  exportFolder: FsDirectoryHandle | null,
  signal: AbortSignal,
  bytes: Uint8Array,
  warnings: readonly string[],
  extension: string,
  mimeType: string,
): Promise<RunExportResult> {
  const filename = `${formatFilename(filenamePattern, {
    title: score.metadata?.title,
    part: "Full Score",
    partNumber: "All",
  })}.${extension}`;
  if (exportFolder) {
    await writeFileToDirectory(exportFolder, filename, bytes, signal);
  } else {
    triggerDownload(bytes, filename, mimeType);
  }
  return {
    kind: "ok",
    text: `Exported ${filename}${exportFolder ? ` to "${exportFolder.name}"` : ""}.${warnings.length ? ` ${warnings.join(" ")}` : ""}`,
  };
}
