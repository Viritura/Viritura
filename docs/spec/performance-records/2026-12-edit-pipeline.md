# Edit pipeline performance record (December 2026)

A before and after measurement of the large-score edit pipeline, kept as a
historical baseline. Measured 2026-12-05 on production builds.

- **Before:** `6c5bd41`, the last main commit before #651.
- **After:** `1dd13d1ff`, main after #651, #663, #688, #689, #690, #691, #693,
  #698, #709 and #712.

Read [Methodology](#methodology) before comparing any future measurement with
these numbers. Most of the traps listed there produced wrong numbers during this
work before they were caught.

For the shipped architecture and the remaining roadmap, see
[performance-architecture.md](../performance-architecture.md).

## Contents

- [Headline results](#headline-results)
- [Where the time goes](#where-the-time-goes)
- [One edit, step by step](#one-edit-step-by-step)
- [Score size, view switches and opening](#score-size-view-switches-and-opening)
- [What the intermediate profile found](#what-the-intermediate-profile-found)
- [Follow-up: #744 to #758](#follow-up-744-to-758)
- [Follow-up: repeated Horizon deletion offsets](#follow-up-repeated-horizon-deletion-offsets)
- [Still open](#still-open)
- [Methodology](#methodology)

## Headline results

Rhapsody in Blue (510 bars × 33 parts). Keydown to the first task after the
frame that presents the edited score, in ms, median / p95 of 20 edits.
H = Horizon view, P = Page view.

| Edit                      | H before    | H after   | Speed-up | P before    | P after   | Speed-up |
| ------------------------- | ----------- | --------- | -------- | ----------- | --------- | -------- |
| Pitch (Alt+Up / Alt+Down) | 2840 / 3008 | 56 / 60   | 51×      | 2963 / 3132 | 107 / 131 | 28×      |
| Articulation              | 1770 / 1934 | 53 / 56   | 34×      | 3058 / 3244 | 105 / 110 | 29×      |
| Insertion                 | 1724 / 1872 | 94 / 252  | 18×      | 2950 / 3101 | 122 / 688 | 24×      |
| Deletion                  | 3220 / 3310 | 187 / 221 | 17×      | 3471 / 3727 | 126 / 139 | 28×      |

## Where the time goes

Each bar is one scenario, split into pipeline stages. Each stage is its own
median over the 20 edits, so the stages need not add up exactly to the median
total. "Unmarked" is the remainder: React publish, style, layout and compositor
work that has no performance mark in the before build. The two charts use
different scales: the after chart is 20 times finer.

![Before: per-stage medians for eight Rhapsody edit scenarios on a 0 to 4000 ms axis](2026-12-edit-pipeline/edit-stages-before.svg)

![After: per-stage medians for eight Rhapsody edit scenarios on a 0 to 200 ms axis](2026-12-edit-pipeline/edit-stages-after.svg)

| Stage (median ms)     | Before H artic | After H artic | Before P artic | After P artic | Before H delete | After H delete |
| --------------------- | -------------- | ------------- | -------------- | ------------- | --------------- | -------------- |
| Input and patch build | 0.8            | 3.5           | 1.3            | 3.4           | 434             | 15             |
| Layout engine (WASM)  | 464            | 34            | 808            | 77            | 780             | 46             |
| Encode and return     | 106            | 2.1           | 59             | 5.0           | 552             | 2.5            |
| Main-thread finalize  | 90             | 4.7           | 189            | 6.7           | 224             | 71             |
| First paint           | 313            | 6.3           | 620            | 9.4           | 99              | 47             |
| Extra repaints        | 471            | 0             | 780            | 0             | 517             | 2.1            |
| Unmarked              | 305            | 1.4           | 594            | 1.5           | 569             | 0              |
| Total                 | 1770           | 53            | 3058           | 105           | 3220            | 187            |

What changed:

- **Engine.** Before, every edit re-resolved staves and measured natural widths
  for all 510 measures (about 400 ms of the 464 ms in Horizon). After, the
  engine works only on dirty measures and systems: 34 to 46 ms in Horizon and
  77 to 87 ms in Page.
- **Transfer.** Before, the worker returned the whole display list, and deletion
  spent 450 to 550 ms on that. After, it returns a patch of the rebuilt segments.
- **Painting.** Before, the full score painted three times before the frame
  (the first paint plus two repaints). After, each edit gets one paint, and
  Page view re-renders only the tiles that changed.
- **Deletion.** Before, deletion cloned the whole score on the main thread
  (about 430 ms). After, it uses structural sharing (15 ms).
- **Horizon deletion** is the slowest after-case. It spends 71 ms in finalize
  and 47 ms painting, because a deletion reflows the rest of the system.

## One edit, step by step

Horizon articulation edit (toggling staccato and tenuto on one note), median ms.

| Thread  | Stage                                    | Before (1770 ms total) | After (53 ms total)     |
| ------- | ---------------------------------------- | ---------------------- | ----------------------- |
| Main    | Key to worker request (serialize, patch) | 0.8                    | 3.5                     |
| Worker  | Apply: parse, promote, reconcile         | 1                      | 1                       |
| Worker  | Resolve staves and MMR grouping          | ~300                   | 2 (with widths, breaks) |
| Worker  | Natural widths (all 510 measures before) | ~100                   | (included above)        |
| Worker  | Pass 1: precompute systems               | 10                     | 2                       |
| Worker  | Pass 2: vertical, extras, retention      | 6                      | 1                       |
| Worker  | Pass 3: render loop                      | 9                      | 17                      |
| Worker  | Cross-system curves                      | 11                     | 7                       |
| Worker  | Staff spanners, page fit, other          | ~27                    | ~4                      |
| Worker  | Encode and return                        | 106 (full list)        | 2.1 (patch)             |
| Main    | Patch reconstruct                        | 0.8                    | 2.0                     |
| Main    | Compatibility reconstruct                | 28                     | 1.7                     |
| Main    | Spatial (hit-test) index                 | 44 (rebuilt)           | 0.02 (deferred to idle) |
| Main    | First paint                              | 313 (full score)       | 6.3 (patched)           |
| Main    | React publish and other unmarked work    | ~305 (before frame)    | after the frame (~5)    |
| Main    | Extra repaints                           | 471 (two full)         | 0                       |
| Browser | Frame presented                          | 1770                   | 53                      |

After, pass 3 is the largest engine stage: 8 ms fresh staff content, 5 ms
chrome and 2 ms reused slur data. Pass 3 got slower because it now builds the
patched segment that replaces whole-score work in the other stages.

## Score size, view switches and opening

### Pitch-edit scaling on synthetic scores

Quarter-note grids, bars × parts. Same keys and metric as the headline table,
median of 10, ms.

| Score    | H before | H after | P before | P after |
| -------- | -------- | ------- | -------- | ------- |
| 4 × 1    | 62       | 9       | 61       | 9       |
| 4 × 8    | 68       | 10      | 66       | 9       |
| 4 × 33   | 81       | 20      | 77       | 19      |
| 64 × 1   | 74       | 16      | 68       | 16      |
| 64 × 8   | 131      | 53      | 138      | 60      |
| 64 × 33  | 408      | 203     | 397      | 228     |
| 510 × 1  | 189      | 68      | 222      | 109     |
| 510 × 8  | 949      | 464     | 1139     | 656     |
| 510 × 33 | 3903     | 1956    | 4531     | 2644    |

Edit cost still grows with score size on these grids. Every bar is full of
quarter notes on every staff, so a pitch change reflows much more content than
the same edit in Rhapsody, whose edits stay local.

### View switch, first paint

Single run each, except Rhapsody and Beethoven 5 (median of 3), ms. The
harness also records the other grid sizes; they are all 39 to 113 ms.

| Score       | To Page before | To Page after | To Horizon before | To Horizon after |
| ----------- | -------------- | ------------- | ----------------- | ---------------- |
| Rhapsody    | 294            | 77            | 760               | 91               |
| Beethoven 5 | 82             | 67            | 113               | 101              |
| 510 × 8     | 109            | 91            | 187               | 130              |
| 510 × 33    | 296            | 312           | 472               | 291              |
| 64 × 33     | 130            | 120           | 135               | 109              |

### Opening a large score

> **Correction.** The 510 × 33 and Rhapsody rows below did not measure a
> full-score layout. Both builds have a bug: a score opened after another score
> in the same editor session is laid out with the previous score's part and
> score-view information. The harness opens a 4 × 1 grid first, so these opens
> took the single-part layout path and drew only the first part. The recorded
> 510 × 33 screenshots from both runs show one staff, and the recorded worker
> calls contain no score-info request. Before and after hit the same path, so
> the comparison is like for like, but the absolute numbers understate a real
> multi-part open. The 510 × 8 rows go through the same path.
>
> The same stale information affects the view-switch table above for every
> multi-part row (Rhapsody, Beethoven 5, 510 × 8, 510 × 33 and 64 × 33): those
> switches laid out only the first part. The pitch-edit scaling table is not
> affected, because the worker lays out edits from its own copy of the score,
> which has all parts; the first warm-up edit of each view absorbed the
> full-score cache fill. The Rhapsody edit numbers elsewhere in this record open
> Rhapsody first in a fresh page and are not affected.

Opened from the Start Center after a tiny score has loaded, with service
workers blocked. Three opens in one session, time to the first paint of the
opened score, ms. The value in parentheses is the first paint of anything; on
the before build that is a repaint of the previous score (see
[Methodology](#methodology)).

| Score    | Open | Before       | After |
| -------- | ---- | ------------ | ----- |
| 510 × 33 | 1st  | 7333 (2546)  | 17510 |
| 510 × 33 | 2nd  | 4899 (2027)  | 9370  |
| 510 × 33 | 3rd  | 1811         | 2042  |
| 510 × 8  | 1st  | 1478 (1110)  | 1334  |
| 510 × 8  | 2nd  | 1072 (840)   | 1055  |
| 510 × 8  | 3rd  | 845          | 633   |
| Rhapsody | 1st  | 10680 (4240) | 11086 |
| Rhapsody | 2nd  | 6293 (3984)  | 7470  |
| Rhapsody | 3rd  | 3233 (3181)  | 2682  |

Opening did not get faster or slower. The worker's first cold layout of
510 × 33 is bimodal on the measurement host, about 6.5 s or about 17 s, and both
builds hit both modes; the 510 × 33 rows above compare a fast before run with a
slow after run. Runs in the same mode match:

| 510 × 33, cold mode | Before 1st / 2nd           | After 1st / 2nd |
| ------------------- | -------------------------- | --------------- |
| Fast                | 7333 / 4899                | 6783 / 4880     |
| Slow                | 17821 (3971) / 9244 (3675) | 17275 / 9332    |

The fast after run's raw files were overwritten by the run in the main table,
so only its reported values remain; every other number in this section comes
from `pnpm perf:record`. Repeated opens are faster because the worker and its
layout cache stay alive between opens.

## What the intermediate profile found

Between the first two PRs and the rest, the pipeline was profiled on an
intermediate build (after #651 and #663). These are the findings that drove the
follow-up PRs. "Then" values are untraced medians from that build unless marked
as traced.

| Finding on the intermediate build                                                                                      | Then, H / P (ms)     | Addressed by     | After, H / P (ms)             |
| ---------------------------------------------------------------------------------------------------------------------- | -------------------- | ---------------- | ----------------------------- |
| Total, articulation edit                                                                                               | 193 / 724            | all below        | 53 / 105                      |
| Page tiles: every tile invalidated per edit; each tile scanned every page's commands                                   | second paint 9 / 222 | #690             | 0 / 0                         |
| Page split of commands by page inside the first paint                                                                  | n/a / 77             | #690             | n/a / 2.5                     |
| Hidden-item tint and out-of-range highlight over the whole display list                                                | 10 / 25              | #690             | about 1                       |
| Compatibility reconstruct                                                                                              | 16 / n/a             | #690             | 1.7 / n/a                     |
| React publish before the frame (hit-index sort forced by an overlay, quadratic staff detection, broad shell re-render) | 51 / 175             | #688, #689       | runs after the frame          |
| Playback timeline regeneration (traced); in Page it queued the worker reply by 76 ms                                   | 144 / 294            | #688, #693       | after the frame; not measured |
| Deletion: whole-score clone before the edit                                                                            | about 400            | #691             | 15 (input and patch build)    |
| Engine pass 1 walking all 95 systems                                                                                   | 19.5 / 20.8          | #698, #712       | 2                             |
| Cross-system curves (slurs)                                                                                            | 19.7 / 49            | #663, #698, #709 | 7 (H)                         |
| Insertion p95 when a spanner topology change expands retained bounds collection                                        | p95 1600 to 2000     | not addressed    | p95 252 / 688                 |

Notes for reading future traces:

- Chrome tracing with the CPU profiler inflated per-edit times by about 1.2×
  in Horizon and 1.6× in Page compared with untraced runs. Take durations from
  untraced runs and use traces only to attribute time.
- In Page view, the playback timeline regeneration (100 ms debounce, then an idle
  callback) fired while the main thread waited for a WASM call longer than
  100 ms, so the worker reply queued behind it. Watch for this whenever an engine
  call crosses the debounce.

## Follow-up: #744 to #758

Measured 2026-12-07 on production builds of the same Rhapsody workload, 20
edits per scenario, on a quiet host (no Cargo or rustc running, idle dev-stack
containers).

- **Before:** main with #744, #747 and #748, before #753.
- **After:** that main plus #753 to #758 (an unpushed integration merge).

Keydown to presented frame, p50 / p95 ms:

| Edit         | H before  | H after  | P before | P after |
| ------------ | --------- | -------- | -------- | ------- |
| Pitch        | 29 / 39   | 23 / 27  | 53 / 65  | 44 / 48 |
| Articulation | 29 / 37   | 22 / 24  | 49 / 63  | 43 / 57 |
| Insertion    | 50 / 100  | 39 / 77  | 56 / 92  | 49 / 78 |
| Deletion     | 105 / 132 | 77 / 118 | 58 / 70  | 53 / 67 |

The layout engine (WASM) median fell from 17-31 to 11-30 ms in Horizon and from
33-40 to 25-33 ms in Page. Horizon deletion finalize fell from 39 to 20 ms and
its first paint from 26 to 20 ms; Horizon insertion first paint fell from 15 to
9.4 ms. All other stages moved by less than 2 ms.

The same builds also recorded keydown to idle. It is 148 to 299 ms p50 after the
change, far longer than keydown to frame. Post-frame execution medians per edit
are 14 ms for playback timeline regeneration, 16 to 24 ms for index preparation
(47 ms for Horizon deletion) and 2 to 5 ms for score publication. The rest of
the gap is scheduling delay, not execution.

The repository's browser and Vitest performance gates on the after build:

- **Rhapsody pitch** (30 trusted edits): staff-content reuse checks pass, but
  input to authoritative paint is 26 / 34 ms p50 / p95 against 16.6 / 33. The
  worker takes 13 ms of it, canvas paint 4 ms.
- **Rhapsody accidental:** 72 ms p50 against a 50 ms budget (105 ms before).
  The worker takes 36 ms, reconstruct 15 ms and canvas paint 11 ms. An
  accidental edit builds 3 fresh systems where a pitch edit builds 1, and
  returns a 1.2 MB frame instead of 0.48 MB.
- **`noteInput.perf` Beethoven:** p95 140 ms against 80 ms, unchanged from the
  before build (149 ms).
- **`noteInputClick.perf`:** fails in Node before it measures anything,
  because `afterNextPaint` in `packages/renderer/src/editPresentation` calls
  `requestAnimationFrame`, which Node does not define.

Uncommitted engine work left from #651 (31 files from 2026-12-01) was audited
against #663 and current main: 22 files match #663 exactly, and the other 9
hold older forms of code that #663 replaced. Nothing in it is unmerged.

## Follow-up: repeated Horizon deletion offsets

Measured 2026-12-09 on production previews in headed Chrome, 20 trusted
deletions per run, A-B-B-A. Both builds used the same Rhapsody score and engine
workload (one fresh system, 94 reused systems, 475,112-byte patch frames).
There were no page-focus or visibility interruptions. The host was mostly idle
and no Rust build was running during the measurement; recorded pre-run
one-minute load averages were 3.72-4.45.

- **A:** base commit `a62f121c`.
- **B:** local treatment based on `5ff2f0e7`, with a two-entry translated-segment
  cache in `patchFrame.ts` and `segmentTranslation.ts`.

Keydown to presented frame and main-thread finalize, p50 / p95 ms:

| Run | Build     | Presented frame | Main-thread finalize |
| --- | --------- | --------------: | -------------------: |
| A1  | Base      |       111 / 142 |                   32 |
| B1  | Treatment |         78 / 87 |                  4.9 |
| B2  | Treatment |        80 / 105 |                  4.8 |
| A2  | Base      |       123 / 150 |                   36 |

Patch reconstruction fell from 24-27 ms p50 on A to 1.3-1.4 ms on B. The
bounded cache keeps two translated copies per source segment, matching the two
recurring downstream positions in this deletion loop without retaining an
unbounded history of offsets. Index preparation after the frame also fell from
49-51 to 18 ms p50, as reused translated layers retain their identity-keyed
hit-index entries. These results apply to the repeated Rhapsody deletion
workload; edits that visit many distinct offsets may see fewer cache hits.
Raw samples are in the session benchmark output, not the repository.

## Still open

Updated after #744 to #758 and #808. Numbers come from
[the follow-up](#follow-up-744-to-758) unless stated otherwise.

Per-edit work on Rhapsody is paused as of 2026-12-11 because returns are
diminishing. Common Horizon edits are at 22 to 39 ms p50 and Page edits at 43
to 49 ms. The remaining gaps to budget are 5 to 20 ms, spread across several
small stage costs. The larger open costs are dense scores, cold open and work
after the frame, listed below.

- **Page engine time.** Down from 77 to 87 ms to 25 to 33 ms of a 43 to 53 ms
  Page edit, still the largest stage. Page still re-renders every cross-system
  tie on each edit (about 1.5 ms), and paged slur keying still visits every
  broken slur and tie shape.
- **Horizon engine leftovers.** A reused staff spanner segment is cloned in
  full, and fresh staff content takes most of the remaining render loop.
- **Browser gates.** Rhapsody pitch latency (26 / 34 ms against 16.6 / 33),
  Rhapsody accidental latency (72 ms against 50) and `noteInput.perf` Beethoven
  p95 (140 ms against 80) still fail. `noteInputClick.perf` runs in Node again
  since #760 posts edit presentation as a task where frames do not exist.
  An unmerged experiment ignored subpixel drift in dependent shifts when
  deciding whether to republish a chunk. On an earlier build it cut fresh
  Horizon systems per accidental edit from 3 to 2 and the patch frame from
  1.2 to 0.96 MB, without a measurable latency change. It is kept on branch
  `agents/perf-accidental-latency` rather than merged.
- **Insertion p95.** 77 ms in Horizon and 78 ms in Page, down from 252 and
  688 ms on 2026-12-05. The spanner-bounds analysis below comes from that
  earlier build and has not been repeated. There, insertion ordinals 6-9, 11, 18
  and 19 resolved only 2 of 17,340 cells and measured widths for 2-3 cells, but
  `spannerBoundsFull` expanded from about 920 to 3,230 in Horizon and about 1,150
  to 4,556 in Page. Replacing Clarinet slur/tie sources or targets changed the
  score-wide topology bit, clearing every retained system's compacted slur data.
  Page also disabled whole-system precompute reuse and repeated system-start
  continuation scans (377-381 ms in ordinals 6, 7 and 11).
- **Horizon deletion.** Still the slowest edit. The latest repeated-offset
  production run measured 78-80 / 87-105 ms p50 / p95; translated-segment reuse
  reduced patch reconstruction from 24-27 to 1.3-1.4 ms and main-thread finalize
  from 32-36 to 4.8-4.9 ms. First paint was 12-15 ms. The edit still rebuilds
  one fresh system; see the [production checkpoint](#follow-up-repeated-horizon-deletion-offsets).
- **Dense scores.** Not re-measured. On the 510 × 33 grid a pitch edit took about
  2 s in Horizon and 2.6 s in Page.
- **Work after the frame.** Keydown to idle is 148 to 299 ms p50, against 22 to
  77 ms to the frame. Index preparation and playback timeline regeneration are
  the largest post-frame costs. A regression there would block the next
  keystroke without changing the headline numbers.
- **Cold open.** Not re-measured. 5 to 11 s for the largest scores, with a
  bimodal cold layout.
- **PWA precache.** Resolved by #728: the service worker now precaches only the
  hash-named WASM copies.

## Methodology

### Environment

- **Production builds only.** Each commit ran in its own worktree with
  `pnpm dev:stack up editor-production` (`vite build` plus `vite preview`,
  release WASM). Development builds are several times slower and are not
  comparable.
- Headed Chrome through Playwright, one worker, trusted keyboard input.
- The host was shared with other idle dev containers. CPU load at the start of
  each run was 2 to 65%. Record the host load with any future run.
- In the container, `vite preview` serves the 10 MB release WASM with
  `Cache-Control: no-cache` from a Windows bind mount, at 5 to 8 s per fetch,
  and the main thread and the layout worker fetch it separately. Cold first
  paints were 15 to 24 s on both commits for that reason. They are an
  environment cost, not engine cost, and are excluded from the opening table.

### Workload

- Rhapsody in Blue from the Start Center, opened with `/?perf=1&layoutTiming`,
  then the first event selected. All edits happen at that event.
- **Pitch:** `Alt+ArrowUp` and `Alt+ArrowDown`, alternating.
- **Articulation:** `Shift+A`, then Staccato or Tenuto from the radial menu,
  alternating.
- **Insertion:** note input (`N`), then `A` repeatedly.
- **Deletion:** each cycle writes a note (`N`, `A`, `Escape`, `ArrowLeft`), waits
  for the editor to settle, then times `Delete`.
- 4 warm-up edits, then 20 measured edits per scenario. Report the median and
  p95.

### End point of an edit

The measured interval runs from the trusted keydown to a `viritura:next-frame-after`
mark that the harness injects. The harness wraps `performance.measure`, and
after each `viritura:base-score-paint` it schedules a `requestAnimationFrame`
callback and then a `MessageChannel` task that sets the mark. This is the first
task after the frame that presented the paint. Neither commit emits such a mark
itself, so both are measured the same way.

A sample counts only if the paint belongs to the edited score:

- The paint starts after the keydown.
- When the build emits `viritura:wasm-layout`, the paint starts after the last
  layout that began after the keydown ends. Otherwise, it starts after the last
  `viritura:worker-rpc` ends.

Older builds do not emit every mark. The before build ran with
`PERF_MARK_AGNOSTIC=1`, which accepts the first `base-score-paint` after the input
without requiring layout marks or worker timings. In that mode, 5 of 20 Page
insertion samples first stopped at a cursor repaint that happened before layout
returned. The paint-after-RPC rule above corrects them (median 2950 ms rather
than 2921 ms).

Do not use `viritura:edit-to-paint` as the headline metric. It ends before the
frame is presented, and before React work that used to run ahead of the frame.

### Supplemental end point: keydown to idle

New edit samples include an optional `idle: { end, quietMs, reason }`, where `end` is
milliseconds since the same trusted keydown. The headline frame metric and
existing raw fields are unchanged. Older samples still parse and have no idle
metric, displayed as `n/a`, not a heuristic estimate.

Idle is the last observed main-thread activity endpoint at or after the headline
frame, confirmed by **150 ms without a Viritura mark/measure or main-thread long
task**, with **zero explicitly tracked deferred jobs pending**. The confirming
quiet window is excluded from the reported duration. A long task is the browser's
Long Tasks API entry (at least 50 ms), including tasks that started before the
probe began observing. The harness fails after 30 s rather than reporting a
partial result if work never drains.
Successful samples record `reason: "marks-complete-and-quiet"`; a timeout is an
explicit failed sample, not a capped duration.

`viritura:deferred-work` marks carry `{ pending }` for scheduled app work, not
just running callbacks. This prevents a quiet debounce or idle wait from being
mistaken for completion. Completion and cancellation both release the job:

- Score JSON assembly and store publication after the edited frame.
- Display-list publication and idle-time spatial-index preparation.
- Idle-time staff detection.
- Playback timeline regeneration, including its debounce and idle wait.

`viritura:react-score-commit` marks the score canvas's React layout-effect commit.
React follow-up effects, repaint measures, and long tasks extend the quiet
boundary. `viritura:deferred-<stage>` measures report callback execution; the
supplemental post-frame table clips these to the interval from the headline frame
to idle and deduplicates re-recorded measures. Scheduling delay is included in
keydown to idle, but not in callback execution durations. These stages are not
a complete additive breakdown of the idle interval.

This is main-thread edit quiescence, not network, worker, audio or whole-browser
idleness. Uninstrumented tasks under 50 ms and future jobs scheduled outside the
quiet window are not guaranteed to be captured. Any new deferred edit job must
use `trackDeferredWork` and finish or cancel it on every path.

### Stage boundaries

The stacked bars and stage tables use these definitions, per sample:

| Stage                 | From                                                | To                                              |
| --------------------- | --------------------------------------------------- | ----------------------------------------------- |
| Input and patch build | keydown                                             | start of the last `worker-rpc` before the paint |
| Layout engine         | worker-reported `timings.outer` (apply plus layout) |                                                 |
| Encode and return     | `worker-rpc` duration minus the engine time         |                                                 |
| Main-thread finalize  | end of `worker-rpc`                                 | start of the first `canvas-paint` after it      |
| First paint           | that `canvas-paint` duration                        |                                                 |
| Extra repaints        | union of later `canvas-paint` intervals             | the end mark                                    |
| Unmarked              | per-sample total minus the stages above             |                                                 |

Engine sub-stages come from the worker's `timings.engine` map, which
`?layoutTiming` enables.

### Traps found during this work

- **A stale-score paint can look like the first paint.** Before #651, the old
  score stayed on the canvas and was repainted while the new one was laid out.
  After #651, a loading overlay hides the canvas. Timing "first paint of
  anything" therefore made opening look 4× slower on the after build (16.9 s
  against 4.1 s). Time the first paint after the opened file's layout returns.
- **A cursor repaint can look like the edit's paint.** Require the paint to
  follow the worker reply (see above).
- **Cold layout is bimodal** on this host. Run several opens per commit and
  report each one, not a single number.
- **Tracing inflates time** by about 1.2× in Horizon and 1.6× in Page.
- **Vitest benches and the in-app overlay** measure different things; see
  [Measurement methodology](../performance-architecture.md#measurement-methodology-dont-trust-the-wrong-probe).

### Reproducing

The harness is [`e2e/performance/record`](../../../e2e/performance/record),
run with [`playwright.perf-record.config.ts`](../../../playwright.perf-record.config.ts).
[`scripts/perf-record.ts`](../../../scripts/perf-record.ts) turns its output
into every table and chart in this record. Run against the raw data from this
record, it reproduces them, and the two charts byte for byte.

| Spec                   | Measures                                                    | Output     |
| ---------------------- | ----------------------------------------------------------- | ---------- |
| `editPipeline.spec.ts` | Rhapsody edits, per-stage entries and engine timings        | `edits/`   |
| `scoreScaling.spec.ts` | Pitch edits and view switches on the grid and sample scores | `scaling/` |
| `scoreOpen.spec.ts`    | First paint of an opened score, three opens per session     | `open/`    |

The synthetic grid scores are generated into `test-results/perf-record/scores`
on first use (`PERF_GRID_DIR` overrides it). Environment variables:

| Variable                                | Default                              | Effect                                               |
| --------------------------------------- | ------------------------------------ | ---------------------------------------------------- |
| `PLAYWRIGHT_BASE_URL`                   | local `vite preview`                 | Production build to measure                          |
| `PERF_OUT`                              | `test-results/perf-record`           | Output root for one commit                           |
| `PERF_SAMPLES`                          | 20 (edits), 10 (scaling)             | Measured edits per scenario                          |
| `PERF_VIEWS`                            | `horizon,page`                       | Views for the edit spec                              |
| `PERF_MARK_AGNOSTIC`                    | unset                                | Accept builds without layout marks (see above)       |
| `PERF_TRACE`                            | unset                                | Also record attribution traces; timings are inflated |
| `PERF_BLOCK_SW`                         | unset                                | Block service workers, as the opening runs here did  |
| `PERF_OPEN_SCORES`, `PERF_OPEN_REPEATS` | `grid-510x33,rhapsody,grid-510x8`, 3 | Scores and rounds for the open spec                  |
| `PERF_SHOTS`                            | unset                                | Screenshot the first paint and the opened score      |

To compare two commits, check each out in its own worktree, start its
production stack with `pnpm dev:stack up editor-production`, and in the same
session run the harness from this checkout against each stack's editor URL
(`pnpm dev:stack url`):

```powershell
$env:PLAYWRIGHT_BASE_URL = "<editor URL of the stack>"
$env:PERF_OUT = "test-results/perf-record/before"
pnpm test:perf:record editPipeline scoreScaling
$env:PERF_BLOCK_SW = "1"
pnpm test:perf:record scoreOpen
# Repeat with the other stack and PERF_OUT=test-results/perf-record/after.
pnpm perf:record --before test-results/perf-record/before --after test-results/perf-record/after `
  --before-label "Before (<sha>)" --after-label "After (<sha>)" --charts <record folder>
```

Record the host load and both commit hashes with the results, and run several
opens per commit because cold layout is bimodal.
