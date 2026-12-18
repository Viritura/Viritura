/** Global the Viritura desktop shell injects before the editor loads. */
const DESKTOP_HOST_MARKER = "__VIRITURA_DESKTOP__";

/**
 * Detects whether the editor is running inside the Viritura desktop shell.
 *
 * Tauri globals alone are not enough: other Tauri apps that embed a browser can
 * expose them to the pages they show, without any of Viritura's native commands.
 */
export function isDesktopHost(): boolean {
  if (typeof window === "undefined") return false;
  const tauri = "__TAURI_INTERNALS__" in window || "__TAURI__" in window;
  return tauri && (window as unknown as Record<string, unknown>)[DESKTOP_HOST_MARKER] === true;
}
