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
│   ├── condensing/     Hand-engraved condensing targets with rendered SVGs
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

The [Trevi Fountain low-brass fixture](./fixtures/notation/trevi-low-brass.mnx)
is transcribed from the public-domain score and orchestral parts for Ottorino
Respighi's _Fontane di Roma_ ([Ricordi, 1918, plate 117463][fontane-di-roma];
IMSLP scans #23703 and #19279), movement III, “La fontana di Trevi al meriggio.”
It starts on the last beat before rehearsal 11 and ends after the first beat
of rehearsal 14. The final bar is editorially shortened to 1/4: the three
trombone attacks are clipped to a quarter note, while the tuba keeps its eighth
note and eighth rest. The full score preserves tenor clef for Trombones 1 and 2
and bass clef for Trombone 3 and Tuba. The condensed score pairs 1 + 2 and
3 + Tuba without duplicating or rewriting the four source parts. Notes were
checked against both the parts and the full score. Where the parts disagree with
the full score, the full score is followed: _fff_ at rehearsal 11 for all four
players, _ff_ (not the Tuba part's _fff_) at rehearsal 14, and no courtesy
natural on Trombone 2's A in the third bar of rehearsal 12.

[fontane-di-roma]: https://imslp.org/wiki/Fontane_di_Roma_(Respighi,_Ottorino)

The [condensing fixtures](./fixtures/condensing/) are the worked examples in
[condensing-and-doubling.md](../docs/spec/condensing-and-doubling.md#worked-examples).
Each document holds two players and a separate, hand-written part with the
intended condensed staff. Its `Spec` score shows that staff above the players,
and its `Condensed` score places the players on one staff for the engine to
condense. Regenerate the SVG beside each document with
`pnpm --filter @viritura/website generate:condensing-examples`.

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
