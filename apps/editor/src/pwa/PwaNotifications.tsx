import { useEffect } from "react";
import { toast } from "sonner";
import { isDesktopHost } from "../instrumentProfiles";
import { holdEditorWindowPresence } from "./editorWindows";

interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

const UPDATE_RELOAD_KEY = "viritura-pwa-update-reload";
const UPDATE_RELOAD_COOLDOWN_MS = 60_000;

/**
 * Allows one automatic update reload per cooldown, so a worker that never activates cannot cause a
 * reload loop. File launches keep their launch data by never reloading automatically.
 */
function claimUpdateReload(): boolean {
  if (new URLSearchParams(window.location.search).has("open-file")) return false;
  try {
    const last = Number(sessionStorage.getItem(UPDATE_RELOAD_KEY));
    if (Number.isFinite(last) && Date.now() - last < UPDATE_RELOAD_COOLDOWN_MS) return false;
    sessionStorage.setItem(UPDATE_RELOAD_KEY, String(Date.now()));
    return true;
  } catch {
    return false;
  }
}

export function PwaNotifications(): null {
  useEffect(() => {
    if (!import.meta.env.PROD || isDesktopHost() || !("serviceWorker" in navigator)) return;
    let disposed = false;
    let updateTimer: ReturnType<typeof setInterval> | undefined;
    const presence = holdEditorWindowPresence();
    const installed = window.matchMedia("(display-mode: standalone)").matches;
    const onInstallPrompt = (event: Event): void => {
      if (installed) return;
      event.preventDefault();
      const prompt = event as InstallPromptEvent;
      toast.info("Install Viritura for a separate app window and local document opening.", {
        id: "pwa-install",
        duration: 15000,
        action: {
          label: "Install Viritura",
          onClick: () => {
            void (async () => {
              await prompt.prompt();
              await prompt.userChoice;
            })().catch((error: unknown) => {
              console.error("PWA installation failed:", error);
              toast.error("Could not install Viritura. Try your browser's Install app command.");
            });
          },
        },
      });
    };
    const onInstalled = (): void => {
      toast.dismiss("pwa-install");
      toast.success("Viritura installed");
    };
    window.addEventListener("beforeinstallprompt", onInstallPrompt);
    window.addEventListener("appinstalled", onInstalled);
    void import("workbox-window")
      .then(async ({ Workbox }) => {
        if (disposed) return;
        const worker = new Workbox("/sw.js", { scope: "/" });
        const completedInstallations = new WeakSet<ServiceWorker>();
        worker.addEventListener("installed", (event) => {
          if (event.sw) completedInstallations.add(event.sw);
          if (!disposed && !event.isUpdate) {
            toast.success("Viritura is ready for offline editing. Sounds are saved separately for offline playback.");
          }
        });
        worker.addEventListener("waiting", (event) => {
          void (async () => {
            const onlyWindow = await presence.isOnlyWindow();
            if (disposed) return;
            if (onlyWindow && event.wasWaitingBeforeRegister && claimUpdateReload()) {
              // This window opened (or was reloaded) after the update downloaded and no other
              // window still runs the old version, so activating it cannot strand another document.
              worker.addEventListener("controlling", () => window.location.reload());
              worker.messageSkipWaiting();
              return;
            }
            toast.info(
              onlyWindow
                ? "A Viritura update is ready. Save your work, then reload to apply it."
                : "A Viritura update is ready. Save your work and close all other Viritura windows, then reload to apply it.",
              {
                id: "pwa-update",
                duration: Infinity,
                ...(onlyWindow ? { action: { label: "Reload", onClick: () => window.location.reload() } } : {}),
              },
            );
          })();
        });
        worker.addEventListener("redundant", (event) => {
          if (!disposed && (!event.sw || !completedInstallations.has(event.sw))) {
            console.error("Viritura service worker installation failed:", event.sw?.scriptURL);
            toast.error("Offline setup or update failed. Reconnect and reopen Viritura to retry.");
          }
        });
        const registration = await worker.register({ immediate: true });
        if (!registration || disposed) return;
        if (registration.active) completedInstallations.add(registration.active);
        if (registration.waiting) completedInstallations.add(registration.waiting);
        updateTimer = setInterval(
          () => {
            if (navigator.onLine) {
              void registration.update().catch((error: unknown) => {
                console.warn("Could not check for a Viritura update:", error);
              });
            }
          },
          60 * 60 * 1000,
        );
      })
      .catch((error: unknown) => {
        console.error("Viritura offline setup failed:", error);
        toast.error("Offline setup failed. Viritura can still be used online.");
      });
    return () => {
      disposed = true;
      if (updateTimer) clearInterval(updateTimer);
      presence.release();
      window.removeEventListener("beforeinstallprompt", onInstallPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);
  return null;
}
