# Local development workflow

This page is the operational reference for installing the repository, running
validation, using build caches, and deploying already-validated artifacts.

## Initial setup

Prerequisites:

- Node.js 24 LTS;
- pnpm 9 through Corepack;
- Git LFS for the bundled SoundFont;
- the Rust toolchain pinned by `engine/rust-toolchain.toml`, plus Rust 1.94.0 or
  newer for desktop work;
- `wasm-pack` and the `wasm32-unknown-unknown` target; and
- the .NET 10 SDK for API work.

From the repository root:

```bash
corepack enable
git lfs pull
corepack pnpm install
cargo install wasm-pack
cargo install cargo-watch
rustup target add wasm32-unknown-unknown
corepack pnpm wasm:build
```

`pnpm install` runs the `prepare` script, which points Git's
`core.hooksPath` at the versioned `.githooks` directory. Reinstall or verify the
hooks explicitly with:

```bash
pnpm hooks:install
git config --get core.hooksPath
```

The expected hook path is `.githooks`.

Linux CI installs Binaryen from the distribution package repository before
building WASM. `wasm-pack` uses the resulting `wasm-opt` on `PATH`, avoiding its
fallback GitHub release download while keeping release optimization enabled.
For the same setup on Debian or Ubuntu, install it with
`sudo apt-get install binaryen`.

After the hooks are active, creating or checking out a fresh linked Git
worktree automatically runs a frozen pnpm install when its dependency links are
missing or stale. The hook does not run dependency checks in the primary
workspace. pnpm reuses its machine-wide content-addressed store, so packages
are not downloaded separately for every worktree. Lifecycle scripts and pnpmfile
hooks remain disabled during this automatic checkout restore. This host
installation is for local agents, tests, and build commands; development
service containers separately reuse the content-addressed Docker dependency
volumes described below.

## Daily commands

| Task                                                  | Command                               |
| ----------------------------------------------------- | ------------------------------------- |
| Start the interactive service picker                  | `pnpm tsx scripts/dev.ts`             |
| Start editor, website, Storybooks, and WASM watcher   | `pnpm dev:all`                        |
| Run JavaScript and TypeScript tests                   | `pnpm test`                           |
| Run the full Rust engine suite                        | `pnpm test:rust`                      |
| Run one Rust test                                     | `pnpm test:rust <test-name>`          |
| Run the Rust WASM binding tests                       | `pnpm test:rust:wasm`                 |
| Run the desktop Rust tests                            | `pnpm test:desktop`                   |
| Run the VST probe tests                               | `pnpm test:vst-probe`                 |
| Run the .NET solution tests                           | `pnpm test:dotnet`                    |
| Run the complete lint gate                            | `pnpm lint`                           |
| Lint CSS (see [CSS lint](css-lint.md))                | `pnpm lint:css`                       |
| Manually audit code unused by production entry points | `pnpm lint:dead:production`           |
| Run all non-browser release checks                    | `pnpm validate`                       |
| Run functional browser tests                          | `pnpm e2e`                            |
| Run the required browser smoke subset                 | `pnpm e2e:smoke`                      |
| Smoke-test a deployed Pages website                   | `pnpm e2e:deployed`                   |
| Run headed browser performance scenarios              | `pnpm test:perf:browser`              |
| Build the TypeScript workspace                        | `pnpm build` / `pnpm build:ts`        |
| Build the Rust workspace                              | `pnpm build:rust`                     |
| Build WASM when inputs changed                        | `pnpm build:wasm` / `pnpm wasm:build` |
| Force a WASM rebuild                                  | `pnpm wasm:build:force`               |
| Build the .NET solution and server UI                 | `pnpm build:dotnet`                   |
| Build the desktop app                                 | `pnpm build:desktop`                  |
| Build the local API container image                   | `pnpm build:api-image`                |
| Build a VSIX                                          | `pnpm build:vsix`                     |
| Assemble the deployable static site                   | `pnpm build:site`                     |
| Build all core language ecosystems                    | `pnpm build:all`                      |

See [the dead code checks](dead-code.md) for how to interpret Knip findings
without deleting test support, prototypes, or build tooling.

`pnpm test` covers the JavaScript and TypeScript workspace only. Run
`pnpm validate` before opening a pull request to include strict Rust and .NET
gates, every unit-test graph, all dependency lockfile audits, the generated
WASM build, and the deployable site build. Browser tests remain separate:

- `pnpm e2e:smoke` runs the tagged, deterministic Chromium subset used by the
  Pages release gate. It checks editor boot, rendering, Help, a metadata edit,
  and Undo. Account requests are held at an unauthenticated test boundary; the
  suite does not exercise API behavior or filesystem import, save, or download
  flows. Browser tests do not run on pull requests.
- `pnpm e2e` runs every functional browser test, including the longer
  collaboration lifecycle scenario. Run it locally when changing the broader
  browser workflows; scheduled production monitoring is intentionally deferred.
- `pnpm e2e:deployed` checks the deployed website homepage and documentation
  route. The Pages release workflow runs it first against a SHA-specific
  Cloudflare preview and then against the production custom domain.
- `pnpm test:perf:browser` exclusively owns `e2e/performance/`. It requires an
  installed Chrome browser and an interactive desktop because measurements run
  headed; it is not a required PR or deployment gate.

For local functional runs, start the worktree UI with `pnpm dev:stack up ui`,
copy the editor URL from `pnpm dev:stack url`, and set `PLAYWRIGHT_BASE_URL` to
that URL before invoking Playwright. When `PLAYWRIGHT_BASE_URL` is absent, the
Playwright configuration starts a standalone editor server, which is intended
for CI.

`pnpm test:rust` owns an atomic PID lock under `engine/target`. A second full
suite exits instead of competing for Cargo artifacts or process-global test
state. Use this command for full and focused engine tests rather than creating
an alternate `CARGO_TARGET_DIR`.

### GitHub Actions caches and editor tests

The `PR` workflow runs on pull requests and pushes to `main`. Only `main`
publishes shared pnpm, NuGet, Rust, and browser WASM caches; a pull request can
read those caches but still installs dependencies or builds missing outputs.
Browser WASM is keyed by the same source and toolchain fingerprint as
`pnpm wasm:build`. A preparation job stages it once, then passes it to the
workspace build and all three editor Vitest shards. Every shard must pass
the `Required` check.

To measure cold and warm CI, compare a `main` push that populates missing caches
with a full rerun of that same workflow run. Compare the time from workflow
creation until `Required` finishes (from the attempt start on reruns), and check
the cache-hit logs so queue time is not mistaken for build time.

### .NET test hang diagnostics

`pnpm test:dotnet` aborts a test host after two minutes without test progress,
capturing a minidump, the active-test sequence, and TRX results under
`test-results/dotnet`. PR and API deployment validation jobs have a twenty-minute
outer limit and upload diagnostics on failure or cancellation. Tests are not
automatically retried: inspect the sequence and dump before rerunning a hung job.

API fixtures that otherwise use the default development database use
`IsolatedApiFactory` instead. Each factory owns a temporary SQLite database with
connection pooling disabled, so parallel host startups do not compete for the
development database's migration lock or share authentication state. Existing
fixtures with explicit database configuration keep their own isolation.

### Browser memory diagnostics

The editor samples memory estimates and numeric editor counters every 10 seconds,
retaining at most 60 samples (roughly ten minutes). Large scores normally use
about 0.5 GiB of JS heap and worker WASM, so absolute warnings require three
consecutive samples at 1.5 GiB of JS heap or engraving WASM linear memory, or 80%
of the reported JS heap limit. Growth rules are the primary signal for the same
document: at least 128 MiB and 50% over two minutes (rapid growth), using only
baselines taken after the document's first two minutes so initial layout
allocations do not trigger a warning. Rapid JS heap growth must qualify for
three consecutive samples, normally 20 seconds from first reading to confirmation,
so temporary editing or playback allocations reclaimed by garbage collection
do not immediately produce a toast. Rapid WASM capacity growth still qualifies
on a single sample because freeing objects does not shrink linear memory.
Slow growth also qualifies when the JS heap remains
512 MiB above the lowest reading taken after the document's first two minutes for
three consecutive samples (sustained growth). Warnings have a five-minute
cooldown; they indicate pressure, not proof of a leak.

Use **Settings > Rendering > Download diagnostics** for the current history, or
**Download saved report** for the last warning (otherwise the latest checkpoint).
A bounded checkpoint is saved locally every minute and on page visibility/exit
events; the latest warning is saved separately so subsequent checkpoints cannot
erase it. Reports survive reloads when browser local storage is available.
A crash can still lose the time since the last checkpoint. Downloads and local
storage failures are reported in the UI and console.

Reports contain build asset identifiers, the page-load time, timestamps and page
uptime, numeric score size and rendering counters, zoom, playback status, live
SF2 synth counts with their SoundFont copy sizes, memory estimates, and
dirty/visibility flags. Up to 40 event markers record playback status changes,
document switches, zoom changes, and tab visibility changes with numeric values
only. Reports do not
include filenames, score contents, URLs with query strings, account details,
console messages, or automatic uploads. Only the latest checkpoint and warning
are stored; each is limited to 128 KiB of text.

Chromium/Edge's nonstandard `performance.memory` is approximate and may be
unavailable; missing readings are `null`, not zero. Main-thread WASM bytes are
sampled directly; layout-worker WASM bytes are polled every 10 seconds and after
layouts and include the reading's age. Worker readings older than two minutes are
excluded from warnings. WASM linear memory is allocated capacity, not live usage, and
does not shrink after objects are freed. Attached canvas RGBA estimates exclude
offscreen tiles; the score tile cache reports its own retained RGBA estimate.
SoundFont copy sizes count the bytes handed to each synth worklet, not the
worklet's decoded samples. None of these estimates covers GPU copies or other
native allocations. These
overlapping measurements must not be summed into total tab memory; use Edge's
Memory/Performance tools and heap snapshots for allocation ownership.

### Editor PWA

Production browser builds emit `manifest.webmanifest`, `sw.js`, and generated
PNG icons from the shared favicon. Vite development and Storybook do not
register a service worker. Desktop frontend builds disable the PWA plugin via
`VIRITURA_DESKTOP_BUILD=true`; externalizing the SF2 for Pages/CDN builds does
not disable the PWA. The Tauri
runtime also skips registration and OS web-file handling.

The editor window title uses the score metadata title, falling back to the
filename and then `Untitled`, with a dot for unsaved changes. Browser tabs append
the Viritura name; installed app windows omit that redundant suffix and update
when the display mode changes.

The Workbox precache includes the editor shell, lazy JS/CSS chunks, engraving
WASM, notation fonts, schema, bundled MNX examples, audio worklets, and reverb
impulse responses. The built-in SF2 is an explicit, content-revisioned precache
entry outside the glob size limit: it uses the exact configured
`VITE_VIRITURA_ASSET_BASE_URL` URL when hosted on R2, or the app-local URL without
that override. Its revision is derived from the canonical bundled SF2, not from
the deployment directory where Pages removes the large file. Offline readiness
includes successfully caching this roughly 119 MiB download. MUSX converter
binaries, other remote responses, and user documents are not cached.
CI restores the canonical SF2 with a targeted Git LFS pull before editor builds;
a pointer file is not accepted as a sound-library revision.
Cached responses retain the cross-origin-isolation headers required
by the engraving engine. A failed precache install must not report offline
readiness.

The engraving precache includes only the hash-named WASM binary and JS glue
selected by the production editor build. The main thread and layout worker
initialize separately but request the same URLs, so both use the installed
precache offline. Unhashed assets remain staged for development and other
consumers, but are not downloaded again during service-worker installation.

Updates wait without interrupting an active editing session. Keep
`skipWaiting: false` and prompt-mode registration. Because an ordinary reload
keeps the old page as a client until the replacement loads, a page that starts
with an update already waiting activates it and reloads once, but only when the
waiting worker confirms it is the sole window client, including uncontrolled
clients. File launches, unsaved documents, user interaction during startup, and
failed client checks never trigger an automatic reload. Workbox's service-worker
generator still requires Babel 7; the
scoped `workbox-build>@babel/core` override retains the patched Babel 7 line
without changing the editor's Babel tooling.

File launches use `/?open-file=1` to bypass default-score startup. The Start
Center remains available when that URL has no launch data, and closes when a
delayed file successfully opens. The supplied filesystem handle passes through
the normal validated MNX opening flow so Save and recent documents continue to
work.

For release verification, use a production build served over HTTPS (or
localhost), install it in Windows Chrome/Edge, approve file handling, and test
double-click, Save, offline restart, and an update while another window has
unsaved edits. Development servers intentionally cannot verify service-worker
install/update behavior.

### Radix dependency updates

Keep Radix Dialog, Popover, Dropdown Menu, Tooltip, and Select compatible with
the same focus-scope implementation. Mixing old and new focus-scope versions
can trap focus in competing scopes when a Select opens inside a Dialog.
Validate these updates with the editor's StartCenter, BarInstrumentChangeDialog,
and ChordTrackSettings tests, not only the UI package tests.

### npm security overrides

The root `package.json` owns workspace-wide pnpm security overrides. Keep the
patched lower bounds current and regenerate `pnpm-lock.yaml` after changing
them. The scoped `glob`, `minimatch`, and `@azure/msal-node` overrides cross
major versions because their upstream tooling still requests vulnerable
releases; remove them when the parent dependencies require patched versions.
Validate changes with `pnpm audit`, the affected workspace tests, and Storybook
and VSIX tooling checks. Storybook configuration uses explicit local `.ts`
entry points so its native ESM loader can resolve them.

The `@astrojs/astro2tsx` package extension keeps its `@emnapi/runtime` in step
with its `@emnapi/core`: mixed 1.x and 2.x versions make `astro check` fail.
Remove the extension once upstream supplies a compatible runtime, and verify
with `pnpm --filter @viritura/website build`.

### Clone discovery and source review

[Issue #656](https://github.com/Viritura/Viritura/issues/656) records the
jscpd configuration experiment and semantic follow-up to
[PR #657](https://github.com/Viritura/Viritura/pull/657). The historical
[semantic decision ledger](https://github.com/Viritura/Viritura/blob/bc32cd5257f3b575544fc2405537ef16d62e0c21/docs/setup/semantic-clone-audit.csv)
records 1,148 reported pairs from frozen snapshot
`460a406d96a30556e9763ee578edea8c87c53657`: 248 initial unit findings, 328
whole-engine findings, and 572 whole-editor findings. Its classifications
describe the original review checkout, not the current tree. The follow-up
reconciled deferred and port-affected findings; distinct pitch, anchor, grace
and obstacle policies remain separate where sharing would change behavior.

This is a completed reported-match audit, not an exhaustive duplication census.
Repository-wide cross-unit and cross-language coverage was explicitly excluded
from completion; only bounded boundary probes were reviewed. Calibration
recovered just one of nine known anchors, and whole-unit engine/editor semantic
scans took about 89/150 minutes. Use local semantic mode only for focused,
opt-in investigations, not scheduled or PR-wide checks. Keep configuration,
raw reports and logs under ignored `test-results/jscpd-experiment/`; never commit
model cache artifacts. The historical ledger contains reviewed decisions, not
raw scanner output. See the issue for measured results and validation.

### Rust dependency-audit exceptions

`pnpm audit:rust` runs `cargo audit` against each Rust lockfile
(`engine/Cargo.lock`, `apps/desktop/src-tauri/Cargo.lock`, and
`tools/vst-reverb-probe/Cargo.lock`). A small number of advisories are ignored
via explicit `--ignore` flags. Each exception is temporary and must be removed
as soon as a compatible upstream fix is available.

| Advisory          | Lockfile                            | Platforms | Rationale / review condition                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| ----------------- | ----------------------------------- | --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| RUSTSEC-2026-0192 | `engine/Cargo.lock`                 | all       | Pre-existing engine exception.                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| RUSTSEC-2024-0429 | `apps/desktop/src-tauri/Cargo.lock` | Linux/BSD | `glib 0.18.5` unsound `VariantStrIter` iterators, reached only through `tauri 2.11.5 → gtk 0.18.2 → glib 0.18.5` (and `tauri-plugin-dialog`). The fix is `glib >= 0.20`, which requires GTK4/WebKitGTK-6; Tauri 2.x is locked to the GTK3 stack, so no compatible upgrade exists. Windows/macOS do not pull `gtk`/`glib`. Remove once the desktop shell adopts a Tauri release on the GTK4 stack. See [Viritura#3](https://github.com/Viritura/Viritura/issues/3). |

The Rust security API check also denies direct use of
`glib::Variant::array_iter_str`, the only public constructor for the affected
iterator. This prevents Viritura from making the advisory reachable while #3
tracks the upstream GTK4 migration. The source-level check does not inspect
dependency internals, so the lockfile audit remains necessary to detect changes
in the Tauri graph.

The remaining desktop warnings (unmaintained GTK3-family crates `atk`/`gdk`/`gtk`
and their sys/macro crates, `proc-macro-error`, and the `unic-*` crates) are
informational and are not ignored: `cargo audit` reports them without failing,
and they clear with the same GTK4 migration.

The editor and website bundle with **Vite 8** (Oxc transform + Rolldown
optimizer). The React Compiler runs through Babel via `@rolldown/plugin-babel`
with `@vitejs/plugin-react`'s `reactCompilerPreset()`; see
`apps/editor/vite.config.ts`. `.npmrc` sets `virtual-store-dir-max-length`
so pnpm's virtual-store paths stay under the Windows `MAX_PATH` limit in deep
worktree checkouts — keep it when working from nested worktree directories.

## Parallel worktrees (Docker + Traefik)

To develop several Git worktrees at once without port collisions, run each
worktree's selected stack in containers behind a single shared Traefik proxy.
Each worktree has its own compiler output, internal service DNS, and
`*.<slug>.viritura.localhost` routes, with no per-worktree host ports. The API
runs once from the primary checkout at `api.viritura.localhost`.

```bash
pnpm dev:stack up backend # primary checkout only: shared API and server UI
pnpm dev:stack up         # worktree: editor using the shared API
pnpm dev:stack up storybook-mnx
pnpm dev:stack up full    # primary checkout only: all UI surfaces and the shared backend
pnpm dev:stack status
pnpm dev:stack stop      # short pause; keep containers
pnpm dev:stack down      # remove containers; keep compiler output
```

Chromium browsers resolve `*.localhost` to `127.0.0.1` automatically, so no
`hosts` edits are needed. VS Code ships matching tasks
(`Viritura: Worktree App (Docker/Traefik)` and friends). In GitHub Copilot's
desktop app, **Run** starts the default stack, streams its logs, and opens
the editor URL when ready. Start Docker and the shared backend first.
Browser-facing variables use routed public URLs;
container-to-container variables use Compose DNS such as `http://api:8080`.
Full profile, environment, persistence, and cleanup reference:
[`infra/dev/README.md`](../../infra/dev/README.md).

UI-capable worktree profiles automatically build missing or stale WASM through a
one-shot Docker builder with isolated Cargo and wasm-pack caches. A fresh
worktree does not require Rust, wasm-pack, or .NET on the host before
`pnpm dev:stack up`.

## Build caches

### Cargo

All native builds, tests, Clippy runs, code generation, and WASM compilation
share `engine/target`. Do not create task-specific `target-*` directories. The
development and test profiles use incremental compilation with line-level debug
information to reduce Windows PDB size and linking cost.

If a Windows linker reports a corrupt PDB, stop every Cargo process and delete
only the named corrupt output. Do not create a permanent alternate target as a
workaround. Use `cargo clean` only when the shared cache is genuinely invalid;
it discards the most valuable local build cache.

### WASM

`pnpm wasm:build` hashes the Rust engine/WASM sources, Cargo manifests and lock
file, Rust configuration, `rustc -Vv`, the `wasm-pack` version, and the
version of any `wasm-opt` on `PATH` for release builds (wasm-pack prefers it
over its own download, so a host Binaryen changes the optimized output). It invokes
`wasm-pack` only when that digest changes or an expected output is missing. The
marker lives beside the ignored generated package at
`engine/viritura-wasm/pkg-browser/.build-cache.json`. If an installed
`wasm-opt` cannot report its version, the release build fails rather than
reusing a potentially mismatched cache.

Use `pnpm wasm:build:force` after changing external tooling that is not part of
the recorded inputs or when diagnosing a suspected stale artifact.

### Turbo and site assembly

`pnpm build:site` first refreshes the content-hashed WASM producer, runs the
website, editor, and public MNX Storybook through Turbo, then copies their
declared outputs into root `dist`. Turbo keys include canonical shared assets,
the site mode, WASM input digest, API and asset base URLs, and the
external-SoundFont setting. Repeating an unchanged site build should restore
package outputs from `.turbo` and only redo the inexpensive root assembly.
The assembled MNX hub and playground live under `dist/mnx`; the MNX Storybook
is nested at `dist/mnx/examples`.

`pnpm build:desktop` prepares WASM and the editor exactly once, then invokes the
Tauri command that consumes `apps/editor/dist`. Direct
`pnpm --filter @viritura/desktop dev` and `build` remain reliable from a clean
checkout: Tauri's normal lifecycle hooks prepare those dependencies themselves.
The package-local `build:prebuilt` command is reserved for root orchestration.

`pnpm build:vsix` restores/builds the extension host and webview through Turbo,
stages declared extension media, and packages the VSIX without rerunning those
producers. It needs no Rust toolchain: the extension and the website render
with the published `@viritura/score-viewer-react` and `@viritura/score-engine`
packages pinned in their `package.json`, and stage WASM and fonts from the
installed engine package. The editor keeps using the workspace packages and
the local WASM build.

Do not edit package `dist`, Storybook static output, or generated WASM by hand.

## Git quality gates

The versioned hooks divide validation by cost:

- **pre-commit** checks staged formatting and runs language-specific lint for
  the staged file categories;
- **pre-push** runs complete `pnpm lint` and Git LFS pre-push.

The pre-push lint covers whole-tree checks that staged-file validation cannot:
Knip export analysis, generated schema drift, repository structure, and local
formatting exclusions. Builds and test suites run in pull-request CI.
`git push --no-verify` remains an explicit emergency bypass; it should not be
part of the normal workflow.

The PR workflow's lint job runs the same complete `pnpm lint` in parallel with
the builds, and its result gates merging, so a bypassed hook cannot land
lint failures on `main`.

## Production deployments

Static production deployments run through the **Deploy Pages** GitHub Actions
workflow. Start it manually from `main` and choose `website`, `editor`, or
`all`; website-only releases do not deploy `viritura-app`. Each selected target
is uploaded to a SHA-specific Cloudflare Pages preview, smoke-tested there, and
promoted to production only if its preview passes.

Editor deploys also request a stable engine npm release using the selected
`engine_bump` (`patch` by default). The follow-up publish workflow skips
unchanged engine inputs; website-only deploys and merges to `main` do not
publish packages. Choose `skip` to deploy without an engine release.

The API still deploys through the manual **Deploy API** workflow in GitHub
Actions. It builds and validates the API without deployment credentials, then
passes the resulting artifact to an environment-protected deployment job. There
is no local production upload command.

See [production-deployment.md](production-deployment.md) for the complete
topology, API deployment, configuration, verification, and rollback runbook.

`scripts/build-cloudflare-pages.sh` is the shared build entrypoint used by the
workflow for the configured website and editor Pages projects.
