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
      <dialog className="page-turn-score-dialog" aria-labelledby="preview-title">
        <h3 id="preview-title" className="page-turn-score-dialog-title">
          Score preview
        </h3>
        <button className="page-turn-score-dialog-close" type="button">
          Close
        </button>
        <div className="page-turn-score-dialog-scroll">
          <img className="page-turn-score-dialog-image" alt="" />
        </div>
      </dialog>
    </section>
  );
}

describe("page-turn score preview", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    act(() => root.render(<PreviewExample />));
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  });

  it("opens the selected score in a dialog and returns focus on close", () => {
    const link = container.querySelector<HTMLAnchorElement>("a")!;
    const dialog = container.querySelector<HTMLDialogElement>("dialog")!;
    const close = container.querySelector<HTMLButtonElement>("button")!;
    const image = container.querySelector<HTMLImageElement>(".page-turn-score-dialog-image")!;
    const scroll = container.querySelector<HTMLElement>(".page-turn-score-dialog-scroll")!;
    scroll.scrollLeft = 120;
    scroll.scrollTop = 180;
    const click = new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 });

    act(() => link.querySelector("img")!.dispatchEvent(click));
    expect(click.defaultPrevented).toBe(true);
    expect(dialog.open).toBe(true);
    expect(container.querySelector("h3")?.textContent).toBe("Score preview: page 2");
    expect(image.getAttribute("src")).toContain("/page-turns/planned-2.svg");
    expect(image.alt).toBe("Full-size score: page 2");
    expect([scroll.scrollLeft, scroll.scrollTop]).toEqual([0, 0]);
    expect(document.activeElement).toBe(close);

    act(() => close.click());
    expect(dialog.open).toBe(false);
    expect(document.activeElement).toBe(link);
  });

  it("preserves modified clicks for opening the original image", () => {
    const link = container.querySelector<HTMLAnchorElement>("a")!;
    const click = new MouseEvent("click", { bubbles: true, cancelable: true, button: 0, ctrlKey: true });
    act(() => link.dispatchEvent(click));
    expect(click.defaultPrevented).toBe(false);
    expect(container.querySelector<HTMLDialogElement>("dialog")?.open).toBe(false);
  });

  it("keeps the image link working when modal dialogs are unsupported", () => {
    const showModal = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, "showModal")!;
    act(() => root.unmount());
    Object.defineProperty(HTMLDialogElement.prototype, "showModal", { configurable: true, value: undefined });
    try {
      root = createRoot(container);
      act(() => root.render(<PreviewExample />));
      const link = container.querySelector<HTMLAnchorElement>("a")!;
      const click = new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 });
      act(() => link.dispatchEvent(click));
      expect(click.defaultPrevented).toBe(false);
      expect(link.getAttribute("href")).toBe("/page-turns/planned-2.svg");
    } finally {
      Object.defineProperty(HTMLDialogElement.prototype, "showModal", showModal);
    }
  });
});
