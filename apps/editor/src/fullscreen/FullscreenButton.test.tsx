import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "sonner";
import { TooltipPrimitives } from "@viritura/ui";
import { FullscreenButton } from "./FullscreenButton";

vi.mock("sonner", () => ({ toast: { error: vi.fn() } }));

const request = vi.fn<() => Promise<void>>();
const exit = vi.fn<() => Promise<void>>();
const originalProperties = {
  enabled: Object.getOwnPropertyDescriptor(document, "fullscreenEnabled"),
  element: Object.getOwnPropertyDescriptor(document, "fullscreenElement"),
  request: Object.getOwnPropertyDescriptor(document.documentElement, "requestFullscreen"),
  exit: Object.getOwnPropertyDescriptor(document, "exitFullscreen"),
};

function nativeFullscreen(element: Element | null): void {
  Object.defineProperty(document, "fullscreenElement", { configurable: true, value: element });
  document.dispatchEvent(new Event("fullscreenchange"));
}

beforeEach(() => {
  Object.defineProperties(document, {
    fullscreenEnabled: { configurable: true, value: true },
    fullscreenElement: { configurable: true, value: null },
    exitFullscreen: { configurable: true, value: exit },
  });
  Object.defineProperty(document.documentElement, "requestFullscreen", { configurable: true, value: request });
  request.mockImplementation(async () => nativeFullscreen(document.documentElement));
  exit.mockImplementation(async () => nativeFullscreen(null));
});

afterEach(() => {
  cleanup();
  for (const [object, key, descriptor] of [
    [document, "fullscreenEnabled", originalProperties.enabled],
    [document, "fullscreenElement", originalProperties.element],
    [document.documentElement, "requestFullscreen", originalProperties.request],
    [document, "exitFullscreen", originalProperties.exit],
  ] as const) {
    if (descriptor) Object.defineProperty(object, key, descriptor);
    else Reflect.deleteProperty(object, key);
  }
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

describe("fullscreen control", () => {
  it("enters document fullscreen, exits, and follows native Escape changes", async () => {
    render(<FullscreenButton />, { wrapper: TooltipPrimitives.Provider });
    fireEvent.click(screen.getByRole("button", { name: "Enter fullscreen" }));
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Exit fullscreen" }).getAttribute("aria-busy")).toBe("false"),
    );
    expect(request).toHaveBeenCalledOnce();
    expect(screen.getByRole("button", { name: "Exit fullscreen" }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "Exit fullscreen" }));
    await waitFor(() => expect(exit).toHaveBeenCalledOnce());
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Enter fullscreen" }).getAttribute("aria-busy")).toBe("false"),
    );
    act(() => nativeFullscreen(document.documentElement));
    expect(screen.getByRole("button", { name: "Exit fullscreen" })).toBeTruthy();
    act(() => nativeFullscreen(null));
    expect(screen.getByRole("button", { name: "Enter fullscreen" })).toBeTruthy();
  });

  it("disables fullscreen in unsupported or restricted hosts", () => {
    Object.defineProperty(document, "fullscreenEnabled", { configurable: true, value: false });
    render(<FullscreenButton />, { wrapper: TooltipPrimitives.Provider });
    expect(screen.getByRole("button", { name: "Enter fullscreen" }).hasAttribute("disabled")).toBe(true);
  });

  it.each(["enter", "exit"])("reports a rejected %s request without changing fullscreen state", async (action) => {
    nativeFullscreen(action === "exit" ? document.documentElement : null);
    const failure = new Error("Permission denied");
    request.mockRejectedValue(failure);
    exit.mockRejectedValue(failure);
    render(<FullscreenButton />, { wrapper: TooltipPrimitives.Provider });
    const label = action === "exit" ? "Exit fullscreen" : "Enter fullscreen";
    fireEvent.click(screen.getByRole("button", { name: label }));
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(`Could not ${action} fullscreen`, {
        description: "Permission denied",
      }),
    );
    expect(screen.getByRole("button", { name: label }).hasAttribute("disabled")).toBe(false);
  });
});
