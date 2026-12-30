# `@viritura/musx-import`

Browser and Tauri-webview adapter for converting Finale MUSX files to standard
MNX with Denigma WebAssembly.

The generated runtime comes from a pinned revision of
[`openmusx/denigma`](https://github.com/openmusx/denigma). Run this from the
repository root to download that revision's CI-built `denigma-wasm` artifact,
verify its embedded commit, run a conversion smoke test, and stage the assets:

```powershell
pnpm build:denigma-wasm
```

If the commit artifact is unavailable or expired, the command builds Denigma's
own `denigma_wasm` target from source in the pinned Emscripten Docker image. Use
`pnpm build:denigma-wasm:source` to exercise that fallback explicitly.

The generated module, WASM binary, source revisions, hashes, and upstream
licenses live in `assets/`. Vite stages the runtime under `/denigma/`; conversion
runs in a dedicated Web Worker.

Imports are bounded by archive-size, entry-count, expansion-ratio, decoded-score,
WASM-memory, and conversion-time limits before untrusted MUSX data can exhaust
the editor process.

```ts
import { convertMusxToMnx } from "@viritura/musx-import";

const result = await convertMusxToMnx(await file.arrayBuffer(), file.name, {
  includeTempoTool: true,
});

for (const gap of result.gapReport.gaps) {
  console.log(gap.type, gap.anchor, gap.extent);
}

for (const outcome of result.gapOutcomes) {
  console.log(outcome.type, outcome.subtype, outcome.disposition, outcome.reason);
}
```

The result includes standard MNX, Denigma diagnostics, and the versioned
structured conversion-gap report produced by Denigma. Viritura applies its
gap adapters in the worker for report schema versions 4 through 10 and returns
one outcome for every source gap. The consuming editor validates the adapted
document against the MNX and Viritura extension schemas before loading it. Gap
payloads use stable target MNX IDs as anchors. Unknown fields and gap types
remain visible as unhandled outcomes and import diagnostics rather than being
silently discarded.

The current adapters preserve:

- score-wide chord roots, slash bass notes, normalized qualities, common
  extensions, source text provenance, and structured instrument-specific
  fretboards when present in the gap payload;
- native MNX per-note and percussion-kit notehead shapes, with legacy
  Denigma notehead-gap support;
- generic expressive text and performance instructions mapped to staff
  expressions or music-relative system text according to available Denigma
  scope; inferred placement and mixed/unsupported scopes receive partial
  outcomes, while per-run bold/italic/underline/strikethrough and SMuFL glyph
  runs are preserved. Native generic text without a scope gap remains staff
  text;
- rehearsal marks;
- tempo text, metronome visibility, and playback-only tempo visibility;
- ordinary straight and standard wavy glissandos with one plain center label;
- trill symbols and event-anchored trill-extension spans.
- measure text-block presentation and per-page text frames, including page
  placement, alignment, font sizes, and source-unit metadata;
- page size, page margins, and staff size, with system margins where Viritura
  has an equivalent (see [Page layout](#page-layout)).

Chord-suffix typography and visibility flags, arbitrary notehead glyphs and
explicit fills, source font names, staff-text font sizes, performance-technique playback
semantics, multiple rehearsal marks in one measure, separate displayed/playback
metronome values, note-specific chord endpoints, custom/dashed/invisible lines,
and tab slides remain explicit partial or unhandled outcomes.

The pinned producer emits MNX document version 67 and gap-report schema 10.
Viritura accepts gap-report schema versions 4 through 10 and validates the MNX
result against its current schema independently. New articulation, tablature,
clef, staff-state, and alternate-notation gap types remain unhandled unless an adapter is listed
above or explicitly added.
Native positioned text retains its voice and grace-note position; partial technique
gaps do not create duplicate expressions. Text-formatting ranges restore
bold, italic, underline, and strikethrough through `_x.viritura.style`, using
Unicode scalar offsets for text and list offsets for SMuFL glyphs. All ranges
resolve against the original content before splitting, including overlapping
ranges. Source fonts, sizes, baseline offsets, tracking, and hidden-text
formatting remain partial losses. Text-insert substitutions retain the
producer's visible fallback; dynamic insert semantics remain unhandled. Page
text frames retain converted EVPU geometry and page-specific placements;
fixed frame heights and future-page assignment repetition remain partial losses.

### Page layout

`page-format` and `system-format` gaps state lengths as drawn, with every Finale
reduction applied, so they need only a unit conversion: `mm = EVPU × 25.4 / 288`.
A system's `staffSpace` becomes `spatiumMm` directly; its `scaling` must not be
applied again.

Viritura keeps one page size, margin set, and staff size per score view, so each
view takes the values most of its pages and systems share. The first full-score
view becomes the document's default score profile, the parts' most common format
becomes the default part profile, and other views override only what differs.

Finale and Viritura both measure to the left staff edge and let brackets hang
outside it, so system margins can join the page margins:

- a shared right margin is added to the page's right margin;
- a left margin shared by the systems after the first is added to the page's left
  margin, but only when no system in the view shows instrument names. Otherwise
  the engine's name gutter already takes that space; and
- the first system's own indent is not imported.

Page text is then placed by its physical position on the Finale page, and its
font sizes are converted for the view's staff size. Viritura cannot mark a size
as absolute, so an absolute size is right on import but follows later staff-size
changes. Losses in page and system formats produce one warning per score view.

### Global harmony and source pitch

Chord events are written only to
`global.measures[n]._x.viritura.chordSymbols`. Source parts receive
`_x.viritura.chordSymbolVisibility: "show"` (including previously hidden parts);
no part-measure chord arrays or per-chord display-staff fields are created.
Structured Denigma chord fretboards are mapped to the source instrument's
`fretboards` entry when supported. Denigma gap reports store diagrams in a
deduplicated table and reference them from chord gaps; the adapter converts
their cells and barres to the MusicXML-shaped extension. A barre endpoint on a
string played at a higher fret becomes a second, non-sounding frame position.
Font-based diagrams, custom markers, mixed muted and blank strings, and
unrepresentable barres produce partial-import diagnostics while retaining the
chord symbol.
Incoming events replace only matching exact rational positions. Multiple source
parts/staves coalesce into one harmony stream: the topmost part, then topmost
staff, wins regardless of gap order. Equivalent harmony is silent; discarded
different harmony is reported through import diagnostics.

The pinned Denigma revision classifies both chord roots and slash basses as
**written** pitches (`KeyContext::Written` in
[`mnx_chords.cpp`](https://github.com/openmusx/denigma/blob/308bc2580f163f172ffd9b6358f092dba9cd4e6c/src/formats/mnx/mnx_chords.cpp)).
The adapter negates the **source** MNX part's sounding-to-written
`transposition.interval` to store concert harmony, preserving diatonic spelling.
Absent transposition means unison; `prefersWrittenPitches` does not change this
source representation. No destination instrument or display preference is used.
This assumes Denigma's part-level interval describes all chord-bearing staves
and measures in that part; the gap payload supplies no separate
staff-specific or time-varying transposition metadata.

The shared core resolver distinguishes supported harmony, silent `NC`/`N.C.`,
and unsupported syntax. Unsupported symbols retain `rawText` and produce a
warning rather than being simplified into playable major chords. Recognizable
roots and slash basses in unsupported text are also converted to concert pitch.
Malformed source transposition, rhythmic positions, and existing global chord
containers fail structurally rather than being swallowed as harmony warnings.

Supported chord symbols render from their semantics in house style. Source
suffix aliases remain in `rawText` (with concert-normalized roots and basses) and
`kindText` as provenance; the adapter never synthesizes `textOverride` from
aliases, casing, visibility, or suffix typography. Unsupported harmony keeps its
raw display text and diagnostics. Existing explicitly authored `textOverride`
values at untouched global positions remain unchanged.

### Hidden staves

Denigma exports Finale's "hide staves when empty" results (optimized systems
and whole-system collapse) as per-system layouts that omit staves. After the
gap adaptation, `adaptHiddenStaves` turns those omissions back into
Viritura's automatic policy when that is lossless: an instrument whose staves
are omitted only from whole systems where they are empty is opted into
`autoHideEmptyParts`, its omitting system layouts are restored from the
score layout (keeping each system's label style), and `autoHideEmptyStaves`
records `keepVisible` or `firstSystem: "show"` for systems where Finale
showed it empty. Emptiness is judged more strictly than the engine's, including fermatas on rests and markings that continue from earlier measures, so restored staves hide again on those systems unless every staff on the system is empty.

The parts of a performer that share a staff of the score layout count as one
instrument here, since each system lists only the part in use. They are opted in
together, and only where all of them are empty.

Instruments hidden while they contain music, partially omitted, or in reordered
or shared system layouts keep Finale's explicit staff lists, reported as info.
Staves collapsed for part of a system import visible.

Denigma exports cutaway staves (`hideMode` cutaway, including assigned staff
styles) fully visible. The adapter reads Denigma's cached EnigmaXML to warn when
a document uses them; cutaway rendering is tracked in #574.
