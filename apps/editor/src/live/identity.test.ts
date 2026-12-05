import { beforeEach, describe, expect, it, vi } from "vitest";

const nameKey = "viritura.live.guestName";

beforeEach(() => {
  vi.resetModules();
  localStorage.clear();
  sessionStorage.clear();
});

describe("guest display names", () => {
  it("keeps an active tab's name when another tab changes the remembered default", async () => {
    localStorage.setItem(nameKey, "Alice");
    const identity = await import("./identity");
    expect(identity.getStoredGuestName()).toBe("Alice");

    localStorage.setItem(nameKey, "Clara");
    expect(identity.getStoredGuestName()).toBe("Alice");

    vi.resetModules();
    const reloaded = await import("./identity");
    expect(reloaded.getStoredGuestName()).toBe("Alice");

    sessionStorage.clear();
    vi.resetModules();
    const newTab = await import("./identity");
    expect(newTab.getStoredGuestName()).toBe("Clara");
  });

  it("keeps an unnamed tab unnamed until its user chooses a name", async () => {
    const identity = await import("./identity");
    expect(identity.getStoredGuestName()).toBeNull();
    localStorage.setItem(nameKey, "Alice");
    expect(identity.getStoredGuestName()).toBeNull();
  });

  it("publishes only this tab's rename and remembers the trimmed name", async () => {
    const identity = await import("./identity");
    const listener = vi.fn();
    const unsubscribe = identity.subscribeStoredGuestName(listener);

    identity.setStoredGuestName("  Clara  ");
    expect(identity.getStoredGuestName()).toBe("Clara");
    expect(sessionStorage.getItem(nameKey)).toBe("Clara");
    expect(localStorage.getItem(nameKey)).toBe("Clara");
    expect(listener).toHaveBeenCalledOnce();
    unsubscribe();
  });

  it("retains the chosen name in memory when storage is unavailable", async () => {
    const identity = await import("./identity");
    const warning = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const sessionWrite = vi.spyOn(sessionStorage, "setItem").mockImplementation(() => {
      throw new Error("Storage blocked");
    });
    const localWrite = vi.spyOn(localStorage, "setItem").mockImplementation(() => {
      throw new Error("Storage blocked");
    });
    try {
      identity.setStoredGuestName("Clara");
      expect(identity.getStoredGuestName()).toBe("Clara");
      expect(warning).toHaveBeenCalledTimes(2);
    } finally {
      sessionWrite.mockRestore();
      localWrite.mockRestore();
      warning.mockRestore();
    }
  });
});
