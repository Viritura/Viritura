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

it("reads schema 2 message IDs, arguments and rule templates", () => {
  const report = parseReport(
    JSON.stringify({
      schemaVersion: 2,
      sourceFormat: "mnx",
      ruleMessages: { "rhythm/strong-boundary": { splitNote: "This {{value}} crosses a strong beat" } },
      findings: [
        {
          ruleId: "rhythm/strong-boundary",
          severity: "info",
          message: "This half note crosses a strong beat",
          messageId: "splitNote",
          data: { value: "half note" },
          location: { selector: "/" },
        },
      ],
      coverage: [],
      limitations: [],
    }),
  );
  expect(report.findings[0]).toMatchObject({ messageId: "splitNote", data: { value: "half note" } });
  expect(report.ruleMessages?.["rhythm/strong-boundary"]?.splitNote).toContain("{{value}}");
  expect(() =>
    parseReport(JSON.stringify({ ...report, findings: [{ ...report.findings[0], data: { n: 1 } }] })),
  ).toThrow("invalid");
});
