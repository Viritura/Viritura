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

  it("keeps unpinned activities in their saved slots for the overflow menu", () => {
    const order = normalizeActivityOrder(["review", "write", "picture"]);
    expect(views(resolveActivityBarItems(order, ["picture", "setup"])).slice(0, 5)).toEqual([
      "review",
      "write",
      "picture*",
      "setup*",
      "engrave",
    ]);
  });
});
