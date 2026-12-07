import { cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "sonner";
import { isDesktopHost } from "../instrumentProfiles";
import { hasUnsavedChanges } from "../store/documentStore";
import { getEditorWindowPresence } from "./editorWindows";
import { PwaNotifications } from "./PwaNotifications";

const { Workbox, register, callbacks, messageSkipWaiting, store } = vi.hoisted(() => {
  const callbacks = new Map<
    string,
    (event: { isUpdate?: boolean; sw?: object; wasWaitingBeforeRegister?: boolean }) => void
  >();
  const register = vi.fn();
  const messageSkipWaiting = vi.fn();
  const Workbox = vi.fn(function () {
    return {
      register,
      messageSkipWaiting,
      addEventListener: (
        event: string,
        callback: (event: { isUpdate?: boolean; sw?: object; wasWaitingBeforeRegister?: boolean }) => void,
      ) => callbacks.set(event, callback),
    };
  });
  return { Workbox, register, callbacks, messageSkipWaiting, store: { getState: vi.fn() } };
});
vi.mock("workbox-window", () => ({ Workbox }));
vi.mock("../instrumentProfiles", () => ({ isDesktopHost: vi.fn(() => false) }));
vi.mock("../store/DocumentContext", () => ({ useDocumentStoreApi: () => store }));
vi.mock("../store/documentStore", () => ({ hasUnsavedChanges: vi.fn() }));
vi.mock("./editorWindows", () => ({ getEditorWindowPresence: vi.fn() }));
vi.mock("sonner", () => ({ toast: { info: vi.fn(), success: vi.fn(), error: vi.fn(), dismiss: vi.fn() } }));

beforeEach(() => {
  vi.clearAllMocks();
  callbacks.clear();
  sessionStorage.clear();
  window.history.replaceState({}, "", "/");
  vi.mocked(getEditorWindowPresence).mockResolvedValue("only");
  vi.mocked(hasUnsavedChanges).mockReturnValue(false);
  register.mockResolvedValue({ update: vi.fn() });
  vi.stubEnv("PROD", true);
  Object.defineProperty(navigator, "serviceWorker", { configurable: true, value: {} });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  Reflect.deleteProperty(navigator, "serviceWorker");
});

async function registerWorker(): Promise<void> {
  render(<PwaNotifications />);
  await waitFor(() => expect(register).toHaveBeenCalledTimes(1));
}

describe("PWA installation and update notifications", () => {
  it("registers once under StrictMode and only reports readiness after successful installation", async () => {
    await registerWorker();
    expect(Workbox).toHaveBeenCalledExactlyOnceWith("/sw.js", { scope: "/", updateViaCache: "none" });
    expect(register).toHaveBeenCalledWith({ immediate: true });
    expect(toast.success).not.toHaveBeenCalled();
    callbacks.get("installed")?.({ isUpdate: false, sw: {} });
    expect(toast.success).toHaveBeenCalledWith(
      "Viritura is ready for offline editing. Sounds are saved separately for offline playback.",
    );
  });

  it("asks for other windows to close when an update arrives while several windows are open", async () => {
    vi.mocked(getEditorWindowPresence).mockResolvedValue("other");
    await registerWorker();
    callbacks.get("waiting")?.({ wasWaitingBeforeRegister: true });
    await waitFor(() =>
      expect(toast.info).toHaveBeenCalledWith(expect.stringContaining("close all other Viritura windows"), {
        id: "pwa-update",
        duration: Infinity,
      }),
    );
    expect(messageSkipWaiting).not.toHaveBeenCalled();
  });

  it("offers a reload without forcing activation when an update arrives in the only window", async () => {
    await registerWorker();
    callbacks.get("waiting")?.({ wasWaitingBeforeRegister: false });
    await waitFor(() =>
      expect(toast.info).toHaveBeenCalledWith(
        "A Viritura update is ready. Save your work, then reload to apply it.",
        expect.objectContaining({ id: "pwa-update", action: expect.objectContaining({ label: "Reload" }) }),
      ),
    );
    expect(messageSkipWaiting).not.toHaveBeenCalled();
  });

  it("applies a pending update when the only window reloads", async () => {
    await registerWorker();
    callbacks.get("waiting")?.({ wasWaitingBeforeRegister: true });
    await waitFor(() => expect(messageSkipWaiting).toHaveBeenCalledTimes(1));
    expect(callbacks.has("controlling")).toBe(true);
    expect(toast.info).not.toHaveBeenCalled();

    // A worker that never takes control must not cause a reload loop.
    callbacks.delete("controlling");
    callbacks.get("waiting")?.({ wasWaitingBeforeRegister: true });
    await waitFor(() =>
      expect(toast.info).toHaveBeenCalledWith(
        "A Viritura update is ready. Save your work and close all Viritura windows to apply it.",
        { id: "pwa-update", duration: Infinity },
      ),
    );
    expect(messageSkipWaiting).toHaveBeenCalledTimes(1);
  });

  it("asks to close all windows if the reload guard cannot access session storage", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    await registerWorker();
    vi.stubGlobal("sessionStorage", {
      getItem: () => {
        throw new Error("Storage unavailable");
      },
    });
    callbacks.get("waiting")?.({ wasWaitingBeforeRegister: true });
    await waitFor(() =>
      expect(toast.info).toHaveBeenCalledWith(
        "A Viritura update is ready. Save your work and close all Viritura windows to apply it.",
        { id: "pwa-update", duration: Infinity },
      ),
    );
    expect(messageSkipWaiting).not.toHaveBeenCalled();
  });

  it("asks to close all windows when it cannot verify the window count", async () => {
    vi.mocked(getEditorWindowPresence).mockResolvedValue("unknown");
    await registerWorker();
    callbacks.get("waiting")?.({ wasWaitingBeforeRegister: true });
    await waitFor(() =>
      expect(toast.info).toHaveBeenCalledWith(
        "A Viritura update is ready. Save your work and close all Viritura windows to apply it.",
        { id: "pwa-update", duration: Infinity },
      ),
    );
    expect(messageSkipWaiting).not.toHaveBeenCalled();
  });

  it("does not reload a file launch even after its URL has been cleaned up", async () => {
    window.history.replaceState({}, "", "/?open-file=1");
    await registerWorker();
    window.history.replaceState({}, "", "/");
    callbacks.get("waiting")?.({ wasWaitingBeforeRegister: true });
    await waitFor(() =>
      expect(toast.info).toHaveBeenCalledWith(
        "A Viritura update is ready. Save your work and close all Viritura windows to apply it.",
        { id: "pwa-update", duration: Infinity },
      ),
    );
    expect(messageSkipWaiting).not.toHaveBeenCalled();
  });

  it("does not activate a pending update when the reloaded document has unsaved changes", async () => {
    vi.mocked(hasUnsavedChanges).mockReturnValue(true);
    await registerWorker();
    callbacks.get("waiting")?.({ wasWaitingBeforeRegister: true });
    await waitFor(() =>
      expect(toast.info).toHaveBeenCalledWith(expect.stringContaining("Save your work"), expect.anything()),
    );
    expect(messageSkipWaiting).not.toHaveBeenCalled();
  });

  it("does not activate automatically after the user starts interacting with the page", async () => {
    const windowCheck = Promise.withResolvers<"only">();
    vi.mocked(getEditorWindowPresence).mockReturnValueOnce(windowCheck.promise);
    await registerWorker();
    callbacks.get("waiting")?.({ wasWaitingBeforeRegister: true });
    window.dispatchEvent(new Event("pointerdown"));
    windowCheck.resolve("only");
    await waitFor(() =>
      expect(toast.info).toHaveBeenCalledWith(
        "A Viritura update is ready. Save your work, then reload to apply it.",
        expect.objectContaining({ id: "pwa-update", action: expect.objectContaining({ label: "Reload" }) }),
      ),
    );
    expect(messageSkipWaiting).not.toHaveBeenCalled();
  });

  it("asks to save if the document changes before the new worker takes control", async () => {
    await registerWorker();
    callbacks.get("waiting")?.({ wasWaitingBeforeRegister: true });
    await waitFor(() => expect(messageSkipWaiting).toHaveBeenCalledTimes(1));
    vi.mocked(hasUnsavedChanges).mockReturnValue(true);
    callbacks.get("controlling")?.({});
    expect(toast.info).toHaveBeenCalledWith(
      "A Viritura update is ready. Save your work, then reload to apply it.",
      expect.objectContaining({ id: "pwa-update", action: expect.objectContaining({ label: "Reload" }) }),
    );
  });

  it("does not reload automatically if the user interacts while the worker is activating", async () => {
    await registerWorker();
    callbacks.get("waiting")?.({ wasWaitingBeforeRegister: true });
    await waitFor(() => expect(messageSkipWaiting).toHaveBeenCalledTimes(1));
    window.dispatchEvent(new Event("keydown"));
    callbacks.get("controlling")?.({});
    expect(toast.info).toHaveBeenCalledWith(
      "A Viritura update is ready. Save your work, then reload to apply it.",
      expect.objectContaining({ id: "pwa-update", action: expect.objectContaining({ label: "Reload" }) }),
    );
  });

  it("surfaces offline setup failures without claiming offline readiness", async () => {
    register.mockRejectedValueOnce(new Error("Storage quota exceeded"));
    await registerWorker();
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith("Offline setup failed. Viritura can still be used online."),
    );
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("reports precache installation failures after successful registration", async () => {
    await registerWorker();
    callbacks.get("redundant")?.({ sw: { scriptURL: "/sw.js" } });
    expect(toast.error).toHaveBeenCalledWith("Offline setup or update failed. Reconnect and reopen Viritura to retry.");
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("does not report a replaced, successfully installed worker as a failure", async () => {
    await registerWorker();
    const sw = { scriptURL: "/sw.js" };
    callbacks.get("installed")?.({ sw, isUpdate: true });
    callbacks.get("redundant")?.({ sw });
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("offers installation only in response to a browser install prompt", async () => {
    await registerWorker();
    const prompt = vi.fn(async () => {});
    const event = new Event("beforeinstallprompt", { cancelable: true });
    Object.assign(event, { prompt, userChoice: Promise.resolve({ outcome: "accepted" }) });
    window.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    const call = vi.mocked(toast.info).mock.calls.at(-1);
    const options = call?.[1];
    expect(options?.action).toMatchObject({ label: "Install Viritura" });
    expect(prompt).not.toHaveBeenCalled();
    if (options?.action && "onClick" in options.action) {
      options.action.onClick({} as never);
    }
    await waitFor(() => expect(prompt).toHaveBeenCalledTimes(1));
    window.dispatchEvent(new Event("appinstalled"));
    expect(toast.dismiss).toHaveBeenCalledWith("pwa-install");
  });

  it("does not register offline support in the native desktop host", async () => {
    vi.mocked(isDesktopHost).mockReturnValueOnce(true).mockReturnValueOnce(true);
    render(<PwaNotifications />);
    await Promise.resolve();
    expect(register).not.toHaveBeenCalled();
  });

  it("does not register a worker in development", async () => {
    vi.stubEnv("PROD", false);
    render(<PwaNotifications />);
    await Promise.resolve();
    expect(register).not.toHaveBeenCalled();
  });
});
