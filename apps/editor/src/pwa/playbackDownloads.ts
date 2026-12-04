import { getSoundfontUrl } from "@viritura/playback";
import { PLAYBACK_CACHE } from "./cacheNames";

export async function hasPlaybackDownload(): Promise<boolean> {
  const cache = await caches.open(PLAYBACK_CACHE);
  return Boolean(await cache.match(getSoundfontUrl()));
}

export async function downloadPlayback(): Promise<void> {
  const cache = await caches.open(PLAYBACK_CACHE);
  const url = getSoundfontUrl();
  if (await cache.match(url)) return;
  const response = await fetch(url, { cache: "reload", credentials: "omit" });
  if (!response.ok) throw new Error(`Could not download ${url} (${response.status}).`);
  const blob = await response.blob();
  const header = new TextDecoder().decode(await blob.slice(0, 12).arrayBuffer());
  if (!header.startsWith("RIFF") || header.slice(8, 12) !== "sfbk") {
    throw new Error(`The download at ${url} is not a valid SoundFont.`);
  }
  await cache.put(url, new Response(blob, { headers: response.headers }));
}

export async function removePlaybackDownload(): Promise<void> {
  await caches.delete(PLAYBACK_CACHE);
}
