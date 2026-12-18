import { toast } from "sonner";
import { isDesktopHost } from "../instrumentProfiles";
import { cacheLoadedPlayback } from "./playbackDownloads";

export function cachePlaybackInBackground(buffer: ArrayBuffer): void {
  if (!import.meta.env.PROD || isDesktopHost() || !("caches" in globalThis) || !("serviceWorker" in navigator)) return;
  void cacheLoadedPlayback(buffer).then(
    (saved) => {
      if (saved) toast.success("Sounds are ready for offline playback.");
    },
    (error: unknown) => {
      console.warn("Could not save sounds for offline playback:", error);
      toast.warning("Could not save sounds for offline playback. Retry in Settings > Playback & Output.");
    },
  );
}
