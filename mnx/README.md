# MNX corpus

This repository-level corpus is shared by the website, editor, packages, and
Rust engine. Keep source documents here and copy them into application output
only when they need to be served as static assets.

```text
mnx/
├── upstream/
│   ├── examples/       Official W3C MNX documentation examples, unchanged
│   ├── mnx-schema.json Matching schema for playground diagnostics
│   └── upstream.json   Source revision and SHA-256 checksums
├── fixtures/
│   ├── notation/       Curated notation and regression fixtures
│   ├── integration/    Cross-feature documents for persistence and collaboration
│   ├── issue-773/      Test fixture based on Robert G. Patterson's Mahler export
│   └── invalid/
│       └── recovery/   Malformed input used to test recovery
└── scores/             Larger score and MusicXML fixtures
```

The official examples are the canonical upstream documents. When a curated
fixture duplicates one of them exactly or differs only in JSON formatting, use
the upstream file instead of keeping a second copy. Curated fixtures that do
differ remain separate because consumers rely on their Viritura extensions,
stable test IDs, or deliberately adjusted notation. Preserve their behavior
when editing or relocating them.

The [issue #773 fixture](./fixtures/issue-773/Mahler-DerAbschied-Patterson-p1-2.mnx)
is based on Robert G. Patterson's Denigma export of the first two pages of his
arrangement of Mahler's _Der Abschied_. Patterson contributed it under the
repository's MIT license for testing. The horn chords are split into upper
and lower player parts. The full score shows them on separate staves, and
the condensed full score combines them on one staff. The piano, alto,
and unlabeled source staff also have individual extracts. The latter two
are silent in this excerpt.
See the [fixture's license and provenance notice](./fixtures/issue-773/LICENSE.txt)
for the original export.

The native schema and generated parser types remain owned by
`packages/format/schemas/`. The matching upstream schema under `upstream/` is
the diagnostics schema shipped with the public playground.

`examples/score-viewer-react-minimal/public/sample.mnx` intentionally remains
with its standalone example app so that app can be copied and run independently
of this monorepo.

## Upgrading the MNX pin

1. Run `pnpm mnx:upgrade:diff --ref <commit-or-ref>` for a Markdown change map
   or run `pnpm --silent mnx:upgrade:diff --ref <commit-or-ref> --json` for
   machine-readable output without pnpm's banner. Definition rename candidates
   are suggestions, not compatibility rules.
2. Run `pnpm mnx:sync --ref <full-commit-sha>` to update both schema copies,
   provenance, official examples, and generated TypeScript, Rust, validator,
   and score-patch artifacts. No sibling clone is needed. Set `MNX_REPO` to
   a local clone (relative to this repository root or absolute) to read from it
   instead. Titles and groups for new playground examples are edited by hand.
3. Use `pnpm mnx:extensions:audit` to compare observed and declared
   `_x.viritura` keys with similarly named native definitions and properties.
   Review the semantics before replacing an extension.
4. Run `pnpm mnx:corpus:check` (also in `pnpm lint`) to validate all Git-tracked
   `.mnx` files against the current native schema. Only intentional invalid
   fixtures under `mnx/fixtures/**/invalid/` are omitted.

For mechanical fixture edits, run `pnpm mnx:corpus:migrate <transform-module>
--dry-run`, then repeat without `--dry-run` to write the changes. The module
exports `transform(score, path)` and returns the migrated JSON document (or
the original if unchanged). `path` is Git's repository-relative path. The
harness formats changed documents with Prettier; it does not write anything
when validation fails. Official examples must stay byte-for-byte copies, so
leave them unchanged and use sync to update them. Delete the one-off transform
after use rather than adding a runtime migration. Until MNX is stable, support
only the current pinned schema.
