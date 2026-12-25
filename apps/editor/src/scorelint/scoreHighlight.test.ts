import { expect, it } from "vitest";
import { highlightsSeverity } from "./scoreHighlight";

it("highlights findings at or above the chosen severity, and none when off", () => {
  expect(highlightsSeverity("warning", "error")).toBe(true);
  expect(highlightsSeverity("warning", "warning")).toBe(true);
  expect(highlightsSeverity("warning", "info")).toBe(false);
  expect(highlightsSeverity("error", "warning")).toBe(false);
  expect(highlightsSeverity("info", "info")).toBe(true);
  expect(highlightsSeverity("off", "error")).toBe(false);
});
