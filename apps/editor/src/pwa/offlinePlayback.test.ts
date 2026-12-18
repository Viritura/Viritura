import { afterEach, expect, it, vi } from "vitest";
import { toast } from "sonner";
import { cachePlaybackInBackground } from "./offlinePlayback";
import { cacheLoadedPlayback } from "./playbackDownloads";

vi.mock("../instrumentProfiles", () => ({ isDesktopHost: () => false }));
vi.mock("./playbackDownloads", () => ({ cacheLoadedPlayback: vi.fn() }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), warning: vi.fn() } }));

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

it("reports storage failure without affecting the loaded playback buffer", async () => {
  vi.stubEnv("PROD", true);
  vi.stubGlobal("caches", {});
  vi.stubGlobal("navigator", { serviceWorker: {} });
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.mocked(cacheLoadedPlayback).mockRejectedValue(new DOMException("Storage full", "QuotaExceededError"));
  const buffer = new ArrayBuffer(12);
  expect(cachePlaybackInBackground(buffer)).toBeUndefined();
  await vi.waitFor(() =>
    expect(toast.warning).toHaveBeenCalledWith(
      "Could not save sounds for offline playback. Retry in Settings > Playback & Output.",
    ),
  );
  expect(cacheLoadedPlayback).toHaveBeenCalledExactlyOnceWith(buffer);
});
