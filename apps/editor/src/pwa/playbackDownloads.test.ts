// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { downloadPlayback, hasPlaybackDownload, removePlaybackDownload } from "./playbackDownloads";
import { PLAYBACK_CACHE } from "./cacheNames";

vi.mock("@viritura/playback", () => ({
  getSoundfontUrl: () => "https://assets.viritura.test/sounds/library.sf2",
}));

const entries = new Map<string, Response>();
const removeCache = vi.fn();
const put = vi.fn(async (url: string, response: Response) => {
  entries.set(url, response);
});

beforeEach(() => {
  entries.clear();
  removeCache.mockReset().mockResolvedValue(true);
  put.mockClear();
  vi.stubGlobal("caches", {
    open: vi.fn(async () => ({
      match: async (url: string) => entries.get(url)?.clone(),
      put,
    })),
    delete: removeCache,
  });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => new Response(url.endsWith(".sf2") ? "RIFF0000sfbkdata" : "RIFF0000WAVEdata")),
  );
});

afterEach(() => vi.unstubAllGlobals());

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
