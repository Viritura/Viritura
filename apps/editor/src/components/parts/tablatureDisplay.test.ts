import { describe, expect, it, vi } from "vitest";
import type { LayoutContent, LayoutStaff, Part } from "@viritura/core";
import { setStaffTablature, tablatureDisplayMenu } from "./tablatureDisplay";

const staff: LayoutStaff = { type: "staff", sources: [{ part: "gtr" }] };
const content: LayoutContent[] = [{ type: "group", content: [staff] }];
const tuned = {
  id: "gtr",
  name: "Guitar",
  measures: [{ sequences: [], stringConfigs: [{ config: { strings: [{ pitch: { step: "E", octave: 4 } }] } }] }],
} as unknown as Part;

describe("setStaffTablature", () => {
  it("sets and clears a nested staff's presentation without mutating the source", () => {
    const tab = setStaffTablature(content, [0, 0], "tab");
    expect(tab[0]).toMatchObject({ content: [{ tablature: "tab" }] });
    expect(staff.tablature).toBeUndefined();
    expect(setStaffTablature(tab, [0, 0], "tab")).toBe(tab);
    expect(setStaffTablature(tab, [0, 0], undefined)[0]).toEqual(content[0]);
  });
});

describe("tablatureDisplayMenu", () => {
  it("is offered only for staves whose source part has a tuning", () => {
    expect(tablatureDisplayMenu(staff, [0], [{ ...tuned, measures: [] }], vi.fn())).toBeNull();
    const update = vi.fn();
    const menu = tablatureDisplayMenu({ ...staff, tablature: "both" }, [0], [tuned], update)!;
    expect(menu.children?.map((c) => [c.label, c.disabled])).toEqual([
      ["Automatic", false],
      ["Notation only", false],
      ["TAB only", false],
      ["Notation and TAB", true],
    ]);
    menu.children?.[2]?.action?.();
    expect(update).toHaveBeenCalledWith([0], "tab");
  });
});
