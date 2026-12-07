export type EditorWindowPresence = "only" | "other" | "unknown";

const WINDOW_COUNT_TIMEOUT_MS = 5_000;

export function getEditorWindowPresence(worker: ServiceWorker | undefined): Promise<EditorWindowPresence> {
  if (!worker || typeof MessageChannel === "undefined") {
    console.warn("Could not check for other Viritura windows.");
    return Promise.resolve("unknown");
  }

  return new Promise((resolve) => {
    let channel: MessageChannel;
    try {
      channel = new MessageChannel();
    } catch (error) {
      console.warn("Could not check for other Viritura windows:", error);
      resolve("unknown");
      return;
    }
    const finish = (presence: EditorWindowPresence): void => {
      clearTimeout(timeout);
      channel.port1.close();
      resolve(presence);
    };
    const timeout = setTimeout(() => {
      console.warn("Timed out checking for other Viritura windows.");
      finish("unknown");
    }, WINDOW_COUNT_TIMEOUT_MS);
    channel.port1.onmessage = (event: MessageEvent<unknown>) => {
      if (typeof event.data !== "number" || !Number.isSafeInteger(event.data) || event.data < 1) {
        console.warn("Could not verify the number of Viritura windows.");
        finish("unknown");
        return;
      }
      finish(event.data === 1 ? "only" : "other");
    };
    channel.port1.onmessageerror = () => {
      console.warn("Could not read the number of Viritura windows.");
      finish("unknown");
    };
    try {
      worker.postMessage({ type: "VIRITURA_COUNT_EDITOR_WINDOWS" }, [channel.port2]);
    } catch (error) {
      console.warn("Could not check for other Viritura windows:", error);
      finish("unknown");
    }
  });
}
