/** Lists at or below this length are scanned faster than searched. */
export const PICKER_SEARCH_THRESHOLD = 8;

export type PickerNavigationKey = "ArrowDown" | "ArrowUp" | "Home" | "End";

export function isPickerNavigationKey(key: string): key is PickerNavigationKey {
  return key === "ArrowDown" || key === "ArrowUp" || key === "Home" || key === "End";
}

/**
 * Next focus target for a picker key press. `current` is the focused option's
 * index, or `null` when the search field has focus. Returns an option index,
 * `"search"` to hand focus back to the field, or `null` to leave focus alone
 * (Home and End keep moving the caret while the field has focus).
 */
export function nextPickerFocus(
  key: PickerNavigationKey,
  current: number | null,
  count: number,
  hasSearch: boolean,
): number | "search" | null {
  if (count === 0) return null;
  switch (key) {
    case "Home":
      return current === null ? null : 0;
    case "End":
      return current === null ? null : count - 1;
    case "ArrowDown":
      return current === null ? 0 : Math.min(current + 1, count - 1);
    case "ArrowUp":
      if (current === null) return null;
      if (current === 0) return hasSearch ? "search" : 0;
      return current - 1;
  }
}
