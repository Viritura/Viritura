import assert from "node:assert/strict";
import test from "node:test";
import { findOverrideProblems, overridePackage } from "./security-overrides/record";

const record = { advisories: ["GHSA-25qv-j4h4-x525"], added: "2027-01-02", reason: "miniflare pins ws 8.23.1." };

test("reads the package from scoped and unscoped range selectors only", () => {
  assert.equal(overridePackage("ws@>=8.0.0 <8.23.4"), "ws");
  assert.equal(overridePackage("@azure/msal-node@>=5.0.0-beta.0 <7.1.0"), "@azure/msal-node");
  assert.equal(overridePackage("dompurify@<3.5.0"), "dompurify");
  assert.equal(overridePackage("js-yaml"), undefined);
  assert.equal(overridePackage("workbox-build>@babel/core"), undefined);
});

test("accepts a scoped ^fixed security override and an unscoped override without advisories", () => {
  const overrides = { "ws@>=8.0.0 <8.23.4": "^8.23.4", "stb-vorbis": "workspace:*" };
  const records = { "ws@>=8.0.0 <8.23.4": record, "stb-vorbis": { ...record, advisories: [] } };
  assert.deepEqual(findOverrideProblems(overrides, records), []);
});

test("reports overrides and records that are missing from the other list", () => {
  const problems = findOverrideProblems({ "ws@>=8.0.0 <8.23.4": "^8.23.4" }, { "glob@<15.0.14": record });
  assert.equal(problems.length, 2);
  assert.match(problems[0] ?? "", /ws@.*not recorded/);
  assert.match(problems[1] ?? "", /glob@.*not in package\.json/);
});

test("rejects security overrides that pin, use an open range, or apply to every version", () => {
  const problems = findOverrideProblems(
    { "js-yaml": "^4.3.3", "glob@<14.0.6": "14.0.6", "ws@<8.23.0": ">=8.23.0" },
    { "js-yaml": record, "glob@<14.0.6": record, "ws@<8.23.0": record },
  );
  assert.deepEqual(
    problems.map((problem) => problem.split(":")[0]),
    ["js-yaml", "glob@<14.0.6", "ws@<8.23.0"],
  );
});

test("rejects security selectors that also match the fixed release", () => {
  const selectors = ["ws@*", "ws@>=8.0.0", "ws@>=8.0.0 <9.0.0", "ws@<=8.23.4", "ws@8.x || >=9.0.0"];
  const overrides = Object.fromEntries(selectors.map((selector) => [selector, "^8.23.4"]));
  const records = Object.fromEntries(selectors.map((selector) => [selector, record]));
  const problems = findOverrideProblems(overrides, records);
  assert.equal(problems.length, selectors.length);
  for (const problem of problems) assert.match(problem, /also matches the fixed version 8\.23\.4/);
});

test("accepts bounded selectors below the fixed release, including prereleases", () => {
  const overrides = { "dompurify@<3.5.0": "^3.5.0", "@azure/msal-node@>=5.0.0-beta.0 <7.1.0": "^7.1.0" };
  const records = { "dompurify@<3.5.0": record, "@azure/msal-node@>=5.0.0-beta.0 <7.1.0": record };
  assert.deepEqual(findOverrideProblems(overrides, records), []);
});

test("requires a reason, a date, and advisory IDs", () => {
  const problems = findOverrideProblems(
    { "ws@<8.23.4": "^8.23.4" },
    { "ws@<8.23.4": { advisories: ["CVE-2026-1"], added: "soon", reason: " " } },
  );
  assert.equal(problems.length, 3);
});
