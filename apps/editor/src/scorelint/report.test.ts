import { analyze } from "@viritura/scorelint-wasm";
import { expect, it } from "vitest";
import score from "../../../../mnx/fixtures/notation/ties.mnx?raw";
import { parseReport } from "./report";

it("reads the published WASM report for an existing score and preserves skipped external rules", () => {
  const report = parseReport(analyze(score, "mnx", '{"plugins":{"external/review":{"command":"unavailable"}}}'));
  expect(report.coverage).toContainEqual({
    ruleId: "external/review",
    status: "notChecked",
    reasons: [expect.stringContaining("unavailable in WebAssembly")],
  });
  expect(report.coverage.some(({ status }) => status === "checked")).toBe(true);
});
