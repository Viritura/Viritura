import type { Score } from "@viritura/core";
import { exportScoreMidi } from "@viritura/playback";
import type { FsDirectoryHandle } from "../../../publish/batchRender";
import type { RunExportResult } from "./runPublishExport";
import { deliverPlaybackExport } from "./deliverPlaybackExport";

export async function runMidiExport({
  score,
  accompanimentSeed,
  filenamePattern,
  exportFolder,
  signal,
}: {
  score: Score;
  accompanimentSeed?: string;
  filenamePattern: string;
  exportFolder: FsDirectoryHandle | null;
  signal: AbortSignal;
}): Promise<RunExportResult> {
  const { bytes, warnings } = exportScoreMidi(score, accompanimentSeed);
  if (signal.aborted) throw new DOMException("MIDI export cancelled.", "AbortError");
  return deliverPlaybackExport(score, filenamePattern, exportFolder, signal, bytes, warnings, "mid", "audio/midi");
}
