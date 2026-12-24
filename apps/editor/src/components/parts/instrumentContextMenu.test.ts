import { describe, expect, it, vi } from "vitest";
import { buildInstrumentContextMenuItems, buildPlayerContextMenuItems } from "./instrumentContextMenu";

describe("buildInstrumentContextMenuItems", () => {
  it("offers percussion-specific and removal commands when available", () => {
    const onChangeInstrument = vi.fn();
    const onEditDrumKit = vi.fn();
    const onRemove = vi.fn();
    const items = buildInstrumentContextMenuItems({
      partId: "drums",
      isPercussion: true,
      canRemove: true,
      onChangeInstrument,
      onEditDrumKit,
      onRemove,
    });

    expect(items.map((item) => item.label ?? "separator")).toEqual([
      "Replace instrument",
      "Edit percussion map",
      "separator",
      "Remove instrument",
    ]);
    items[0]?.action?.();
    items[1]?.action?.();
    items[3]?.action?.();
    expect(onChangeInstrument).toHaveBeenCalledWith("drums");
    expect(onEditDrumKit).toHaveBeenCalledWith("drums");
    expect(onRemove).toHaveBeenCalledWith("drums");
  });

  it("offers string tuning for fretted instruments", () => {
    const onEditStringTuning = vi.fn();
    const onRemoveStringTuning = vi.fn();
    const items = buildInstrumentContextMenuItems({
      partId: "gtr",
      isPercussion: false,
      canRemove: false,
      onChangeInstrument: vi.fn(),
      canEditStringTuning: true,
      onEditStringTuning,
      onRemoveStringTuning,
    });

    expect(items.map((item) => item.label)).toEqual(["Replace instrument", "Edit string tuning"]);
    items[1]?.action?.();
    expect(onEditStringTuning).toHaveBeenCalledWith("gtr");
    expect(onRemoveStringTuning).not.toHaveBeenCalled();
  });

  it("offers removal for an instrument with a tuning", () => {
    const onRemoveStringTuning = vi.fn();
    const items = buildInstrumentContextMenuItems({
      partId: "gtr",
      isPercussion: false,
      canRemove: false,
      onChangeInstrument: vi.fn(),
      canEditStringTuning: true,
      onEditStringTuning: vi.fn(),
      hasStringTuning: true,
      onRemoveStringTuning,
    });

    expect(items.map((item) => item.label)).toEqual([
      "Replace instrument",
      "Edit string tuning",
      "Remove string tuning",
    ]);
    items[2]?.action?.();
    expect(onRemoveStringTuning).toHaveBeenCalledExactlyOnceWith("gtr");

    const percussion = buildInstrumentContextMenuItems({
      partId: "drums",
      isPercussion: true,
      canRemove: false,
      onChangeInstrument: vi.fn(),
      canEditStringTuning: false,
      hasStringTuning: true,
      onRemoveStringTuning,
    });
    expect(percussion.map((item) => item.label)).not.toContain("Remove string tuning");
  });

  it("omits percussion and removal commands when they do not apply", () => {
    const items = buildInstrumentContextMenuItems({
      partId: "wind.flutes.flute",
      isPercussion: false,
      canRemove: false,
      onChangeInstrument: vi.fn(),
    });

    expect(items.map((item) => item.label)).toEqual(["Replace instrument"]);
  });
});

describe("buildPlayerContextMenuItems", () => {
  it("offers removing the player only when another player remains", () => {
    const onRemovePlayer = vi.fn();
    expect(buildPlayerContextMenuItems({ onAddInstrument: vi.fn() }).map((item) => item.label)).toEqual([
      "Add instrument for this player",
    ]);
    const items = buildPlayerContextMenuItems({ onAddInstrument: vi.fn(), onRemovePlayer });
    expect(items.map((item) => item.label)).toEqual(["Add instrument for this player", undefined, "Remove player"]);
    items[2]!.action?.();
    expect(onRemovePlayer).toHaveBeenCalledOnce();
  });
});
