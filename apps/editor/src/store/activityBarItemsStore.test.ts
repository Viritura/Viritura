import { describe, expect, it } from "vitest";
import { normalizeActivityOrder, resolveActivityBarItems } from "./activityBarItemsStore";

const views = (items: ReturnType<typeof resolveActivityBarItems>) =>
  items.map((item) => `${item.definition.view}${item.pinned ? "" : "*"}`);

describe("activity bar items", () => {
  it("drops unknown views and appends views missing from a saved order", () => {
    const order = normalizeActivityOrder(["publish", "bogus", "write", "publish"]);
    expect(order.slice(0, 3)).toEqual(["publish", "write", "setup"]);
    expect(order).toHaveLength(9);
  });

  it("hides unpinned activities unless they are open", () => {
    const order = normalizeActivityOrder(["review", "write", "picture"]);
    expect(views(resolveActivityBarItems(order, ["picture", "setup"], "write")).slice(0, 3)).toEqual([
      "review",
      "write",
      "engrave",
    ]);
    expect(views(resolveActivityBarItems(order, ["picture"], "picture")).slice(0, 3)).toEqual([
      "review",
      "write",
      "picture*",
    ]);
  });
});
