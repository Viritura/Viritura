import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { usePageTurnScoreZoom } from "../pageTurnScoreZoom";

function PreviewExample() {
  const sectionRef = usePageTurnScoreZoom();
  return (
    <section ref={sectionRef}>
      <a className="page-turn-score-link" href="/page-turns/planned-2.svg" aria-label="Open full-size score: page 2">
        <img alt="" />
      </a>
      <div className="page-turn-score-zoom" popover="auto" aria-hidden="true" />
    </section>
  );
}

describe("page-turn score preview", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    vi.spyOn(document.documentElement, "clientWidth", "get").mockReturnValue(390);
    vi.spyOn(document.documentElement, "clientHeight", "get").mockReturnValue(844);
    Object.defineProperty(HTMLElement.prototype, "showPopover", {
      configurable: true,
      value(this: HTMLElement) {
        this.setAttribute("data-test-open", "");
      },
    });
    Object.defineProperty(HTMLElement.prototype, "hidePopover", {
      configurable: true,
      value(this: HTMLElement) {
        this.removeAttribute("data-test-open");
      },
    });
    const matches = Element.prototype.matches;
    vi.spyOn(Element.prototype, "matches").mockImplementation(function (this: Element, selector) {
      return selector === ":popover-open" ? this.hasAttribute("data-test-open") : matches.call(this, selector);
    });
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    act(() => root.render(<PreviewExample />));
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    Reflect.deleteProperty(HTMLElement.prototype, "showPopover");
    Reflect.deleteProperty(HTMLElement.prototype, "hidePopover");
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  function pointer(target: EventTarget, type: string, id = 1, x = 0, y = 0) {
    const event = new PointerEvent(type, {
      bubbles: true,
      cancelable: true,
      pointerType: "touch",
      isPrimary: true,
      pointerId: id,
      button: 0,
      clientX: x,
      clientY: y,
    });
    act(() => target.dispatchEvent(event));
    return event;
  }

  it("shows a touch preview only while pressed and prevents the resulting navigation", () => {
    const link = container.querySelector<HTMLAnchorElement>("a")!;
    const preview = container.querySelector<HTMLElement>(".page-turn-score-zoom")!;
    expect(pointer(link.querySelector("img")!, "pointerdown").defaultPrevented).toBe(true);
    act(() => vi.advanceTimersByTime(299));
    expect(preview.hasAttribute("data-test-open")).toBe(false);
    act(() => vi.advanceTimersByTime(1));
    expect(preview.hasAttribute("data-test-open")).toBe(true);
    expect(preview.querySelector("img")?.getAttribute("src")).toContain("/page-turns/planned-2.svg");
    expect(preview.getAttribute("aria-hidden")).toBe("true");

    pointer(window, "pointerup", 2);
    expect(preview.hasAttribute("data-test-open")).toBe(true);
    pointer(window, "pointerup");
    expect(preview.hasAttribute("data-test-open")).toBe(false);
    const click = new MouseEvent("click", { bubbles: true, cancelable: true, detail: 1 });
    act(() => link.dispatchEvent(click));
    expect(click.defaultPrevented).toBe(true);
  });

  it("does not open for a brief tap or a gesture that moves or scrolls", () => {
    const link = container.querySelector<HTMLAnchorElement>("a")!;
    const preview = container.querySelector<HTMLElement>(".page-turn-score-zoom")!;
    pointer(link, "pointerdown");
    pointer(window, "pointerup");
    act(() => vi.advanceTimersByTime(300));
    expect(preview.hasAttribute("data-test-open")).toBe(false);
    const click = new MouseEvent("click", { bubbles: true, cancelable: true, detail: 1 });
    act(() => link.dispatchEvent(click));
    expect(click.defaultPrevented).toBe(true);

    pointer(link, "pointerdown");
    pointer(window, "pointermove", 1, 0, 11);
    act(() => vi.advanceTimersByTime(300));
    expect(preview.hasAttribute("data-test-open")).toBe(false);
    pointer(window, "pointerup");

    pointer(link, "pointerdown");
    act(() => window.dispatchEvent(new Event("scroll")));
    act(() => vi.advanceTimersByTime(300));
    expect(preview.hasAttribute("data-test-open")).toBe(false);
    pointer(window, "pointerup");
  });

  it("allows small movements but closes when the held finger moves farther", () => {
    const link = container.querySelector<HTMLAnchorElement>("a")!;
    const preview = container.querySelector<HTMLElement>(".page-turn-score-zoom")!;
    pointer(link, "pointerdown");
    pointer(window, "pointermove", 1, 6, 8);
    act(() => vi.advanceTimersByTime(300));
    expect(preview.hasAttribute("data-test-open")).toBe(true);
    pointer(window, "pointermove", 1, 0, 11);
    expect(preview.hasAttribute("data-test-open")).toBe(false);
    pointer(window, "pointerup");
  });

  it("suppresses touch context menus during and after a hold without blocking mouse right-clicks", () => {
    const link = container.querySelector<HTMLAnchorElement>("a")!;
    const image = link.querySelector("img")!;
    pointer(image, "pointerdown");
    act(() => vi.advanceTimersByTime(300));
    const during = new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2 });
    act(() => image.dispatchEvent(during));
    expect(during.defaultPrevented).toBe(true);

    pointer(window, "pointercancel");
    const click = new MouseEvent("click", { bubbles: true, cancelable: true, detail: 1 });
    const after = new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2 });
    const mouse = new PointerEvent("contextmenu", { bubbles: true, cancelable: true, button: 2, pointerType: "mouse" });
    act(() => {
      image.dispatchEvent(click);
      image.dispatchEvent(after);
      image.dispatchEvent(mouse);
    });
    expect(after.defaultPrevented).toBe(true);
    expect(mouse.defaultPrevented).toBe(false);
    act(() => vi.advanceTimersByTime(1000));
    const later = new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2 });
    act(() => image.dispatchEvent(later));
    expect(later.defaultPrevented).toBe(false);
  });

  it("closes on cancellation and keeps modified and keyboard clicks available", () => {
    const link = container.querySelector<HTMLAnchorElement>("a")!;
    const preview = container.querySelector<HTMLElement>(".page-turn-score-zoom")!;
    pointer(link, "pointerdown");
    pointer(window, "pointercancel");
    expect(preview.hasAttribute("data-test-open")).toBe(false);
    const modified = new MouseEvent("click", { bubbles: true, cancelable: true, detail: 1, ctrlKey: true });
    const keyboard = new MouseEvent("click", { bubbles: true, cancelable: true, detail: 0 });
    act(() => {
      link.dispatchEvent(modified);
      link.dispatchEvent(keyboard);
    });
    expect(modified.defaultPrevented).toBe(false);
    expect(keyboard.defaultPrevented).toBe(false);
  });

  it("shows a preview on keyboard focus and closes it on blur", () => {
    const link = container.querySelector<HTMLAnchorElement>("a")!;
    const preview = container.querySelector<HTMLElement>(".page-turn-score-zoom")!;
    act(() => link.focus());
    expect(preview.hasAttribute("data-test-open")).toBe(true);
    act(() => link.blur());
    expect(preview.hasAttribute("data-test-open")).toBe(false);
  });

  it("keeps the image link working when popovers are unsupported", () => {
    act(() => root.unmount());
    Reflect.deleteProperty(HTMLElement.prototype, "showPopover");
    root = createRoot(container);
    act(() => root.render(<PreviewExample />));
    const link = container.querySelector<HTMLAnchorElement>("a")!;
    expect(pointer(link, "pointerdown").defaultPrevented).toBe(false);
    const click = new MouseEvent("click", { bubbles: true, cancelable: true, detail: 1 });
    act(() => link.dispatchEvent(click));
    expect(click.defaultPrevented).toBe(false);
    expect(link.getAttribute("href")).toBe("/page-turns/planned-2.svg");
  });
});
