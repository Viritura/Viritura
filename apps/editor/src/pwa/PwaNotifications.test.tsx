import { cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "sonner";
import { isDesktopHost } from "../instrumentProfiles";
import { PwaNotifications } from "./PwaNotifications";

const { Workbox, register, callbacks, messageSkipWaiting } = vi.hoisted(() => {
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
  return { Workbox, register, callbacks, messageSkipWaiting };
});
vi.mock("workbox-window", () => ({ Workbox }));
vi.mock("../instrumentProfiles", () => ({ isDesktopHost: vi.fn(() => false) }));
vi.mock("sonner", () => ({ toast: { info: vi.fn(), success: vi.fn(), error: vi.fn(), dismiss: vi.fn() } }));

let windowHolders = 1;

beforeEach(() => {
  vi.clearAllMocks();
  callbacks.clear();
  sessionStorage.clear();
  windowHolders = 1;
  register.mockResolvedValue({ update: vi.fn() });
  vi.stubEnv("PROD", true);
  Object.defineProperty(navigator, "serviceWorker", { configurable: true, value: {} });
  Object.defineProperty(navigator, "locks", {
    configurable: true,
    value: {
      request: (_name: string, _options: object, callback: () => Promise<void>) => {
        void callback();
        return Promise.resolve();
      },
      query: async () => ({
        held: Array.from({ length: windowHolders }, () => ({ name: "viritura-editor-window", mode: "shared" })),
      }),
    },
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
  vi.useRealTimers();
  Reflect.deleteProperty(navigator, "serviceWorker");
  Reflect.deleteProperty(navigator, "locks");
});

async function registerWorker(): Promise<void> {
  render(<PwaNotifications />);
  await waitFor(() => expect(register).toHaveBeenCalledTimes(1));
}

describe("PWA installation and update notifications", () => {
  it("registers once under StrictMode and only reports readiness after successful installation", async () => {
    await registerWorker();
    expect(Workbox).toHaveBeenCalledExactlyOnceWith("/sw.js", { scope: "/" });
    expect(register).toHaveBeenCalledWith({ immediate: true });
    expect(toast.success).not.toHaveBeenCalled();
    callbacks.get("installed")?.({ isUpdate: false, sw: {} });
    expect(toast.success).toHaveBeenCalledWith(
      "Viritura is ready for offline editing. Sounds are saved separately for offline playback.",
    );
  });

  it("asks for other windows to close when an update arrives while several windows are open", async () => {
    windowHolders = 2;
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
    await waitFor(() => expect(toast.info).toHaveBeenCalledTimes(1));
    expect(messageSkipWaiting).toHaveBeenCalledTimes(1);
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
