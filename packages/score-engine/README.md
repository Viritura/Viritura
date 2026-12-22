# @viritura/score-engine

Framework-free music notation rendering kernel. MNX in; layout (Rust/WASM),
ink-only Canvas painting, SVG, geometry queries and a playback timeline out.

Page presentation — paper, shadows, zoom, scrolling, view modes, playhead
chrome — belongs to [`@viritura/score-viewer`](../score-viewer) (framework-free)
or [`@viritura/score-viewer-react`](../score-viewer-react).

> **Status:** `0.x`. Breaking changes are possible before `1.0.0`; pin an
> exact version. Public documentation:
> [viritura.com/developers](https://viritura.com/developers).

## Quick start

```sh
npm install @viritura/score-engine
```

```ts
import { loadEngine } from "@viritura/score-engine";

const engine = await loadEngine({ assetBaseUrl: "/score-engine/" });
const dl = engine.layout(mnx, { pageWidth: 800 });

const ctx = canvas.getContext("2d")!;
ctx.fillStyle = "#fff"; // paper is yours
ctx.fillRect(0, 0, canvas.width, canvas.height);
engine.paint(ctx, dl, { page: 0 });
```

`pageWidth: 0` selects unpaged (horizon) layout. `pageSetup` gives explicit
page height and margins in display-list units (CSS pixels at zoom 1).
Set `continuousVertical: true` with a finite `pageWidth` to lay systems out in
one naturally tall vertical page, ignoring printed page starts without
justifying systems to a finite page height.

Reader-specific `spacing` overrides express preferred staff and system gaps,
ink clearances and quarter-note duration spacing in staff spaces. They are
independent of `spatium`, which sets staff size. The optional
`verticalJustifyThreshold` sets the minimum natural page fill needed to spread
gaps: `0` always spreads and `1` never spreads. Omission retains the existing
page-specific rules. These overrides do not change the score or remove page
breaks. The separate page-turn planning threshold still affects turn choices.
The full-score and grand-staff layout paths do not yet honor all gap overrides.

## Serving the runtime files

The engine loads `wasm/`, `fonts/` and `score-engine.worker.js` at runtime
from one base URL, which defaults to the directory of the engine module. A
bundler moves the engine's code away from those files, so copy them from
`node_modules/@viritura/score-engine/dist/` into your static assets and pass
their URL as `assetBaseUrl`:

```sh
cp -r node_modules/@viritura/score-engine/dist/{wasm,fonts,score-engine.worker.js} public/score-engine/
```

See [Serving the files](https://viritura.com/developers#serving-the-files) for
the Content Security Policy and font requirements.

## Inline SVG in Node.js

Import the npm package as an external dependency in a Node build (including
Astro build-time code). The engine reads the bundled WASM and font files
directly. No static asset staging, DOM, or Canvas font registration is needed.

```js
import { readFile } from "node:fs/promises";
import { loadEngine } from "@viritura/score-engine";

const engine = await loadEngine();
const mnx = await readFile(new URL("./excerpt.mnx", import.meta.url), "utf8");
const music = await engine.toSvgExcerpt(mnx);
const clef = await engine.toSvgExcerpt(mnx, { include: ["clef"] });
```

`toSvgExcerpt` accepts MNX text or an object containing one part with one
staff. It engraves the supplied excerpt as a single unpaged system, not a
range extracted from a larger score. By default it keeps musical ink
(including notes, rests, ledger lines, beams, slurs, ties, articulations and
tuplets). Select any combination of `music`, `staffLines`, `clef`,
`keySignature`, `timeSignature`, and `barlines` with `include`. This filters
the engraved output; it doesn't reflow the music. A selection with no ink
rejects. Clef-only output uses the clefs printed in the supplied MNX; use a
one-measure excerpt with the desired opening clef for a standalone clef.
Use `toSvg` instead when you need page decorations or engraving knockouts.

The result is `{ svg, viewBox }`. The background is transparent, and all
ink inherits `currentColor`. The view box uses conservative ink bounds plus
`padding` (default `0.25` staff spaces per edge). Each SVG unit is one staff
space. In SVG coordinates, the top line of a standard five-line staff is
at `y = 0`, and the bottom is at `y = 4`, even if those lines aren't drawn.
For a CSS staff space of `s` pixels, set the SVG's width to `viewBox.width * s`
and its height to `viewBox.height * s`. Place the first staff line
`-viewBox.y * s` pixels below the SVG's top edge.

## Contract

- **Loading.** `loadEngine({ assetBaseUrl?, canvasFonts?, textFont? })` loads
  WASM once. Canvas fonts are registered by default in browser documents;
  pass `canvasFonts: false` to skip registration there. SVG export reads
  font bytes independently when needed. Failures from loading the engine
  reject with `EngineLoadError` (`wasm` / `font`) and a later call retries.
  Layout always uses Bravura metrics, so other music fonts are unsupported. The text face is
  registered under the private family `Viritura Serif`, so the host page's
  generic `serif` is untouched; `textFont: false` skips it and text falls back
  to the page's `serif`.
- **Opaque layouts.** `layout()` returns a `DisplayList` handle
  (`width`, `height`, `pageCount`, `paged`). Its internals are not API.
  `createLayoutWorker()` produces the same handles off the main thread.
- **Ink only.** `paint(ctx, dl, { page, region, ink, background })` draws under
  the caller's current transform (DPR, zoom, scroll) and never clears.
  `ink` recolours default black ink (dark themes) and keeps explicit colours.
- **Page-local geometry.** `measure`, `systems`, `measures`, `positionToCanvas`,
  `playhead` and `canvasToBeat` use page-local coordinates (`y = 0` is the top
  of that page). `horizonPaper` gives the paper rectangle for unpaged layouts.
- **Stable part IDs.** Parts are identified by the source MNX `parts[n].id`, or
  `#<n>` (0-based) when absent — the same in `info`, `measure`, geometry and
  `timeline`.
- **Timeline.** `timeline(mnx, { repeatExpansion })` is layout-independent and
  deterministic, uses real meters, and expands repeats by default.
- **SVG.** `toSvg(dl, { page, ink })` returns a standalone SVG with text and
  glyphs as outlines.
- **Large unpaged scores.** `createTileRenderer()` paints a viewport from
  cached tiles.

## Distribution

The engine is published to npm alongside `@viritura/score-viewer` and
`@viritura/score-viewer-react`, each versioned independently, and as a
standalone release archive for pages without a build step.

### npm

`pnpm build:npm-packages` (after `pnpm wasm:build`) writes each package's
`dist/`: an ES module with Viritura's internal workspace packages inlined,
declarations, and (for this package) the worker, `wasm/`, `fonts/` and
licences. `publishConfig` points the packed manifest at `dist/`, while the
workspace keeps importing `src/`. `pnpm verify:npm-packages --render` packs
all three, installs the tarballs into a fresh npm + Vite project and renders
with them in headless Chromium.

npm holds the released versions: the workspace manifests carry `0.0.0-dev`,
and the viewers depend on siblings through `workspace:^`, which packs as a
caret range.

Successful editor production deploys request a stable engine release from
the deployed commit. **Deploy Pages** offers `engine_bump` (`patch` by
default, or `skip`, `minor`, `major`), and publishing skips unchanged engine
inputs. Website-only deploys and merges to `main` do not publish npm
packages. The `next` channel no longer follows `main`; use workflow artifacts
to try unreleased changes.

For a standalone or coordinated stable release, run **Publish npm packages**
(`.github/workflows/npm-publish.yml`) from `main` and pick `patch`, `minor` or
`major` for each package to release. The run bumps each selected package from
its latest npm version (`pnpm score-release plan` shows the result locally),
verifies them together, and publishes in dependency order with npm trusted
publishing (no token) and provenance. Each release gets a
`<package>-v<version>` tag and GitHub Release; the engine's carries the zip
archive. A viewer released on its own is verified against the engine from npm,
and the run refuses releases whose ranges would not resolve. The default
`dry_run` does everything except upload. Keep changelog entries under
`Unreleased` and move them under the version after a release.

### Release archive

`pnpm build:score-engine-dist` (after `pnpm wasm:build`) writes
`dist/score-engine/`: ESM bundles `score-engine.js`, `score-engine.worker.js`
and `score-viewer.js` with all workspace code inlined, declarations, `wasm/`,
`fonts/`, licences and a `manifest.json` with the commit and SHA-256 of every
file. The bundles find `wasm/`, `fonts/` and the worker next to themselves.

CI (`.github/workflows/score-engine-dist.yml`) uploads this as a workflow
artifact on pushes to `main` that change the bundle's inputs (the Rust engine,
fonts, or the core/format/midi/renderer/score-engine/score-viewer packages).
Release archives are attached to engine releases by the publish workflow.
