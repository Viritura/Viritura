# MNX / MusicXML Converter Coverage

For the source-validated, row-by-row comparison against the W3C Music Notation
Reference, see [music-notationref-coverage.md](./music-notationref-coverage.md).

Status snapshot of how Viritura's MNX parser/serializer and MusicXML → MNX
converter cover MNX schema version 66, including remaining import and
editor-integration gaps.

## Integration status

- Explicit dynamic glyphs, shared barline caesuras and note-local
  scoop/plop/falloff/doit use native MNX fields. The four note markings engrave
  with Bravura SMuFL glyphs, not hand-drawn curves.
- Native note, kit-note and rest enclosures round-trip and engrave without
  affecting playback. Close-position chord collisions remain unresolved.
  MusicXML export reports the unsupported enclosure instead of silently
  omitting it.
- Unscoped part-measure text applies to its owning part's staves. MusicXML
  export reports when part-wide or between-staff scope cannot be preserved.
- MusicXML import identifies each staff of a multi-staff part explicitly.
  Selected-score export treats an omitted source staff as staff 1, not the
  whole part. Export without a selected layout still includes all staves.
- Inline SMuFL octave, dynamic, and keyboard pedal glyphs in staff text (for
  example `ottavaAlta` or `keyboardPedalPed`) default to the full music-font
  size of their native engraved marks. Other inline glyphs, such as accidentals,
  stay at text size. Explicit run sizing still applies. Following text is
  positioned after the glyph's Bravura ink width at that size. The glyphs are
  visual only and do not start octave spanners or set playback pedal state.
- MusicXML/MXL imports note slides on their originating chord note, native
  coda destinations and all jump types. To Coda routing is distinct from a
  destination sign; ambiguous multi-sign routes remain unsupported.
- Lyric `<extend/>` and start/continue/stop map to explicit extenders.
  Mixed ordinary/explicit lyric intent does not switch off inference globally.
  Structural-edit reference lifecycle and staff-local timing remain under
  integration review; schema acceptance alone does not establish those paths.
- The pinned Denigma producer (`38230fae`) emits document version `67` and
  gap-report schema v10. Its eleven acceptance scores validate against MNX
  schema 67, including native noteheads, positioned text, text formatting,
  tablature, clefs, staff state, and articulation gaps. Unsupported gap types
  remain explicit unhandled import diagnostics; unsupported MNX output fails
  acceptance rather than being adapted from an old draft.
- The corpus gate covers native fixtures, integration fixtures and the embedded
  viewer sample in TypeScript schema/round-trip validation and Rust layout of
  every part and declared score view. Browser/native-host QA, reconnect and
  cross-host packaged-asset checks are separate release gates.

> **Package layout note.** The MusicXML converter lives in
> [`packages/musicxml/src/convert/`](../../packages/musicxml/src/convert/) —
> the legacy single-file `convert.ts` has been split per concern. References
> in this document point at the new folder.

---

## ✅ Shipped

### MNX parser / serializer (`packages/format`)

| Area                                     | Where                                                                                                | Notes                                                                                                                                                                                                              |
| ---------------------------------------- | ---------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Diagnostic infrastructure                | [`packages/format/src/mnx/diagnostics.ts`](../../packages/format/src/mnx/diagnostics.ts)             | `MnxDiagnostic`, `DiagnosticCollector`, RFC 6901 `ptr` / `ptrChild`, severities.                                                                                                                                   |
| `parseMnxWithDiagnostics()`              | [`packages/format/src/mnx/parser.ts`](../../packages/format/src/mnx/parser.ts)                       | Returns `{ score, diagnostics }`. Warns on missing top-level keys + non-numeric `mnx.version`.                                                                                                                     |
| Public diagnostics API                   | [`packages/format/src/index.ts`](../../packages/format/src/index.ts)                                 | Exports `MnxDiagnostic`, `DiagnosticSeverity`, `DiagnosticCollector`, `mnxPointer`, `mnxPointerChild`, `ParseMnxOptions`, `ParseMnxResult`.                                                                        |
| Pluggable schema validation              | [`packages/format/src/mnx/parser.ts`](../../packages/format/src/mnx/parser.ts)                       | `ParseMnxOptions.validate?: (json) => Issue[]` — caller supplies any validator (e.g. Ajv2020); each issue becomes a `"schema-validation"` diagnostic. Keeps `format` dependency-free.                              |
| `mnx.support` consistency check          | [`packages/format/src/mnx/parser.ts`](../../packages/format/src/mnx/parser.ts)                       | Info diagnostic when `useBeams === true` but no beams exist, or `useAccidentalDisplay === true` but no `accidentalDisplay`.                                                                                        |
| Unknown-field scanner                    | [`packages/format/src/mnx/parser.ts`](../../packages/format/src/mnx/parser.ts) (`scanUnknownFields`) | Walks parsed JSON against per-node-type whitelists, emits `unknown-field` info diagnostics for non-vendor (`_x`/`_c`) keys dropped. Tests: [`parser.test.ts`](../../packages/format/src/__tests__/parser.test.ts). |
| Precise `AccidentalDisplay` emit         | [`packages/format/src/mnx/serializer.ts`](../../packages/format/src/mnx/serializer.ts)               | Emits explicit `{ show, force?, enclosure: { symbol } }`.                                                                                                                                                          |
| Serializer skips `stemDirection: "auto"` | [`packages/format/src/mnx/serializer.ts`](../../packages/format/src/mnx/serializer.ts)               | MNX schema only allows `up \| down`; `auto` is Viritura's internal sentinel.                                                                                                                                       |

### MNX schema validation errors

[`validateRawScore`](../../packages/format/src/mnx/validator.ts) validates the
complete document before parsing. When sequence content fails validation,
diagnostics report the schema for its declared `type` (or the ordinary event
schema when `type` is omitted), rather than listing failures from every `anyOf`
alternative. Nested content is diagnosed in its actual context: grace groups
contain events, while tuplets and multi-note tremolos contain sequence content.
Validation acceptance and sequence-recovery boundaries are unchanged.

Diagnostics retain JSON pointers and validation keywords, name unrecognized
properties, and explain two common format mistakes:

- `_x` maps vendor namespaces to object dictionaries, for example
  `"_x": { "yourApp": { "string": 1, "fret": 0 } }`. Arbitrary data belongs inside
  a vendor dictionary, not directly under `_x`. See the MNX
  [global attributes reference](https://mnx.formats.music/docs/mnx-reference/objects/global-attrs/).
- `pitch.alter` requires integer semitone alterations; fractional microtonal
  alterations are not supported by the current MNX schema. See the MNX
  [note alter reference](https://mnx.formats.music/docs/mnx-reference/objects/alter/).

### MusicXML → MNX converter (`packages/musicxml`)

**Ottava pitch contract.** MusicXML `<pitch>` already accounts for octave
lines: `octave-shift type="down" size="8"` displays the encoded pitch one
octave lower (8va), and `up` displays it higher (8vb). MNX likewise encodes
pitches taking ottava into account. Import applies only the instrument's
written-to-sounding transposition, never an extra ottava shift. Export applies
only the inverse instrument transposition. Layout shifts these pitches for
display, respecting staff and voice scope; playback uses the encoded sounding
pitch unchanged. Sizes 15 and 22 follow the same rule for two and three octaves.

MusicXML stop boundaries become MNX's inclusive last affected event onset.
Export places the stop after that final event, before any following onset in
the scoped voices. Legacy endpoints that do not coincide with an event onset
retain their stop boundary and produce an export warning. Spans are paired by staff and
MusicXML number in rhythmic order, including offsets and cross-measure spans,
and retain their optional voice scope. Malformed boundaries produce a
`musicxml-ottava` import warning instead of failing the import: a stray stop is
ignored, a span with no notes is dropped, a restart closes the open span, and a
span left open at the end of the part ends at its last affected note.

Sources: [MusicXML 4.0 octave-shift](https://www.w3.org/2021/06/musicxml40/musicxml-reference/elements/octave-shift/),
[MNX ottava](https://mnx.formats.music/docs/mnx-reference/objects/ottava/),
and the [MNX/MusicXML ottava comparison](https://mnx.formats.music/docs/comparisons/musicxml/#ottavas-8va).

**Layout.** All converter logic lives in `packages/musicxml/src/convert/` per
concern: `convertMusicXmlToMnx.ts` (entrypoint), `diagnostics.ts`,
`globalMeasures.ts`, `idGenerator.ts`, `layout.ts`, `measureNotes.ts`,
`metadata.ts`, `notes.ts`, `parts.ts`, `partsInfo.ts`, `pitchDuration.ts`.

**Features attached to native MNX output:**

- Notes (pitch, octave, alter), rests, chords, grace notes, dotted notes, accidental display
- Full-measure rests (`<rest measure="yes">`), including their visual value,
  staff position, fermata, and local caesura when vendor extensions are enabled.
  Pickup rests, conflicting voice content, and unsupported event-anchored
  notation are retained as ordinary events with an import warning. A rest with
  a local caesura also uses that fallback when extensions are disabled.
- Multiple voices, ties (with IDs and `side`; `<tied placement>` → `tie.side`; `<tied type="let-ring">` → `tie.lv`), articulations (full SMuFL-aware mapping table)
- Fermatas, bow directions, and single-note and multi-note tremolos
- Non-arpeggiate chord brackets
- Time / key signatures, clefs, transposing instruments (`part.transposition`).
  Concert-score exports preserve `<for-part>/<part-transpose>` as the written-part
  interval without applying it to already-sounding source notes. Ordinary
  `<transpose>` still converts source notes to sounding pitch.
  Detection uses the presence of `<defaults>/<concert-score/>`; the element has
  no on/off value. Its absence selects written-pitch handling. Plain MusicXML
  and compressed `.mxl` imports use the same conversion path.
- Dynamics, barlines (final, double, repeat, dotted, dashed, tick, short), repeat markers
- Tuplets (`<time-modification>` + `<tuplet>`; `<tuplet show-number/show-type>` → `showNumber/showValue`; nested tuplets)
- Slurs (start/stop with overlapping `number`, `side` up/down, target ids)
- Lyrics (syllabic start/middle/end/whole; `<elision>` concatenation)
- Tempo (`<metronome>` and `<sound tempo>` with mid-measure `location.fraction` positioning)
- Volta endings (multi-number support, duration post-processing for start→stop range, `discontinue` → `open: true`)
- Navigation: segno/coda (with SMuFL `glyph` and color), Fine, all native jump types and rhythmic offsets
- Staff `<words>` directions and embedded SMuFL symbols as positioned text;
  inline formatting is preserved under `_x.viritura` only when extensions are enabled;
  otherwise its loss is reported in import diagnostics
- MusicXML colors on keys, clefs, volta endings, grace groups, and segnos
- Beam grouping (per voice / level), ottava lines, multi-staff parts (grand staff with brace grouping), and cross-staff note/event assignments
- `<stem>up\|down</stem>` → `event.stemDirection`
- Score metadata (`<work>`, `<movement-title/number>`, `<identification>` creators, `<credit>` title/subtitle)

**Features attached as `_x.viritura` vendor extensions** (no MNX-native equivalent yet):

- Trills, mordents, turn variants, and fingerings
- Rehearsal marks, system text, and pedal markings
- Score metadata (title, creators, work, and movement details)
- Glissando/slide spans and common chord symbols
- `<instrument-sound>` as the part's instrument identity, so catalog matching
  does not depend on exporter-specific spellings such as `Bb` versus `B♭`.
  The editor fills missing MIDI program and family metadata for known identities.

Concert-score clefs are preserved as exported. In particular, a baritone saxophone
exported in bass clef remains in bass clef; this does not imply a failed instrument
match. Separate written-part clefs (`<for-part>/<part-clef>`) are not yet imported,
and no written clef is inferred when the exporter omits one. Exporting a
written-pitch score preserves its authored written clefs through the existing
`<clef>` path.

**Diagnostics:**

- `ConvertOptions.diagnostics?: DiagnosticCollector` on the entrypoint.
- Post-conversion scan emits one entry per dropped construct (figured bass, bend, stem `none` / `double`, unsupported chord kinds, and extension-backed features when extensions are off).
- Generic `DiagnosticCollector` lives in [`packages/core/src/diagnostics.ts`](../../packages/core/src/diagnostics.ts) so `format` and `musicxml` share the type without a new dep edge.

**Test coverage:** 148 package tests across [`packages/musicxml/src/__tests__/`](../../packages/musicxml/src/__tests__/) covering the feature areas above with focused synthetic XML fixtures.

### Score → MusicXML export (`packages/musicxml`)

`convertScoreToMusicXml(score, { scoreIndex })` returns MusicXML 4.0 XML and
shared conversion diagnostics. `convertScoreToMxl` returns compressed archive
bytes and the same diagnostics. Both accept the typed in-memory `Score`;
omitting `scoreIndex` exports all instruments at written pitch.

Publish uses the selected score definitions, with one file per selected view.
Layout sources determine instrument order and staff/voice filtering. Multiple
browser outputs use a ZIP; approved folder destinations receive separate files.
The compressed reader follows `META-INF/container.xml`, including nested
`.musicxml` root files; legacy single-file archives remain importable with a
diagnostic, while ambiguous archives fail.

Export covers exact rational rhythm, polyphony, chords, spaces, pickups,
full-measure rests, nested tuplets, tremolos, percussion, transposition and
key spelling, instrument changes, notation spanners, lyrics, harmony, tempo,
dynamics, shared caesuras, pedals, navigation, metadata, and page defaults. MusicXML's transpose
direction is the inverse of the native sounding-to-written interval.
Authored enharmonic key flips adjust the written key and diatonic transpose together.
A performer that switches instruments exports as one MusicXML part when all of
its parts are selected and share the same staves. Each MNX part becomes a
`<score-instrument>`, notes reference the active one with `<instrument>`, and
each change writes its `<transpose>`/`<key>` when the transposition differs plus
a direction with the generated change label. Import does not create performers:
MusicXML instrument switches within a part are read as one instrument.
Octave shifts serialize displayed pitches while retaining sounding playback.
Import resolves transpose and octave-shift changes in musical time, independently
of XML voice order, and respects positioned direction offsets.
Harmony degree alterations use MusicXML's kind-relative conventions, while added
degrees use its dominant-based intervals. Hexadecimal CSS colors are normalized
to uppercase RGB or ARGB. Specialized ornaments retain their canonical SMuFL glyphs.

Diagnostics explain nonportable playback curves and editor data, unsupported
ornament spellings or note values, missing extract endpoints, and layout
reflow. Invalid selections, rhythm, or references fail explicitly; overfilled
ordinary measures are not silently truncated. Output is not an exact printed
layout or a lossless native-document round trip.

### Public converter UI (`apps/website/src/routes/mnx-converter/`)

Lazy-loaded and prerendered route at `/mnx/converter` on the website. Components:

- `MusicXmlConverterPage.tsx` — page shell
- `useConverterFiles.ts` — per-file state machine (idle → converting → success/error), single + bulk download
- `DropZone` (in `converterSections.tsx`) — drag-drop + `<input type="file">` filtered to `.musicxml/.xml/.mxl/.musx`
- `musxConversion.ts` — lazily loads the Denigma worker for Finale `.musx` files (assets staged under `/denigma/`), validates and recovers its MNX, and maps Denigma diagnostics and unhandled gaps into converter diagnostics
- `MonacoMnxViewer.tsx` + `MnxPreview.tsx` — Monaco JSON viewer
- `ValidationPanel.tsx` — schema validation against MNX 1.x JSON Schema (validator passed via `ParseMnxOptions.validate`)
- `ImportDiagnosticsPanel.tsx` — DiagnosticCollector output bucketed by severity with badge counts
- `UnsupportedFeaturesPanel.tsx` — distinguishes standard MNX, optional Viritura-extension, and lossy mappings
- `preloadWasmEngine.ts` — warms the WASM engine for the renderer preview

Build / deploy: the website prerender catalog writes
`dist/mnx/converter/index.html`. The former `/mnx/mxl-converter` URL
permanently redirects (301) to `/mnx/converter`; the older `/mnx-converter`
URL is not generated and returns 404 on the Cloudflare Pages website.

### Already-verified-working MNX features (no further work needed)

- Volta `numbers[]` + `open` (model, parser, serializer, MusicXML extractor)
- Native event-level fermata model + articulation `orient` + bow direction outside-staff pass
- `mnx.support` honored by engine (`use_beams`, `use_accidental_display` — see [`test_support_flags.rs`](../../engine/viritura-engine/src/layout/tests/test_support_flags.rs))
- Group barline overrides (`LayoutGroup.barline_style` round-trips)
- `keyFifthsFlipAt` for enharmonic respelling of transposed keys (no MusicXML inverse exists)
- Two-note tremolo `MultiNoteTremolo { marks, outer, individualDuration }`
- Lyric `syllabic` (`start | middle | end | whole`)
- Beam hook `direction: "auto"` (engraver auto-detects hook side) — fixture: [`beam-hooks-auto.mnx`](../../mnx/fixtures/notation/beam-hooks-auto.mnx)

---

## 🟡 In-flight / partial

### Editor import integration

- **Shipped:** Start Center upload and **File ▸ Import…** accept `.mxl`,
  `.musicxml`, and `.xml`, collect conversion diagnostics, and enter the normal
  file-open path.
- **Remaining:** extend the editor canvas drop handler to accept those formats;
  it currently accepts only `.mnx` and `.json`.
- **Remaining:** expose a direct **Save as Project** handoff after standalone
  MusicXML import. Viritura remains MNX-native and does not retain the original
  MusicXML file.

### Stem direction `none` (stemless) and `double`

- **Today:** MusicXML converter reads `<stem>up|down</stem>`. `<stem>none</stem>` and `<stem>double</stem>` are dropped with warning diagnostics.
- **MNX gap:** MNX defines only `up | down`. Needs an `_x.viritura` extension (or an upstream MNX issue).
- **Path forward:** Add `_x.viritura.stem = "none" | "double"` on the event during MusicXML import; teach the engine to suppress / mirror the stem on render.

### MusicXML → `keyFifthsFlipAt`

- **Today:** Round-trips through MNX. MusicXML import never sets the field — no native MusicXML equivalent.
- **Path forward:** Track upstream; not blocking.

### Whitelist drift in `scanUnknownFields`

- **Today:** Per-node-type whitelists in `parser.ts` are hand-curated from `mnx-schema.json`.
- **Risk:** Real fields will start producing spurious `unknown-field` diagnostics the next time MNX adds a property.
- **Path forward:** Codegen the whitelists from `mnx-schema.json`'s `$defs` (one Set per `$def` whose `unevaluatedProperties: false` shape lists `properties`).

### Real-world fixture tests

- **Today:** Test coverage uses synthetic XML strings built inline.
- **Gap:** Useful next step is a `__tests__/fixtures/` folder with representative `.musicxml` exports from several widely used notation applications. Snapshot the converter's JSON + diagnostics for each. This is the most reliable way to catch exporter-specific quirks.

### Remaining harmony and style detail

- **Today:** Common chord qualities, extensions, alterations, slash bass, and rhythmic positions import as Viritura chord-symbol extensions.
- **Remaining:** MusicXML degree alterations, fretboard frames, and kinds outside Viritura's chord-quality model emit a diagnostic instead of being approximated.
- **Today:** Colors import where the current engine renders a matching MNX or Viritura field: keys, clefs, volta endings, grace groups, segnos, and codas.
- **Remaining:** Per-element font attributes and colors on unsupported notation objects are not imported.

---

## 🔴 Not started — recommended pickups

### Recently completed

- **Unpitched percussion / `part.kit`** — percussion-clef parts convert to
  standard MNX kit components, global sounds, and kit notes. Recognized
  MusicXML `instrument-sound` values map directly; staff-position heuristics
  trigger sequential interactive **Percussion Map** review in the editor.

### High value, low cost

1. **Multi-source layout staves** — MNX `layout.staves[].sources` lets one staff render content from two parts. Model already accepts `sources: [...]`, the engine ships the basic merge analysis (see [`condensing-and-doubling.md`](./condensing-and-doubling.md)), but the MusicXML converter doesn't auto-detect a condensed staff and leaves them as separate parts.
2. **`stemDirection` on note vs event** — MNX 1.5 allows per-note stem overrides for split-stem chords. Today we only honor event-level stems.

### Lower priority / out of scope

| #    | Feature                              | Why deferred                                                |
| ---- | ------------------------------------ | ----------------------------------------------------------- |
| 2.7  | Ottava grace/voice targets           | Out of scope for v1; spec ambiguous.                        |
| 2.10 | Written-pitch enharmonic delta       | Transposition layer not yet present.                        |
| 2.14 | Cross-jump grace runs                | Niche; depends on §2.11 `tie.cross-jump`.                   |
| 2.20 | Global-measure (end-barline) fermata | Superseded by event-level fermata model.                    |
| 2.21 | Breath-marks legacy behavior         | Bug-for-bug compatibility; not desirable.                   |
| 2.25 | MNX-spec TODOs (mensurstrich, etc.)  | Track upstream MNX issues; nothing to implement until then. |

---

## References

- MNX spec: `../mnx-spec/`
- Vendor extensions index: [`docs/spec/viritura-extensions.md`](./viritura-extensions.md)
- Broader notation coverage gaps: [`docs/spec/music-notationref-coverage.md`](./music-notationref-coverage.md)
