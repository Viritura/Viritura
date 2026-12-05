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
│   ├── integration/
│   │   └── v46/        Feature-integration fixtures for the v46 release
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

The native schema and generated parser types remain owned by
`packages/format/schemas/`. The matching upstream schema under `upstream/` is
the diagnostics schema shipped with the public playground.

`examples/score-viewer-react-minimal/public/sample.mnx` intentionally remains
with its standalone example app so that app can be copied and run independently
of this monorepo.
