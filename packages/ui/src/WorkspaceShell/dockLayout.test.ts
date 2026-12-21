import { describe, expect, it } from "vitest";
import { layoutPanels } from "./dockLayout";
import { WORKSPACE_STATUS_ID } from "./dockOrder";

describe("layoutPanels bottom dock", () => {
  it("keeps the bottom rail between open side panels", () => {
    const layout = layoutPanels(
      [
        { id: "left", side: "left", width: 280 },
        { id: "right", side: "right", width: 180 },
      ],
      "bottom",
    );

    expect(layout.barStyles.bottom).toEqual({ left: 306, right: 206 });
  });

  it("uses the free edge when only one side has panels", () => {
    const layout = layoutPanels([{ id: "left", side: "left", width: 280 }], "bottom");

    expect(layout.barStyles.bottom).toEqual({ left: 306, right: 0 });
    expect(layoutPanels([], "bottom").barStyles.bottom).toEqual({ left: 0, right: 0 });
  });

  it("accounts for stacked side panels and a separately docked rail", () => {
    const layout = layoutPanels(
      [
        { id: "first", side: "left", width: 200 },
        { id: "second", side: "left", width: 160 },
      ],
      "left",
      undefined,
      "bottom",
    );

    expect(layout.barStyles.bottom).toEqual({ left: 470, right: 0 });
  });

  it("keeps the bottom rail full width when bottom panels separate it from side panels", () => {
    const layout = layoutPanels(
      [
        { id: "left", side: "left", width: 280 },
        { id: "bottom", side: "bottom", width: 280 },
      ],
      "bottom",
    );

    expect(layout.barStyles.bottom).toEqual({});
    expect(
      layoutPanels(
        [
          { id: "left", side: "left", width: 280 },
          { id: "bottom", side: "bottom", width: 280 },
        ],
        "bottom",
        { bottom: ["bottom", WORKSPACE_STATUS_ID] },
      ).barStyles.bottom,
    ).toEqual({ bottom: 224 });
  });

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
