#!/usr/bin/env node
/**
 * Fails when package.json pnpm.overrides and security-overrides.json disagree,
 * or a security override is not scoped to the vulnerable versions.
 * See docs/setup/dependency-overrides.md. Invoked from `pnpm lint`.
 */
import { findOverrideProblems, readOverrides, readRecords } from "./security-overrides/record";

const problems = findOverrideProblems(readOverrides(), readRecords().overrides);
if (problems.length > 0) {
  console.error(
    [
      "pnpm overrides do not match security-overrides.json:",
      ...problems.map((problem) => `  - ${problem}`),
      "See docs/setup/dependency-overrides.md.",
    ].join("\n"),
  );
  process.exit(1);
}
