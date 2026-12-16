import { describe, expect, it } from "vitest";
import { mergeDockOrder, WORKSPACE_STATUS_ID } from "./dockOrder";

describe("mergeDockOrder", () => {
  it("preserves hidden dock items and the status bar's bottom ordering", () => {
    expect(
      mergeDockOrder(["hidden", WORKSPACE_STATUS_ID, "visible"], ["visible", WORKSPACE_STATUS_ID], "bottom"),
    ).toEqual(["hidden", "visible", WORKSPACE_STATUS_ID]);
    expect(mergeDockOrder(["hidden", WORKSPACE_STATUS_ID, "visible"], [WORKSPACE_STATUS_ID], "bottom")).toEqual([
      "hidden",
      "visible",
      WORKSPACE_STATUS_ID,
    ]);
  });
});
