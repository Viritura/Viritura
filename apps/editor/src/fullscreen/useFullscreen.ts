import { useSyncExternalStore } from "react";
import { useWorkspaceDockStore } from "../store/workspaceDockStore";

function subscribe(onChange: () => void): () => void {
  document.addEventListener("fullscreenchange", onChange);
  return () => document.removeEventListener("fullscreenchange", onChange);
}

export function useFullscreen(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => Boolean(document.fullscreenElement),
    () => false,
  );
}

export function useFullscreenFocus(): boolean {
  const fullscreen = useFullscreen();
  const focus = useWorkspaceDockStore((state) => state.fullscreenFocus);
  return fullscreen && focus;
}
