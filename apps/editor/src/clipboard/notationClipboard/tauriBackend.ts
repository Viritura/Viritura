import { isDesktopHost } from "../../desktopHost";

export interface NativeMuseScoreClipboard {
  mime: string;
  xml: string;
}

export interface NativeNotationClipboardRead {
  supported: boolean;
  text: string | null;
  museScore: NativeMuseScoreClipboard | null;
}

export interface NativeNotationClipboardWrite {
  text: string;
}

export async function readNativeNotationClipboard(): Promise<NativeNotationClipboardRead | null> {
  if (!isDesktopHost()) return null;
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<NativeNotationClipboardRead>("notation_clipboard_read");
}

export async function writeNativeNotationClipboard(payload: NativeNotationClipboardWrite): Promise<boolean | null> {
  if (!isDesktopHost()) return null;
  const { invoke } = await import("@tauri-apps/api/core");
  const result = await invoke<{ supported: boolean }>("notation_clipboard_write", {
    text: payload.text,
  });
  return result.supported;
}
