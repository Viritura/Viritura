# Duplicate code reports

Viritura uses [jscpd](https://github.com/kucherenko/jscpd) to point out code that a pull request copies from code that already exists. The report is advisory. It never fails a PR, and the repository does not track a total duplication target: some duplication is the right call.

## Pull request comment

The [Duplicate code workflow](../../.github/workflows/duplicate-code.yml) runs on PRs that change TypeScript, JavaScript, Rust, or C# sources. It scans the PR head with `--baseline-from-ref <merge base>`, so clones that already existed on `main` are ignored. Only clones that are new and touch a file changed by the PR are listed.

The workflow keeps one sticky comment on the PR. It is created when the first new clone appears, updated on every push, and switched to a "no new duplicated code" note once the copies are gone. Fork PRs cannot receive comments from the workflow token, so the same report is written to the job summary.

[`scripts/report-new-clones.ts`](../../scripts/report-new-clones.ts) turns the jscpd JSON report into the comment.

## Acting on a report

Treat each entry as a question, not a failure.

- **Reuse or extract** when both copies encode the same rule and should change together. Import the existing implementation if its module is the right owner. Otherwise move it to the folder or package that owns the concept, following the module structure rules in [AGENTS.md](../../AGENTS.md).
- **Keep the duplication** when the copies have different reasons to change, extraction would add a dependency across a package or application boundary, or the matching shape is coincidental. Reply on the PR with the reason.
- **If the copies differ,** check which behavior is correct before extracting; the divergence may be a bug worth fixing in both places.

## Local commands

| Command                               | Purpose                                                                                                                                                                                                       |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm lint:duplicates:new [base-ref]` | Same selection as the PR comment: new clones that touch a file changed since the merge base with `base-ref` (default `origin/main`; run `git fetch` first). Uncommitted and untracked files count as changed. |
| `pnpm lint:duplicates`                | Every clone in the tree, with an HTML report in `test-results/jscpd/`.                                                                                                                                        |
| `pnpm lint:duplicates:css`            | The Duplicate CSS comment for your branch against `origin/main` (pass `--base <ref>` to change). Uncommitted and untracked files count as changed.                                                            |
| `pnpm lint:duplicates:test`           | Tests for both PR comment formatters.                                                                                                                                                                         |

## Configuration

[`.jscpd.json`](../../.jscpd.json) sets a 50-token and 5-line minimum and compares JavaScript and TypeScript across formats. It excludes:

- standalone test files, stories, Storybook configuration, fixtures, and engine examples, where repeated setup usually keeps each case readable;
- generated sources: schema validators, `raw*.rs`, `packages/core/src/raw/`, EF Core migrations, minified bundles, and `.d.ts` shims.

Add new generated or vendored sources to the ignore list when they are introduced.

The reporter also suppresses matches where both copied blocks consist only of import or `use` directives, and matches where either Rust block falls inside an inline `#[cfg(test)]` module. Inline Rust test modules live in source files, so file-pattern exclusions cannot omit them from the jscpd scan.

## Limitations

- jscpd matches exact token sequences. Renamed or restructured copies are not reported. For periodic cleanup reviews, also run jscpd with `--similarity` or Fallow with `--near`.
- Source that does not parse, such as a pasted fragment with unbalanced braces, may produce no matches.
- Files below the 50-token minimum are skipped. Run `jscpd . --min-tokens 1 --min-lines 1` to confirm the scan sees every tracked source.

## CSS

jscpd does not scan CSS: it compares token order, so it misses rules whose declarations are reordered and matches text that runs across rule boundaries. The [Duplicate CSS workflow](../../.github/workflows/duplicate-css.yml) runs on PRs that change stylesheets and keeps its own sticky comment, with the same fork and update behavior as above.

[`scripts/report-css-duplicates.ts`](../../scripts/report-css-duplicates.ts) runs [Fallow](https://github.com/fallow-rs/fallow)'s `css-duplicate-block` analysis on CSS-only exports of the merge base and the working tree. Fallow groups rules with the same declaration set in any order. The reporter reads each rule with PostCSS to add its selector and enclosing at-rules, then lists a rule only when:

- its group has at least 5 declarations;
- it is in a file the PR changed;
- the same path, selector, and context were not already in that group at the merge base. Moving lines or editing other rules in the file does not make an existing duplicate new, but renaming a duplicated selector does.

Notes flag members in different `@media`, `@supports`, `@container`, or `@layer` contexts, where `composes` cannot share the block, and members whose repeated fallback properties appear in a different order, which can render differently.

When acting on a CSS entry, prefer the existing `@viritura/ui` component or `composes` of the existing class. Copies in separately deployed apps such as the website, or under a different context, are often right to keep. Stylelint sorts declarations alphabetically (see [CSS lint](css-lint.md)), which keeps copied blocks easy to compare in review.
