import { getSoundfontUrl } from "@viritura/playback";
import { PLAYBACK_CACHE } from "./cacheNames";

const AUTO_DOWNLOAD_DISABLED = "viritura-offline-sounds-disabled";
export const PLAYBACK_DOWNLOAD_CHANGED = "viritura-offline-sounds-changed";

function notifyPlaybackChange(): void {
  window.dispatchEvent(new Event(PLAYBACK_DOWNLOAD_CHANGED));
}

export async function hasPlaybackDownload(): Promise<boolean> {
  const cache = await caches.open(PLAYBACK_CACHE);
  return Boolean(await cache.match(getSoundfontUrl()));
}

export async function cacheLoadedPlayback(buffer: ArrayBuffer): Promise<boolean> {
  if (localStorage.getItem(AUTO_DOWNLOAD_DISABLED)) return false;
  const cache = await caches.open(PLAYBACK_CACHE);
  const url = getSoundfontUrl();
  if ((await cache.match(url)) || localStorage.getItem(AUTO_DOWNLOAD_DISABLED)) return false;
  await cache.put(url, new Response(buffer, { headers: { "Content-Type": "application/octet-stream" } }));
  if (localStorage.getItem(AUTO_DOWNLOAD_DISABLED)) {
    await cache.delete(url);
    return false;
  }
  notifyPlaybackChange();
  return true;
}

export async function downloadPlayback(): Promise<void> {
  const cache = await caches.open(PLAYBACK_CACHE);
  const url = getSoundfontUrl();
  if (!(await cache.match(url))) {
    const response = await fetch(url, { cache: "reload", credentials: "omit" });
    if (!response.ok) throw new Error(`Could not download ${url} (${response.status}).`);
    const blob = await response.blob();
    const header = new TextDecoder().decode(await blob.slice(0, 12).arrayBuffer());
    if (!header.startsWith("RIFF") || header.slice(8, 12) !== "sfbk") {
      throw new Error(`The download at ${url} is not a valid SoundFont.`);
    }
    await cache.put(url, new Response(blob, { headers: response.headers }));
  }
  localStorage.removeItem(AUTO_DOWNLOAD_DISABLED);
  notifyPlaybackChange();
}

export async function removePlaybackDownload(): Promise<void> {
  localStorage.setItem(AUTO_DOWNLOAD_DISABLED, "true");
  await caches.delete(PLAYBACK_CACHE);
  notifyPlaybackChange();
}
