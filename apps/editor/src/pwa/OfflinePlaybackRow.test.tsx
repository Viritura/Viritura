import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { OfflinePlaybackRow } from "./OfflinePlaybackRow";
import { downloadPlayback, hasPlaybackDownload, removePlaybackDownload } from "./playbackDownloads";

vi.mock("../instrumentProfiles", () => ({ isDesktopHost: () => false }));
vi.mock("./playbackDownloads", () => ({
  hasPlaybackDownload: vi.fn(),
  downloadPlayback: vi.fn(),
  removePlaybackDownload: vi.fn(),
  PLAYBACK_DOWNLOAD_CHANGED: "viritura-offline-sounds-changed",
}));

beforeEach(() => {
  vi.stubGlobal("caches", {});
  vi.stubGlobal("navigator", { serviceWorker: {} });
  vi.mocked(hasPlaybackDownload).mockResolvedValue(false);
  vi.mocked(downloadPlayback).mockReset().mockResolvedValue(undefined);
  vi.mocked(removePlaybackDownload).mockReset().mockResolvedValue(undefined);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("downloads and removes sounds through stable, accessible action labels", async () => {
  render(<OfflinePlaybackRow />);
  const download = screen.getByRole("button", { name: "Download sounds", exact: true });
  await waitFor(() => expect(download.hasAttribute("disabled")).toBe(false));
  fireEvent.click(download);
  await screen.findByText("Sounds are downloaded for offline playback.");
  expect(downloadPlayback).toHaveBeenCalledOnce();
  expect(download.hasAttribute("disabled")).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "Remove downloaded sounds" }));
  await screen.findByText("Offline sounds removed.");
  expect(removePlaybackDownload).toHaveBeenCalledOnce();
  expect(download.hasAttribute("disabled")).toBe(false);
});

it("shows download errors and allows retry without claiming completion", async () => {
  vi.mocked(downloadPlayback).mockRejectedValue(new Error("Storage full"));
  render(<OfflinePlaybackRow />);
  const download = screen.getByRole("button", { name: "Download sounds", exact: true });
  await waitFor(() => expect(download.hasAttribute("disabled")).toBe(false));
  fireEvent.click(download);
  expect((await screen.findByRole("alert")).textContent).toBe("Storage full");
  expect(download.hasAttribute("disabled")).toBe(false);
  expect(screen.queryByText("Sounds are downloaded for offline playback.")).toBeNull();
});

it("updates the availability while automatic caching finishes", async () => {
  render(<OfflinePlaybackRow />);
  await screen.findByText("Sounds have not been downloaded.");
  vi.mocked(hasPlaybackDownload).mockResolvedValue(true);
  window.dispatchEvent(new Event("viritura-offline-sounds-changed"));
  await screen.findByText("Sounds are downloaded for offline playback.");
});
