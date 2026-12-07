const EDITOR_WINDOW_LOCK = "viritura-editor-window";

export interface EditorWindowPresence {
  /** Resolves true only when no other Viritura window or tab is open; false when that cannot be determined. */
  isOnlyWindow: () => Promise<boolean>;
  release: () => void;
}

/** Every editor window holds a shared Web Lock, so lock holders count the open windows. */
export function holdEditorWindowPresence(): EditorWindowPresence {
  const locks = (navigator as Partial<Navigator>).locks;
  if (!locks) return { isOnlyWindow: () => Promise.resolve(false), release: () => {} };
  let release = (): void => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  const acquired = new Promise<boolean>((resolve) => {
    locks
      .request(EDITOR_WINDOW_LOCK, { mode: "shared" }, () => {
        resolve(true);
        return held;
      })
      .catch(() => resolve(false));
  });
  return {
    isOnlyWindow: async () => {
      if (!(await acquired)) return false;
      try {
        const { held: holders = [] } = await locks.query();
        return holders.filter((lock) => lock.name === EDITOR_WINDOW_LOCK).length <= 1;
      } catch {
        return false;
      }
    },
    release: () => release(),
  };
}
