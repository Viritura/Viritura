import { describe, expect, it } from "vitest";
import { issuesToggleStep } from "./issuesPanelToggle";

describe("issuesToggleStep", () => {
  it("hides Issues with the left panel, then restores both", () => {
    const hide = issuesToggleStep(true, null, false);
    expect(hide).toEqual({ open: false, hidden: { left: true }, toggleMode: true });
    expect(issuesToggleStep(false, hide.hidden, true)).toEqual({ open: true, hidden: null, toggleMode: true });
  });

  it("keeps a collapsed left panel collapsed when Issues was the only panel shown", () => {
    const hide = issuesToggleStep(true, null, true);
    expect(hide).toEqual({ open: false, hidden: { left: false }, toggleMode: false });
    expect(issuesToggleStep(false, hide.hidden, true)).toEqual({ open: true, hidden: null, toggleMode: false });
  });

  it("defers to the activity toggle when Issues was not hidden by it", () => {
    expect(issuesToggleStep(false, null, true)).toEqual({ open: false, hidden: null, toggleMode: true });
  });
});
