# Duplicate-code cleanup: ten-PR execution plan

> **Status:** Temporary planning snapshot, 2026-11-29. This branch is a reference,
> not a proposal to merge planning/audit data into main. Implementation PRs must
> branch from current main, not from this plan branch or another cleanup PR.

## Provenance and interpretation

- Repository: Viritura/Viritura, audited main revision `2cd9e9f0` after UI refactor
  #632. Advisory duplicate-code CI is proposed separately in #634.
- Production-only knip and its true/false-positive audit are proposed in #635.
- The actual jscpd scan contained **731 exact clone findings**. **704** was a
  simulation of four earlier cleanup proposals, not another measured scan.
- An earlier sample estimate of 245 candidates was not a reviewed list.
  Full AI triage subsequently marked 407 findings as extraction candidates:
  328 in this themed plan and 79 best handled when their owning file is edited.
- The full breakdown was 115 Rust-test findings, 30 import/header-only findings,
  145 boilerplate findings, 28 intentionally parallel findings, 12 uncertain
  findings, and the 407 candidates. These sum to 731.
- Counts below are historical planning coverage, **not guaranteed reductions**
  in the detector's output. Overlapping clone windows can disappear, split, or
  produce new findings after a refactor. Do not optimize toward zero duplication.
- The six raw AI triage reports and the finding-to-file map are preserved in
  [code-reuse-audit/](code-reuse-audit/). They contain hypotheses as well as facts.
  The checked disagreements below supersede their earlier suggestions.

## Execution rules

1. Work in separate worktrees and make one focused implementation PR per row.
2. Read the owning code and tests before extracting anything. Compare the copies:
   do they share a domain rule, and do they agree on behavior?
3. Retain intentional differences, error messages, state identity, and API shapes.
   Prefer existing helpers over introducing another abstraction.
4. For a confirmed behavior fix, commit the fix and regression test first, then
   commit the behavior-preserving extraction. Do not hide fixes in a DRY commit.
5. Follow folder cohesion and public-barrel rules. Audit helper names are
   suggestions, not permission to add generic helpers or deep imports.
6. Run targeted tests/builds, then the normal commit/push hooks. No bypassing
   hooks. Document limitations explicitly in the repository PR template.
7. Re-scan after implementation if practical and report actual findings separately
   from planning coverage. Skip low-value groups with a reason, not risky churn.
8. No session should modify this planning branch, #634, #635, knip configuration,
   root scripts, or shared CI unless its actual implementation requires it.

## Dependencies and waves

| PR        | Area                                       | Planned findings | Medium-risk groups | Wave |
| --------- | ------------------------------------------ | ---------------: | -----------------: | ---- |
| 1         | Canvas painters                            |               27 |                  1 | 1    |
| 2         | Editor canvas interaction                  |               18 |                  3 | 2    |
| 3         | Editor score editing                       |               43 |                  6 | 2    |
| 4         | Editor UI components, including auth UI    |               42 |                  1 | 1    |
| 5         | Shared TS packages: rhythm, format, import |               32 |                  1 | 1    |
| 6         | Server security checks                     |               29 |                  3 | 1    |
| 7         | Engine staff queries and condensing        |               44 |                  1 | 1    |
| 8         | Engine measure pipeline and page turns     |               29 |                  6 | 2    |
| 9         | Engine spanners and annotations            |               45 |                  4 | 2    |
| 10        | WASM and desktop host                      |               19 |                  0 | 1    |
| **Total** |                                            |          **328** |             **26** |      |

Wave 1 consists of six parallel sessions: **1, 4, 5, 6, 7, 10**.
Wave 2 is **2, 3, 8, 9**, after the relevant shared work lands.

- **1 before 2:** remove dead painter/ref plumbing before restructuring canvas
  interaction and repainting. These touch the same ScoreCanvas files.
- **5 before 3, conditionally:** score editing should consume shared rhythm math
  if it needs that rule. Do not independently implement another copy.
- **7 before 8 and 9:** shared staff/clef/stem queries should be reused by later
  engine work. This is an expected design dependency, not a verified complete
  file-overlap graph.
- Rust PRs can conflict in the shared ratcheted file-size baseline. Preserve
  reductions; never raise a legacy baseline. Keep Cargo output isolated per
  worktree and incremental compilation disabled in disposable worktrees.
- PRs 4 and 5 may both change auth redirect-notice consumers: PR 4 owns that
  extraction, including server UI and UI-package consumers. PR 5 does not.
- PRs 7 and 10 may both touch WASM consumers of staff queries: PR 7 owns the
  engine query surface; PR 10 may consume existing APIs but must not independently
  replace or redesign those queries.
- Shared barrels can have additive merge conflicts. Rebase before merging;
  independent implementation does not guarantee conflict-free integration.

## PR 1: Canvas painters

**Goal:** remove obsolete rendering paths, then keep one correct glyph-atlas
dispatch rule for the live renderer.

- `apps/editor/src/components/ScoreCanvas/canvasPainter.ts` is imported only by
  `apps/editor/src/__tests__/canvasPainter.test.ts`; remove both.
- The `PageCache` class in `packages/renderer/src/pageCache.ts` is constructed
  in `initWasmAndFont.ts` and stored in `pageCacheRef`, but never read.
  Remove the class, exports, stale tests, and ScoreCanvas ref plumbing.
- **Keep `splitCommandsByPage`:** `tileCache.ts` uses it.
- The live tile path (`paintCommandsCulled`) lacks the atlas rotation guard that
  `displayListPainter` has. Share the small dispatch rule and normalize omitted
  rotation to zero. Rotated commands must bypass the unrotated atlas.
- Current fixed atlas contents omit the rotated wiggle/arrow glyphs, so the guard
  is preventive, not a claim of a currently visible rendering failure.
- Do not refactor the dead line-cap/ellipse behavior into the live painter.
  About 21 of the 27 planned findings involve obsolete paths.
- Validate renderer painter/tile tests, relevant editor canvas tests, and builds.

Evidence: `canvas-painting` groups in the editor-components and packages-scripts
reports. This checked deletion plan supersedes their initial broad extraction.

## PR 2: Editor canvas interaction

- Unify ghost-rail hit testing: hover currently uses a 26px half-box while click
  uses a 16px single-staff box. Hover should use `findGhostRailHitFull`.
- Fix spread-view selection: propagate `selectionVoiceIndex` into the frame
  context and overlay call rather than deriving it from the first selected ID.
- Paint spread drag previews with the same per-page coordinate translation.
  The existing post-loop preview has no page offset.
- Consolidate related viewport gesture math, measure/adornment hit testing,
  selection overlay plumbing, navigation event scans, and directional cycling.
- Do not reimplement painters or rhythm math owned by PRs 1 and 5.
- Test hover/click boundary agreement and spread voice/preview coordinates.

Evidence groups: `viewport-gesture-math`, `engrave-adornment-hit`,
`measure-pointer-hit`, `score-selection-overlays`, `nav-index-event-scan`,
`nav-direction-cycle`.

## PR 3: Editor score editing

- Fix score-list doubling creation: use the existing `buildNewPart` path in
  `score/instrumentMutations.ts` and a collision-safe part ID.
- Preserve `buildInitialStaffConfigs`, staff line counts, and clef glyphs.
  The local builder in `app/useScoreListActions.ts` currently drops these and
  uses `P${parts.length + 1}` without checking collisions.
- Consolidate sequence/event lookup, selection targets, playable marking targets,
  beat insertion targeting, and note-input commit/advance behavior.
- Keep differing target validation and selection/undo behavior in callers.
- Test custom staff lines/clef glyphs and a generated ID colliding after deletion.

Evidence groups include `empty-part-measures`, `sequence-event-lookup`,
`command-sequence-lookup`, `selection-target-content`,
`playable-event-marking-target`, `beat-insertion-targeting`,
`dynamic-placement-target`, `arpeggio-target`, `note-input-commit-advance`.

## PR 4: Editor UI components and auth UI

- Own auth form fields, identity headers, field error reporting, advanced unlink
  disclosure, sign-out POST, and shared auth redirect notices, including their
  package/server-UI consumers. Preserve accessibility, validation, and errors.
- Consolidate cohesive UI repetitions: drum-kit crop/bounds, spatial node drawing,
  house-style choice grids, video attachment controls, activity-rail popovers,
  instrument-profile loading, status-bar reveal, and FX chain rows.
- VST chain summaries currently use different wording for reverb and master.
  Prefer preserving labels during structural extraction; wording harmonization
  is cosmetic and may be omitted rather than making an unapproved UX change.
- Do not extract production UI solely for the story-only ChordTrackPrototype.
  Production knip confirmed it is intentional prototype code.
- Avoid ScoreCanvas painting/interaction, engine logic, and score-command changes.
- Add or maintain stories for changed UI surfaces; run affected UI/auth tests.

Evidence: editor-components and editor-other reports, plus
`auth-redirect-notice` in packages-scripts. Compare each proposed group against
the scope above; not every group in those reports belongs in this PR.

## PR 5: Shared TS packages

- Put shared tuplet/rhythm and fraction reduction rules at their appropriate core
  domain surface; update TypeScript consumers through package barrels.
- Reuse the note-value duration vocabulary instead of new numeric tables.
- Consolidate private immutable measure replacement in core operations while
  preserving structural sharing and caller-owned errors.
- Share schema-generation mechanics while preserving raw/vendor banners, aliases,
  root-schema differences, copied schema files, and generated output exactly.
- Consolidate appropriate MuseScore duration/text validation and MusicXML harmony
  mappings without conflating distinct format semantics.
- Do not absorb auth redirect notices (PR 4) or engine Rust algorithms (PRs 7-9).
  If Rust and TS use the same formula, preserve Rust separately in this wave.
- Validate core measure operations, rhythm edges, format and affected import tests;
  generated-artifact checks must leave generated content unchanged.

Evidence: `fraction-reduction`, `tuplet-time-scale`, `note-value-base-order`,
`note-value-wholes`, `midi-tuplet-ratio`, `measure-ops-replacement`,
`schema-codegen`, `musescore-reject-text-children`, `musescore-duration-names`,
`musicxml-harmony-kind-map`.

## PR 6: Server security checks

- Consolidate email fixed-window throttle mechanics while retaining distinct DI
  types/config keys, normalization, limits, eviction, and disposal.
- Share antiforgery mechanics but **preserve endpoint-specific 400/403 responses
  and messages**. The owner has not chosen a uniform convention. Do not block
  this behavior-preserving PR on that decision or silently standardize statuses.
- Preserve `Cache-Control: no-store`, validation order, and exceptional paths.
- Consolidate confirmed-mailbox notifications, current-password/recent-auth gates,
  GitHub installation session/token error mapping, TOTP verification, WebSocket
  origin checks, and bearer extraction where the domain rule is genuinely shared.
- On GitHub expiration/upstream 401, retain stored-token deletion. Preserve
  endpoint-specific 403/422/429 mappings and refresh/transient-error differences.
- Run focused API controller, throttling, 2FA, and GitHub tests plus a .NET build.
  Read the development-auth instruction file before any API edit.

Evidence: all seven groups in csharp-server. This is a refactor, not a request
for a separate vulnerability audit or changed security policy.

## PR 7: Engine staff queries and condensing

- Extract shared chord staff-position spans, stem tips, clef queries/fallbacks,
  lyric predicates, and related staff/note extents into coherent engine surfaces.
- Preserve empty-note span sentinels `(INFINITY, NEG_INFINITY)` and existing
  clef ordering/default semantics.
- Consolidate aligned sounding-event comparisons and sorted pitches in condensing.
  In particular, `slurs_conflict` returns false on count mismatch, unlike matching
  predicates. Preserve this polarity, rests, voice rules, and marking checks.
- Share condensing label expressions and remove redundant spacing forwarders
  only when they belong to this cohesion boundary.
- Do not refactor beam segments, curve geometry, annotation snapping, system
  caching, or page-turn algorithms owned by PRs 8 and 9.
- Prefer keeping new query APIs in the engine; no cross-language abstraction.
  Avoid editing WASM files unless updating a directly dependent call site.
- Run staff/clef/lyric/condensing and affected beam/grace/tuplet tests, format,
  source-size checks, and a targeted engine build.

Evidence: `note-position-extent`, `stem-tip-y`, `measure-clef-changes`,
`default-treble-clef`, `start-clef`, `carry-forward-start-clef`,
`flat-staff-has-lyrics`, `measure-has-lyrics`, `whole-bar-rest-predicate`,
`measure-note-stem-extent`, `notehead-extents`, `condensing-timeline-comparison`,
`condensing-label-expression`, `merged-spacing-forwarder`.

## PR 8: Engine measure pipeline and page turns

- Reuse PR 7 queries in cached measure-layout reconstruction, aligned widths,
  barline connectors, and genuinely shared system-line-breaking mechanics.
- Consolidate page margins/height/numbering, turn-window analysis, split-candidate
  selection, and optimizer iteration without changing pagination costs or policy.
- Preserve caches, layout IDs, left/right page conventions, and physical numbering.
- Run cache/incremental layout, multi-staff/barline, pagination/page-turn tests.

Evidence: `cached-full-measure-layout`, `multi-staff-measure-widths`,
`inter-staff-barline-connectors`, `system-line-breaking`,
`page-aware-horizontal-margins`, `turn-window-analysis`, `page-content-height`,
`physical-page-numbering`, `optimizer-turn-iteration`, `split-candidate-selection`.

## PR 9: Engine spanners and annotations

- Fix pedal and ottava snapping: `pedals.rs` and ottava code in `volta.rs` sum
  nominal durations, unlike `hairpins.rs::find_event_x`, which uses tuplet-correct
  `beat_position` and voice filtering. Share the correct lookup.
- This changes engraving output inside tuplets. Add focused regression tests and
  an MNX/extension regression story before structural extraction.
- Consolidate justified beam segments/flushing/tagging, curve chord frames,
  tie parameters/emission, articulation stacking, and horizontal dodge searches.
- Preserve tie/slur direction, grace/cross-staff rules, manual offsets, and IDs.
  Consume PR 7's query helpers rather than duplicating them.
- Run targeted spanner/annotation/beam/tie/slur tests and validate the story schema.

Evidence: `beat-snapped-event-x`, `beam-stem-redraw`, `beam-command-tagging`,
`beam-segment-drawing`, `beam-group-flush`, `curve-chord-frame`,
`tie-curve-params`, `articulation-stack-start`, `horizontal-dodge-search`.

## PR 10: WASM and desktop host

- Consolidate WASM parse/reconcile and display-list JSON/binary serialization,
  retaining exact errors, bounds checks, cache ownership, and post-layout score
  retention. Keep public bindings and output formats unchanged.
- Consolidate desktop playback-host request/reply mechanics. Preserve the fact
  that `release_if_running` skips the operation gate, and preview validates before
  sending. Do not introduce blocking/deadlock or silent-error fallbacks.
- Reuse existing engine APIs; do not refactor query or engraving implementations.
- Run WASM binding tests/build and affected desktop host tests/checks. Do not
  start service containers or full desktop packaging just to test pure Rust.

Evidence: `wasm-parse-and-serialize`, `wasm-cached-layout-dispatch`,
`sequence-content-promotion`, `playback-host-request`, `playback-seek-all`.

## Deferred work

The 79 opportunistic extraction findings and 12 uncertain findings are not extra
PRs in this wave. Owner-input findings include F716, F235-F237, F146, F147, F163,
F51, F74, F369, F449, and F467. Read the preserved reports before acting.

Do not add a duplication percentage gate, burn down toward zero, merge this
planning branch, or silently expand the implementation series. If exact file
overlaps reveal another real dependency, document it in the implementation PR
and rebase or defer the dependent portion.
