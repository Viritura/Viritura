import { describe, it, expect, vi } from "vitest";
import { buildSelectionContextMenuItems, withSelectionFixItem } from "../components/selectionContextMenuItems";
import type { MenuBarCallbacks, MenuBarState } from "../components/menuBarItems";

const callbacks: MenuBarCallbacks = {
  onCut: () => {},
  onCopy: () => {},
  onPaste: () => {},
  onPasteMerge: () => {},
  onDelete: () => {},
  onDeleteSelectedBars: () => {},
  onSelectAll: () => {},
  onExplodeSelection: () => {},
  onReduceSelection: () => {},
  onSwapStaffContents: () => {},
  onSelectChordTopNote: () => {},
  onSelectChordBottomNote: () => {},
};

const labels = (items: readonly { label?: string; separator?: boolean }[]) =>
  items.filter((i) => !i.separator).map((i) => i.label);

const enabled = (items: readonly { label?: string; disabled?: boolean }[], label: string) =>
  !items.find((i) => i.label === label)?.disabled;

describe("buildSelectionContextMenuItems", () => {
  const state: MenuBarState = { hasDocument: true, hasSelection: false };

  it("offers the clipboard and chord distribution commands", () => {
    const items = buildSelectionContextMenuItems(callbacks, state, { hasSelection: true });
    expect(labels(items)).toEqual([
      "Cut",
      "Copy",
      "Paste",
      "Paste and Merge",
      "Delete",
      "Delete Selected Bars",
      "Explode to Staves",
      "Reduce to Staff",
      "Swap Staff Contents",
      "Select Top Note of Chords",
      "Select Bottom Note of Chords",
      "Select All",
    ]);
  });

  it("enables selection commands from the click target before the store re-renders", () => {
    // The right-click selects an element, but `state.hasSelection` still
    // reflects the pre-click render.
    const items = buildSelectionContextMenuItems(callbacks, state, { hasSelection: true });
    for (const label of ["Cut", "Copy", "Delete", "Explode to Staves", "Reduce to Staff"]) {
      expect(enabled(items, label), label).toBe(true);
    }
  });

  it("disables selection commands when the click missed every element", () => {
    const items = buildSelectionContextMenuItems(callbacks, state, { hasSelection: false });
    for (const label of ["Cut", "Copy", "Delete", "Explode to Staves", "Reduce to Staff"]) {
      expect(enabled(items, label), label).toBe(false);
    }
    // Commands that don't need a selection stay available.
    expect(enabled(items, "Paste")).toBe(true);
    expect(enabled(items, "Select All")).toBe(true);
  });

  it("keeps a live selection when the click lands on empty space", () => {
    const items = buildSelectionContextMenuItems(callbacks, { ...state, hasSelection: true }, { hasSelection: false });
    expect(enabled(items, "Copy")).toBe(true);
  });

  it("omits unavailable commands and the separators they would strand", () => {
    const items = buildSelectionContextMenuItems(
      { onPaste: callbacks.onPaste, onSelectAll: callbacks.onSelectAll },
      state,
      { hasSelection: false },
    );
    expect(labels(items)).toEqual(["Paste", "Select All"]);
    expect(items[0]?.separator).toBeFalsy();
    expect(items[items.length - 1]?.separator).toBeFalsy();
  });

  it("wires each item to its callback", () => {
    const onReduceSelection = vi.fn();
    const items = buildSelectionContextMenuItems({ ...callbacks, onReduceSelection }, state, { hasSelection: true });
    items.find((i) => i.label === "Reduce to Staff")?.action?.();
    expect(onReduceSelection).toHaveBeenCalledTimes(1);
  });

  it.each([false, true])("matches bar deletion availability in both menus: %s", (canDeleteSelectedBars) => {
    const onDeleteSelectedBars = vi.fn();
    const items = buildSelectionContextMenuItems(
      { ...callbacks, onDeleteSelectedBars },
      { ...state, canDeleteSelectedBars },
      { hasSelection: true },
    );
    expect(enabled(items, "Delete Selected Bars")).toBe(canDeleteSelectedBars);
    if (canDeleteSelectedBars) {
      items.find((item) => item.label === "Delete Selected Bars")?.action?.();
      expect(onDeleteSelectedBars).toHaveBeenCalledOnce();
    }
  });

  it("lists the player's instruments in a Switch instrument submenu for a single-bar target", () => {
    const onSwitchBarInstrument = vi.fn();
    const onAddBarInstrument = vi.fn();
    const onAddBarTuning = vi.fn();
    const onRemoveBarInstrumentChange = vi.fn();
    const commands = {
      ...callbacks,
      onSwitchBarInstrument,
      onAddBarInstrument,
      onAddBarTuning,
      onRemoveBarInstrumentChange,
    };
    const disabled = buildSelectionContextMenuItems(commands, state, { hasSelection: true });
    expect(enabled(disabled, "Switch instrument")).toBe(false);
    expect(labels(disabled)).not.toContain("Change instrument or tuning");

    const items = buildSelectionContextMenuItems(
      commands,
      {
        ...state,
        instrumentChange: {
          choices: [
            { partIndex: 0, label: "Flute", active: true },
            { partIndex: 1, label: "Piccolo", active: false },
            { partIndex: 2, label: "Contrabass Flute", active: false, blocked: "Different staves" },
          ],
          canAddTuning: true,
          canRemoveChange: true,
        },
      },
      { hasSelection: true },
    );
    const submenu = items.find((item) => item.label === "Switch instrument")?.children ?? [];
    expect(submenu.map((item) => item.label)).toEqual([
      "Flute",
      "Piccolo",
      "Contrabass Flute",
      "separator",
      "New instrument",
      "New tuning",
      "separator",
      "Remove instrument change",
    ]);
    expect(submenu[0]).toMatchObject({ checked: true, disabled: true });
    expect(submenu[1]).toMatchObject({ checked: false, disabled: false });
    expect(submenu[2]).toMatchObject({ disabled: true });
    submenu[1]?.action?.();
    expect(onSwitchBarInstrument).toHaveBeenCalledExactlyOnceWith(1);
    submenu.find((item) => item.label === "New instrument")?.action?.();
    submenu.find((item) => item.label === "New tuning")?.action?.();
    submenu.find((item) => item.label === "Remove instrument change")?.action?.();
    expect(onAddBarInstrument).toHaveBeenCalledOnce();
    expect(onAddBarTuning).toHaveBeenCalledOnce();
    expect(onRemoveBarInstrumentChange).toHaveBeenCalledOnce();
  });

  it.each([false, true])("gates harp pedal entry on the current harp target: %s", (canSetHarpPedals) => {
    const onSetHarpPedals = vi.fn();
    const items = buildSelectionContextMenuItems(
      { ...callbacks, onSetHarpPedals },
      { ...state, canSetHarpPedals },
      { hasSelection: true },
    );
    expect(enabled(items, "Set harp pedals")).toBe(canSetHarpPedals);
    if (canSetHarpPedals) {
      items.find((item) => item.label === "Set harp pedals")?.action?.();
      expect(onSetHarpPedals).toHaveBeenCalledOnce();
    }
  });

  it.each([false, true])("gates staff swapping on the shared two-staff capability: %s", (canSwapStaffContents) => {
    const onSwapStaffContents = vi.fn();
    const items = buildSelectionContextMenuItems(
      { ...callbacks, onSwapStaffContents },
      { ...state, canSwapStaffContents },
      { hasSelection: true },
    );
    expect(enabled(items, "Swap Staff Contents")).toBe(canSwapStaffContents);
    if (canSwapStaffContents) {
      items.find((item) => item.label === "Swap Staff Contents")?.action?.();
      expect(onSwapStaffContents).toHaveBeenCalledOnce();
    }
  });
});

describe("withSelectionFixItem", () => {
  it("adds the selection fix command only when the selection has fixable findings", () => {
    const base = buildSelectionContextMenuItems(callbacks, { hasDocument: true }, { hasSelection: true });
    expect(withSelectionFixItem(base, undefined)).toBe(base);
    const action = vi.fn();
    const items = withSelectionFixItem(base, { count: 2, action });
    expect(items.at(-2)?.separator).toBe(true);
    expect(items.at(-1)?.label).toBe("Fix 2 Scorelint issues in selection");
    items.at(-1)?.action?.();
    expect(action).toHaveBeenCalledOnce();
  });
});
