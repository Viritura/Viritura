import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { VirtualList } from "./VirtualList";
import { itemOffsets, visibleRange } from "./virtualRange";

it("finds the items intersecting the viewport, with overscan clamped to the list", () => {
  const offsets = itemOffsets([20, 20, 60, 20, 20, 20]);
  expect(offsets).toEqual([0, 20, 40, 100, 120, 140, 160]);
  expect(visibleRange(offsets, 0, 30, 0)).toEqual({ start: 0, end: 2 });
  expect(visibleRange(offsets, 50, 40, 0)).toEqual({ start: 2, end: 3 });
  expect(visibleRange(offsets, 50, 40, 1)).toEqual({ start: 1, end: 4 });
  expect(visibleRange(offsets, 150, 500, 3)).toEqual({ start: 2, end: 6 });
  expect(visibleRange([0], 0, 100, 2)).toEqual({ start: 0, end: 0 });
});

it("mounts only the items that fit the viewport, over a track sized for every item", () => {
  const items = Array.from({ length: 1000 }, (_, index) => `Item ${index}`);
  const html = renderToStaticMarkup(
    <VirtualList
      aria-label="Items"
      items={items}
      getKey={(item) => item}
      estimateSize={() => 20}
      renderItem={(item) => <span>{item}</span>}
      overscan={2}
      fallbackViewportHeight={100}
    />,
  );
  expect(html).toContain("Item 7<");
  expect(html).not.toContain("Item 8<");
  expect(html).toContain("height:20000px");
});
