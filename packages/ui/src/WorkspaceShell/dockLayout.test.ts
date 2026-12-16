import { describe, expect, it } from "vitest";
import { layoutPanels } from "./dockLayout";

describe("layoutPanels bottom dock", () => {
  it("uses the full workspace width when the status bar is docked to the right", () => {
    const layout = layoutPanels([{ id: "panel", side: "bottom", width: 280 }], "right");

    expect(layout.frames.get("panel")).toMatchObject({
      left: "14px",
      width: "calc((100% - 28px) / 1)",
    });
    expect(layout.barStyles.right).toHaveProperty("right");
  });

  it("keeps the normal gap between full-width bottom dock panels", () => {
    const layout = layoutPanels(
      [
        { id: "first", side: "bottom", width: 280 },
        { id: "second", side: "bottom", width: 280 },
      ],
      "left",
    );

    expect(layout.frames.get("second")).toMatchObject({
      left: "calc(26px + 1 * calc((100% - 40px) / 2))",
      width: "calc((100% - 40px) / 2)",
    });
  });
});
