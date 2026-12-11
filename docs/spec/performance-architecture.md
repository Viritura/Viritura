# Performance Architecture

> **Single source of truth for Viritura's layout/render performance** — the
> shipped worker/retention architecture, measured numbers, rejected experiments,
> and remaining optimization follow-ups (including the consolidated
> 60 FPS incremental-layout work). Earlier performance plans have been merged
> into this document.

## The target and the measured reality

**Goal:** per-edit p50 ≤ **16.6 ms** on a real orchestral score. The reference
workload is **Rhapsody in Blue, 510 measures × 33 parts** in the editor's
chunked-Horizon mode, using trusted keyboard input in headed production Chrome.

The latest before and after baseline, with per-stage breakdowns and the
measurement method, is the
[December 2026 edit pipeline record](performance-records/2026-12-edit-pipeline.md).
Compare future measurements against it.

### Large-score loading and repeated-edit work

Selection deletion uses structurally shared Immer updates rather than cloning
the complete score twice and comparing two full JSON strings. Event, chord
member, grace-note, annotation, connector, and bar-content deletions preserve
unchanged measure identities. Cross-bar note-reference cleanup scans per-part
current snapshots and drafts only events whose incoming ties or slur notehead refinements
actually need removal.

Whole-score `current(score)` snapshots also copy untouched, unfrozen branches
when Immer auto-freeze is disabled, as it is in the editor. A CPU profile after
removing explicit clones attributed **375 ms in Horizon** and **446 ms in Page**
to that snapshot inside note-reference cleanup. Note and lyric-reference scans
now snapshot each draft part separately, retaining unchanged parts without
copying them. Lyric remapping snapshots every draft part, so it honors
references added earlier in the same transaction. Note-reference cleanup
(`dropReferencesToNotes`) first scans each part's pre-edit base
(`original(part)`) and skips parts with no tie or slur pointing at a deleted
note. It therefore does not see references added earlier in the same
transaction, which is safe only because deletion edits remove references and
never add them.

This also keeps the existing delta serializer's global-fermata projection
cache valid: a local deletion no longer replaces the global-measure array or
every staff-meter reference. Single-measure deletions serialize only changed
part-measures and use the same raw-carrier worker patch path as other local
edits. Export/publication still materializes global fermatas; deleting a global
fermata or changing inherited meters correctly rebuilds that projection.

The deletion transport investigation found no general engine over-invalidation:
the typical Rhapsody deletion resolved **one cell**, measured widths for **two
cells**, and sent **one Fresh system** with **94 reused Horizon chunks** or
**133 reused Page systems**. Horizon reconstruction still clones and translates
reused segments after a width-changing deletion shifts downstream chunks.
These shifted geometry copies, not a full-score worker reply, explain the
typical reconstruction cost. Occasional shared staff-spacing changes do require
all chunks to be Fresh. Rust invalidation rules and renderer scheduling were
left unchanged.

Single-note deletion on Rhapsody, headed production Chrome, four warmups and 20
measured samples per view, same WASM build (`ca0147388149`), median / p95 ms.
Serialize and patch build are summed per sample before quantiles; frame
presented is the next animation frame after the first post-edit paint.

| Stage                   |  Horizon before | Horizon after |     Page before |      Page after |
| ----------------------- | --------------: | ------------: | --------------: | --------------: |
| Keydown to edit start   |   413.3 / 495.6 |   19.4 / 37.0 |   397.8 / 417.3 |     19.8 / 23.1 |
| Serialize + build patch |     27.9 / 38.3 |     0.3 / 0.4 |     28.5 / 32.1 |       0.3 / 0.4 |
| Worker WASM             |   128.1 / 520.8 | 124.3 / 252.9 |   182.5 / 218.9 |   199.3 / 586.6 |
| Patch reconstruction    |     66.9 / 94.5 |   64.2 / 87.3 |      8.8 / 11.7 |     11.7 / 18.5 |
| Frame presented         | 1135.8 / 1732.1 | 420.5 / 839.1 | 1797.5 / 1965.6 | 1187.8 / 1373.9 |

Remaining deletion latency is engine layout, shifted-geometry reconstruction,
and presentation work shared with other local edits.

Measure fingerprints now serialize into one reusable byte buffer per fingerprint,
rather than allocating a new JSON string for each field. The hashes remain
compatible with the previous string hashes, including Unicode and escaped text.
A serialization-only, repeated-buffer probe measured approximately **70 ms versus
61 ms** for 20,000 iterations on the shared host. Direct streaming into the hasher
was slower and was discarded. This is not an end-to-end layout speedup claim.

The editor caches note-range classifications for structurally shared, unchanged
measures. Replaced measures, changed incoming instruments, and measure/part
reindexing invalidate reuse; mid-measure instrument changes are recalculated.
Highlighting only copies command arrays when a command actually needs a color.
Full compatibility-frame publication and spatial-index rebuilding still scale
with score size.

Retained patch frames keep segment identities through every main-thread pass.
Unchanged prefix and overlay commands keep their previous arrays. Command bounds
tables for flattened and recolored lists are composed from cached segment tables,
and translated segments shift their tables instead of remeasuring. Hidden-item
and note-range colors are combined into one recolor pass that recolors only
changed segments (with a stable callback per hidden-chord set and note-range
map) and copies them into the flattened list once, including the deferred
Horizon compatibility publication. Per-segment color plans are keyed by the
segment's element-ID store so translated copies reuse them, and a note-range
color change carries the changed IDs so layers outside those measures keep their
colored commands. Part notehead colors are cached per part object as per-measure
maps, so an edit diffs only the replaced measures' maps. The deferred
compatibility publication splices each replaced segment over its previous range
even when its size changed, instead of reassembling every segment. Horizon paper
geometry aggregates per-segment ink summaries. Selection IDs keep their identity
across display-list versions while their contents are unchanged, so a publish
does not schedule a redundant second paint.

When a shifted segment returns to either of its two most recent offsets, the
patch reconstructor reuses its translated display list instead of copying the
commands again. This preserves identity-keyed hit-index entries too. On the
Rhapsody production deletion workload, the change reduced keydown-to-frame p50
from 111-123 ms to 78-80 ms and main-thread finalize from 32-36 ms to about
4.8-4.9 ms; see the
[production checkpoint](performance-records/2026-12-edit-pipeline.md#follow-up-repeated-horizon-deletion-offsets).

The raster tile cache compares retained segment identities and invalidates only
tiles intersecting the changed segments' old and new ink, clipped per sheet with
page-stack offsets in Page view. Page command partitions are cached per segment
and page geometry, each published frame is split once and shared by the frame
paint and the tile cache, and a Page tile paints only the sheets it overlaps. Horizon
tiles paint through per-segment horizontal indices, so an edit reindexes only
changed segments. Full publications, page reflow or count changes, system count
changes, global opacity changes, knockout-frame reordering, and Horizon paper
geometry changes invalidate every tile, as do zoom, DPR, view-mode, paper,
background, and page-gap changes. Remaining tiles stay visible while dirty tiles
re-render. Selection and hover remain separately painted overlays.

Scores with global fermatas no longer force complete score cloning and
serialization on every note edit. Incremental full-JSON assembly retains
projected measure strings and rematerializes only edited part-measures using the
same core projection rules. Changes to global measures, inherited staff meters,
or measure counts rebuild the projection cache. Identical projected/raw strings
share storage; WASM patches retain their original, unmaterialized carriers.
The serializer corpus and focused projection oracles passed **113 tests**.

Start Center dismisses immediately when opening a sample, recent score, or
native picker. A reduced-motion-aware loading animation appears inside the
canvas during score preparation, initial layout, and score-view switching.
The animation replaces separate opening progress and success notifications;
errors, import warnings, and progress during file conversion remain visible.
The loading panel covers the full canvas and hides the previous score layer.
The canvas is inert while loading, but surrounding controls remain responsive
and a newer view selection supersedes an older one. Cancelled or failed Start
Center opens restore its previous view. Folder confirmation remains interactive
before layout starts. Incremental note edits remain nonblocking so burst input
can still coalesce.

Loading tasks retire after layout publication and a paint opportunity, rather
than merely when the engine returns. The focused opening, keyboard, lifecycle,
bootstrap-error, and note-range batch passed **78 tests**:

```powershell
pnpm --filter @viritura/editor exec vitest run `
  src\app\useFileMenuActions.test.ts src\app\useFolderOpen.test.ts `
  src\components\ScoreCanvas\initialLoad.test.ts `
  src\components\ScoreCanvas\initWasmAndFont.test.ts `
  src\components\ScoreCanvas\__tests__\relayoutEffects.test.ts `
  src\components\ScoreCanvas\instrumentNoteRangeHighlights.test.ts `
  src\components\ScoreLoading\ScoreLoading.test.tsx `
  src\__tests__\KeyboardRegistry.test.ts --maxWorkers=1
```

`pnpm test:rust` passed **2,206 tests**, with **9 ignored**. `pnpm lint:rust`,
editor TypeScript checking, scoped ESLint, and the canonical
`pnpm dev:stack wasm` build also passed. Browser UX checks confirmed immediate
Start Center dismissal, the Rhapsody loading panel, and full-score/Piano view
switching through loading completion.

The final Node/direct-release-WASM performance batch passed **7 tests** and
failed **3 unchanged timing gates**:

```powershell
pnpm --filter @viritura/editor exec vitest run `
  src\__tests__\noteInput.perf.test.ts src\__tests__\pagedPatchFrame.perf.test.ts `
  src\__tests__\noteInputClick.perf.test.ts src\__tests__\horizonVsPage.perf.test.ts `
  --maxWorkers=1 --testTimeout=120000 --silent=false
```

The 21 MB Rhapsody serialize-plus-patch gate passed at **3.38 ms p50 /
8.95 ms p95**, compared with a pre-fix warm run at **168.79 / 204.31 ms**.
Intermediate post-fix runs varied, including **6.46 / 17.38 ms**, so the 16 ms
ceiling was not met on every run. These are shared-host Node measurements, not
a controlled hardware speedup or browser latency claim. Remaining failing
gates measured Beethoven note layout at **106.56 ms p95** (80 ms budget),
Beethoven click-layout at **210.9 ms p95** (180 ms), and Rhapsody paged patches
at **1,621.97 ms p95** (500 ms). Retained patch transport remained correct;
the full per-edit target is not yet achieved.

For actual browser measurements, `pnpm dev:stack up editor-production` builds
and serves production Vite assets with release WASM at the usual worktree route.
Development editor UX checks and Vitest timings must not be presented as
production end-to-end measurements. The preview uses the development API and
does not permit the development WASM watcher.

#### React publication consumers

The workspace shell subscribes to the full score only in Engrave and Publish,
and to MNX JSON only in Click. Write and Setup use score-definition, layout,
and document-presence selectors instead. Note audition reads the latest score
when selection changes; Jump Bar destinations retain identity across part-content
edits. Identical overflow-page notifications no longer update shell state.

Chord-track grids reuse measure-bound geometry and global-measure identities
across note-only edits.

At edit start the document store replaces the working score before the worker
replies. The playback provider rebuilds its score-dependent actions for that
score, so every `usePlaybackActions` consumer used to re-render. Consumers that
only call actions from handlers (the shell's keyboard and note audition, the
score canvas, the chord track, and the MIDI controller bridge) now use
`latestPlaybackActions`, an identity-stable forwarder to the installed actions.
Consumers whose effects must re-run when real actions replace the fallbacks
keep the subscription. The toolbar's rhythm-source list keeps its identity
unless part names or staff and voice counts change, and the chord track
subscribes to global measures instead of the whole working score. The playback
provider itself still re-renders at edit start; that belongs to playback
timeline work.

The idle hit-index prepare reuses per-layer results for retained render layers.
Each segment's entries are computed and x-sorted once and cached by layer
identity, so an edit re-sorts only fresh or translated segments plus the
prefix and overlay layers. Element IDs drawn by more than one layer
(cross-system slurs and ties, or engine boxes in one layer and tagged commands
in another) are rebuilt from their raw sources each frame, so same-staff
merging, barline extension, and the command fallback still apply per ID across
the whole frame. Queries walk the per-layer parts and break ties by x and the
original insertion order, so hits match a full rebuild exactly. Frames with
`EraseRect` reorder layers and fall back to the single global sort.

These changes do not alter publication scheduling, playback timeline regeneration,
renderer painting, or deletion patching. Production before/after measurements
must use the serialized preview slot; focused Vitest timings are correctness
evidence, not React commit latency.

#### Production browser verification

The opt-in preview built successfully in **31.61 seconds**. The browser served
the minified `assets/index-B6AgfPFQ.js` entry rather than Vite's development
client, with cross-origin isolation enabled and release WASM fingerprint
`be1ccf5a13c6`.

Measurements used the visible VS Code integrated browser (Electron 43,
Chromium 150), Horizon mode, a **1251 x 768** viewport, and **1.5625 DPR**.
Visibility stayed `visible` throughout the measured interactions. Earlier
hidden-tab observations were discarded because background frame throttling
distorts loading and painting times. The browser cache was warm; this was not
a clean-cache download test or a controlled before/after comparison.

- Opening Rhapsody from Start Center dismissed it and showed loading after
  **19.97 ms**; loading retired after layout/paint completion at **6.62 seconds**.
- Three full-score-to-Piano switches completed in **2.00, 1.38, and 1.47
  seconds**. Three returns to full score took **3.21, 3.45, and 2.89 seconds**.
  Loading appeared within **28-62 ms** of the native pointer event.
- Ten trusted keyboard note-entry actions after two warmups measured
  **1.54 seconds median**, ranging from **1.04 to 3.25 seconds**, from keydown
  to the first completed layout paint. These entries were at the score's end
  and included new-bar growth, not isolated existing-note pitch edits.
  WASM/layout durations ranged from **0.87 to 2.80 seconds**; spatial-index
  rebuilding took **40-116 ms**. The first entry, which appended a bar, took
  **3.81 seconds** and was excluded from the warmed sample.

These production observations confirm that substantial layout, structural
update, and publication work remains despite the serialization improvement.
They do not establish the project's per-edit target or 60 FPS.

#### Existing-note edit follow-up

A later iteration targeted isolated pitch edits on Rhapsody (34 staves,
repeat navigation). The main thread was reduced by caching identity-stable
derived data (harp pedal analysis, chord-track projection, note-range
highlights, rendered staff sources), building spatial-index entries lazily,
and skipping duplicate per-edit overlay work. Headed production-Chrome
edit-to-paint p50 moved from roughly **950 ms** to **96-101 ms** across those
steps; optimistic pitch feedback stays near **1 ms**.
These measurements predate the change that moved staff chord visibility into
layout projection. The old canvas-only chord filter is no longer used.

Engine work used the realistic native probe `perf_split_rhapsody_scoped`
(local part dirty region). `lever1_scoped_render_loop_probe` marks every staff
dirty and overstates resolve cost on repeat scores, so it is not used for
edit-latency claims.

- Repeat navigation previously discarded the resolved-staff cache for every
  staff. Unaffected staves now reuse wholesale under a repeat-specific cache
  salt; affected staves still run a full staff resolve because repeat
  courtesy accidentals and signature restatements follow performed order.
- Broken cross-system slur segments rescanned every published element shape.
  `ShapeObstacleIndex` now buckets obstacle shapes by vertical centre, owning
  event for articulations, and ties, preserving original shape order. A
  temporary full-scan oracle over every MNX fixture (470 layouts) produced
  identical commands and shapes. `cross_system_curves` fell from **53 ms** to
  **23 ms** per edit.
- System-end courtesy computation cloned each staff's closing measure for every
  system, including the ~502 of 504 systems that were then reused wholesale.
  It now runs only for rebuilt systems; `pass1` fell from **32 ms** to
  **1.7 ms**.

The native probe p50 moved from **128 ms** to **88 ms** on a loaded host. In
the browser worker, remaining per-edit cost was then led by the affected
staff's full resolve under repeats, `cross_system_curves`, the pass-3 render
loop, and pass-2 vertical allocation. The repeat resolve has since been bounded
(see "No-reflow scaling check"). Browser worker samples are bimodal (about 80 ms and
300+ ms) on a shared host, so headed numbers above should be read as
indicative rather than controlled.

#### Edit ink presentation

Fast edits swap the authoritative display list and matching lazy hit index
before drawing. React canvas-version updates and document publication run in
a task posted from the next animation frame, not the worker reply's promise
microtask. This gives the browser a rendering opportunity before overlay,
chord-track, and Write-shell work. Commands and playback continue to read the
latest `workingScore`; stale publications remain latest-wins.
Staff-source hit routing reads the live frame through its getter before the
reactive staff-source snapshot is published.

An edit-presentation barrier holds background timeline regeneration from
dispatch through that rendering opportunity, including debounce and idle
callbacks already queued by an earlier score. Play still flushes regeneration
against the latest working score supplied by the document playback provider.
Coalesced edits keep the barrier held until all pending edits retire.

Unsupported-chord warnings inspect authored harmony first and resolve only
rendered unsupported IDs, without enumerating the spatial index. The input
cursor detects staves only while note input is active. Staff coverage searches
nearby Y-sorted line rows instead of comparing every bounds row with every
line staff; mixed staff heights and horizontal overlap retain the same rules.
Note-input pointer clicks resolve staves from the live frame even before the
overlay receives its updated React props.
The existing display-list-identity cache and immutable published command
arrays are unchanged.

Presentation measurements use the post-rAF task as a presentation proxy,
not a hardware compositor timestamp. A completed canvas draw alone is not
evidence that the browser has presented its ink.

Serialized headed production-Chrome runs on Rhapsody used 20 samples per
scenario after four warmups, the same probe patch, and release WASM fingerprint
`ca0147388149`. Baseline served `index-DhAXyc7R.js`; the updated preview served
`index-BpMLzyXc.js`, both without `@vite/client`. Earlier overlapping runs were
discarded. Values below are median / p95 milliseconds from edit dispatch;
the median averages the two middle samples and p95 uses nearest rank.

| Scenario             | Authoritative draw, before -> after | Presentation proxy, before -> after |
| -------------------- | ----------------------------------- | ----------------------------------- |
| Horizon articulation | 115.7 / 155.9 -> 96.0 / 104.8       | 176.5 / 227.4 -> 96.9 / 105.7       |
| Horizon pitch        | 105.5 / 124.8 -> 116.0 / 138.0      | 157.0 / 178.4 -> 116.9 / 138.8      |
| Page articulation    | 215.7 / 412.3 -> 222.3 / 267.5      | 597.7 / 781.3 -> 223.4 / 268.8      |
| Page pitch           | 204.0 / 403.6 -> 191.2 / 237.1      | 555.2 / 757.8 -> 192.0 / 238.4      |

The median draw-to-presentation-proxy gap fell from 53-373 ms to about 1 ms.
Engine and paint costs still vary; Horizon pitch's draw itself was slower in
this sample. These results do not establish the 16.6 ms per-edit target.
Write-shell subscriptions remain unchanged; no Profiler-backed subscription
narrowing is claimed.

Trusted notehead clicks after both edit kinds, in both views, selected the
exact hit-index target `p5/m4/s0/019e8ea7-4cce-708c-98e8-159a6964dc61`.
The Page replay revealed the offscreen note using native wheel input before
clicking; its separate one-sample checks did not replace the 20 timing samples.

#### Rapid-entry view-switch handoff

The published `score` and MNX JSON intentionally lag behind `workingScore`
until the coalescer finishes. A part switch during a first rapid-entry burst
could treat the still-clean published document as an initial load and overwrite
the worker with its before-image. Cancelling the old view's final paint then
left the edited model and the painted score out of sync.

- The initial-load effect no longer reparses published JSON while a newer
  working document is pending.
- A view switch with unpublished edits serializes the working snapshot and
  computes that view in full instead of trusting the worker's intermediate
  retained score. Settled switches retain their existing fast path.
- Secondary layouts reject results from a superseded working snapshot, and
  a successful view commit clears any outstanding canvas loading state.

A focused regression switches views with eight unpublished eighth notes and
publishes the trailing edit while the new view is still computing. Browser
verification also holds the first and final layout completions to exercise
the race deterministically, checking model notes and painted noteheads rather
than cursor movement or a loading-label change alone.

The updated production build passed this replay on the YOASOBI score: all eight
notes appeared in the Bass part before releasing the old view's final callback,
with ink confirmed in each notehead's canvas pixels. They remained after that
callback completed and after switching back to the full score. This was a
headless correctness check, not a performance measurement.

#### Bar-number ink and cache-salt follow-up

YOASOBI reserves bar-number ink, which exposed three per-edit full passes:

- Clean-system staff-Y reuse was disabled whenever bar-number ink was
  reserved. Retained staff-Y now carries the number rows, relative to the
  system base.
- The instrument-change state salt serialized every measure, so each edit
  invalidated all resolve and render caches. It now hashes only the resolved
  reminder anchors. The timeline salt hashes extensions through
  `serde_json::Value`, because the `HashMap` of instrument definitions
  iterates in a different order per parse.
- The editor's default continuous view (stitched horizon chunks) computes
  one global staff placement. With bar-number ink it rendered every staff's
  whole-score ink up to three times per staff pair, each probe cloning every
  staff's layouts. Probes now clone only their own staff and are retained per
  staff, keyed by the exact offset vector, while the staff's part is outside
  the dirty region (`mnx_layout/number_ink_memo.rs`).

Native YOASOBI horizon probe (`PROBE_HORIZON=1`): p50 about 7 s down to
about 450 ms; outliers of 2 to 3 s are edits that change vertical spacing and
re-render every chunk. Production browser, full score: worker time per pitch
edit about 2.7 to 4.1 s down to about 400 ms. An earlier part-view timing is
invalid: its Home shortcut selected a note in another part, so the subsequent
edit did not affect the displayed part.

#### Recompute-versus-change audit (YOASOBI horizon)

Score-loading feedback is canvas-local, not a modal dialog: score interaction
is inert while loading, but the surrounding view selectors remain available.
Each view switch owns an `AbortController`. A newer switch retires the old
loading task immediately and skips obsolete queued layouts. Running WASM calls
finish off-thread to preserve retained-engine and patch-frame state, but stale
results never commit. The latest request waits only for running work, not for
every intermediate selection.

`PROBE_AUDIT=1` rebuilds each full frame exactly as `PatchReconstructor` does
(reuse offsets are relative to a segment's last Fresh position) and classifies
about 91,700 commands per edit against the previous frame. `PROBE_ORACLE=1`
now compares every warm frame with a non-patch cold layout of the same score.
Matching is by command shape, so repeated identical glyphs or staff lines can
pair with a neighbour; treat small odd offsets as matching noise. The oracle
fails if the reconstructed and fresh command multisets differ at 0.01 px.

The following 20-edit observations used the earlier fresh-cache,
patch-enabled oracle, not the independent non-patch oracle:

- 15 edits were local: 1 to 3 Fresh systems, about 1,500 to 7,800 commands
  re-emitted, and only the edited notes changed.
- 1 edit (m112) widened its measure by 5 px: 1 Fresh system, and the 24 later
  systems reused with a horizontal offset. About 50,000 commands moved
  sideways at no engraving cost. (`reused shifted x` counts systems whose
  offset from their last Fresh render is nonzero, so it stays nonzero on later
  edits that move nothing.)
- 4 edits changed vertical staff spacing (about 1.1 to 2.6 s across runs): all
  44 systems re-emitted, yet only about 600 commands changed; 68 to 97% moved
  only vertically and the rest were unchanged.

The oracle exposed four Tuba beamed rests that differed by 7.5 px after the
m112 Oboe edit. The cache was not missing a cross-part dependency: the warm and
fresh staff positions differed by less than 0.000000000001 px, placing an
exact half-space snapping midpoint on opposite sides of a floating-point
rounding boundary. Beamed-rest snapping now treats midpoint differences within
coordinate precision consistently. A focused translation regression and the
earlier reconstructed-frame oracle cover the fix.

An independent pre-existing limitation also surfaced: pedal continuations
spanning Horizon chunks can be omitted by the cold layout. Paged pedal
continuations are tested separately.

#### Independent staff retention and continuation correctness

Horizon chunks can retain unchanged, single-source staff content when staff
positions change. Reuse includes the neighboring gap, bar-number rows, shared
horizontal layout, and accidental dependencies; shared-part and cross-staff
cases retain more conservative dependencies. Spanner topology and break-plan
changes invalidate compacted continuation snapshots. Cross-system post-passes
receive the obstacle and measure context they need, and a reused segment is
republished if a slur-dependent marking moves or its previous shift disappears.

Accidental placement on a staff reads only earlier staves' accidental
obstacles that overlap its accidental band vertically. Horizon and authored
replay therefore admit a retained accidental-bearing staff after an earlier
staff was re-rendered when no earlier accidental overlaps its band (padded by
one staff space) both when the staff was produced and now, and only when the
staff replays at its original position: translated replay is not
bit-identical in f64 to a fresh render, so a moved staff could otherwise
round across the cold oracle's quantum. Otherwise the staff still requires
every earlier staff to be replayed by one rigid translation. `staffContentReuseRuns` counts contiguous replayed staff runs in
both paths; authored pages previously reported one run per replayed staff.
On the Rhapsody first-note octave edit (Clarinet 1), this raises Horizon reuse
from 22 staves in 5 runs to 31 in 3; the edited staff and the two Piano staves
are re-rendered.
On the shared host, a release-mode YOASOBI Horizon run built its cache in
**3.99 s**, relaid out the unchanged score in **129 ms**, and measured
**246.5 ms** median across 20 note edits. The three spacing-changing edits
took **1.03, 1.42, and 1.70 s**, reusing 635 to 938 staff-content layers
but still publishing all 44 chunks. A non-patch cold oracle matched every
reconstructed frame, including ordered commands, tags, and geometry metadata.
A separate Rhapsody staff-reuse oracle passed byte-identical pitch and
duration edits. These shared-host native measurements are not a controlled
browser speedup claim, and the 16.6 ms target remains unmet.

In a production-build headless Chrome check, five edits made after clicking
the visible Bass staff all changed that part's pitches and repainted the score
canvas. Their worker responses took **118 to 225 ms** on the shared host.
The first edit after switching views published all 36 chunks; the following
four each published one and reused 35. The idle pre-warm runs after the
initial load, not after each view switch, and skips scores with hidden notation
or a stale retained source. This is a small correctness sample,
not an authoritative paint-latency measurement or an isolated benchmark.
A separate full-score Chrome run on the same production build reported
**497 to 802 ms** worker responses while other local work was running.
Its edit-to-paint marks sometimes preceded worker completion, so they do not
establish when authoritative ink appeared.

### MNX authored-system regression verification

The current Beethoven fixture has 26 measures and 23 parts. Its authored
system path previously retained natural widths but rebuilt measure geometry
and staff content, transferring a full frame on every edit. The unchanged
80 ms p95 gate also failed with the pre-#344 native engine at 110.12 ms.

Authored layouts now reuse normalized single-source measure geometry and
independent, unchanged-position staff content. Cold/warm, local pitch, global
key/support, and ottava-endpoint oracles verify bit-identical rendering and
non-vacuous reuse. Shared accidental snapshots retain staff-order behavior;
connectors and shared/cross-system spanners remain freshly computed.

The complete five-file Node/direct-WASM batch passed **23/23** tests, with
Beethoven p50/p95 **41.10/73.01 ms**, 30/30 patch calls and no full-layout
fallback. Three independent large-fixture reruns measured p95 **76.47,
71.56, and 72.65 ms**. Thresholds, warmups, sample counts, and budget
multipliers were not changed. These are regression-gate results, not a
controlled hardware speedup claim or a headed-browser/60 FPS validation.
After rebuilding through the worktree's canonical Docker WASM builder and
stopping its UI helpers, three further independent runs measured p95 **67.31,
67.67, and 65.77 ms** against the same 80 ms ceiling.

```powershell
pnpm --filter @viritura/editor exec vitest run `
  src\__tests__\noteInput.perf.test.ts `
  src\__tests__\pagedPatchFrame.perf.test.ts `
  src\__tests__\noteInputClick.perf.test.ts `
  src\__tests__\lyricTargetLifecycle.test.ts `
  src\score\eventFragments\index.test.ts --maxWorkers=1
```

### PR188 source and measurement audit (2026-09-18, HEAD `a06bafa`)

**Current scope is not fully O(dirty island), and 60 FPS has not been revalidated
at this HEAD.** Engine/transport retention remains, but the publication path has
correctness-first whole-frame work:

- `runFastLayoutAndPaint` consumes `finalizeRetainedFrame` **before** checking
  whether the result may commit. Even a suppressed stale frame must advance
  transport retention for the next patch.
- A current result calls `buildEnrichedSpatialIndex` on the **entire finalized
  display list**, then publishes matching display-list/index refs and requests
  paint. This is not dirty-measure spatial replacement or paint-before-flatten.
- `PatchReconstructor` creates a new frame. Shape-stable updates first
  `slice()` the flattened compatibility arrays, then replace changed ranges;
  changed store shapes or reordered systems rebuild the arrays. Untranslated
  segments can be shared; translated segments are cloned before moving. These
  copies protect older frames and are not O(changed entries).

Source: [`fastLayout.ts`](../../apps/editor/src/components/ScoreCanvas/fastLayout.ts),
[`enrichSpatialIndex.ts`](../../apps/editor/src/store/enrichSpatialIndex.ts),
[`patchFrame.ts`](../../packages/renderer/src/patchFrame.ts), and
[`hitTest.ts`](../../packages/renderer/src/hitTest.ts). Source wins over the
historical paint-first/spatial-delta claims below.

#### Measurement boundaries and reproducibility

The audit used Windows, Node **24.14.0**, pnpm **9.15.4**, and an AMD Ryzen
Threadripper 2920X (24 logical processors), with one Vitest worker and default
budgets (`CI`, `PERF_BUDGET_MULTIPLIER`, `VIRITURA_SKIP_PERF` unset).
This is a shared, non-isolated host, **not a browser measurement**. CPU load at
the first click run's preflight was 15%; no native cargo/rustc/wasm-opt process
was observed then. Other agents subsequently edited and built Rust; later
loaded-host results must not be treated as quiet-run regressions.

The existing `pkg-browser` artifact was not rebuilt, staged, or overwritten:
4,282,155 bytes, modified **2026-09-18 04:53:50 UTC**, SHA-256
`c3fbf26f58c7c2aac6093b3ccf8859c31bea74d44aa9b72805c02081f6640f97`.
Its release-input fingerprint matched `.build-cache.json` at audit preflight
(`4f72728adf4a1e31eadf1df5c16be314a08a2405f854c784910385cc89e0b048`);
the module had no `name` or `.debug_info` section. That validates the initial
cached inputs, **not subsequent Rust changes**. The baseline and instrumented
repeat below used that artifact. The final rebuilt verification is recorded
separately below; do not attribute baseline timings to the corrected renderer.

Run the existing harness directly to preserve a profiling/shared artifact:

```powershell
pnpm --filter @viritura/editor exec vitest run src\__tests__\noteInputClick.perf.test.ts --maxWorkers=1
pnpm --filter @viritura/editor exec vitest run src\__tests__\noteInput.perf.test.ts src\__tests__\pagedPatchFrame.perf.test.ts src\__tests__\horizonVsPage.perf.test.ts --maxWorkers=1 --testTimeout=120000
```

`noteInputClick` is the closest existing **Node deferred lifecycle** harness:
real click command, document store/coalescer, real WASM patch API,
`reconstructor.apply(frame, true)`, production `runFastLayoutAndPaint`,
compatibility finalization, full spatial rebuild, and score publication.
Its Promise queue is **not** a Dedicated Worker/Comlink transfer. It bypasses
the production `computeDisplayList` mapping/backend wrapper and uses **no-op
paint**; no Canvas, React rendering, browser input scheduling, or visual
completion is measured. `commandMs` ends on synchronous command return;
`layoutMs` covers WASM + decode + retained application, but excludes subsequent
deferred finalization/spatial work. `totalMs` ends at score publication and
also includes test-only event scans/assertions before awaiting publication.
It is neither pure engine time nor production input-to-visible latency.

Unmodified baseline (Beethoven movement 1, **502 measures × 18 parts**, Horizon,
score index 1; 1 warmup + 47 measured serial clicks, then four 8-click bursts):

| Scope                                                  |      p50 |      p95 |      max |
| ------------------------------------------------------ | -------: | -------: | -------: |
| Command return                                         |   6.0 ms |   7.4 ms |  10.8 ms |
| WASM + decode + retained apply                         |  64.7 ms | 101.7 ms | 117.0 ms |
| Click → publication (no-op paint, includes test scans) | 126.2 ms | 160.9 ms | 186.0 ms |
| Whole 8-click burst → publication (4 samples)          | 368.7 ms | 394.2 ms | 394.2 ms |

Warmup command/layout/total: **31.6/574.8/749.3 ms**. All 48 serial requests
used patches; no full fallback, one changed part-measure and one changed
measure reference per click, at most seven coalesced patch measures. All inserted
IDs remained present and hittable after later reflows; loaded input stayed
unchanged. Quantiles select sorted index `floor(n*q)`; four burst samples are
too few for a stable tail estimate.

The test's generous ceilings are command **p95 <40 ms**, layout **p95 <180 ms**,
and publication **p95 <220 ms** (plus max ceilings). Passing these does **not**
establish the width-edit **p50 <50 ms** target, much less 16.6 ms authoritative
paint. This baseline passed its regression gate but exceeded 50 ms even without
Canvas. The existing harness now also reports WASM/decode/retained application,
deferred compatibility, full spatial-build timings and phase counts separately.

Instrumented repeat (**loaded/shared host, no browser**, same unchanged WASM;
no native cargo/rustc/wasm-opt process observed in the preceding preflight):

| Scope (47 warmed serial samples)                       |      p50 |      p95 |      max |
| ------------------------------------------------------ | -------: | -------: | -------: |
| Command return                                         |   6.0 ms |   9.6 ms |  23.7 ms |
| WASM + decode + retained apply                         |  66.7 ms | 101.3 ms | 103.2 ms |
| ↳ WASM call                                            |  60.3 ms |  79.7 ms |  85.4 ms |
| ↳ Decode                                               |   3.9 ms |  15.1 ms |  30.1 ms |
| ↳ Retained apply (excluding deferred hook)             |   0.5 ms |  32.6 ms |  35.2 ms |
| Deferred compatibility finalization                    |   1.7 ms |   2.8 ms |   4.2 ms |
| Full spatial index build                               |  34.6 ms |  56.8 ms |  65.9 ms |
| Click → publication (no-op paint, includes test scans) | 127.7 ms | 161.0 ms | 183.9 ms |

Do not add percentiles across phases. Warmup command/layout/total was
18.4/624.7/832.4 ms; four 8-click burst durations had p50/p95/max
333.8/371.4/371.4 ms. Across serial + bursts there were **56 layout calls,
55 deferred finalizations, 52 full spatial builds and 52 no-op paint requests**.
The first frame flattens inside apply; four superseded burst results finalize
without indexing/painting. The 47 warmed serial frames had **47 fresh / 799
reused** systems in total (1/17 per frame), and the final index contained
**39,572 entries**. This establishes retained engine engagement, not bounded
spatial work. The repeat passed all existing ceilings and added phase-count
checks. Instrumentation reads the production performance measures, leaving
publication ordering, retention and index construction unchanged.

#### Final corrective-build verification (2026-09-18)

After the mapping and grace-rendering/spacing fixes, `pnpm wasm:build` rebuilt
and staged the shipping module: **4,315,955 bytes**, SHA-256
`6ba6119256bc02699b1705b7d068e124b743a65fb6a13458bb6029728424d6a0`,
input fingerprint
`dc39a672148e03e530dc19e07cc9fab418af95c24a8d30ca35ac3be885872b2a`.
The same one-worker click harness was rerun after builds/tests finished.
This remains a shared-host Node measurement with the exclusions above.

| Scope (47 warmed serial samples)                       |      p50 |      p95 |      max |
| ------------------------------------------------------ | -------: | -------: | -------: |
| Command return                                         |   5.5 ms |   7.7 ms |  24.7 ms |
| WASM + decode + retained apply                         |  55.4 ms |  97.6 ms | 106.0 ms |
| ↳ WASM call                                            |  50.4 ms |  62.3 ms |  71.0 ms |
| ↳ Decode                                               |   3.5 ms |  14.5 ms |  30.9 ms |
| ↳ Retained apply (excluding deferred hook)             |   0.5 ms |  29.3 ms |  32.5 ms |
| Deferred compatibility finalization                    |   1.4 ms |   9.8 ms |  16.7 ms |
| Full spatial index build                               |  26.7 ms |  38.1 ms |  41.3 ms |
| Click → publication (no-op paint, includes test scans) | 102.3 ms | 149.2 ms | 157.6 ms |

Warmup command/layout/total was **19.2/594.5/757.2 ms**. Four eight-click
bursts measured **284.6/324.2/324.2 ms** p50/p95/max. Counts remained 56
layout calls, 55 deferred finalizations, 52 full spatial builds/paint requests,
47 fresh / 799 reused warmed systems and 39,572 final spatial entries.
The regression gate passes, but publication still exceeds the width-edit
50 ms target without Canvas. This is not a controlled speedup comparison.

Rust tests (1,693 passed, 7 ignored), Rust lint, Rust/WASM/TypeScript builds,
repository lint, and focused editor/renderer integration tests passed.
The workspace TypeScript run had one 30-second dynamic-import timeout in
`app-layout.test.ts`; all eight tests in that file passed when rerun alone.
The complete editor suite then passed with two workers: 3,749 tests across
252 files, without retries or an increased timeout. All nine WASM binding tests
also passed.
No browser performance or visual validation was performed.

Other existing harness results, run sequentially (not alongside another perf
suite) against the initial artifact, are diagnostics rather than browser gates:

| Harness / workload                    |       p50 |       p95 | Outcome                                  |
| ------------------------------------- | --------: | --------: | ---------------------------------------- |
| `noteInput`, small                    |   1.82 ms |   3.81 ms | Passed <10 ms p95                        |
| `noteInput`, Beethoven finale         |  95.19 ms | 115.10 ms | **Failed** <80 ms p95                    |
| Rhapsody serialize + patch build only |   3.77 ms |  12.07 ms | Passed <16 ms p95                        |
| Paged Beethoven patch                 |  10.50 ms |  17.64 ms | Passed <60 ms p95; 1 fresh / 10 reused   |
| Paged Rhapsody insertion patch        | 190.88 ms | 258.27 ms | Passed <500 ms p95; 1 fresh / 261 reused |
| Paged Rhapsody pitch patch            | 153.51 ms | 190.96 ms | Passed <500 ms p95; 1 fresh / 261 reused |
| Rhapsody page WASM only               |  199.7 ms |  220.8 ms | Consume p50 12.6 ms separately           |
| Rhapsody Horizon WASM only            |  196.9 ms |  269.5 ms | Consume p50 21.6 ms separately           |

Paged tests include synchronous flattening, but exclude command preparation,
spatial indexing, worker RPC, publication and paint; despite their historical
test titles, they are **not user-facing end-to-end latency**. `noteInput`
includes mutation/serialization and synchronous reconstruction but likewise
omits spatial/paint. The three-file run had **8 passed / 1 failed**; transport
and Horizon reconstruction checks passed. Host load was not isolated throughout.
No browser suite ran: Docker was unavailable on PATH, and the existing
Playwright performance config starts Vite directly rather than `pnpm dev:stack`.
No running app/plugin was touched or reloaded.

Focused correctness checks also passed: **21** editor deferred-publication and
coalescer tests, and **84** renderer binary-display-list/hit-test tests. The
modified harness passed ESLint. These checks are not a full repository build or
Rust-suite validation.

#### Safe bounded spatial updates: API limitation

There is **no current public immutable per-layer update/translate API** in
`SpatialIndex`: construction consumes a whole display list or entry array and
copies/sorts entries. Retained render layers expose segment identity/bounds,
but not a complete generational spatial ownership/delta contract. Independently
indexing each segment and concatenating results would change cross-segment
duplicate-ID merging, barline hitbox extension, and command-derived supplements;
it would also retain a global copy/sort if fed back to today's constructor.
Dirty measure rectangles do not prove unchanged geometry outside them:
horizontal/vertical reflow and spanners can move targets elsewhere.

The idle prepare now reuses per-layer sorted parts keyed by retained-layer
identity (see React publication consumers above). IDs shared across layers are
rebuilt per frame rather than merged per segment, which keeps the duplicate-ID
and supplement rules intact. Translated segments are still recomputed.
Keep the full authoritative rebuild and immutable frame copies. A bounded
follow-up needs versioned layer ownership (including prefix/overlay and removed
or reordered layers), immutable transform-aware index shards, cross-layer
aggregation semantics, and query parity with the full index. Verify translated
suffixes, condensed/expansion duplicate IDs, spanners/barlines, stale completion,
unpainted-frame reuse and old-frame immutability. Measure finalization, index
maintenance and browser paint independently before adopting it; this is a
broader renderer/index change, not a safe rectangle-retention shortcut.

### Historical accepted snapshot (performance branch after merging `origin/main`, 2026-07-12)

| Scenario / phase                           |      p50 | Contract / status                                |
| ------------------------------------------ | -------: | ------------------------------------------------ |
| Width-neutral trusted pitch, authoritative | 13.94 ms | ✅ primary p50 ≤16.6 ms; p95 16.70 ms ≤33 ms     |
| Worker layout/RPC                          | 11.11 ms | ✅ below one frame at p50                        |
| Retained patch decode/application          |  0.53 ms | ✅ transferable buffers; SAB not justified       |
| Authoritative Canvas paint                 |  1.44 ms | ✅ retained-layer direct paint                   |
| Optimistic pitch feedback                  |  0.16 ms | ✅ immediate visual response                     |
| Width-preserving articulation              | 16.53 ms | ✅ bounded 1-cell PatchFrame scenario            |
| Local slur/spanner mutation                | 15.16 ms | ✅ `ScorePatch`; p95 18.09 ms                    |
| Note insertion                             | 34.99 ms | ✅ p50 <50 ms; p95 198.31 ms remains a tail risk |
| Structural global meter change             |   1.07 s | ✅ asynchronous fallback measured; no frame SLO  |

At that historical checkpoint the branch was synchronized with `main`. A quiet-window integrated run
meets the hard pitch p50/p95 targets, but repeated runs during sustained build,
test, and browser load measured 19–26 ms p50 while retaining identical 1-cell/
169-system engagement counters; p95 remained below 33 ms. Treat 13.94 ms as the
accepted low-load baseline, not hardware-normalized CI proof. Permanent headed scenarios now cover pitch,
accidental, articulation, note insertion, slur/spanner mutation, global meter,
and a CDP trace. Remaining performance work is concentrated in insertion tails,
actual pointer-drag automation, and structural/global latency—not the common
pitch path.

**Historical pre-plan steady-state cost** (retained for before/after context):

| Phase                                              | Cost            | Notes                                                    |
| -------------------------------------------------- | --------------- | -------------------------------------------------------- |
| Edit → paint (felt)                                | **~190 ms**     | what the user experiences for one isolated edit          |
| ↳ pure engine (`applyPatchAndLayout`)              | **~137 ms**     | the WASM layout call — the lever target                  |
| ↳ Comlink worker boundary                          | **~50 ms**      | structured-clone of the ~527 KB patch payload off-thread |
| ↳ decode + reconstruct                             | ~3 ms           | main-thread frame decode + `PatchReconstructor`          |
| JS-side (serialize, patch-build, optimistic paint) | single-digit ms | already optimized — **not** the bottleneck               |

> **Implementation update (2026-07-12):** the table above is the pre-plan
> baseline. The isolated performance branch now scopes resolve/width work to
> 1–2 of 17,340 staff/measure cells, emits one fresh + 101 reused Horizon
> systems, publishes React state after authoritative paint, applies spatial
> deltas, and provides sub-1-ms optimistic feedback. PatchFrame's retained
> system partitions now act as a coarse Horizon paint index. In a controlled
> headed production-Chrome A/B, this reduced Canvas paint p50 from 35.82 ms to
> 17.89 ms. Changed systems now also retain compact per-staff content ranges;
> systems without cross-staff events reuse independent layers on both sides of
> the edit, while cross-staff systems remain prefix-only. The representative
> native local-part probe improved from 37.0 ms to 32.8 ms
> p50 while preserving full/no-cache byte identity. Cross-system snapshots now
> prune bounds unreferenced by surviving slur/tie nodes, reducing the measured
> native slur bucket from ~8.7 ms to ~6.4 ms. MMR grouping is now shared by weak
> identity when the exact first-staff snapshot is unchanged; edits to that
> snapshot conservatively recompute. Duration histograms now update over only
> rerun measures, and ottava ranges retain identity unless their declarations
> change. This reduced the distributed native local-part probe to 20.0 ms p50;
> a quiet-window headed production-Chrome pitch run measured 28.26 ms
> authoritative p50 and 14.13 ms Canvas p50. At that checkpoint the
> authoritative 16.6 ms target remained open.
> Adjacent retained staff layers now reconstruct as contiguous runs, reducing
> the distributed native local-part probe further to 17.5 ms p50.
> Sharing each fresh system immutably between retention and PatchFrame reduced
> that probe to 15.3 ms p50. Headed telemetry now separates worker RPC from JS
> reconstruction; a representative run measured 31.29 ms worker p50 and 2.92
> ms reconstruction p50, leaving production WASM/worker layout as the main gap.
> The equivalent native chunked-Horizon workload was 27.9 ms p50, revealing a
> Horizon-only global staff-protrusion scan rather than a 2× WASM penalty.
> Retaining per-staff protrusion summaries reduced native Horizon to 24.0 ms
> p50 and headed worker p50 to 25.8–27.4 ms; a repeat headed run measured 24.08
> ms authoritative p50.
> Retaining per-staff Horizon tie-accidental maps then reduced headed worker
> p50 to 17.63 ms, with 2.18 ms reconstruction, 12.26 ms Canvas paint, and 25.0
> ms authoritative p50.
> Reusing matching measure-layout slots inside the one dirty chunk reduced
> worker compute to 13.66 ms p50 / 15.59 ms p95. Horizon sticky-overlay staff
> detection now collapses measure bounds to physical rows rather than processing
> duplicate chunk rows; a subsequent run measured about 20.9 ms authoritative
> p50.
> The sticky scan shares a command-order key across translated copies. This
> avoids rescanning an unpainted intermediate frame and lets superseded command
> arrays be collected instead of retaining a chain of old positions.
> The final hot path paints retained Horizon layers before rebuilding flattened
> compatibility arrays, defers successful-patch full MNX assembly until after
> authoritative paint, avoids a
> duplicate direct-paint selection overlay, and scans only dirty width slots
> when MMR identity proves alignment. The permanent 30-sample headed gate now
> measures **16.52 ms authoritative p50** in the final accepted full-suite run
> (13.34 ms worker, 0.58 ms retained decode/application, 1.58 ms Canvas,
> 0.34 ms command processing, 0.15 ms delta preparation), meeting the primary
> 16.6 ms contract.

**Historical diagnosis — the wall was visit-count, not visit-cost.** The flattened
34-staff workload had **17,340 measure-layouts (510 × 34)
visited on every edit, even at 100% cache reuse** — page mode with a perfect
measure cache is still ~438 ms (horizon was 1016 ms before Lever 0). The cache
spares the per-measure _recompute_; it does not spare the _visit_. You cannot
reach 16 ms by making 17,340 operations faster — you reach it by **not doing
17,340 operations.** That single fact orders the whole roadmap: the dominant
lever is **O(viewport) — stop walking the whole score per edit**; the arena
(making each surviving visit cheaper) is a multiplier on top of it, not a
substitute.

### Historical per-edit breakdown (audited 2026-07-11, release, Rhapsody warm cache)

Re-measured from the in-tree engine probes (`cargo test -p viritura-engine --lib
--release <probe> -- --ignored --nocapture --test-threads=1`) so the next steps
are triaged from data, not memory. **These numbers supersede the older felt-cost
table above for engine-internal triage.**

The editor-representative bucket path is `lever1_scoped_render_loop_probe`: a
re-justifying pitch edit with the dirty range set and B-full wholesale system
reuse ON (the live WASM defaults). On the current fixture it skips **482 systems**
(`render_hash_skips = 482`). Re-running it during the July audit measured:

| Bucket                            | ms        | Notes                                          |
| --------------------------------- | --------- | ---------------------------------------------- |
| `pass3 render loop`               | **16.0**  | the ~28 non-skipped systems on the edited page |
| `resolve_staves + mmr_grouping`   | **14.8**  | already measure-range-scoped, not staff-scoped |
| `cross_system_slurs`              | **8.1**   | global overlay on a Phase R cache miss         |
| `pass1 precompute_system_layouts` | 6.4       | parent bucket; overlaps its sub-buckets below  |
| `natural_widths`                  | 6.2       | scoped but still re-runs all staves in range   |
| `cross_system_ties`               | 3.3       | global overlay on a Phase R cache miss         |
| `precompute.fresh_build`          | 2.8       | included in `pass1`; do not sum both           |
| `slurs+ties+pages+debug`          | 1.8       |                                                |
| `precompute.reuse_move`           | **0.018** | ← retention move                               |
| `restore measures+fit`            | **0.016** | ← retention restore                            |
| `precompute.hash`                 | **0.010** | ← retention hash                               |

**Headline finding that re-orders the roadmap:** the three retention buckets
(`reuse_move` / `restore` / `precompute.hash`) — exactly what the "container /
`memcpy` retention" work below targets — are **already ~0.02 ms each** in the live
config. In the _unscoped_ baseline (reuse OFF) they were 5.5 ms + 12.3 ms + 2.1 ms;
**B-full wholesale system reuse (shipped, live) already collapsed that ~20 ms of
per-measure `HashMap` churn to ~0.05 ms.** So the doc's previously-stated "~7 ms/
edit `HashMap` churn" prize for the container arena **is already captured** — the
container slice/`memcpy` work is **no longer the highest-value next step**.

Two other audited facts:

- **The previously-reported full-relayout spikes were a probe bug, not an engine
  result.** The old `perf_split_rhapsody_scoped` never edited the score and used
  dirty indices `0,100,…,700`; Rhapsody has ~510 measures, so 600/700 manufactured
  the `17,340` full-span fallbacks and the **206.8 ms** p50. The corrected probe
  performs 20 real note edits evenly across valid pitched measures, enables the
  live cache defaults. Repeated audited runs measured **~63–77 ms p50**
  (62.9 ms on the latest integrated production build) with a stable resolved span of
  **34 / 17,340 (0.2%) on all 20 iterations**. There is no measured scope-collapse
  priority at present.
- **Cross-system overlay is the largest un-scoped engine cost** (~11.4 ms =
  8.1 slurs + 3.3 ties in the latest integrated run), because it is O(all spanner
  events) on a cache miss and is
  not part of the per-system clean-skip. This is the deferred "cross-system scan
  scoping" item (Lever 1 §remaining), now empirically the top arena-adjacent lever.

### Route to a 16.6 ms frame (July 2026 architecture decision)

The browser and Rust→WASM boundary are **not** the fundamental blocker. On the
same current score/edit, native release layout is ~63 ms and direct production
WASM patch layout is ~70–80 ms: WASM costs margin, not the 4–5× gap. Patch output
already transfers zero-copy. The remaining cost is chiefly granularity:

- the patch carries changed **parts**, but the engine collapses that to one
  measure range and resolves the dirty measure on all 34 flat staves;
- one fresh render segment is an entire system (all staves), so a one-staff note
  edit generates/decodes/reconstructs hundreds of KB;
- cross-system spanners are globally collected/rendered on a cache miss;
- the main-thread spatial index is rebuilt as one global structure (immediate in
  Engrave mode);
- page/system/chunk propagation is cache-based but not a first-class dependency
  frontier. A width-changing horizon edit can shift cumulative chunk boundaries
  and make all 42 chunks fresh (~500 ms / ~43 MB), while a width-preserving edit
  stays at 1 fresh + 41 reused (~80–90 ms p95).

#### Staff count vs. score length (measured scale matrix)

A temporary native-release matrix used the same Rhapsody model, live cache
defaults, and repeated real pitch edits while varying full-score/part view and
truncating the single-part score. The probe was removed after measurement:

| View                                   | Measures |          p50 |  p95/max |
| -------------------------------------- | -------: | -----------: | -------: |
| Full score (33 parts, ~34 flat staves) |      510 | **72.49 ms** | 83.52 ms |
| Single part                            |      510 |  **1.27 ms** |  1.46 ms |
| Single part                            |      256 |      0.98 ms |  1.16 ms |
| Single part                            |      128 |      0.53 ms |  0.72 ms |
| Single part                            |       64 |      0.37 ms |  0.51 ms |

The primary scale boundary is therefore **staff count and cross-staff/system
aggregation**, not length alone. Length is still visible (the single-part path
grows roughly with measure count) because resolved vectors are whole-score
snapshots and natural-width setup scans global durations/ottavas/clef unions, but
its absolute cost is small for one staff. The full score is ~57× slower than the
same 510-measure single-part view.

Tick-range invalidation helps the **length axis**: it gives precise carried-state
and spanner interval boundaries and supports stable reconvergence. It
does not fix orchestral scaling if every staff still processes that tick range.
The required unit is a 2-D dirty rectangle: **tick/measure range × affected
part/staff set**, with dependency flags for horizontal, vertical, spanner, and
structural propagation.

Horizon chunking currently optimizes only the **horizontal/length axis**. Each
chunk still contains every staff; all-staff resolve/width setup and global
spanner work remain. Its cumulative-width chunk boundaries also make the length
partition unstable under a local width change, explaining the all-42-fresh tail.

This is analogous to a game/physics engine whose broad-phase and component
storage exist, but whose dirty island is still the whole scene layer. The route
is a persistent, versioned layout/render graph—not more micro-optimization of
the current all-staff/system passes:

1. **2-D dirty region (measure × part/staff).** Preserve the existing
   `partMeasures` set through the WASM patch parser into `LayoutCache`, map parts
   to `FlatStaff` sources, and re-resolve/recompute widths only for intersecting
   staves. Global-measure/layout changes still mark all staves. Share immutable
   resolved-staff snapshots between the current pass and cache (for example
   `Arc<[ResolvedMeasure]>`) so the current `resolved_mut.clone()` does not copy
   every staff's 510-measure vector each edit. The current 34-cell resolve span
   should become 1–2 cells for a normal part edit. **First implementation
   target:** resolve + natural-width work from ~21 ms to <3 ms.
2. **Persistent render layers, not whole-system fresh segments.** Split each
   system into stable layers: substrate/system furniture, per-staff music,
   system objects, and spanner layers. Patch-frame v3 should upsert/remove layer
   handles and apply transform-only placements. A note edit re-renders one staff
   layer; vertical reflow translates downstream layers without regenerating
   commands. Keep the spatial index per layer and update/translate only changed
   entries. **Target:** render + decode/reconstruct + spatial update <5 ms and a
   normal patch in tens, not hundreds, of KB.
3. **Dependency/frontier propagation.** Persist measure→system→page membership.
   Start at the dirty system and propagate until system membership and the page's
   ending measure/vertical metrics match the previous layout, then reuse the
   untouched suffix. Anchor horizon chunks to stable measure/tick ranges (or use
   the same reconvergence frontier) so one local width change cannot repartition
   every downstream chunk.
4. **Indexed spanner dependencies.** Add an event/tick interval index plus
   event→spanner and spanner→source/target-system adjacency. Rebuild only
   spanners touching dirty systems; store overlay segments per spanner/system
   pair. This is the notation equivalent of physics broad-phase/island solving.
5. **Parallelism and shared memory only after scoping.** Independent affected
   staves/layers are suitable for WASM threads once COOP/COEP is deployed, but
   threading an O(all-staves) pass is secondary to making it O(affected staves).
   `SharedArrayBuffer` can remove the last copy/object-decode costs, but a small
   layer delta may make SAB unnecessary for the common edit.

The required model is a **stability frontier**: begin partial page layout at the
affected system, include one earlier measure for carried state, and stop once
system/page membership reconverges with the retained layout. Viritura's content
hashes, worker, EventArena, and patch frames are good foundations; the next step
is finer dependency granularity.

Whole-system signature reuse requires a complete content signature. Multimeasure
rest starts can lack natural-width cache hashes; an incomplete signature must
fall back to per-measure validation, not authorize reuse of later measures in
that system. This applies to paged parts and chunked Horizon alike, including
slur add/remove and manual dynamic-position edits that do not change note widths.

Do not promise every operation a final globally-correct frame in 16.6 ms. Use
three SLO classes:

| Edit class                                             |                 Visual response |    Authoritative layout target |
| ------------------------------------------------------ | ------------------------------: | -----------------------------: |
| Pitch/accidental/articulation/local drag               |        ≤16.6 ms p50, ≤33 ms p95 |                   ≤16.6 ms p50 |
| Width-changing note/duration insertion                 | optimistic local layer ≤16.6 ms |   ≤50 ms p50; bounded frontier |
| Structural/global changes (meter/layout/part topology) |           UI remains responsive | asynchronous, no 16 ms promise |

For hard edits, render the changed notation immediately in an optimistic overlay
using prior system geometry, then reconcile when the worker's authoritative
layout arrives. This is the same multi-rate model used by game engines: input and
render stay at frame rate while a larger constraint island settles separately.

### No-reflow scaling check

Run `cargo test --release --manifest-path engine/Cargo.toml -p viritura-engine --lib perf_no_reflow_local_edit_scaling -- --ignored --nocapture --test-threads=1`
from the repository root. This repeats the same pitch and articulation edits at
24, 72, and 240 measures in Page and Horizon. It verifies unchanged measure
placement and compares reconstructed ink and hit geometry against cold layout.
It reports resolved cells, width cells, and fresh systems separately; reusing
ink is not evidence that resolution is bounded.

The first release run passed all 12 placement and cold-frame comparisons. In
both views and for both edits, resolved cells grew from 24 to 72 to 240,
while width work stayed at two cells and fresh ink stayed at one system.
These counts isolate a score-length dependency even on a fixture with only
one staff and no reflow.

Repeat courtesy dependencies use a retained graph of performed predecessors
and successors. A local edit re-resolves the edited cells and visits their
playback successors only if the outgoing accidental state changed. Each
visited successor considers all of its performed predecessors, so backward
repeat returns and alternate endings work without scanning the full staff
for courtesy changes. If written boundary state or repeat signature inputs
change, the resolver uses the full pass instead. Repeat signature inputs are a
bar's clefs and staff meters; measure repeats, instrument changes, harp pedals
and condensing overrides also use the full pass because other bars project from
them. Other bar content, such as dynamics, text, ottavas, beams and pedals,
stays local, and the staff's ottava ranges are rebuilt only when an edit
changes them. Condensing still uses its full-staff pass.

`repeat_navigation_edits_resolve_in_proportion_to_the_edit` guards this in CI.
It applies pitch, articulation, dynamic, ottava and undo edits to two-staff
scores with repeats, endings, and D.S. al coda at 24, 72, and 240 bars in Page,
Horizon, and galley views. Each frame must match cold layout, and the resolved
cell counts must stay between one and three and be identical at every length.

The probe now asserts two resolved cells for its pitch edit and one for its
articulation edit at every score length. All 12 comparisons pass with the
graph. Four sampled Rhapsody edits also matched cold layout in both modes,
resolving 1, 3, 3, and 2 cells, respectively. These counts cover measure
resolution, not all work: a distant changed courtesy can widen the downstream
layout invalidation range.

Staff meter states depend only on staff meter declarations and global meters,
so the score setup retains them per staff; a staff meter change alters staff
topology and rebuilds the setup. Scoped resolves keep a per-staff index of
event positions and barline-crossing beams, refresh it for rewritten measures
only, and re-evaluate just the crossing groups. The `meterStateMeasures` and
`beamAttachMeasures` layout metrics count both walks so profiling can show
they stay bounded; the first scoped edit on a staff still builds its beam
index from every measure.

On the production Chrome Rhapsody run, the same trusted edits went from 510
resolved cells to two for pitch and one for articulation, with two width cells
and one fresh system. The browser suite still failed separate staff-reuse and
latency gates; bounded resolution alone did not establish the latency target.

Horizon reuses its chunk membership before attempting to compute a replacement
plan, and skips authored page-break lookups and tempo line fitting. When the
cross-system overlay misses its cache, stitched slurs query an x-sorted
per-staff index for intervening events instead of scanning the score for each
curve. The index is built once per pass, not once per slur. The overlay still
invalidates as a whole; caching individual curves by endpoint and collision
dependencies is separate from bounding the obstacle query.

A native release Rhapsody experiment ran the first four Horizon edits in
control, forced reuse, forced reuse, control order. Control medians were
151.8 and 157.0 ms; forced reuse medians were 127.5 and 120.7 ms. The
test-only `PROBE_REUSE_STALE_OVERLAY` switch deliberately ignores overlay
invalidation and cannot be used with the cold oracle. It measures the
benefit of bypassing the full rebuild, not a shippable latency gain. A
prototype that cached only individual automatic Horizon slur fits matched
the cold oracle but measured 150.8 and 157.9 ms, within the control range.
It was removed: it still gathered dependencies and rebuilt the overlay.

The Horizon seam-slur cache now checks the resolved endpoints, a range
fingerprint of intervening staff events, and the overlapping tie bands before
collecting obstacles. It retains the command, curve handles, and hit band
together. The release probe reports curves reused and rebuilt;
`PROBE_NO_STITCHED_CURVE_CACHE=1` disables just this cache for a paired control.
Endpoint collection, tie rendering, and dependent-marking placement still run
across the overlay. Page-mode curve reuse is not part of this cache.
On the same-binary Rhapsody control, the first four edits reused all 76 seam
slurs. Native median layout was 84.9–85.0 ms with the cache and 87.1–89.1 ms
without it. A six-edit cold oracle matched ink and hit geometry throughout;
one edit with a global geometry change correctly rebuilt all 76 curves.

On four cache-hit edits, preparing the score-wide scratch geometry still took
9–11 ms and publishing dependent-marking shifts took 10–11 ms. Endpoint
compaction took about 2 ms and the tie pass about 1 ms. The broad
`cross_system_curves` timer includes scratch preparation, so it must not be
read as curve-solving time. The patch path now indexes dependent IDs and
collision shapes once per retained segment. It routes current shifts through
that compact index and republishes only when a segment's shifts change or
disappear. Scratch assembly uses only dependent shapes on an overlay hit,
dependent shapes and tie bands for a stitched Horizon miss, and the full
collision shape set for a paged miss.
The next native run of the same four Rhapsody edits measured 67.1 ms median
in Horizon, versus 84.5 ms in the prior run, with scratch assembly down to
2–3 ms. The Page run measured 89.5 ms median; it still spent 10–11 ms on
scratch assembly on overlay misses. Both runs matched the cold oracle.

With scoped dependent-marking collection and deferred clef and render setup,
the same native cold-oracle probe measured 59.9 ms median in Horizon and
81.8 ms in Page (previous runs: 67.1 and 89.5 ms). The eight edited
frames matched cold layout, including hit geometry. System preparation
still took approximately 14–17 ms, and paged scratch assembly 10–14 ms;
the remaining work is not bounded by the current local-edit path.

The cost recorded above as publishing dependent-marking shifts was mostly the
cross-system dependent solve, which replayed every retained segment and every
slur-dependent marking in the score on each edit. The layout cache now retains
that solve. A local edit replays only the segments whose geometry, hash, or
offset changed, plus the markings their slur bands can reach, in the original
visit order so per-ID shift merging is unchanged. Publishing walks only the
replayed owners through the ID-to-holder index. Any change to the segment
prefix, or a non-patch layout, falls back to a full solve.
`test_dependent_solve.rs` checks Page, editor Page, Horizon, and galley against
cold layout and bounds the replayed segments and markings at 24, 72, and 240
bars. An edit that changes a system's height can still move later
systems vertically, and every moved segment is then replayed.

Pedal continuations that cross a system break no longer add every system's
measure bounds to the patch scratch context. On a scoped patch, the layout
cache keeps each continuation's rendered segment, keyed by the pedal, the
engraving metrics, and the order hash and placement of each system it spans.
A matching key replays the stored segment. A changed key renders that pedal
against the bounds of only its own systems. Enumerating pedals and mapping
measures to systems are still linear in the score, but no geometry work is.
`test_pedal_context.rs` checks editor Page, 816 Page, and Horizon against cold
layout and bounds the systems given pedal context and the pedals re-rendered
at 24, 72, and 240 bars.

Cross-system dependency compaction and the cross-system slur plan are
incremental per system block. Compaction keeps a reference-counted keep index
(slur, glissando and tie targets, tie notes and slur context) with one record
per retained block. A pass withdraws the sources of departed and re-collected
blocks and adds the fresh ones. It filters only those blocks, plus retained
blocks holding a predicate element that was released. Unchanged blocks keep
their filtered data. The slur plan keeps per-system records keyed by system
index: a tie and event occurrence graph, each authored slur's resolution and
the ids that resolution read. A system whose compaction planning hash changed
is re-indexed, and only its slurs and the slurs that read one of its ids are
re-resolved. A pitch edit produces a new render key but the same planning
hash, so it replans nothing. When more than half of the blocks changed, both
structures rebuild from empty instead of withdrawing blocks one by one, and
slur context is recomputed only for ids that are slur targets.
`dependency_rebuild_fallback_matches_fresh_layout` checks the rebuild pass,
and the per-block passes after it, against cold layout. Each block's planning hash
(`SlurPlanMemo.blocks: Option<Vec<CompactedBlock { system_idx, events, plan }>>`)
is the seam between the two. Untracked layouts (no cache, blocks without
distinct retained keys, or blocks not in system order) fall back to the full
filter and full plan. `insertion_spanner_bounds_stop_at_dependency_frontier`
in `test_perf_split.rs` checks Page and Horizon against cold layout. It keeps
the systems rebuilt, contexts cleared, events compacted and slur entries
planned equal at 24, 72 and 240 bars across pitch, slur retarget, distant
slur and tie edits. Still linear in the score: materializing the plan
(O(blocks + planned cross-system slurs)), keying every planned paged slur,
building the Horizon stitched-span index, and copying a re-collected system's
slur bounds.
On the Page browser configuration of the native Rhapsody insertion probe
(24 edits on a contended shared host, so diagnostic only), main and this
change ran alternately three times each. Per run, the 22 edits that re-render
one to five systems spent 15.1 ms in total on compaction (main: 60.3 ms) and
3.6 ms on slur planning (main: 38.7 ms). On main, each miss cost 3-7 ms of
compaction and 6-9 ms of planning. The two reflow edits that re-render 34 and
131 systems take the rebuild path and stay at parity with main: medians of
9.1 and 23.8 ms of compaction (main: 6.9 and 28.1 ms) and 4.5 and 8.2 ms of
planning (main: 4.8 and 7.5 ms), within run-to-run noise.

Three further pass-3 costs grew with the number of systems on a local edit.
Fresh-system chrome resolved instrument labels by walking every earlier
instrument change for each fresh system; score setup now records label
epochs (the measures where any part's displayed name can change), and the
render loop looks up the epoch for each system once
(`test_instrument_changes.rs` bounds the label resolutions). The
start-of-measure clef-change set was rebuilt from every resolved cell of every
shown staff; the layout cache now keeps a per-staff clef-change index and
rescans only the cells inside the classified dirty region, widened to the
measures the resolver rewrote, so clefs restated where a repeat returns stay
current (`test_signatures.rs` holds a pitch edit's rescan flat at 24, 72 and
240 bars; adding or removing a clef carries clef state to the end of the score
and rescans as far as the resolver walks). The retained cross-system slur
event and tie-note lists were cloned in full for every reused system; the
cache now stores the post-compaction range of each system block and moves an
unchanged block, rather than cloning it, when the system is reused at the
same offset (`test_dependent_solve.rs` bounds the cloned items at 24, 72 and
240 bars and compares against cold layout or a same-partition fresh Horizon
cache). On a contended shared host, the native Rhapsody probe's median
`pass3 render loop` fell from about 10 to 4 ms in browser Page, 9 to 3 ms in
816 Page, and 11 to 8 ms in Horizon; these are diagnostics, not production
latency.

Four more curve-pass costs were proportional to the score. The cross-system
tie pass rebuilt an id and target map over every tie note; each retained
system now carries an offset-independent tie summary (its note ids, non-l.v.
targets and outgoing ties), and the layout cache keeps an index of these
summaries that it updates only for blocks whose retained data changed, so the
pass looks up just the outgoing ties (`test_ties.rs` bounds the summarised
notes at 24, 72 and 240 bars against cold Page and same-partition Horizon).
A scoped paged edit pass, which both reuses and re-renders systems, no longer
hashes or stores the cross-system overlay: its signature covers every
system's render identity, so it always missed, and the paged curve cache
already replays unchanged broken slurs. Cold and unchanged passes still hash,
reuse and store it. Horizon ottava and volta output kept one key per staff
that was rebuilt from every measure on every pass; each staff now also stores
a per-chunk stamp (render identity, position, measure outline and ottava
presence), and a pass rescans only chunks whose stamp moved, reusing the
staff's output when those chunks are outside the spanners' reach and hold no
ottava (`test_ottava.rs` bounds the scanned measures at 24, 72 and 240 bars).
Capturing a re-rendered system's slur bounds filtered the whole score's bounds
map; it now looks up the system's own staff keys. On a contended shared host
the native Rhapsody probe's median `cross_system_curves` fell from about 5.5
to 4.1 ms in 816 Page, 4.2 to 2.9 ms in Horizon and 2.6 to 1.8 ms in browser
Page. Still open: Page still renders every cross-system tie on each edit, paged
slur keying visits every broken slur and tie shape, a reused Horizon staff
spanner segment is cloned in full, and Horizon fresh staff content dominates
the remaining Horizon render loop.

Publishing cross-system marking shifts compares against the offsets carried by
the client's last fresh segment. A rigid move can introduce floating-point
noise in the shift solve, so changes within the existing `1e-9` geometry
tolerance do not republish a whole segment. Added or removed shifts and
material placement changes still republish it. The Rhapsody accidental
regression checks that the edited chunk and its courtesy-accidental neighbor
do not force distant chunks to be republished, using a cold layout with the
same chunk partition as the oracle.

On the rebuilt production Chrome preview, 30 trusted edits per scenario
measured 101.7/127.4 ms p50/p95 input to authoritative pitch paint and
92.9/114.6 ms for articulation. Worker RPC medians were 52.7 and 53.4 ms;
base canvas paint medians were 13.3 and 14.8 ms. Both scenarios still failed
their overall benchmark gates (pitch staff-content reuse, articulation
latency). The prior articulation run measured 107.4/133.8 ms; the prior
pitch run timed out, so it provides no paired pitch timing. Production
timings after #744 to #758 are in the
[December edit-pipeline record](performance-records/2026-12-edit-pipeline.md#follow-up-744-to-758).

For browser acceptance, also hold the visible area and staff count fixed and
measure input to authoritative canvas paint and the first subsequent hit test.
The native probe cannot establish either browser latency or bounded work in
frame publication and hit testing.

Paged broken slurs replay from a cache keyed by what their pieces read:
their systems' render identities and bounds, and the identities of system
and cross-system tie shapes in their staff bands. Keying fingerprints each
tie shape from its fields, without formatting it, and reads staff
membership from compaction's per-system planning hash instead of hashing
every kept event on each piece staff. Keying still visits every broken slur
and tie shape once per pass, in proportion to the tie pass itself. A
24/72/240-bar count guard keeps the slurs emitted, the context shapes, the
formatted shapes and the hashed members flat. The `curves.*` splits under
`PROBE_TIMING` separate key planning (`curves.slurs.paged_keys.*`), system
identities, the pedal scan, context scoping, the overlay hash and tie
appending from the remainder of `cross_system_curves`.

---

## What exists today (shipped architecture)

### Engine & rendering pipeline

- **Rust → WASM layout engine** (`engine/viritura-engine`, `engine/viritura-wasm`).
  Single-threaded today.
- **`CachedLayoutEngine`** — measure-id-keyed layout cache; a single-measure edit
  re-lays-out only the touched measure(s) and reuses the rest.
- **Binary display list** — the engine emits a tagged `Float32Array` of render
  commands (`render/binary.rs`), not direct canvas calls. Commands: `DrawGlyph`,
  `DrawLine`, `DrawBezier`, `DrawText`, `SetColor`, `PushClip`/`PopClip`. Compact,
  parse-free on the JS side, transferable (one copy per pass; a
  `SharedArrayBuffer`-backed buffer is planned for the cross-origin-isolated app
  origin — see Roadmap §Lever 3).
- **Glyph atlas** (`glyphAtlas.ts`) — pre-rasterizes the common SMuFL set per zoom
  level. **5-page OffscreenCanvas page cache** (`pageCache.ts`) with a sliding
  window + virtual scrolling.

### Per-edit retention (the patch-frame path)

This is the machinery that makes a one-measure edit _not_ re-emit the whole
display list:

- **Patch frames.** A patch-enabled layout pass produces a delta: per-system
  segments tagged `Fresh { segment }` or `Reuse { prev_index, dy }`. The
  main-thread **`PatchReconstructor`** holds the prior segments and reassembles
  the frame by reference — fresh systems are decoded, reused systems are
  referenced and shifted by a single `dy` scalar.
- **Two backends, both on the patch path.** The default **worker backend**
  (Comlink-wrapped `DedicatedWorker`) calls
  `engineApplyPatchAndLayoutPatchFrameBinary` → `Comlink.transfer` (zero-copy) →
  main-thread `decodeFrame` + reconstructor. The **main-thread fallback**
  (`makeMainThreadBackend`, used only if the worker fails to init) routes through
  the same decode + reconstructor. (The patch path is bypassed only when the
  geometry-debug sidecar `emitLayoutDebug` is on — a deliberate degradation for
  the debug overlay, never the perf HUD.)
- **Layout coalescer** (`layoutCoalescer.ts`) — the single layout worker processes
  edits FIFO, so fast typing builds a queue. The coalescer keeps **one in-flight +
  one pending** request, dropping stale intermediates: a fast burst settles in
  ~2–3 computes instead of N serial ones, and the final paint reflects the latest
  model. (A trailing-edge drain guarantees the last edit always lays out.) The
  `mnxJson` fallback effect defers to the coalescer whenever it's registered, so
  held edits don't leak into uncoalesced full relayouts.
- **Generation-safe reset.** Worker RPCs are not cancellable. `LayoutCoalescer`
  tags each dispatch with a reset generation so an old document's completion
  cannot mark a newer generation idle or drain its pending request concurrently;
  the paint path also re-checks currency after `await` and suppresses stale
  display-list/spatial-index commits.

### Cache correctness invariants

- **Score setup identity.** ID maps, flattened staves and groups, authored
  systems, multimeasure-rest maps, and instrument regions are reused only when
  the structural score identity matches and every replaced part measure has
  been classified. Unknown changes rebuild setup and invalidate layout
  products if the derived topology differs. Instrument-change and
  staff-meter edits also rebuild staff topology.
- **Instrument-label margins.** Auto-flow caches the first-system and
  subsequent-system gutters under the retained setup identity, instrument
  timeline salt, name-display policy, resolved staff-label text style, and
  spatium. Ordinary note edits skip label snapshots and text measurement;
  structural, instrument, policy, and style changes remeasure the gutters.
- **Score dependency facts.** Each auto-flow edit gathers the instrument
  state, repeat-glissando state, label and ending fingerprints, paged ottava
  ranges, and lyric dependencies once and hands them to resolve, render
  retention, and system extras. Label, ending, and instrument-change-index
  facts are retained while the score setup is reused; paged ottava ranges are
  rescanned only when a classified patch changes ottavas. The ending
  fingerprint and label change indices are memoized on the score setup, so
  authored-system retention and label-margin measurement read the same values
  instead of rescanning. Spanner topology is
  combined from per-cell summaries stored beside the cached resolved cells.
  Resolve re-summarises only the cells it rewrites, and the score combination
  replaces only those cells' contributions.
- **System extras index reuse.** Page and Horizon reuse a clean system's
  extras (staff protrusion and system height) by prior index when the
  score-global extras knobs and the system's pass-1 layout signature both
  match the stored entry. Page extras render against the whole score, so the
  knobs include the paged ottava, ending, and lyric extender salt from the
  dependency facts; a salt change sends every system back through the
  content-hash signature. On the 20-edit Rhapsody probe the salt never
  changed, and each edit rehashed 1 or 2 systems instead of all 134 (editor
  Page) or 504 (816 px). `local_edit_rehashes_constant_system_extras_across_score_lengths`
  checks that the rehash count is identical at 24, 72, and 240 bars.
- **Lyric dependency retention.** The lyric dependency (fingerprint plus a
  per-staff index of resolved extender spans) is built once per layout and
  retained under the score setup across classified part-measure edits that
  leave every lyric input unchanged (`ScorePatchChanges::lyrics`). Such an edit
  collects no score events and scans no part for lyrics, and extender
  rendering reads the span index instead of collecting every score event per
  rendered staff. `test_lyric_dependency_is_retained_across_classified_edits`
  checks both counters and compares each edit with a cold layout.
- **Lyric presence memo.** Each rendered staff checks whether its part
  carries lyric lines before collecting extender context. A layout pass
  memoizes that answer per part (`LyricPresenceScope`), so the whole-part scan
  runs at most once per part per layout instead of once per rendered staff.
  Paged ottava rendering builds the measure-ID index only when a staff
  reaches an ottava.
- **Incoming continuation index.** Each system start reserves room for a slur
  or tie that arrives from an earlier measure. Each resolved staff retains an
  index of target IDs and source measures (`IncomingContinuations`): a full
  resolve indexes each measure once, and a scoped edit reindexes only the
  rewritten measures. Pass 1 hashes the indexed opening padding and reuses it
  in the spacing solver. When a retained index is unavailable, its pass-local
  index extends only as systems advance.
  `incoming_continuations_scan_each_measure_once_per_layout` guards cold scans,
  and `incoming_continuation_reindexing_is_flat_in_score_length` guards local
  edits.
- **Patch-dependent validity.** Instrument timelines are retained across
  ordinary part-measure edits, but changed timelines invalidate layout products.
  Advance-reminder anchors are fingerprinted per part, because each reads only
  the global measures and its own part. They are retained under the score setup
  and recomputed only for the parts a classified patch touches; each part's
  notes are walked once for all of its reminders. Authored systems cache each
  displayed part's timeline independently so changing visible staves does not
  require rehashing unchanged parts.
  Repeat-glissando routes are recomputed once when a patch may affect them and
  reused otherwise. Failed partial patches invalidate the retained layout
  cache.
- **Exact config identity.** `LayoutCache::check_config` compares a complete
  `LayoutConfig` snapshot, not a hand-maintained subset hash. The former hash
  covered only 25 of 70 fields and could retain stale geometry after changes to
  slur/tie settings, text styles, placement metrics, page-turn policy, or horizon
  chunking.
- **Phase R global overlay.** The cache stores only expensive cross-system
  slur/tie commands. Page-turn hints are rendered fresh exactly once (the former
  combined cache could append old hints and then render current hints again).
  Identity reuses the ordered per-system render hashes + absolute system Y +
  slur bounds + seam mode, avoiding a duplicate O(all-events) signature walk
  while covering the same complete content/geometry inputs as segment retention.

### RangeScope — per-pass dirty-range scoping (Lever 1, "cheap half")

Every front-half pass already skips the per-measure _recompute_ outside the
patch's dirty range; the toggles live on `LayoutCache::range_scope`
(`engine/viritura-engine/src/layout/cache.rs`). The WASM `LayoutEngine` ships
with:

| Toggle              | Default | Pass                                                                                                                                               |
| ------------------- | ------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `scoped_resolve`    | **ON**  | `resolve_staves` — reuse prefix, re-run dirty span, splice suffix once carried clef/key/time fingerprint reconverges (~1–2 measures past the edit) |
| `scoped_precompute` | **ON**  | `natural_widths` + `precompute_system_layouts` — trust cached width / system spacing outside the dirty range                                       |
| `scoped_breaks`     | OFF     | break planner is trivially cheap (~0.03 ms); not worth scoping                                                                                     |

A `|dirty| > K` guard (K = 16 measures, `DEFAULT_RANGE_SCOPE_K`) falls back to a
full layout for pathological edits (meter change, structural insert).

### Lever 0 — horizon retention (shipped + live)

Horizon (continuous/galley) mode used to run **zero** retention — every edit
re-laid the whole score (1016 ms). Three changes fixed it: (0a) **stitched
chunking** splits the galley into retention-sized chunks so per-system reuse has
units to reuse; (0b) a **constant galley vertical offset** replaces the
content-derived global `fit_unpaged_bounds` translate; (0c) **patch frames in
chunked horizon** ship the offset as a `galley_offset_y` scalar applied by the
reconstructor. Result: horizon **1016 → ~72 ms** (now slightly faster than page
mode). Live in the editor.

### Lever 1 — per-region clean-system skip (shipped)

The render loop used to do O(all-systems) work every edit even when one system
was fresh. The clean-system skip removes that:

- **Break-plan stability proof.** Hash the system-break membership (which measures
  land in which system). Stitched Horizon can retain that membership even when
  widths change and downstream chunks move. Clean chunks can reuse their prior
  `render_hash` and publish a translation. Tie-accidental changes invalidate the
  chunks that contain their targets; spanner topology changes still refresh
  cross-system geometry.
- **Per-system staff-offset reuse.** The dominant render-loop cost was
  `compute_staff_y_offsets_for_system` (an O(staves × measures) protrusion scan)
  run for _every_ system. Each system's staff offsets are cached _relative_ to its
  base; a clean system reconstructs them as `rel + sys_y_base` and skips the scan.
- **Per-page justification scoping.** A height-changing edit (growing ledger lines)
  re-justifies the edited system's _page_. Stability is split into a **global** part
  (break membership + margins) and a **per-system** part (each system's own
  `(justified_gap, intra_clearance)`, compared individually). Systems on unaffected
  pages keep byte-identical gaps and stay skippable. **Measured: render loop
  54 → 20 ms** on a re-justifying pitch edit (489 of ~510 systems skipped), the
  most common edit type.

All of the above is gated by the `lever1_*` byte-identity oracles (non-vacuous
skip + byte-identical to a from-scratch layout).

### Lever 2 — SoA arena foundation (reader/mutator migration complete)

The arena migration replaces the deep `Clone`/alloc of the nested
`MeasureLayout → VoiceLayout → EventLayout → NoteLayout` tree with flat columnar
buffers. _(Historical note: this was originally motivated by per-measure
`HashMap` churn dominating the per-edit floor; the 2026-06-07 re-measurement
shows B-full wholesale system reuse already drove that churn to ~0.05 ms, so the
remaining payoff is render-path cache locality and unblocking the SAB boundary,
not the retention buckets.)_

- **`EventArena`** (`layout/arena.rs`) — `VoiceLayout.events` is now struct-of-arrays
  (flat per-event scalar buffers + a CSR offset table for the per-note arrays).
  Measure placement updates the arena's X origin without repeatedly translating
  the event coordinates. Within-measure beams use those local coordinates to
  compute their slope and stem tips before placing the ink. The model `Event`
  payload and grace-note vectors remain parallel
  AoS columns, and a limited set of complex readers (beams, tuplets, fermatas,
  bbox compatibility paths, the multi-voice rest-conflict solver) still call
  `to_event_layout`/`to_events`; the hot `render_event` path does not.
- **Reader/mutator migration (complete).** _Every_ production reader and mutator
  now goes through the arena directly — there are zero `events_vec()` /
  `with_events_mut` calls left in shipping code. Notes-only loops use the scalar
  accessors (`x(i)`, `event(i)`, `stem_up(i)`, `beat_position(i)`,
  `note_positions(i)`); the few sites that must hand a whole `&EventLayout` to a
  helper use the single-event `EventArena::to_event_layout(i)` materializer (drops
  the per-voice whole-vector clone while keeping helper signatures). Migrated:
  glissando, hairpins, pedals, volta, lyrics, tremolos, beams (incl. cross-barline
  and grace), ties, tuplets, fingerings, fermatas/trills/ornaments, arpeggios,
  articulation bbox, tie-accidental map, the slur/tie collectors
  (`collect_global_slur_events`, `collect_global_tie_notes`,
  `build_slur_event_obstacle_maps`, `compute_slur_role_map`,
  `compute_slur_nest_depths`, `build_event_tie_chains`), the dynamics/expression/
  tempo skyline scans in `render_annotations`, the bbox event-walk in
  `render_geometry/helpers`, the measure-layout read scans, and the **main
  `render_measure` event render loop**. Per-measure **mutation** passes
  (notehead-share x-shift, stem normalization, mid-clef shift, cross-staff
  reposition, covered-rest suppression, the multi-voice rest-conflict solver)
  write in place via the index-based setters (`set_x`, `set_stem_up`,
  `event_mut`, …) instead of the clone-mutate-`from_events`-rebuild roundtrip.
- **Transitional API removed.** `with_events_mut` is deleted; `events_vec()` is now
  `#[cfg(test)]`-only (AoS-style test assertions) and is no longer part of the
  shipping API surface. Verified by a release lib build that has zero dependency on
  it.
- **B-full per-system wholesale reuse** (`set_system_layout_reuse`, wired live) —
  a clean system is moved back in _whole_ (one move + uniform x-translate) instead
  of a per-measure `HashMap::remove` + struct rebuild.
- **Cheap cross-system alloc scoping** — the cross-system slur/tie passes scope
  their `idx_map`/`note_map` to referenced targets instead of all ~95K events.

Validated throughout by the **byte-identity oracle** (full engine suite green at
every step — 1276 tests; the `system_layout_reuse_byte_identical_and_non_vacuous`
oracle proves wholesale reuse is byte-for-byte the per-measure path) and a clean
shipping WASM build.

> **Note on leverage.** This foundation is a _cold-load_ win (it makes each
> surviving per-measure visit cheaper / alloc-free) but is **not** the per-edit
> steady-state win on its own — the clean-system skips (Lever 1) already keep the
> render path off most systems. The container `memcpy` retention it was meant to
> unblock targets a bucket the 2026-06-07 re-measurement shows is already ~0.02 ms
> (see the per-edit breakdown), so that follow-on is now deprioritized.

**Shipped this campaign (engine, all byte-identical, on `main`):**

- Reader/mutator migration off `events_vec()`/`with_events_mut`; `with_events_mut`
  deleted; `events_vec()` gated `#[cfg(test)]` (commits through `3ae1ab3e`).
- `render_event` deep migration — `render_event`, `render_accidentals_stacked`,
  `render_articulations` (+ sub-helpers), `render_tremolo` take
  `(events: &EventArena, ei)`; `render_measure` loop drops the per-voice
  `Vec<EventLayout>` (`9184fe00`).
- `Rc<str>` ids on `GlobalSlurEvent`/`GlobalTieNote` so the per-edit retention
  clone (`splice_retained_slur_data`) is a refcount bump (`5642b12e`).
- Non-vacuous byte-identity oracle for the cross-system spanner retention path,
  `cross_system_spanner_retention_is_byte_identical` (`0085acca`) — the safety net
  for any future id-representation change (incl. `u32` interning).

**Reproduce the measurements** (from a clean checkout; the live editor config is
`page_width: Some(816.0)`, B-full reuse + scoped resolve/precompute ON):

```
cd engine
cargo test -p viritura-engine --lib --release lever1_scoped_render_loop_probe \
  -- --ignored --nocapture --test-threads=1   # editor-representative bucket breakdown
cargo test -p viritura-engine --lib --release perf_split_rhapsody_scoped \
  -- --ignored --nocapture --test-threads=1   # wall p50 + resolved-span fallback trace
cargo test -p viritura-engine --lib --release precompute_sub_timing_probe \
  -- --ignored --nocapture --test-threads=1   # reuse OFF vs ON, unscoped worst case
```

If `main` is mid-edit by another agent and won't compile, measure against the last
green commit in a throwaway worktree: `git worktree add --detach ../perf <sha>`.

---

## The lever roadmap (what's left)

The original Lever 0–3 sequence and July priority list below are implementation
history. Use the PR188 audit above for current publication/spatial limitations;
the July timings are not a revalidation of this HEAD.

| Lever / capability                            | Current status                                                                                                                                                              |
| --------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **0. Horizon retention**                      | ✅ Shipped: stable chunks, retained systems/staff layers, global staff extents and tie maps, retained-layer direct paint                                                    |
| **1. O(dirty island)**                        | ✅ Common pitch path shipped: `DirtyRegion`, 1–2-cell resolve/width work, clean-system and dirty-system-slot reuse, compact spanner bounds                                  |
| **2. Arena / SoA**                            | ✅ Hot reader/mutator migration shipped; deeper container conversion is optional and currently low leverage                                                                 |
| **3. Stateful worker boundary**               | ✅ Retained worker score + patch IR + PatchFrame v3 + transferable buffers shipped; decode is ~0.58 ms p50                                                                  |
| **SAB / WASM threads**                        | ⏸ Deferred: current transfer/decode is below 2 ms and worker p50 is within budget; do not add COOP/COEP/thread complexity without a new measured need                       |
| **Page frontier / indexed spanner fragments** | 🟡 Partial: stable Horizon chunks, compact dependency snapshots, and system-membership reuse shipped; full page reconvergence and fragment graph remain optional follow-ups |

### Historical July follow-ups (remeasure before prioritizing)

1. **Stabilize the pitch gate under host contention.** Repeated loaded runs moved
   worker p50 from 11.11 ms to 15–20 ms and Canvas from 1.44 ms to 2–4 ms without
   changing work counters. Add runner load normalization or isolate the residual
   scheduling/CPU-frequency variance before calling integration fully stable.
2. **Harden insertion tails.** Note insertion meets the 50 ms p50 contract at
   34.99 ms but has a 198.31 ms p95 and one 1.06 s host outlier. Trace and split
   command/coalescer scheduling from the 23.88 ms worker and 6.37 ms retained
   reconstruction medians. The [December edit record](performance-records/2026-12-edit-pipeline.md#still-open)
   isolates another tail: ordinals 6-9, 11, 18 and 19 resolve only 2 of 17,340
   cells with 2-3 width cells, while `spannerBoundsFull` expands from about
   920 to 3,230 (Horizon) and 1,150 to 4,556 (Page). Proportional topology
   invalidation removed the large Page tail: at `cbbd2c8a`, Page insertion
   measured 88 ms p50 and 149 ms p95 (December: 122 and 688 ms). Dependency
   compaction and slur planning are now incremental per system (see above).
   Horizon insertion tails at `cbbd2c8a` come from worker transfer, unmarked
   main-thread time and frame scheduling, not the engine.
3. **Automate an actual pointer drag.** Slur mutation is now a permanent trusted
   scenario and uses `ScorePatch`; the existing immediate drag preview still
   needs a stable headed selector/geometry hook for pointer automation.
4. **Target structural fallback only where UX requires it.** Alternating meter
   changes intentionally rebuild all 17,340 cells and emit a ~47.8 MB full
   PatchFrame, measuring ~1.07 s p50. This is asynchronous and outside the frame
   SLO, but progress/cancellation/coalescing must remain responsive.
5. **Continue command migration opportunistically.** Slur and tie toggles now
   join pitch, accidental, articulation, transpose, and other migrated commands
   on `ScorePatch`. Complex structural commands still use explicit full fallback.
6. **Exercise shifted page reconvergence with more fixtures.** Exact current→prior
   system-membership mapping now allows a changed prefix to reuse a suffix even
   when ordinals shift; deterministic mapping and byte-identity tests are green.
   Page-ending metric reconvergence remains a follow-up for a measured paged case.
7. **Do not shrink local frames yet.** Pitch/slur frames are ~338 KB and apply in
   ~0.53 ms. Articulation is ~339 KB and insertion ~404 KB. These measurements do
   not justify fine-grained handle complexity; the 47.8 MB structural frame is a
   separate full-fallback problem, not evidence against the local protocol.

The **container slice / `memcpy` retention + `u32` id interning** work
(previously "the prize") is now explicitly **deprioritized** — its target bucket
is already ~0.02 ms. Keep it for when the SAB boundary (Lever 3) needs contiguous
arena storage, or revisit if a future edit pattern re-grows the retention buckets.

### Lever 1 — the remaining structural half

The common pitch path now resolves/validates 1–2 staff-measure cells, moves clean
measure slots out of the dirty system, and reuses the stable Horizon suffix.
Remaining structural work concerns harder edits:

1. **Page reconvergence frontier.** Paged width-changing and structural edits can
   still propagate farther than necessary. Persist page-ending membership and
   vertical metrics so rebuilding stops when the prior frontier reconverges.
2. **Exact indexed spanner fragments.** Compact snapshots and bound pruning are
   shipped. A per-spanner/system fragment graph remains optional for workloads
   where overlay work becomes dominant again; a simpler retained topology map
   did not improve the measured path and was reverted.
3. **Complete the `ScorePatch` command surface.** Bounded layout depends on a
   command naming affected measures/parts. Commands still using whole-score
   updates should migrate for both collaboration deltas and incremental layout.

### Lever 2 — completing the arena

The `EventArena` foundation and the **full reader/mutator migration are done** (no
`events_vec()`/`with_events_mut` in shipping code). The **`render_event` deep
migration is also done**: `render_event`, `render_accidentals_stacked`,
`render_articulations` (+ its sub-helpers), and `render_tremolo` now take
`(events: &EventArena, ei)` and read the columns by index, and the main
`render_measure` loop no longer materializes a per-voice `Vec<EventLayout>` at all —
removing the last per-event materialization on the render path. The retained
cross-system spanner structs (`GlobalSlurEvent`/`GlobalTieNote`) now carry
`Rc<str>` ids, so their **ID components** are refcount bumps instead of string
heap allocs during `splice_retained_slur_data`. The surrounding vectors/model
payload are still cloned; the entire retained-struct clone is not O(1).
A non-vacuous byte-identity oracle (`cross_system_spanner_retention_is_byte_identical`)
now covers that path (the six default retention fixtures were vacuous on
cross-system spanners). What remains is optional container-level cleanup rather
than a prerequisite for the achieved frame budget:

- **Container types** — `MeasureLayout`/`SystemLayout` could become arena slices
  if future memory profiles justify it. Dirty-system slot moves and shared
  `Arc<DisplayList>` ownership have already removed the measured common-path
  clone/`HashMap` costs.
- **`GlobalSlurEvent` / `GlobalTieNote`** → arena slice views; `u32`-interned event
  IDs. **Investigated to implementation depth and folded here deliberately:** these
  structs are retained in the cache and spliced into a _later_ layout's consumption
  pass, so interned `u32`s must stay stable across layouts — which requires a
  _persistent, cache-resident interner_ threaded through every collection +
  consumption site (the non-cached `layout_full_score` path included). That interner
  is container-retention infrastructure, and over the `Rc<str>` ids already shipped
  it buys only ~tens of KB + ~tens of µs of render-hash time (the SipHash →
  identity-hash win is not a standalone per-edit win). So it lands with the
  slice-view migration, not before it.

### Lever 3 — retained worker/render state shipped; SAB and threads deferred

The worker owns a stateful `LayoutEngine`, retains the promoted score and layout
graph, applies small part/global-measure patches, and transfers PatchFrame v3
buffers by ownership. The main thread retains system/staff layers. At PR188
HEAD, it finalizes copied/rebuilt compatibility arrays and rebuilds the complete
spatial index before committing matching frame/index refs and painting. The
older paint-first and dirty-measure replacement sequence is not current.

`SharedArrayBuffer` and WASM threads remain intentionally deferred. They require
COOP/COEP and add synchronization/fallback complexity, while the accepted run
already measures ~0.58 ms for retained decode/application and 13.34 ms worker
p50. Reconsider only if broader scenarios or larger reference scores establish
a measured residual that transferable buffers and scoped single-threaded layout
cannot meet.

---

## Reference

### WASM ↔ JS data transfer

| Data                               | Direction | Strategy                                                             | Why                                              |
| ---------------------------------- | --------- | -------------------------------------------------------------------- | ------------------------------------------------ |
| Score model                        | JS → WASM | MNX JSON string copied into WASM memory                              | one-time-ish; the input-O(score) Lever 3 removes |
| Display list                       | WASM → JS | PatchFrame v3 tagged binary `Float32Array`, transferred by ownership | compact, parse-free on JS                        |
| Layout results (positions, breaks) | WASM → JS | same binary display list, doubles as spatial-index input             | hit-testing on JS side                           |
| Incremental edits                  | JS → WASM | patch frame (Lever 3: patch IR applied to retained `Score`)          | avoids re-serializing the document               |

### The byte-identity oracle (the correctness gate)

Every retention/scoping/arena change is gated by an **edit-driven three-way
byte-identity oracle**: the range-scoped/skipped/arena result must be
byte-for-byte identical to (a) a full from-scratch layout and (b) a no-cache
layout of the _edited_ score — not just a static re-layout. Plus a **non-vacuous**
guard (the optimization must actually have engaged: `render_hash_skips > 0`,
`system_layout_reuse_hits > 0`, etc.) so a no-op can't pass. This is what lets the
arena and skip work land without visual regressions across the MNX fixture corpus.

### Cache hierarchy (the working-set model)

The score model itself is small (a few MB) and is held whole in memory — there's
no benefit to streaming it the way a DAW streams audio. The expensive things are
**downstream** of the model, and _those_ are windowed:

```
Y.Doc (whole) → layout cache (per-measure / per-system retention)
            → render cache (binary display-list segments)
            → viewport (5-page OffscreenCanvas bitmaps + glyph atlas)
```

### Historical O(score) pass audit (superseded)

This table captured the residual engine floor before the final 2-D dirty-scope,
retained-layer, stable-chunk, and compact-overlay work. Keep it only to explain
why those changes were prioritized; these are **not current costs or pending
passes**:

| Pass                            | ~ms | Note                                                                                                             |
| ------------------------------- | --- | ---------------------------------------------------------------------------------------------------------------- |
| `pass3 render loop`             | ~19 | per-region skip shipped; residual is the O(score) `dl.append` of reused segments (needs relative coords / arena) |
| `resolve_staves + mmr_grouping` | ~15 | `scoped_resolve` on; residual is the per-staff confirm-reuse walk over all 33 staves                             |
| `cross_system_slurs`            | ~11 | alloc-scoped; residual is the O(95K-event) iteration scans — deferred (non-local deps)                           |
| `precompute_system_layouts`     | ~7  | scoped; residual is the per-measure retention churn the arena removes                                            |
| `natural_widths`                | ~5  | scoped; already O(viewport) on the live path                                                                     |

Also flagged but cheap: `repairBeatCounts` (a TS-side pass) must be plumbed its
dirty range from every caller (it's `patchAffectedMeasures`-scoped on most paths
already); `getEffectiveTimeSignature` does an O(measureIndex) backward walk that a
parse-time `timeSigByMeasure` table would make O(1).

The historical July accepted pitch path reported 1–2 resolved/width cells, 169 reused
Horizon systems, retained-layer direct paint, incremental spatial replacement,
and 16.52 ms authoritative p50. Its spatial-maintenance claim is superseded by
the PR188 audit. Rerun the headed-browser suite through supported dev-stack
infrastructure before making current input-to-visible claims.

### Reference workload — Beethoven's 9th (scaling ceiling)

The Rhapsody fixture is the _per-edit_ target; the _scaling-limit_ benchmark is a
full Beethoven 9th: ~1,200 measures, ~24 parts, ~28 staves/system, ~350–400 pages,
~150K notation elements, ~8–15 MB MNX JSON, ~5–10 MB Yjs binary. If the per-edit
path holds 16 ms on Rhapsody and the page-cache window holds, this scale is a
load-time concern (streaming parse, per-movement sub-docs), not a per-edit one.

### Measurement methodology (don't trust the wrong probe)

- **Use the in-app perf overlay on a production build**, not an isolated vitest
  bench. The bench fixture (page mode, near-single-part, same-spot repeated edits,
  fully warm) under-represents real scores by ~10×.
- **The engine sub-timing probe must set the live `RangeScope`** (`scoped_resolve`
  - `scoped_precompute` ON) and a `pending_dirty_range`, mirroring
    `engine/viritura-wasm`'s `Default`. A probe without the dirty range measures the
    _unscoped_ worst case (e.g. `natural_widths` reads ~33 ms unscoped vs. ~5 ms on
    the real live path) and mis-ranks the passes.
- **Use a browser trace for actual burst input-to-visible latency.** The
  `noteInputClick` Vitest harness does exercise burst coalescing, but its Promise
  queue and no-op paint do not measure worker transport or browser scheduling.
- **Follow the browser harness method in the
  [December 2026 edit pipeline record](performance-records/2026-12-edit-pipeline.md#methodology)**:
  its end point (the first task after the presented frame), sample acceptance
  rules, stage definitions, and traps such as stale-score and cursor repaints.

---

## What this is _not_

- **Not a rewrite.** Each lever is a targeted refactor of one layer. The score
  model (`packages/core`), MNX format (`packages/format`), CRDT projection
  (`packages/crdt`), and renderer (`packages/renderer`) are unaffected by the
  arena — only the layout-output representation changes.
- **Not GPU layout.** Compute-shader layout is a research project with fragile
  browser support and unproven wins for irregular per-cell music typesetting. CPU +
  SIMD where available.
- **Not streaming for scores larger than Rhapsody-class** (Mahler 8, the Ring
  cycle). Those need a separate lazy-load-by-viewport architecture, a roadmap item
  for _after_ 16 ms on Rhapsody is in hand.
- **Not abandoning retention.** The Phase A–T scoping, segment retention, system
  signatures, and patch frames all carry forward — Lever 1 scopes _which_ systems
  are touched; the arena makes each touch cheaper. Neither makes retention
  redundant.
