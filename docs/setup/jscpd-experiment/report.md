# jscpd 5.4.3 configuration experiment

Snapshot: `460a406d96a30556e9763ee578edea8c87c53657`. The experiment does not change `.jscpd.json`, the PR workflow, or either reporter. The PR comment remains advisory.

## Recommended overlays

**PR advisory: retain the current behavior.** Merge this overlay into `.jscpd.json`; the explicit `mild` mode is already the default. Keep the Git merge-base comparison and the existing reporter.

```json
{
  "mode": "mild",
  "minTokens": 50,
  "minLines": 5,
  "crossFormats": "js-ts"
}
```

At 50/5, turning off `js-ts` or using `weak` added findings after reporter filtering, with no gain on the calibration anchors or the exact-copy control. Cross-formats off did surface useful candidates (7 of 12 sampled additional groups), but gives up intentional JS/TS matching. Raising the minimum to 10 lines cut reporter survivors from 313 to 124 but lost the only known calibration hit. The survivors are a filter stress test on historical findings, not a forecast of comment size on a PR.

**Periodic cleanup: use AST 0.75/10/80 as a separate unit-scoped pass.** Run it against each unit separately, and against selected same-family groups where an extraction would make sense. Compare with the exact report before triaging. Keep existing ignores and leave exact checking to the advisory profile.

```json
{
  "kind": ["ast"],
  "similarity": 0.75,
  "minLines": 10,
  "minNodes": 80
}
```

This produced 57 additional unit findings, versus 90 at 0.70/10/80 and 36 at 0.80/10/100. Seven of the 12 reviewed additional groups were candidates, four were borderline, and one was noise. The middle setting recovered a renamed copy in the reporter control and surfaced production candidates such as a duplicated GET cache lifecycle. It intentionally does not replace the exact pass: the AST-only control did not report the verbatim copy. Use consistent identifiers without literal normalization as a second look for an individual package when renamed token blocks are the question. Do not normalize literals by default: it more than doubled the findings compared with identifiers alone (395 to 807), and more than doubled the duplicated-line share (1.92% to 4.24%), without a calibration gain. Seven of 12 sampled additional literal-normalized groups were noise.

## Scope and method

- Take package roots from the `packages/*`, `apps/*` and `examples/*` pnpm globs, crate roots from `engine/Cargo.toml`, and project roots from the `server/` project manifests. Assign each unit one family. The desktop app uses Rust because its package manifest wraps Tauri and there are no tracked JavaScript or TypeScript sources in the app. C# test project roots are listed even though the inherited ignore excludes them.
- Clone the live configuration for each run, replacing only the profile settings, output directory and language formats. Keep the ignores, `.gitignore` and 5 MB cap. Spot checks confirmed the generated MNX validator, generated Rust model and C# test project stayed excluded. Run with one scanner worker per process; concurrent scans mean wall times describe this runner, not dedicated CPU benchmarks.
- Scan every unit with the full exact factorial matrix (`mild`/`weak`, 30/50/70 tokens, 5/10/15 lines, `js-ts` on/off), consistent identifiers at 80/8 with and without literal normalization, and the AST factorial matrix (0.70/0.75/0.80 similarity, 10/15 lines, 80/100 nodes). `kind: ["ast"]` emits JSON entries with `kind: "similar"`. Renamed, non-exact positive controls produced AST hits in TypeScript, Rust and C#; this verifies function parsing, not full coverage of each grammar.
- For related groups, scan notation (`core`, `format`, `musicxml`, `musescore-clipboard`, `musx-import`), playback (`midi`, `playback`, `audio`, `piano-roll`, `video-sync`), rendering/viewing (`renderer`, `score-engine`, both `score-viewer` packages, the VS Code viewer, and the minimal example), the three engine crates, and the three production C# projects. The pairwise boundaries are editor/video-sync (timeline math), editor/score-viewer-react (viewing behavior), API/GitHub (server helpers) and engine/WASM (engine-facing adaptation). Boundary summaries retain only matches with one side in each member. Use `--absolute` on multi-root scans: otherwise the same relative path can name different files.
- The comparison baseline is `mild`, 50 tokens, 5 lines, `js-ts` on, in the **same scope**. A finding is additional if no baseline finding has the same unordered file pair and covers at least half the shorter interval on both sides. Calibration instead requires coverage of at least half of each hand-picked anchor; only pairs in scope count in its denominator. Unit totals do not include group and boundary totals, which overlap.
- Normal scan line counts and percentages are jscpd's. Boundary line counts instead cover the union of reported cross-boundary ranges on both sides, divided by all scanned lines in the two units. They are not directly comparable to scanner duplication percentages. Raw boundary reports retain the full scanner output for auditing.
- The local artifact directory is `test-results/jscpd-experiment/` (already ignored). It contains `measurements.csv`, scan commands, overlays, timings and raw JSON per scope/profile. A missing semantic metric is unknown, not zero.

## Frozen calibration

These source anchors were selected by hand before the matrix. Structural entries refer to the shared calculation, not necessarily every edge case or the whole enclosing function. This set describes recall on nine selected examples; it is not a precision estimate or a representative sample of the repository.

| ID | Family and type | Shared behavior and snapshot anchors |
| --- | --- | --- |
| T1 | TS, renamed, cross-unit | Ordered numeric clamp: `apps/editor/src/store/mixerStore.ts:168-170` and `packages/video-sync/src/timelineGeometry.ts:152-154`. |
| T2 | TS, structural | Ordered numeric clamp with reversed nesting: `apps/editor/src/hooks/useFollowPlayhead.ts:80-82` and `apps/editor/src/store/mixerStore.ts:168-170`. |
| T3 | TS, structural | Clamp to [0, 1], guards versus ternary: `packages/midi/src/performanceEvents.ts:132-136` and `packages/midi/src/dynamicsEnvelope.ts:168-170`. |
| T4 | TS, structural | Interpolate X between two beat anchors: `apps/editor/src/components/ChordTrack/trackGeometry.ts:63-70` and `apps/editor/src/components/inputCursorHelpers.ts:211-216`. |
| T5 | TS, renamed | Clamp a stored width on initialization and change: `apps/editor/src/hooks/useStoredWidth.ts:14` and `:18` (operands renamed between the two call sites). |
| R1 | Rust, exact | Route measure bounds to the same part/staff: `engine/viritura-engine/src/layout/cross_system.rs:234-239` and `:273-278`. |
| R2 | Rust, renamed | Same interpolation with a different end anchor: `engine/viritura-engine/src/layout/cross_system.rs:251-252` and `:256-257`. |
| C1 | C#, exact | Identical delegation to `PerEmailFixedWindowThrottle`: `server/Viritura.Api/PasswordResetEmailThrottle.cs:19-23` and `server/Viritura.Api/VerificationEmailThrottle.cs:10-14`. |
| C2 | C#, structural, cross-unit | Same base64url conversion in an expression versus a method body: `server/Viritura.Api/RecentAuthService.cs:185-186` and `server/Viritura.GitHub/Services/GitHubOAuthStateService.cs:73-79`. |

Only **C1** was recovered, by the 30/5 and 50/5 exact profiles in both modes and with cross-formats on or off. **T1, T2, T3, T4, T5, R1, R2 and C2** were missed by every profile that ran. No AST or normalization profile recovered a calibration anchor. Semantic mode is untested, not another miss.

## Measured results

Totals across the 34 individual units, not including the group or boundary runs. [Measurements CSV](measurements.csv) records each scope/profile including the complete factorial matrices.

| Profile | Findings | Duplicated lines | Share | Additional vs. baseline | Sum of unit wall time (s) |
| --- | ---: | ---: | ---: | ---: | ---: |
| Mild 30/5, `js-ts` | 1,525 | 15,159 | 4.14% | 1,089 | 6.8 |
| Mild 50/5, `js-ts` | 459 | 5,363 | 1.47% | 0 | 3.7 |
| Mild 50/5, cross-formats off | 485 | 5,056 | 1.37% | 39 | 6.6 |
| Weak 50/5, `js-ts` | 497 | 6,001 | 1.65% | 44 | 6.2 |
| Mild 50/10, `js-ts` | 177 | 3,237 | 0.89% | 0 | 6.2 |
| Consistent identifiers 80/8 | 395 | 6,959 | 1.92% | 278 | 7.1 |
| Consistent identifiers and literals 80/8 | 807 | 15,357 | 4.24% | 667 | 6.9 |
| AST 0.70/10/80 | 111 | 2,436 | 0.67% | 90 | 14.6 |
| AST 0.75/10/80 | 72 | 1,592 | 0.44% | 57 | 15.4 |
| AST 0.80/10/100 | 45 | 1,126 | 0.31% | 36 | 14.5 |

`js-ts` is not a superset switch: the CLI strips type annotations from TypeScript in a JS/TS cross-format group, which changes token streams and can merge, split, or remove same-format matches. At periodic settings the longest observed unit was `viritura-engine` at 4.74 s.

| Group | Exact 50/5 | AST 0.75/10/80 (additional) |
| --- | ---: | ---: |
| Notation | 14 | 7 (6) |
| Playback | 12 | 3 (2) |
| Rendering/viewing | 11 | 9 (6) |
| Rust engine crates | 279 | 23 (19) |
| C# server | 28 | 6 (3) |

The recommended profiles returned **zero** cross-boundary findings on all four pairs. At exact 30/5, editor/video-sync shared pointer-capture teardown (`apps/editor/src/components/mixer/FaderBar.tsx:61-67`, `packages/video-sync/src/useTimelinePointerInteraction.ts:92-98`); that small fragment is not enough to justify coupling the interactions. Engine/WASM shared a measure-ID index builder (ranked below). The 80/8 normalization profiles each found one engine/WASM traversal-shape pair (`engine/viritura-engine/src/layout/cache/signatures.rs:89-105`, `engine/viritura-wasm/src/lib.rs:45-61`), which is borderline: agree on traversal semantics before sharing a visitor. Editor/score-viewer-react and API/GitHub had no cross-boundary matches in any measured profile.

## Manual precision review

Pool the unit, group and cross-boundary findings by unordered file pair. Rank pairs by SHA-256 of `jscpd-656:` followed by the two sorted repository-relative paths separated by `:`. Select up to 12 in the comparison profiles and up to three in the rest. Review the highest-token representative (tie broken by sorted source spans), with the same representative labeled once when it recurs. Perform this separately for all findings and for findings additional to the 50/5 baseline. Labels are **candidate / borderline / noise**. Candidates are plausible shared implementations, not confirmed refactors. The counts describe the samples only. [Sample labels and source ranges](precision-samples.csv) contain the audit trail.

| Profile | All (C/B/N) | Additional (C/B/N) |
| --- | ---: | ---: |
| `mild-30-5-on` | 7/1/4 | 6/3/3 |
| `mild-30-5-off` | 3/0/0 | 3/0/0 |
| `mild-30-10-on` | 3/0/0 | 3/0/0 |
| `mild-30-10-off` | 3/0/0 | 3/0/0 |
| `mild-30-15-on` | 2/0/1 | 1/0/2 |
| `mild-30-15-off` | 1/0/2 | 0/1/2 |
| `mild-50-5-on` | 8/1/3 | n/a |
| `mild-50-5-off` | 9/1/2 | 7/3/2 |
| `mild-50-10-on` | 8/0/4 | n/a |
| `mild-50-10-off` | 2/0/1 | 2/1/0 |
| `mild-50-15-on` | 2/0/1 | n/a |
| `mild-50-15-off` | 3/0/0 | 1/1/1 |
| `mild-70-5-on` | 1/0/2 | 0/0/1 |
| `mild-70-5-off` | 1/0/2 | 2/0/1 |
| `mild-70-10-on` | 3/0/0 | n/a |
| `mild-70-10-off` | 3/0/0 | 2/0/1 |
| `mild-70-15-on` | 3/0/0 | n/a |
| `mild-70-15-off` | 3/0/0 | 2/0/1 |
| `weak-30-5-on` | 2/0/1 | 1/1/1 |
| `weak-30-5-off` | 2/0/1 | 2/0/1 |
| `weak-30-10-on` | 3/0/0 | 3/0/0 |
| `weak-30-10-off` | 3/0/0 | 3/0/0 |
| `weak-30-15-on` | 2/0/1 | 2/0/1 |
| `weak-30-15-off` | 1/0/2 | 1/0/2 |
| `weak-50-5-on` | 7/1/4 | 3/2/7 |
| `weak-50-5-off` | 2/0/1 | 2/0/1 |
| `weak-50-10-on` | 2/0/1 | 1/0/2 |
| `weak-50-10-off` | 2/0/1 | 1/0/2 |
| `weak-50-15-on` | 2/0/1 | 1/0/2 |
| `weak-50-15-off` | 2/0/1 | 1/1/1 |
| `weak-70-5-on` | 2/0/1 | 0/0/3 |
| `weak-70-5-off` | 1/0/2 | 2/0/1 |
| `weak-70-10-on` | 3/0/0 | 2/1/0 |
| `weak-70-10-off` | 3/0/0 | 2/0/1 |
| `weak-70-15-on` | 3/0/0 | 0/1/0 |
| `weak-70-15-off` | 2/0/1 | 2/0/1 |
| `consistent-80-8` | 5/1/6 | 3/2/7 |
| `consistent-80-8-literals` | 4/1/7 | 5/0/7 |
| `ast-0.70-10-80` | 2/1/0 | 2/1/0 |
| `ast-0.70-10-100` | 2/1/0 | 2/1/0 |
| `ast-0.70-15-80` | 2/1/0 | 2/1/0 |
| `ast-0.70-15-100` | 2/1/0 | 2/1/0 |
| `ast-0.75-10-80` | 9/2/1 | 7/4/1 |
| `ast-0.75-10-100` | 2/1/0 | 2/1/0 |
| `ast-0.75-15-80` | 2/1/0 | 2/1/0 |
| `ast-0.75-15-100` | 7/5/0 | 5/7/0 |
| `ast-0.80-10-80` | 2/1/0 | 2/1/0 |
| `ast-0.80-10-100` | 7/5/0 | 5/6/1 |
| `ast-0.80-15-80` | 2/1/0 | 2/1/0 |
| `ast-0.80-15-100` | 2/1/0 | 2/1/0 |
| Semantic | Not measured | Not measured |

### Reporter filter stress test

Pass unit findings and the sampled representatives through the existing `selectNewClones` with their files marked changed and each finding marked new. This isolates import-only and inline Rust `#[cfg(test)]` filters. It does not simulate the probability of a historical finding appearing in a real PR.

| Profile | Unit findings before → after | All sample after (C/B/N) | Additional sample after (C/B/N) |
| --- | ---: | ---: | ---: |
| `mild-50-5-on` | 459 → 313 | 8/1/1 | n/a |
| `mild-50-5-off` | 485 → 339 | 9/1/0 | 7/3/2 |
| `weak-50-5-on` | 497 → 346 | 7/1/3 | 3/2/4 |
| `mild-50-10-on` | 177 → 124 | 8/0/1 | n/a |

### Git baseline controls

Use the snapshot as `--baseline-from-ref`, and run `scripts/report-new-clones.ts` with the changed-file list. The clean checkout is the unchanged control. The changed cases use a disposable untracked working-tree file, as supported by the local advisory command, rather than a committed throwaway branch. Copy `clampViewport` (`packages/video-sync/src/timelineGeometry.ts:109-125`), consistently rename it and its variables, then rewrite the same calculation with destructuring, reorganized assignments and inlined clamping. The longer rewrite also clears the 10-line minimum. Exact and normalization controls use the CI scan scope (`.`); AST controls use only the source unit and the probe. No control files remain.

Counts are new matches emitted in the comment; the scanner's raw `isNew` counts agreed for these controls.

| Profile | Unchanged | Exact copy | Renamed | Restructured |
| --- | ---: | ---: | ---: | ---: |
| `mild-50-5-on` | 0 | 1 | 0 | 0 |
| `mild-50-5-off` | 0 | 1 | 0 | 0 |
| `weak-50-5-on` | 0 | 1 | 0 | 0 |
| `mild-50-10-on` | 0 | 1 | 0 | 0 |
| `consistent-80-8` | 0 | 1 | 1 | 0 |
| `consistent-80-8-literals` | 0 | 1 | 1 | 0 |
| `ast-0.75-10-80` | 0 | 0 | 1 | 0 |
| `ast-0.80-10-100` | 0 | 0 | 1 | 0 |

## Ranked cleanup candidates by owner

These are reviewed leads, not instructions to extract immediately. Ranking favors a shared rule with a clear owner over generic syntactic reuse.

| Rank | Owning package | Evidence and proposal |
| ---: | --- | --- |
| 1 | Editor API transport | AST: `apps/editor/src/auth/api.ts:121-140` and `apps/editor/src/github/api.ts:221-240`. Share the URL-keyed TTL and in-flight request lifecycle while keeping fetch and invalidation policy per endpoint. |
| 2 | Rust engine page layout | Exact: `engine/viritura-engine/src/layout/page.rs:643-654` and `:771-782`. Give title-block height calculation and rendering a common metadata presence predicate. |
| 3 | Rust engine model (shared with WASM) | Exact at 30/5: `engine/viritura-engine/src/layout/mnx_layout/structure_flattening.rs:16-22` and `engine/viritura-wasm/src/lib.rs:1416-1422`. Build the measure-ID-to-index map once in an engine-owned helper; verify duplicate-ID semantics before extraction. |
| 4 | Rust engine measure layout | `engine/viritura-engine/src/layout/measure/helpers.rs:689-701` and `:741-753`. Consider a shared sequence-content visitor if the traversal rules are intended to evolve together; keep each output calculation separate. |
| 5 | Editor mode builders | Exact: `apps/editor/src/app/buildSetupMode.tsx:136-147` and `apps/editor/src/app/buildWriteMode.tsx:148-158`. Share the status-bar zoom/canvas props, leaving mode policy at each call site. |
| 6 | Editor settings persistence | Consistent identifiers: `apps/editor/src/store/debugSettingsStore.ts:37-59` and `apps/editor/src/store/importSettingsStore.ts:28-50`. Share the storage read/write mechanics, not the settings defaults or shape validation. |
| 7 | API email throttling | Exact: C1 above. The wrappers already share `PerEmailFixedWindowThrottle`. Consolidate only if the service registrations can retain separate quotas and configuration. |

## Local semantic feasibility

`--semantic-download` attempted to fetch the 548 MB CodeRankEmbed model from Hugging Face, but DNS resolution failed before the manifest could download. All three calibration-file-only attempts then exited in under 0.1 s with “the model … is not downloaded yet,” before embedding. The configured same-language thresholds were the model default (0.6375), 0.60 and 0.75 via `--semantic-same-threshold`. `--semantic-threshold` would instead change the cross-language threshold and indirectly shift the same-language cutoff.

The pinned CLI advertises Rust and C# function support for semantic mode, but the AST controls only verify AST. Operational semantic-language support, timing, embedded function counts, pair counts and precision could not be verified. No unit was timed out or classified as infeasible. Do not schedule semantic scans on current evidence. On a download-capable host, first rerun the calibration and verify representative Rust/C# pairs reach embedding; then try focused TS units such as `packages/midi` and `packages/video-sync` before considering the editor or engine. Cap each trial at 900 seconds, record cold and cached timings separately, and do not scan the whole repository.

| Unit | Family | Status | Runtime / functions / pairs / precision |
| --- | --- | --- | --- |
| `apps/desktop` | Rust | Model unavailable | Not measured |
| `apps/editor` | JS/TS | Model unavailable | Not measured |
| `apps/server-ui` | JS/TS | Model unavailable | Not measured |
| `apps/vscode-mnx-viewer` | JS/TS | Model unavailable | Not measured |
| `apps/website` | JS/TS | Model unavailable | Not measured |
| `examples/score-viewer-react-minimal` | JS/TS | Model unavailable | Not measured |
| `packages/audio` | JS/TS | Model unavailable | Not measured |
| `packages/core` | JS/TS | Model unavailable | Not measured |
| `packages/crdt` | JS/TS | Model unavailable | Not measured |
| `packages/format` | JS/TS | Model unavailable | Not measured |
| `packages/instrument-profiles` | JS/TS | Model unavailable | Not measured |
| `packages/midi` | JS/TS | Model unavailable | Not measured |
| `packages/monaco-react` | JS/TS | Model unavailable | Not measured |
| `packages/musescore-clipboard` | JS/TS | Model unavailable | Not measured |
| `packages/musicxml` | JS/TS | Model unavailable | Not measured |
| `packages/musx-import` | JS/TS | Model unavailable | Not measured |
| `packages/piano-roll` | JS/TS | Model unavailable | Not measured |
| `packages/playback` | JS/TS | Model unavailable | Not measured |
| `packages/renderer` | JS/TS | Model unavailable | Not measured |
| `packages/score-engine` | JS/TS | Model unavailable | Not measured |
| `packages/score-viewer-react` | JS/TS | Model unavailable | Not measured |
| `packages/score-viewer` | JS/TS | Model unavailable | Not measured |
| `packages/sound-profiles` | JS/TS | Model unavailable | Not measured |
| `packages/stb-vorbis-shim` | JS/TS | No eligible sources at baseline | Not measured |
| `packages/ui` | JS/TS | Model unavailable | Not measured |
| `packages/video-sync` | JS/TS | Model unavailable | Not measured |
| `engine/viritura-codegen` | Rust | Model unavailable | Not measured |
| `engine/viritura-engine` | Rust | Model unavailable | Not measured |
| `engine/viritura-wasm` | Rust | Model unavailable | Not measured |
| `server/Viritura.Api` | C# | Model unavailable | Not measured |
| `server/Viritura.Api.Tests` | C# | Excluded by inherited ignores | Not measured |
| `server/Viritura.GitHub` | C# | Model unavailable | Not measured |
| `server/Viritura.GitHub.Tests` | C# | Excluded by inherited ignores | Not measured |
| `server/Viritura.Infrastructure` | C# | Model unavailable | Not measured |
