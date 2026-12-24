/** Panels that Ctrl+\ hid alongside the Issues panel, so the next toggle restores them. */
export interface HiddenByToggle {
  readonly left: boolean;
}

export interface IssuesToggleStep {
  readonly open: boolean;
  readonly hidden: HiddenByToggle | null;
  /** Whether the activity's own panel toggle must also run. */
  readonly toggleMode: boolean;
}

/**
 * One Ctrl+\ press with the Issues panel in play: hide it with the activity's
 * panels, then restore exactly what was hidden. Without Issues involvement the
 * activity's toggle runs unchanged.
 */
export function issuesToggleStep(
  open: boolean,
  hidden: HiddenByToggle | null,
  leftCollapsed: boolean,
): IssuesToggleStep {
  if (open) return { open: false, hidden: { left: !leftCollapsed }, toggleMode: !leftCollapsed };
  if (!hidden) return { open: false, hidden: null, toggleMode: true };
  return { open: true, hidden: null, toggleMode: hidden.left && leftCollapsed };
}
