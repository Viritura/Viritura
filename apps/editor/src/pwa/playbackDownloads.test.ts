// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  cacheLoadedPlayback,
  downloadPlayback,
  hasPlaybackDownload,
  removePlaybackDownload,
} from "./playbackDownloads";
import { PLAYBACK_CACHE } from "./cacheNames";

vi.mock("@viritura/playback", () => ({
  getSoundfontUrl: () => "https://assets.viritura.test/sounds/library.sf2",
}));

const entries = new Map<string, Response>();
const settings = new Map<string, string>();
const removeCache = vi.fn();
const put = vi.fn(async (url: string, response: Response) => {
  entries.set(url, response);
});

beforeEach(() => {
  entries.clear();
  settings.clear();
  removeCache.mockReset().mockImplementation(async () => {
    entries.clear();
    return true;
  });
  put.mockReset().mockImplementation(async (url: string, response: Response) => {
    entries.set(url, response);
  });
  vi.stubGlobal("window", new EventTarget());
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => settings.get(key) ?? null,
    setItem: (key: string, value: string) => settings.set(key, value),
    removeItem: (key: string) => settings.delete(key),
  });
  vi.stubGlobal("caches", {
    open: vi.fn(async () => ({
      match: async (url: string) => entries.get(url)?.clone(),
      put,
      delete: async (url: string) => entries.delete(url),
    })),
    delete: removeCache,
  });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => new Response(url.endsWith(".sf2") ? "RIFF0000sfbkdata" : "RIFF0000WAVEdata")),
  );
});

afterEach(() => vi.unstubAllGlobals());

it("automatically caches the already loaded SoundFont without another fetch", async () => {
  const buffer = new TextEncoder().encode("RIFF0000sfbkdata").buffer;
  expect(await cacheLoadedPlayback(buffer)).toBe(true);
  expect(fetch).not.toHaveBeenCalled();
  expect(await hasPlaybackDownload()).toBe(true);
  expect(await entries.get("https://assets.viritura.test/sounds/library.sf2")?.clone().arrayBuffer()).toEqual(buffer);
  expect(await cacheLoadedPlayback(buffer)).toBe(false);
});

it("keeps automatic caching disabled after removal until sounds are downloaded again", async () => {
  const buffer = new TextEncoder().encode("RIFF0000sfbkdata").buffer;
  await cacheLoadedPlayback(buffer);
  await removePlaybackDownload();
  expect(await cacheLoadedPlayback(buffer)).toBe(false);
  expect(await hasPlaybackDownload()).toBe(false);
  await downloadPlayback();
  await caches.delete(PLAYBACK_CACHE);
  expect(await cacheLoadedPlayback(buffer)).toBe(true);
});

it("does not restore sounds removed while an automatic save is in progress", async () => {
  let finish!: () => void;
  put.mockImplementationOnce(
    (url, response) =>
      new Promise<void>((resolve) => {
        finish = () => {
          entries.set(url, response);
          resolve();
        };
      }),
  );
  const saving = cacheLoadedPlayback(new TextEncoder().encode("RIFF0000sfbkdata").buffer);
  while (!finish) await Promise.resolve();
  await removePlaybackDownload();
  finish();
  expect(await saving).toBe(false);
  expect(await hasPlaybackDownload()).toBe(false);
});

it("downloads the configured CDN SoundFont, then reports offline availability without re-fetching it", async () => {
  expect(await hasPlaybackDownload()).toBe(false);
  await downloadPlayback();
  expect(fetch).toHaveBeenCalledWith("https://assets.viritura.test/sounds/library.sf2", {
    cache: "reload",
    credentials: "omit",
  });
  expect(await hasPlaybackDownload()).toBe(true);
  vi.mocked(fetch).mockRejectedValue(new Error("offline"));
  await downloadPlayback();
  expect(fetch).toHaveBeenCalledOnce();
});

it("rejects an HTTP failure and permits a later retry", async () => {
  vi.mocked(fetch).mockResolvedValue(new Response(null, { status: 503 }));
  await expect(downloadPlayback()).rejects.toThrow("(503)");
  expect(await hasPlaybackDownload()).toBe(false);
  expect(entries.size).toBe(0);
  vi.mocked(fetch).mockResolvedValue(new Response("RIFF0000sfbkdata"));
  await downloadPlayback();
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(await hasPlaybackDownload()).toBe(true);
});

it("does not mark HTML SPA fallbacks as downloaded sounds", async () => {
  vi.mocked(fetch).mockResolvedValue(new Response("<html>fallback</html>"));
  await expect(downloadPlayback()).rejects.toThrow("not a valid SoundFont");
  expect(entries.size).toBe(0);
});

it("surfaces quota errors instead of claiming offline readiness", async () => {
  put.mockRejectedValueOnce(new DOMException("Storage full", "QuotaExceededError"));
  await expect(downloadPlayback()).rejects.toThrow("Storage full");
  expect(await hasPlaybackDownload()).toBe(false);
});

it("removes only the optional playback download cache", async () => {
  await removePlaybackDownload();
  expect(removeCache).toHaveBeenCalledExactlyOnceWith(PLAYBACK_CACHE);
});
