import assert from "node:assert/strict";
import test from "node:test";
import {
  COMMENT_MARKER,
  describeRules,
  formatComment,
  selectNewDuplicates,
  type CssRuleRef,
  type DuplicateGroup,
} from "./report-css-duplicates.ts";

const block = "color: red; margin: 1px; padding: 2px; gap: 3px; width: 4px;";
const context = { repository: "Viritura/Viritura", headSha: "0123456789abcdef" };

function rule(path: string, css: string, line = 1): CssRuleRef {
  const found = describeRules(path, css).get(line);
  assert.ok(found, `${path}:${line} should contain a rule`);
  return found;
}

const group = (...members: CssRuleRef[]): DuplicateGroup => ({ members });

test("ignores duplicates that already existed, even when their lines moved", () => {
  const base = [group(rule("a.css", `.a { ${block} }`), rule("b.css", `.b { ${block} }`))];
  const head = [group(rule("a.css", `\n\n.a { ${block} }`, 3), rule("b.css", `.b { ${block} }`))];
  assert.deepEqual(selectNewDuplicates(base, head, new Set(["a.css"])), []);
});

test("reports a new copy in a changed file against the existing rule", () => {
  const existing = rule("ui/Panel.module.css", `.panel { ${block} }`);
  const copy = rule("editor/Dialog.module.css", `.card { ${[...block.split("; ")].reverse().join("; ")} }`);
  const [duplicate, ...rest] = selectNewDuplicates([], [group(existing, copy)], new Set(["editor/Dialog.module.css"]));
  assert.equal(rest.length, 0);
  assert.deepEqual(
    duplicate?.added.map((member) => member.selector),
    [".card"],
  );
  assert.deepEqual(
    duplicate?.existing.map((member) => member.selector),
    [".panel"],
  );
  assert.deepEqual(duplicate?.notes, []);
});

test("skips small blocks and copies outside changed files", () => {
  const small = "color: red; margin: 1px; padding: 2px; gap: 3px;";
  const head = [group(rule("a.css", `.a { ${small} }`), rule("b.css", `.b { ${small} }`))];
  assert.deepEqual(selectNewDuplicates([], head, new Set(["a.css"])), []);
  const large = [group(rule("a.css", `.a { ${block} }`), rule("b.css", `.b { ${block} }`))];
  assert.deepEqual(selectNewDuplicates([], large, new Set(["c.css"])), []);
});

test("notes a different at-rule context and a reversed fallback order", () => {
  const top = rule("a.css", `.a { display: block; display: grid; ${block} }`);
  const media = rule("b.css", `@media (width > 1px) {\n.b { display: grid; display: block; ${block} }\n}`, 2);
  const [duplicate] = selectNewDuplicates([], [group(top, media)], new Set(["b.css"]));
  assert.deepEqual(media.context, ["@media (width > 1px)"]);
  assert.match(duplicate?.notes.join(" ") ?? "", /different contexts: `top level`, `@media \(width > 1px\)`/);
  assert.match(duplicate?.notes.join(" ") ?? "", /different order/);
});

test("formats a sticky comment with links, or a clean note when nothing is new", () => {
  const existing = rule("ui/Panel.module.css", `.panel { ${block} }`);
  const copy = rule("editor/Dialog.module.css", `.card { ${block} }`);
  const comment = formatComment(selectNewDuplicates([], [group(existing, copy)], new Set([copy.path])), context);
  assert.ok(comment.startsWith(COMMENT_MARKER));
  assert.match(
    comment,
    /\[`editor\/Dialog\.module\.css:1`\]\(https:\/\/github\.com\/Viritura\/Viritura\/blob\/0123456789abcdef\/editor\/Dialog\.module\.css#L1-L1\) `\.card`/,
  );
  assert.match(comment, /never fails the PR/);
  assert.match(formatComment([], context), /No new duplicated CSS declaration blocks as of 0123456/);
});
