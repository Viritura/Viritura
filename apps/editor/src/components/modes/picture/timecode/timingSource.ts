import type { VideoSyncState } from "@viritura/video-sync";

export function sourceLabelFor(
  source: VideoSyncState["frameRateSource"],
  confirmedDetected: boolean,
): "Default" | "Detected" | "Selected" {
  if (confirmedDetected) return "Detected";
  if (source === "default") return "Default";
  return "Selected";
}
