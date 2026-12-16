import { useState } from "react";
import { Button } from "@viritura/ui";
import { Maximize, Minimize } from "lucide-react";
import { toast } from "sonner";
import { useWorkspaceDockStore } from "../store/workspaceDockStore";
import { useFullscreen, useFullscreenFocus } from "./useFullscreen";

export function FullscreenButton() {
  const fullscreen = useFullscreen();
  const focusInFullscreen = useWorkspaceDockStore((state) => state.fullscreenFocus);
  const [pending, setPending] = useState(false);
  const supported =
    document.fullscreenEnabled === true && typeof document.documentElement.requestFullscreen === "function";
  const label = fullscreen ? "Exit fullscreen" : "Enter fullscreen";

  async function toggle(): Promise<void> {
    setPending(true);
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch (error) {
      toast.error(`Could not ${fullscreen ? "exit" : "enter"} fullscreen`, {
        description: error instanceof Error ? error.message : String(error),
      });
    } finally {
      setPending(false);
    }
  }

  return (
    <Button
      size="sm"
      shape="icon"
      ariaLabel={label}
      tooltip={
        supported
          ? fullscreen || !focusInFullscreen
            ? label
            : "Enter fullscreen and hide editor controls"
          : "Fullscreen is not available in this browser or host"
      }
      active={fullscreen}
      disabled={!supported || pending}
      aria-busy={pending}
      onClick={() => void toggle()}
    >
      {fullscreen ? <Minimize size={16} aria-hidden /> : <Maximize size={16} aria-hidden />}
    </Button>
  );
}

/** Exit control for focused fullscreen, where the header carrying {@link FullscreenButton} is hidden. */
export function FocusedFullscreenExit() {
  return useFullscreenFocus() ? <FullscreenButton /> : null;
}
