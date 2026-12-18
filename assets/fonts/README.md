# SMuFL font data

- `bravura_metadata.json` is Bravura 1.392 metadata.
- `glyphnames.json` is the canonical SMuFL glyph-name table from the W3C
  SMuFL repository: <https://github.com/w3c/smufl/blob/gh-pages/metadata/glyphnames.json>.

The engine build script joins standard names with Bravura's optional glyph
names and generates compact lookup tables in Cargo's build output directory.
The JSON files remain the source of truth; no generated Rust data file is
committed.

The browser WASM build cache and watcher track both JSON inputs so glyph data
changes rebuild the engine served by the editor.
