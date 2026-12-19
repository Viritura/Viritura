import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PageTurnRoutes } from "../PageTurnRoutes";

class MockIntersectionObserver implements IntersectionObserver {
  readonly root = null;
  readonly rootMargin = "0px";
  readonly thresholds = [0.25];
  private target?: Element;

  constructor(private readonly callback: IntersectionObserverCallback) {}

  observe(target: Element) {
    this.target = target;
    setVisible = (value) => this.setVisible(value);
  }

  unobserve() {}
  disconnect() {}
  takeRecords(): IntersectionObserverEntry[] {
    return [];
  }

  setVisible(isIntersecting: boolean) {
    const rect = new DOMRect();
    this.callback(
      [
        {
          time: 0,
          target: this.target!,
          rootBounds: null,
          boundingClientRect: rect,
          intersectionRect: rect,
          intersectionRatio: isIntersecting ? 1 : 0,
          isIntersecting,
        },
      ],
      this,
    );
  }
}

let setVisible: (visible: boolean) => void;

describe("page-turn route comparison", () => {
  let container: HTMLDivElement;
  let root: Root;
  let reducedMotion: boolean;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    vi.stubGlobal("IntersectionObserver", MockIntersectionObserver);
    reducedMotion = false;
    vi.stubGlobal(
      "matchMedia",
      vi.fn(() => ({ matches: reducedMotion, addEventListener: vi.fn(), removeEventListener: vi.fn() })),
    );
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  function render() {
    act(() => root.render(<PageTurnRoutes />));
  }

  function result() {
    return container.querySelector(".page-turn-comparison-result")!.textContent!;
  }

  function button(label: string) {
    return [...container.querySelectorAll("button")].find(
      (element) => element.getAttribute("aria-label") === label || element.textContent === label,
    )!;
  }

  it("loops through all eight routes while visible", () => {
    render();
    act(() => vi.advanceTimersByTime(9000));
    expect(result()).toContain("Selected layout: C → F");
    act(() => setVisible(true));
    act(() => vi.advanceTimersByTime(0));
    const results = [result()];
    for (let index = 1; index < 8; index++) {
      act(() => vi.advanceTimersByTime(3000));
      results.push(result());
    }
    expect(new Set(results).size).toBe(8);
    expect(results[0]).toContain("A → E");
    expect(results[0]).toContain("earlier first turn");
    expect(results[2]).toContain("earlier final turn");
    expect(results[3]).toContain("extra turn");
    expect(results[7]).toContain("C → F");
    expect(results[7]).toContain("13 and 5 seconds");
    expect(button("Pause comparison")).toBeTruthy();
    act(() => vi.advanceTimersByTime(2999));
    expect(result()).toBe(results[7]);
    act(() => vi.advanceTimersByTime(1));
    expect(result()).toBe(results[0]);
    act(() => vi.advanceTimersByTime(3000));
    expect(result()).toBe(results[1]);
  });

  it("pauses while offscreen and allows manual navigation and resuming", () => {
    render();
    act(() => setVisible(true));
    act(() => vi.advanceTimersByTime(0));
    expect(result()).toContain("Option 1");
    act(() => setVisible(false));
    act(() => vi.advanceTimersByTime(6000));
    expect(result()).toContain("Option 1");
    act(() => button("Next layout").click());
    expect(result()).toContain("Option 2");
    expect(button("Play comparison")).toBeTruthy();
    act(() => setVisible(true));
    act(() => vi.advanceTimersByTime(6000));
    expect(result()).toContain("Option 2");
    act(() => button("Play comparison").click());
    act(() => vi.advanceTimersByTime(3000));
    expect(result()).toContain("Option 3");
    act(() => button("Pause comparison").click());
    act(() => vi.advanceTimersByTime(3000));
    expect(result()).toContain("Option 3");
  });

  it("does not start automatically with reduced motion but supports manual comparison", () => {
    reducedMotion = true;
    render();
    act(() => setVisible(true));
    act(() => vi.advanceTimersByTime(30000));
    expect(result()).toContain("Selected layout: C → F");
    expect(button("Play comparison")).toBeTruthy();
    act(() => button("Next layout").click());
    expect(result()).toContain("Option 1");
    expect(container.querySelector(".page-turn-comparison-note")?.textContent).toContain("not recorded here");
  });

  it("pauses when keyboard focus enters the graph", () => {
    render();
    act(() => setVisible(true));
    act(() => vi.advanceTimersByTime(0));
    const node = container.querySelector('[aria-label^="Rest A."]')!;
    act(() => node.dispatchEvent(new FocusEvent("focusin", { bubbles: true })));
    expect(result()).toContain("Exploring possible turns");
    act(() => vi.advanceTimersByTime(6000));
    act(() => node.dispatchEvent(new FocusEvent("focusout", { bubbles: true })));
    expect(result()).toContain("Option 1");
    expect(button("Play comparison")).toBeTruthy();
  });

  it("allows the pause button to work when it first receives focus", () => {
    render();
    act(() => setVisible(true));
    act(() => vi.advanceTimersByTime(0));
    const pause = button("Pause comparison");
    act(() => {
      pause.focus();
      pause.click();
    });
    expect(button("Play comparison")).toBeTruthy();
    act(() => vi.advanceTimersByTime(6000));
    expect(result()).toContain("Option 1");
  });
});
