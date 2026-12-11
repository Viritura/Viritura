# @viritura/score-viewer-react

> Embeddable React components (`<ScoreViewer>` and `<ScoreView>`) for rendering MNX music
> notation in the browser. Thin wrappers over [`@viritura/score-viewer`](../score-viewer).

> **Status:** `0.x`. Breaking changes are possible before `1.0.0`; pin an
> exact version. Requires React 19.2 or later.

## Quick start

```sh
npm install @viritura/score-viewer-react
```

Copy the engine's runtime files into your static assets (see the
[`@viritura/score-engine` README](../score-engine#serving-the-runtime-files)),
then:

```tsx
import { ScoreViewer } from "@viritura/score-viewer-react";

function MyDocs() {
  return (
    <ScoreViewer
      mnx={mnxJsonString}
      assetBaseUrl="/score-engine/"
      defaultFitMode="width"
      defaultViewMode="page"
      enableCtrlWheelZoom
    />
  );
}
```

That's it. The DOM viewer lazy-loads the WASM engine + Bravura font on
first mount; subsequent instances share the same engine.

Use `<ScoreViewer>` when you want the complete embeddable viewer with zoom,
fit, view-mode controls, and Ctrl-scroll zoom. Use `<ScoreView>` when you want
only the score canvases and plan to provide your own chrome.
For cropped fragments or edge-to-edge surfaces, pass `bare` to either component to remove the
viewer's default viewport padding (the Drum Kit editor uses this mode).
Pass `useWorker` to either component to run layout in a dedicated Web Worker
rather than on the main thread. Canvas painting still runs on the main thread.

## View Modes

```tsx
<ScoreViewer
  mnx={mnxJsonString}
  availableViewModes={[
    "page",
    "horizontal",
    "spread",
    "spread-horizontal",
    "horizon",
    "reader-page",
    "reader-spread",
    "reader-scroll",
  ]}
  defaultViewMode="spread"
  defaultFitMode="width"
  controls={{ score: true, viewMode: true, zoom: true, fit: true }}
/>
```

`horizon` uses the same continuous, unpaginated layout as the Viritura editor
and renders only the visible tiles so very long scores remain browser-safe.
Hosts can set `fitMode="height"` to fit the score vertically while preserving
horizontal scrolling. In Horizon this uses the engraved content/paper height,
not the width of the entire piece.

The reader modes size their page layout to the available viewport and reflow
after it settles at a new size. By default, reader pages and spreads fit the
page, while vertical scroll fits the width; set `defaultFitMode` or `fitMode`
to override. The floating controls expose a navigation toggle, disabled in
two-column mode, and a cover-page selector in reader spread mode. `reader-spread`
fits two pages across; cover policy defaults to `"auto"` based on the reflowed
layout and can be overridden with `"on"` or `"off"`. `reader-scroll` uses
continuous vertical packing and the tile renderer, keeping long scores from
requiring one tall canvas and preventing horizontal scrolling.

Use the existing `spatium`/staff-size controls for staff size and pass
`spacing={{ quarterNote: 4, systems: 10 }}` to tune rhythmic and system
density in staff spaces. These options affect only the rendered layout, not
the MNX source. Reader modes need a host element with a measurable width and
height.

Hosts can expose page and staff-size selectors with `pageSizeOptions`,
`staffSizeOptions`, and the corresponding `controls` flags. The page-size
selector is hidden in Horizon and reader modes because their page geometry is
controlled by the viewport.

If an MNX document contains multiple `scores[]` entries, hosts can provide
`scoreOptions` and handle `onScoreIndexChange` to show a score selector in the
same control surface.

For hosts that need rewritten asset URLs, such as VS Code webviews, pass a base
URL containing `wasm/` and `fonts/` folders:

```tsx
<ScoreViewer mnx={mnxJsonString} assetBaseUrl={webviewAssetBaseUrl} />
```

## With a playhead

```tsx
import { useState, useEffect } from "react";
import { ScoreView } from "@viritura/score-viewer-react";

function PlayingScore({ mnx }: { mnx: string }) {
  const [beat, setBeat] = useState(0);

  useEffect(() => {
    const id = setInterval(() => setBeat((b) => b + 0.5), 250);
    return () => clearInterval(id);
  }, []);

  return (
    <ScoreView mnx={mnx} pageWidth={800}>
      <ScoreView.Playhead beat={beat} partId="p1" follow style={{ color: "red" }} />
    </ScoreView>
  );
}
```

## Per-page overlays

```tsx
<ScoreView mnx={mnx} pageWidth={800} pagesPerRow={2}>
  <ScoreView.Page page={0}>
    <div style={{ position: "absolute", top: 8, right: 8, color: "#888" }}>Page 1</div>
  </ScoreView.Page>
  <ScoreView.Page page={1}>
    <div style={{ position: "absolute", top: 8, right: 8, color: "#888" }}>Page 2</div>
  </ScoreView.Page>
</ScoreView>
```

## Hooks

For advanced consumers that need the engine + display list directly:

```tsx
import { useScoreEngine } from "@viritura/score-viewer-react";

function CustomViewer({ mnx }: { mnx: string }) {
  const { engine, displayList, loading, error } = useScoreEngine(mnx, {
    pageWidth: 800,
  });

  if (loading) return <div>Loading…</div>;
  if (error) return <div>Error: {error.message}</div>;
  if (!engine || !displayList) return null;

  // Roll your own paint loop, custom overlays, hit-testing, etc.
  return <CustomCanvas engine={engine} displayList={displayList} />;
}
```

## Props

| Prop                      | Type                                                          | Default  | Notes                                                            |
| ------------------------- | ------------------------------------------------------------- | -------- | ---------------------------------------------------------------- |
| `mnx`                     | `string \| object`                                            | —        | MNX JSON (string or parsed)                                      |
| `pageWidth`               | `number`                                                      | `800`    | Page width; ignored in `horizon`                                 |
| `pageHeight`              | `number`                                                      | A4 ratio | Page height in display-list units                                |
| `pageMargins`             | `{ top, right, bottom, left }`                                | 15 mm    | Margins scaled to the default A4 width                           |
| `spatium`                 | `number`                                                      | `7`      | Staff-space height in display-list units                         |
| `scoreIndex`              | `number`                                                      | `0`      | Which `scores[]` entry to render                                 |
| `scoreOptions`            | `{ index: number; label: string }[]`                          | `[]`     | Options for the score selector                                   |
| `zoom`                    | `number \| "fit-width" \| "fit-page"`                         | `1`      | 1.0 = 1 display-list pixel = 1 CSS px                            |
| `viewMode`                | `ScoreViewMode`                                               | `"page"` | Also accepts `reader-page`, `reader-spread`, and `reader-scroll` |
| `coverPage`               | `"auto" \| "on" \| "off"`                                     | `"auto"` | First-page pairing for `reader-spread`                           |
| `defaultCoverPage`        | `"auto" \| "on" \| "off"`                                     | `"auto"` | Uncontrolled cover-page preference                               |
| `onCoverPageChange`       | `(policy) => void`                                            | —        | Called when the reader cover selector changes                    |
| `defaultFitMode`          | `ScoreFitMode`                                                | `none`   | Reader defaults to page fit, or width for vertical scroll        |
| `controls.readerSettings` | `boolean`                                                     | `true`   | Show reader navigation and cover-page controls                   |
| `spacing`                 | `{ quarterNote?, systems? }`                                  | —        | Reader density in staff spaces                                   |
| `gap`                     | `number`                                                      | `16`     | CSS px between pages                                             |
| `assetBaseUrl`            | `string`                                                      | —        | Base URL of the engine's `wasm/`, `fonts/` and worker            |
| `useWorker`               | `boolean`                                                     | `false`  | Run layout in a dedicated Web Worker                             |
| `pagesPerRow`             | `number`                                                      | `1`      | Multi-page layout                                                |
| `onReady`                 | `(info: { engine, displayList }) => void`                     | —        |                                                                  |
| `onError`                 | `(err: EngineLoadError \| ParseError \| LayoutError) => void` | —        |                                                                  |
| `loadingFallback`         | `ReactNode`                                                   | text     | Custom loading UI                                                |
| `errorFallback`           | `(err: Error) => ReactNode`                                   | text     | Custom error UI                                                  |
| `className`               | `string`                                                      | —        |                                                                  |
| `style`                   | `CSSProperties`                                               | —        |                                                                  |

`viewMode="horizontal"` arranges rendered pages in one row; it does not select
the engine's unpaged layout. Use `viewMode="horizon"` for one continuous,
unpaged system.

Public documentation: [viritura.com/developers/score-viewer-react](https://viritura.com/developers/score-viewer-react).

## Composition slots

- **`<ScoreView.Page page={n}>`** — overlay container positioned over
  page `n`. Useful for badges, comments, annotations.
- **`<ScoreView.Playhead beat={n} partId="p1">`** — vertical playhead
  line auto-positioned via `engine.playhead`. Pass `follow` to keep it
  visible while playback advances, or `render={fn}` to customize the visual.

## License

MIT
