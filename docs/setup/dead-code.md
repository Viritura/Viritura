# Production-only dead code audit

Run `pnpm lint:dead` for the existing comprehensive check, or
`pnpm lint:dead:production` for code reachable from shipped entry points without
test and Storybook consumers. Run these through pnpm scripts: loading the editor's
Vite configuration stages assets and requires pnpm's script environment.

The production audit runs as a non-blocking step in the pnpm PR job. Its log
contains findings or explicit analysis errors; the job summary records the outcome.
The ordinary knip check remains in `pnpm lint`, which the PR lint job runs as a
merge gate. Production mode is additional
evidence, not a replacement or a zero-debt merge gate.

In [the configuration](../../knip.ts), trailing `!` marks production entries and
source patterns. Test files, test directories, mocks, and stories remain available
to the comprehensive run but are excluded from the production project.
Package barrels remain production entries so published APIs are not mistaken for
dead implementation files.

Knip 6.44.1's Vite plugin classifies the server UI library entry as development-only,
even when it is also explicitly marked production. The server UI disables that
plugin and uses its single explicit entry; it has no Vite resolution aliases.
This avoids falsely reporting the OAuth consent page and its React dependencies
as unused. Other workspaces retain their plugins.

## Initial audit

Audited against main commit `2cd9e9f0` on 2026-11-29 with knip 6.44.1.
The comprehensive scan passed. After configuring production roots and correcting
the server UI false positive, production mode reported **16 files, 3 dependencies,
267 exports, and 29 types**. Findings are not counts of confirmed bugs.
This follow-up removes two confirmed obsolete implementations; its production
scan reports 14 files, with the other counts unchanged.

### Files

Paths below are relative to the repository root.

| Finding                                                                                                                                 | Classification                               | Evidence and disposition                                                                                                                  |
| --------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/editor/src/components/ScoreCanvas/canvasPainter.ts`                                                                               | Obsolete implementation                      | Only its tests import it; the live editor uses the renderer tile path. Remove in canvas cleanup PR 1.                                     |
| `apps/editor/src/components/transpositionLabel.ts`                                                                                      | Removed obsolete helper                      | Only its unit test imported it; no shipped wizard used the label. Removed with its test.                                                  |
| `apps/editor/src/hooks/NotePreviewEngine.ts`                                                                                            | Removed obsolete implementation              | Tests were its only consumers; live `useNotePreview` delegates to playback actions. Removed its tests and stale oscillator documentation. |
| `apps/editor/src/score/layoutBinding.ts`                                                                                                | Dormant feature seam                         | Tests and comments document the planned Setup/Engrave structure editor. Keep until that feature lands or is explicitly abandoned.         |
| `apps/editor/src/components/ChordTrackPrototype/{ChordTrackPrototype.tsx,index.ts,trackPainter.ts,types.ts,useTrackSurfaceViewport.ts}` | Intentional prototype, five files            | Used by the ChordTrack story and tests, not the shipped app. Keep unless retiring the prototype.                                          |
| `apps/editor/src/git/fs/inMemoryFs.ts`                                                                                                  | Test support                                 | Used by git/project tests. Keep; not abandoned production logic.                                                                          |
| `packages/playback/src/chordTestDevice.ts`                                                                                              | Test support                                 | Used by playback chord/instrument tests. Keep.                                                                                            |
| `packages/audio/src/assetStaging.ts`                                                                                                    | Build tooling                                | Used by `scripts/stageSounds.ts` and its test. Keep; production reachability does not cover the build pipeline.                           |
| `packages/ui/src/BrandLogo/{FolioFaviconExplorations.tsx,LogoExplorations.tsx}`                                                         | Intentional Storybook content, two files     | Imported by BrandLogo stories. Keep.                                                                                                      |
| `packages/ui/src/docs/design-language/{MaterialTierSamples.tsx,MotionSamples.tsx}`                                                      | Intentional documentation content, two files | Imported by the corresponding Storybook MDX pages. Keep.                                                                                  |

### Dependencies

- `examples/score-viewer-react-minimal`: `@viritura/score-engine` is required by
  its Vite asset-copy configuration. This is a false positive for removal, not
  an unused build dependency.
- `apps/editor`: `@viritura/score-viewer` is imported only by the framework-free
  viewer story. This is development-only usage, not a reason to remove the story.
  Moving the declaration to devDependencies is a separate cleanup.
- `packages/format`: `ajv-formats` is imported by validator generation and tests,
  not the shipped standalone validators. This is likewise development-only
  usage; moving the declaration is a separate cleanup.

### Exports and types

The 267 exports and 29 types are an **untriaged review queue**, including duplicate
barrel re-exports. Many are intentionally exposed to unit tests, such as state
reset functions and small pure algorithms. Others support dormant or story-only
features. These counts must not be presented as confirmed deletion candidates.
Review call sites and API intent individually; this PR does not remove them or
hide them with a broad ignore.

## Limits

Knip follows module usage, not runtime data flow. A class that is constructed and
stored in a ref still counts as used even if nobody reads that ref. Production
mode catches test-only painters but does not prove that `PageCache` runs. Compare
disagreeing duplicate implementations and trace the actual application path.
