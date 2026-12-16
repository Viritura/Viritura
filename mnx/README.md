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
