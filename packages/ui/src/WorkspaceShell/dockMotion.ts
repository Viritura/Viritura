const DRAG_X = "--dock-drag-x";
const DRAG_Y = "--dock-drag-y";
const SETTLE_MS = 240;
const SETTLE_EASING = "cubic-bezier(0.2, 0, 0, 1)";
// A snapshot only animates the layout change it was taken for, never a later unrelated one.
const SNAPSHOT_TTL_MS = 500;

export interface DockSnapshot {
  rects: ReadonlyMap<string, DOMRect>;
  at: number;
}

function prefersReducedMotion(element: Element): boolean {
  return element.ownerDocument.defaultView?.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
}

function dragOffset(element: HTMLElement): { x: number; y: number } {
  return {
    x: Number.parseFloat(element.style.getPropertyValue(DRAG_X)) || 0,
    y: Number.parseFloat(element.style.getPropertyValue(DRAG_Y)) || 0,
  };
}

function slide(element: HTMLElement, x: number, y: number) {
  if (typeof element.animate !== "function" || prefersReducedMotion(element)) return;
  element.animate([{ transform: `translate(${x}px, ${y}px)` }, { transform: "translate(0, 0)" }], {
    duration: SETTLE_MS,
    easing: SETTLE_EASING,
  });
}

/** Moves a dock item with the pointer while it is being dragged. */
export function followPointer(element: HTMLElement, x: number, y: number) {
  element.dataset.dockDragging = "";
  element.style.setProperty(DRAG_X, `${x}px`);
  element.style.setProperty(DRAG_Y, `${y}px`);
}

/** Ends pointer following and glides back to the resting frame. A layout move replaces this glide. */
export function releasePointer(element: HTMLElement) {
  if (!("dockDragging" in element.dataset)) return;
  const { x, y } = dragOffset(element);
  delete element.dataset.dockDragging;
  element.style.removeProperty(DRAG_X);
  element.style.removeProperty(DRAG_Y);
  slide(element, x, y);
}

/** The item's docked frame, ignoring any drag offset, so hit-testing matches the resting layout. */
export function restingRect(element: HTMLElement): DOMRect {
  const rect = element.getBoundingClientRect();
  if (!("dockDragging" in element.dataset)) return rect;
  const { x, y } = dragOffset(element);
  return new DOMRect(rect.x - x, rect.y - y, rect.width, rect.height);
}

function dockItems(roots: readonly HTMLElement[]): HTMLElement[] {
  return roots.flatMap((root) => Array.from(root.querySelectorAll<HTMLElement>("[data-dock-item]")));
}

/** Captures where every dock item is currently drawn, including an in-flight drag. */
export function snapshotDock(roots: readonly HTMLElement[]): DockSnapshot {
  return {
    rects: new Map(
      dockItems(roots).map((element) => [element.dataset.dockItem ?? "", element.getBoundingClientRect()]),
    ),
    at: performance.now(),
  };
}

/** Glides each dock item from its snapshotted position into its new frame. */
export function playDockMotion(roots: readonly HTMLElement[], from: DockSnapshot) {
  if (performance.now() - from.at > SNAPSHOT_TTL_MS) return;
  for (const element of dockItems(roots)) {
    const before = from.rects.get(element.dataset.dockItem ?? "");
    if (!before || before.width === 0) continue;
    for (const animation of element.getAnimations?.() ?? []) animation.cancel();
    const after = element.getBoundingClientRect();
    if (after.width === 0) continue;
    const x = before.left - after.left;
    const y = before.top - after.top;
    if (Math.abs(x) >= 1 || Math.abs(y) >= 1) slide(element, x, y);
  }
}
