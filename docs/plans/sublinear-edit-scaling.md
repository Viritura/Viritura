# Per-Edit Cost Independent of Score Length

> **Status:** Proposed design for review. The first three costs below are being
> implemented in parallel by separate sessions. This document defines how
> those pieces fit together and specifies the remaining two. It makes no
> timing claims. Costs are described by what each step visits and how that
> grows with score length; the only figures quoted are historical ones from
> dated audits in
> [performance-architecture.md](../spec/performance-architecture.md). Current
> figures will come from HQ's batch timing checkpoints on main.

## Goal

A local edit (pitch, articulation, note insertion or deletion) should cost
work in proportion to the edited region plus what is visible, not in
proportion to the number of measures, systems or pages in the score. Staff
count is a separate axis, covered by the 2-D dirty region in
[performance-architecture.md](../spec/performance-architecture.md#staff-count-vs-score-length-measured-scale-matrix);
this plan is only about length.

"Independent of score length" means a fixed set of **work counters** stays
constant when the same edit is replayed on longer versions of the same score.
Timings are a secondary signal and are not used as the acceptance gate,
because the shared host makes them noisy.

## Remaining per-edit costs

The architecture document lists these as the remaining per-edit costs on
the Rhapsody workload after scoped resolve, retained layers and the overlay
caches:

| #   | Cost                                                  | Pass / timer                                   | What it visits and how that grows with length                                                                                                                 |
| --- | ----------------------------------------------------- | ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Affected staff's full resolve under repeats           | `resolve_staves + mmr_grouping`                | Common case already bounded to 1-3 cells; fallbacks still resolve every measure of the staff                                                                  |
| 2   | Score-wide scratch geometry for `cross_system_curves` | `curves.context_assembly`                      | Every system that may feed a slur on a Page miss, plus a pedal check over every part measure; grows with systems and measures                                 |
| 3   | Solving dependent-marking shifts                      | `curves.dependents.solve`                      | Every segment's indexed shapes; grows with segments. Publication (`dependents.publish`) republishes only systems whose shifts changed                         |
| 4   | Pass-3 render loop                                    | `pass3 render loop`                            | Every system, to classify it and append reused segments; grows with systems. Historical ~16-19 ms in the July and historical audits; remeasure before ranking |
| 5   | Pass-2 vertical allocation                            | `pass2 Yalloc+extras+pageturn+retention-setup` | Every system's height and extras, repacked into pages; grows with systems. Not separately measured in the current record                                      |

Items 1 to 3 are in progress. Items 4 and 5 are specified here.

`plan_system_breaks` was investigated as a sixth candidate (owner: Idle
metric) and dropped. Its
apparent per-edit cost on Page was a probe artifact: the Rhapsody probes set
unclassified dirty regions, which rebuild the score setup and miss every
setup-keyed cache, including the instrument-label margins that planning
reads. The editor's patch path always classifies part-measure edits, and
with classified edits the greedy breaker and the cached margins are
negligible. The probes now classify their edits like the editor (#742). Probe
figures recorded before that change may overstate other setup-keyed costs
too, so remeasure before ranking.

## Shared model: one dirty island, carried through every pass

All five fixes share one idea. Each pass should receive the set of things
that changed from the previous pass, do work only for those, and hand a
(possibly widened) set to the next pass. Today some passes receive a dirty
set but still **visit** everything to decide what is clean.

```text
DirtyRegion (measures x staves)
  -> resolve: rewritten cells, plus changed_outside_dirty            (item 1)
  -> widths/precompute: dirty systems (dirty_system_flags)
  -> pass 2: changed system heights/extras -> repacked page range     (item 5)
  -> pass 3: fresh systems + translated runs                          (item 4)
  -> cross-system curves: slurs touching dirty systems                (items 2, 3)
       -> dependent shifts for marks under changed slur geometry
       -> republished systems
```

Two retained indexes serve several items, so each has one owner:

- **Spanner-to-system adjacency (owner: Insertion).** For every
  cross-system slur and tie: the systems it spans, and for every system: the
  spanners that touch it. Items 2 and 3 both need it. It belongs in
  `engine/viritura-engine/src/layout/cache/storage/staff_spanners.rs`, beside
  the existing per-system `RetainedSlurData`, and is refreshed only for
  systems rebuilt this pass.
- **Dependent-ID-to-system map (owner: Page engine).** For every dependent mark (articulation,
  dynamic, and so on) that a slur can push: its owning system. Today each
  retained segment's `PostpassShapeIndex` lists its own dependent IDs
  (`slurs/continuation_dependents.rs`), so finding a mark's system means
  scanning all segments. Item 3 needs the reverse map; item 2 can use it to
  narrow the overlay-hit case.

Each owner defines its index's API; other sessions merge the owner's branch
rather than adding a parallel structure. `mnx_layout/patch_dependents.rs` is edited
by both items 2 and 3, so those changes should merge each other's branches
promptly and be kept to separate functions where possible.

## 1. Affected staff's full resolve under repeats (in progress)

**What grows with length.** With repeat navigation, an edited staff normally
takes `RepeatStaffEdit::resolve`
(`mnx_layout/resolve_condensing/repeat_scope.rs`), which re-resolves the
dirty cells and visits playback successors through the retained
`RepeatAccidentalGraph`. Any failed check falls back to `resolve_staff_full`
for that staff (`mnx_layout/resolve_condensing.rs`), which resolves every
measure and reattaches spanning beams across the whole staff. Fallbacks
today:

- the edited cell's written boundary state, global measure, lyric,
  tablature, measure-repeat or kit flags changed (`resolve_cell` returns
  `None`);
- signature restatement inputs changed;
- a successor's tie targets disagree with the carried state;
- the staff is condensing (labels depend on the whole merge-mode history);
- no retained graph (first edit after a cold layout or any full fallback);
- a global measure inside the dirty range differs from the retained one,
  which drops the prior cache for **every** staff;
- the dirty range exceeds `DEFAULT_RANGE_SCOPE_K` (16 measures).

Smaller length-linear work also runs every edit:
`has_repeat_navigation(&score.global.measures)` scans all global measures,
and `Arc::make_mut(&mut prior.resolved)` copies the whole staff vector if the
`Arc` is still shared.

**Bounded design.** Turn each fallback into a bounded widening instead of a
full pass:

- A boundary-state change propagates forward through ordinary and
  performed successors until the outgoing state matches the retained one
  again, the same reconvergence rule the non-repeat scoped path uses.
  Visited cells are limited by that reconvergence point, not by the staff
  length.
- Keep condensing merge-mode history as a retained per-measure dependency,
  as the existing code comment proposes, so a condensing staff can re-run
  from the dirty cell to the point where merge modes reconverge.
- A global-measure change in the dirty range invalidates only the staves
  whose resolved cells read that global field, not the whole cache.
- Store `has_repeat_navigation` and the graph with the score setup, and
  rebuild them only when a classified patch touches repeats, endings or
  jumps.
- Count `Arc::make_mut` copies and make the cache the sole owner before the
  scoped write.

**Correctness check.** `perf_no_reflow_local_edit_scaling` and the
`test_repeats.rs` cold-layout comparisons, plus a new repeat fixture per
fallback class (boundary clef change, tie-target change, condensing staff,
first edit after load). Each must match a cold layout and assert
`resolvedCells` stays constant at 24, 72 and 240 measures.

**Expected gain.** Removes the score-length cliff on fallback edits: from
`measure_count` cells per affected staff to the reconvergence span. The
common pitch path is already bounded, so typical-edit medians will move
little; tails on repeat scores should shrink.

## 2. Score-wide scratch geometry in `cross_system_curves` (in progress)

**What grows with length.** `append_postpass_context`
(`mnx_layout/patch_dependents.rs`) loops over every system placement to
assemble the scratch obstacle context for cross-system slurs. On an overlay
hit it appends only dependent shapes; on a stitched Horizon miss it adds tie
bands; on a Page miss it appends the full collision shape set of each
system that may feed a slur, and that test still visits every system. It
also checks `score.parts.iter().any(...)` across every part measure for
pedals on each edit. The broad `cross_system_curves` timer includes this
preparation, so it must not be read as curve-solving time.

**Bounded design.**

- Visit only systems listed in the spanner-to-system adjacency for slurs
  whose plan changed, plus their immediate neighbours for stitched seams.
  Clean slurs reuse their retained curve, as the Horizon seam-slur cache
  already does.
- Extend the per-curve cache (endpoint fingerprint, intervening-event range
  fingerprint and overlapping tie bands) to Page pieces, so a Page miss
  rebuilds only curves whose dependencies changed.
- Keep "score has pedals" as a score dependency fact, updated by classified
  patches, like the lyric presence retained in #729.

**Correctness check.** `cross_system_spanner_retention_is_byte_identical`
(`tests/test_segment_retention.rs`), the `perf_split_rhapsody_scoped` cold
oracle (`PROBE_ORACLE=1`, in Page, Horizon and browser configurations), and
a `PROBE_NO_STITCHED_CURVE_CACHE=1` paired control. Add a scaling assertion
that the `last_slur_context_systems` kept and total counts do not grow with
score length for an edit outside any slur.

**Expected gain.** Assembly stops visiting every slur-feeding system and
visits only the systems adjacent to changed slurs, so its work becomes
proportional to slurs actually touched rather than to score length. Stitched
Horizon hits already skip the full collision shape set. The size of the gain
awaits an HQ checkpoint on main.

## 3. Solving and publishing dependent-marking shifts (in progress)

**What grows with length.** `DependentShiftSolver` visits every segment's
indexed shapes. `shifts_by_owner` then walks every system's dependent IDs to
group the shift map, and `publish_dependent_shifts` visits every placement
and compares each reused system's shift map with its published one. Only
systems whose shifts changed are cloned and republished, but the traversal
and comparisons are proportional to all dependents in the score.

**Bounded design.**

- Retain the previous pass's shift per dependent ID.
- Compute shifts only for dependents under slur geometry that changed this
  pass, found through the spanner-to-system adjacency and each system's
  existing dependent index.
- Diff against the retained shifts by ID and look owners up in the
  dependent-ID-to-system map, so only systems with a changed or vanished
  shift are touched.
- Unchanged slurs over unchanged segments keep their shifts without being
  visited.

**Correctness check.** The `test_patch_frame.rs` dependent-shift cases, the
cross-system retention oracle, and the Rhapsody cold oracle. Add counters
for dependents visited and systems compared, and assert both are constant
across score lengths for an edit that does not touch a slur.

**Status.** Page engine's retained solve, building on #743 and heading to a
PR, makes `dependents.solve` visit only the segments an edit reaches.
Context assembly (item 2) remains score-wide after that change and is Page
engine's follow-up.

**Expected gain.** `dependents.solve` stops visiting every segment and does
work proportional to changed slurs. Publication already republishes only
changed systems, so the ID diff matters for keeping its traversal bounded
rather than for a large gain. The size of the gain awaits an HQ checkpoint on
main.

## 4. Pass-3 render loop

**What grows with length.**

- `render_auto_flow_systems` (`mnx_layout/system_rendering.rs`) visits
  every system to decide whether it is clean, look up its prior index and
  render hash, and push a `Reuse { prev_index, dy }` or `Fresh` placement. A
  clean system skips rendering, but the loop, the placement vectors and the
  retained-segment map are rebuilt for all systems each edit.
- Just before the loop, `clef_change_measure_set_resolved` scans every cell
  of every displayed staff (34 x 510 on Rhapsody) to build the clef-change
  measure set.
- `compact_cross_system_dependencies` runs afterwards over the collected
  spanner state.

**Bounded design.**

- **Run-length placements.** Treat the frame as the prior frame plus edits.
  The engine emits `Fresh` placements for dirty systems and a small number
  of `ReuseRun { prior_range, dy }` entries for contiguous clean runs that
  share a translation (one per page after a vertical reflow, or one for the
  whole tail in Horizon). The retained order, segment map and
  `staff_y_rel`/gap vectors are updated in place at the dirty indices, not
  rebuilt.
- PatchFrame decoding gains one run entry type. The main-thread
  `PatchReconstructor` already applies a scalar `dy` to reused segments and
  can apply it to a run. The protocol bumps a minor version and keeps the
  old per-system `Reuse` for full frames.
- **Incremental clef-change set.** Keep a per-measure count of staves with
  a start-of-measure clef change, updated only for resolve cells rewritten
  this pass (item 1 already reports them). Its hash is maintained the same
  way.
- Compaction considers only spanners touching rebuilt systems, using the
  shared adjacency index.

**Correctness check.** The `lever1_*` byte-identity oracles in
`tests/test_patch_frame.rs` (from-scratch layout and no-cache layout of the
edited score, with non-vacuous skip guards) must hold with runs expanded on
the decoding side. Add a decoder test in `packages/renderer` that a run
reconstructs the same commands as the equivalent per-system `Reuse` list.
Add counters for systems visited and placements emitted, and assert both
are constant across 24, 72 and 240 measures in `perf_no_reflow_local_edit_scaling`.

**Expected gain.** The historical residual was the per-system walk and
append of reused segments (~16-19 ms in the July and historical audits, not
current). The gain should be remeasured at an HQ checkpoint before this item
is scheduled ahead of items 1 to 3.

## 5. Pass-2 vertical allocation

**What grows with length.** After the per-system extras are computed (Page
now reuses clean systems' extras through #729), `position_auto_flow_pages`
(`mnx_layout/page_turn_planning.rs`, split `pass2.page_positions`) repacks
pages from the full `system_heights` and extras vectors. It runs the page
break packer over every system, then page-turn description and
justification. Auto-flow then builds and compares per-system gap and
clearance vectors for all systems to decide which pages re-justified. In
Horizon, `compute_chunked_global_offsets` derives one offset vector from the
union of every chunk and is retained through the dirty region.

**Bounded design.** Add a page reconvergence frontier (already named as Lever
1's remaining structural half):

- Retain each page's starting system, ending system, content height and
  justified gaps.
- Start packing at the page containing the first system whose height or
  extras changed.
- Stop once a newly packed page starts at the same system as the retained
  page and every later system's height and extras are unchanged. The suffix
  is reused, translated by any change in page count, which is usually zero.
- Justification runs only for repacked pages; the gap/clearance comparison
  is limited to systems on those pages.
- Page-turn planning keeps its current rule of re-planning only from the
  first overfull page, and adopts the same stop condition.
- In Horizon, keep the global staff-offset maxima as a retained multiset
  over chunks so a chunk edit updates them in constant time per staff.

**Correctness check.** Cold-layout comparison on Page fixtures with several
pages and page turns: a pitch edit that grows one system (ledger lines),
one that shrinks a system so a page pulls a system back, and an edit that
changes page count. Assert repacked pages stay at 1-2 for local edits across
score lengths, and that `system_y_positions` and justified gaps equal the
cold layout exactly. Byte-identity oracles must pass with non-vacuous reuse
guards.

**Expected gain.** Not quantified yet: pass 2 is not broken out in the
current record. Report the `pass2.page_positions` split and the pass-2 timer
at the next HQ checkpoint before committing to an estimate.

## Verification plan

- **Work counters, not timings, are the acceptance gate.** Extend
  `perf_no_reflow_local_edit_scaling` (`tests/test_perf_split.rs`) with a
  repeat section, cross-system slurs carrying dependent marks, and a
  multi-page Page layout. For pitch, articulation, insertion and deletion at
  24, 72 and 240 measures, assert constant values for:
  - resolved cells and beam-attach measures;
  - slur context systems kept and visited;
  - dependents visited and systems compared during publication;
  - systems visited and placements emitted in pass 3;
  - pages repacked.

  Every step must also match a cold layout, including hit geometry.

- **Correctness oracles stay mandatory:** `lever1_*`,
  `cross_system_spanner_retention_is_byte_identical`, dependent-shift
  patch-frame tests, and the Rhapsody cold oracle in Page, Horizon and
  browser configurations.
- **Locally, run only targeted tests**, for example
  `cargo test -p viritura-engine --lib -- <filter>` from `engine/`. CI runs the
  full Rust suite and lint.
- **Timing comes from HQ checkpoints.** Native release probes and the
  production browser harness
  ([edit pipeline record](../spec/performance-records/2026-12-edit-pipeline.md))
  run in batches on a quiet host. Use keydown-to-frame for the headline and
  keydown-to-idle for post-frame work.

## Sequencing

1. Items 1 to 3 land independently. The shared indexes come from their named
   owners: Insertion's branch introduces the spanner-to-system adjacency
   index and Page engine's branch introduces the dependent-ID-to-system map.
2. Item 4's run-length placements depend on item 3, because publication can
   turn a `Reuse` into `Fresh`. The incremental clef-change set depends only
   on item 1's rewritten-cell report and can land at any time.
3. Item 5 provides the per-page `dy` that item 4's runs carry. It can be
   built in parallel; item 4 then switches from per-system `dy` to per-run
   `dy`.
4. After each merge, HQ reruns the scaling counters and the batch timing
   checkpoint; the architecture document's remaining-costs list is updated
   from those results.

## Non-goals

- Staff-count scaling (2-D dirty region and per-staff layers) is covered
  elsewhere.
- Structural edits (meter changes, part topology) keep their full fallback
  and asynchronous SLO.
- `SharedArrayBuffer` and WASM threads stay deferred, as recorded in the
  architecture document.
