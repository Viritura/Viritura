import type { Score } from "@viritura/core";
import { exportScoreAudio, type AudioEncoding, type AudioExportSettings, type AudioPartMix } from "@viritura/playback";
import { getDesktopSoundfontLoader } from "../../../desktopAudio";
import type { FsDirectoryHandle } from "../../../publish/batchRender";
import type { RunExportResult } from "./runPublishExport";
import { deliverPlaybackExport } from "./deliverPlaybackExport";

const MIME_TYPES: Record<AudioEncoding["format"], string> = { mp3: "audio/mpeg", wav: "audio/wav" };

export interface RunAudioExportArgs {
  score: Score;
  accompanimentSeed?: string;
  encoding: AudioEncoding;
  mix?: readonly AudioPartMix[];
  settings?: AudioExportSettings;
  filenamePattern: string;
  exportFolder: FsDirectoryHandle | null;
  signal: AbortSignal;
  onProgress: (fraction: number) => void;
}

export async function runAudioExport({
  score,
  accompanimentSeed,
  encoding,
  mix,
  settings,
  filenamePattern,
  exportFolder,
  signal,
  onProgress,
}: RunAudioExportArgs): Promise<RunExportResult> {
  const { bytes, warnings } = await exportScoreAudio(score, encoding, {
    accompanimentSeed,
    mix,
    settings,
    soundfontLoader: getDesktopSoundfontLoader(),
    signal,
    onProgress,
  });
  if (signal.aborted) throw new DOMException("Audio export cancelled.", "AbortError");
  return deliverPlaybackExport(
    score,
    filenamePattern,
    exportFolder,
    signal,
    bytes,
    warnings,
    encoding.format,
    MIME_TYPES[encoding.format],
  );
}
