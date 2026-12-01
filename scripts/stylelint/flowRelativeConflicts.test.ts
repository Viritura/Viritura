import assert from "node:assert/strict";
import test from "node:test";
import stylelint from "stylelint";
import plugin, { ruleName } from "./flowRelativeConflicts.ts";

async function warnings(code: string): Promise<string[]> {
  const { results } = await stylelint.lint({ code, config: { plugins: [plugin], rules: { [ruleName]: true } } });
  return (results[0]?.warnings ?? []).map((warning) => warning.text);
}

test("rejects physical and flow-relative properties that set the same side", async () => {
  const cases = [
    ".a { margin-left: 0; margin-inline: auto; }",
    ".a { inline-size: 20px; width: 10px; }",
    ".a { top: 0; inset-block-start: 4px; }",
    ".a { border-inline-start: 1px solid; border-left-color: red; }",
    ".a { border-top-left-radius: 2px; border-start-start-radius: 4px; }",
    "@media (width > 1px) { .a { padding-right: 0; padding-inline-end: 4px; } }",
  ];
  for (const code of cases) {
    const found = await warnings(code);
    assert.equal(found.length, 1, code);
    assert.match(found[0] ?? "", /use one system per block/);
  }
});

test("allows neutral shorthands and disjoint sides", async () => {
  const cases = [
    ".a { margin: 0; margin-inline: auto; }",
    ".a { margin-inline: auto; margin-top: 8px; }",
    ".a { inset: 0; inset-inline-start: 4px; }",
    ".a { width: 100%; max-inline-size: 40rem; }",
    ".a { height: 100vh; height: 100dvh; }",
  ];
  for (const code of cases) assert.deepEqual(await warnings(code), [], code);
});
