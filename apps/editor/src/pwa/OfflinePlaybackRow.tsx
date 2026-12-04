import { useEffect, useState } from "react";
import { Button, SettingsRow } from "@viritura/ui";
import { isDesktopHost } from "../instrumentProfiles";
import { downloadPlayback, hasPlaybackDownload, removePlaybackDownload } from "./playbackDownloads";

export function OfflinePlaybackRow() {
  const [downloaded, setDownloaded] = useState(false);
  const [busy, setBusy] = useState(true);
  const [message, setMessage] = useState("Checking offline sounds.");
  const [error, setError] = useState<string | null>(null);
  const desktop = isDesktopHost();
  const supported = "caches" in globalThis && "serviceWorker" in navigator;

  useEffect(() => {
    if (desktop || !supported) return;
    let active = true;
    void hasPlaybackDownload().then(
      (ready) => {
        if (!active) return;
        setDownloaded(ready);
        setMessage(ready ? "Sounds are downloaded for offline playback." : "Sounds have not been downloaded.");
        setBusy(false);
      },
      (reason: unknown) => {
        if (active) {
          setError(reason instanceof Error ? reason.message : "Could not check offline sounds.");
          setMessage("Offline sound availability could not be checked.");
          setBusy(false);
        }
      },
    );
    return () => {
      active = false;
    };
  }, [desktop, supported]);

  if (desktop) return null;

  const run = async (remove: boolean) => {
    setBusy(true);
    setError(null);
    try {
      if (remove) {
        await removePlaybackDownload();
        setDownloaded(false);
        setMessage("Offline sounds removed.");
      } else {
        setMessage("Downloading the sound library. This may take a few minutes.");
        await downloadPlayback();
        setDownloaded(true);
        setMessage("Sounds are downloaded for offline playback.");
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not update offline sounds.");
      setMessage(remove ? "Offline sounds could not be removed." : "The download did not finish. You can retry.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <SettingsRow
      layout="stacked"
      label="Offline playback"
      description="Download the sound library (about 119 MiB). Reverb recordings are included with the offline editor. Browser storage can be cleared or evicted. Documents are saved separately."
    >
      {({ labelId, descriptionId }) => (
        <div role="group" aria-labelledby={labelId} aria-describedby={descriptionId} aria-busy={busy}>
          <Button
            aria-describedby={descriptionId}
            disabled={!supported || busy || downloaded}
            onClick={() => void run(false)}
          >
            Download sounds
          </Button>
          <Button aria-describedby={descriptionId} disabled={!supported || busy} onClick={() => void run(true)}>
            Remove downloaded sounds
          </Button>
          <p role="status">{supported ? message : "Offline downloads are not supported in this browser."}</p>
          {error && <p role="alert">{error}</p>}
        </div>
      )}
    </SettingsRow>
  );
}
