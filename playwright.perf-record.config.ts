import { defineConfig } from "@playwright/test";
import performance from "./playwright.performance.config";

// Same headed production-preview setup as the performance suite, for the
// historical performance record harness in e2e/performance/record.
export default defineConfig({
  ...performance,
  testDir: "./e2e/performance/record",
  testIgnore: undefined,
  // Playwright clears its output directory on every run; keep it apart from
  // the harness results in test-results/perf-record so separate runs accumulate.
  outputDir: "test-results/perf-record-playwright",
});
