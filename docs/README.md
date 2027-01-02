# Viritura Documentation

Documentation for Viritura — a web-native collaborative music notation editor built around the W3C MNX format.

Project status and prioritization are maintained in GitHub. This directory owns
technical specifications, active design documents, experiment records, user
guides, and operational runbooks.

## Folder map

| Folder                         | Purpose                                                                                                            |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------ |
| [`overview/`](overview/)       | What Viritura is, why it exists, and its current technology choices.                                               |
| [`guide/`](guide/)             | Task-oriented user documentation published at `viritura.com/docs` and linked from in-app Help.                     |
| [`developers/`](developers/)   | Documentation for embedding the score engine, viewer and React components, published at `viritura.com/developers`. |
| [`spec/`](spec/)               | Stable reference material: data model, MNX coverage, Viritura extensions, file format, keyboard shortcuts.         |
| [`plans/`](plans/)             | Active or in-flight design documents. Each carries a status banner.                                                |
| [`experiments/`](experiments/) | Completed or shelved experiments and their findings.                                                               |
| [`setup/`](setup/)             | Local development, authentication, deployment, hosting, and production configuration runbooks.                     |

## Where to start

- **New to Viritura:** read [overview/project-overview.md](overview/project-overview.md) → [overview/architecture.md](overview/architecture.md).
- **Setting up and validating a local checkout:** read [setup/development.md](setup/development.md).
- **Handling duplicate code reports on PRs:** read [setup/duplicate-code.md](setup/duplicate-code.md).
- **Overriding a vulnerable transitive dependency:** read [setup/dependency-overrides.md](setup/dependency-overrides.md).
- **Fixing CSS lint errors:** read [setup/css-lint.md](setup/css-lint.md).
- **Setting up local GitHub auth:** read [setup/github-dev.md](setup/github-dev.md).
- **Configuring production auth and early access:** read [setup/production-auth.md](setup/production-auth.md).
- **Managing production configuration and secrets:** read [setup/production-secrets.md](setup/production-secrets.md).
- **Deploying current production:** read [setup/production-deployment.md](setup/production-deployment.md).
- **Managing Cloudflare static hosting:** read [setup/cloudflare.md](setup/cloudflare.md) and [plans/production-infrastructure.md](plans/production-infrastructure.md).
- **Working on authentication and production security:** read [spec/auth.md](spec/auth.md), [setup/production-auth.md](setup/production-auth.md), and [setup/production-deployment.md](setup/production-deployment.md).
- **Working on read-only score sharing:** read [plans/read-only-sharing.md](plans/read-only-sharing.md), [spec/auth.md](spec/auth.md), and [plans/production-infrastructure.md](plans/production-infrastructure.md).
- **Working on the engine or layout:** [spec/data-model-pipeline.md](spec/data-model-pipeline.md) and the performance [single source of truth](spec/performance-architecture.md).
- **Working on MNX parsing/serialization:** [spec/music-notationref-coverage.md](spec/music-notationref-coverage.md), [spec/viritura-extensions.md](spec/viritura-extensions.md), [spec/mnx-converter-coverage.md](spec/mnx-converter-coverage.md), [spec/dynamics.md](spec/dynamics.md), [spec/note-slide-markings.md](spec/note-slide-markings.md), [spec/lyric-extenders.md](spec/lyric-extenders.md).
- **Working on the editor UI:** [spec/engrave-mode.md](spec/engrave-mode.md), [spec/keyboard-shortcuts.md](spec/keyboard-shortcuts.md), [plans/score-and-parts.md](plans/score-and-parts.md).
- **Planning harp pedals:** [plans/harp-support.md](plans/harp-support.md) covers explicit settings, ranked pedal solutions with enharmonic alternatives, pedal-aware glissandos, and red noteheads.
- **Working on external MCP integration:** [spec/mcp-integration.md](spec/mcp-integration.md).
- **Planning live-session attribution and history:** [plans/collaborative-history.md](plans/collaborative-history.md) connects live collaboration, Git versioning, and MCP proposals.
- **Working on film/video scoring:** [spec/video-sync.md](spec/video-sync.md) — native Picture-in-Picture, Picture activity, shared transport synchronization, and future frame-critical scoring proposals.
- **Working on click sessions (Click activity):** [spec/click-sessions.md](spec/click-sessions.md): click-only engine, countoff, programmable subdivisions, folder and Gist setlists, and recording qualification.
- **Reviewing the server-synchronized click track experiment:** [experiments/server-synchronized-click-track.md](experiments/server-synchronized-click-track.md).
- **Embedding Viritura's renderer in another app:** read [developers/overview.md](developers/overview.md).
- **Looking at what's next:** browse [plans/](plans/) for in-flight work.

## Public guide terminology

Public guides are written for musicians. Explain instruments, scores,
instrumental parts, and layouts through the workflows they support, without
requiring knowledge of MNX internals. Mention formats and file extensions when
they matter for opening, saving, importing, or exporting files.

The [public terminology guide](guide/instruments-and-scores.md#terminology)
describes these concepts for readers. For the underlying data model, see
[Data Model Pipeline](spec/data-model-pipeline.md).

## Documentation style

Prefer the Oxford comma in lists of three or more items, including headings
such as **Scores, Parts, & Layouts**.

## Availability callouts

Use a GitHub-compatible Availability alert when a workflow has a material
browser, platform, host, permission, or account limitation:

```markdown
> [!NOTE]
> **Availability: Desktop app only**
>
> VST instruments require the native audio host.
```

Use a short label, explain the effect on the user, and name the fallback when
one exists. The public site renders these as editorial callouts; GitHub renders
the same source as an alert.

## Interactive documentation examples

Guide pages can mount a live React snippet instead of embedding a screenshot:

```md
:::interactive id="editor.percussion-palette"
:::
```

The website's registry loads snippets by ID when needed. Snippets can manage
their own state and keyboard input. The percussion example uses the editor's
workbench without saving to a document.

Snippets import the editor's own components from shared packages, so the guides
change when the editor does. `@viritura/percussion-workbench` holds the
percussion map. `@viritura/notation-controls` holds the chord track, chord
properties, tempo properties, string tuning, and harp pedals. Each snippet edits
a sample in memory and never saves. IDs: `editor.percussion-palette`,
`editor.tempo-inspector`, `editor.chord-symbol-entry`, `editor.chord-diagram`,
`editor.string-tuning`, and `editor.harp-pedals`.

## Rendered score samples

Engrave a shared MNX fixture instead of maintaining a screenshot:

```md
:::score src="fixtures/notation/tablature.mnx"
A guitar staff paired with a six-line tablature staff showing fret numbers.
:::
```

`src` is a path under [`mnx/`](../mnx/README.md) and must name a file in
`mnx/fixtures/notation/`. Add `score="<name>"` to pick an entry from the file's
`scores` list, such as a part or a condensed score; otherwise the first score is
used. The text between the markers is required. It becomes the caption and the
figure's text alternative, so say what the reader should notice.

The site engraves each read-only sample with its pinned score-engine release
when the figure nears the viewport, fits it to the column, and crops it to the
music. If engraving fails, an error appears above the caption. The pinned
engine can lag behind the editor, so check new samples in the site preview.
`apps/website/src/routes/docs/docScoreSamples.test.ts` fails if a guide names a
missing or invalid file or an unknown score, or leaves out the caption. A
fixture can appear in several guides, so check each one when you edit it.
GitHub shows the block as plain text.

## Overview

| Doc                                              | Description                    |
| ------------------------------------------------ | ------------------------------ |
| [project-overview](overview/project-overview.md) | Vision, goals, target users    |
| [architecture](overview/architecture.md)         | System architecture, data flow |

## Specification & reference

| Doc                                                                                            | Description                                                                                                                                             |
| ---------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [data-model-pipeline](spec/data-model-pipeline.md)                                             | Score data model: schema → wire → in-memory → transport                                                                                                 |
| [file-format](spec/file-format.md)                                                             | Single `.mnx` file with `_x.viritura` vendor extensions                                                                                                 |
| [id-system](spec/id-system.md)                                                                 | Stable element IDs (UUID v7): format, generator, rules                                                                                                  |
| [music-notationref-coverage](spec/music-notationref-coverage.md)                               | Source-validated coverage for every W3C Music Notation Reference row across MNX and MusicXML/MXL                                                        |
| [viritura-extensions](spec/viritura-extensions.md)                                             | `_x.viritura` vendor extension reference                                                                                                                |
| [mnx-converter-coverage](spec/mnx-converter-coverage.md)                                       | MusicXML→MNX converter coverage matrix                                                                                                                  |
| [denigma-musx-vendor-gap-architecture](plans/denigma-musx-vendor-gap-architecture.md)          | Proposed Denigma/NotationRef conversion-gap catalog, source evidence, and vendor-shim ownership model                                                   |
| [dynamics](spec/dynamics.md)                                                                   | Dynamic groups: storage, validation, encoding policy, engraving, and playback                                                                           |
| [note-slide-markings](spec/note-slide-markings.md)                                             | Note-scoped slide markings (`scoop`, `plop`, `falloff`, `doit`): parsing, engraving, condensing, MusicXML import, playback                              |
| [lyric-extenders](spec/lyric-extenders.md)                                                     | Lyric extenders (`extender`, `useLyricExtenders`): parsing, layout, engraving, and editing                                                              |
| [score-and-parts](plans/score-and-parts.md)                                                    | Competitive analysis + architecture for condensing & part prep (page turns shipped; cue notes pending)                                                  |
| [condensing-and-doubling](spec/condensing-and-doubling.md)                                     | Canonical condensing & doubling spec: multi-source staves, merge analysis, routing                                                                      |
| [page-layout](spec/page-layout.md)                                                             | Horizontal/vertical spacing, page margin bands (`margin / inset / frame`), page packer, and page-turn-aware pagination DP                               |
| [slur-engraving](spec/slur-engraving.md)                                                       | Slur endpoint, obstacle, continuation, candidate-scoring, collision-band, and taper contract                                                            |
| [engrave-mode](spec/engrave-mode.md)                                                           | Per-view-state authoring on top of music data                                                                                                           |
| [collaboration-system](spec/collaboration-system.md)                                           | CRDT design, P2P WebRTC/IndexedDB architecture, conflict resolution                                                                                     |
| [performance-architecture](spec/performance-architecture.md)                                   | **Single source of truth** for shipped worker/retention architecture, PatchFrame v3, measurements, rejected experiments, and remaining performance work |
| [performance-records/2026-12-edit-pipeline](spec/performance-records/2026-12-edit-pipeline.md) | December 2026 before and after edit pipeline baseline, with per-stage breakdowns and the measurement method                                             |
| [sublinear-edit-scaling](plans/sublinear-edit-scaling.md)                                      | Proposed design for per-edit cost independent of score length: bounded resolve, curve context, dependent shifts, render loop and page packing           |
| [video-sync](spec/video-sync.md)                                                               | Shipped Video Reference & Picture activity architecture plus proposed frame-critical scoring features                                                   |
| [keyboard-shortcuts](spec/keyboard-shortcuts.md)                                               | Authoritative list (drives the in-app help dialog) + reservation policy for new bindings                                                                |
| [selection-behavior-matrix](spec/selection-behavior-matrix.md)                                 | What each editing action does for every selection kind (capability contract)                                                                            |
| [auth](spec/auth.md)                                                                           | Authentication, sessions, 2FA, OAuth, GitHub App                                                                                                        |
| [mcp-integration](spec/mcp-integration.md)                                                     | External MCP relay, OAuth/session routing, tool catalogue, proposal review, and known limitations                                                       |
| [click-sessions](spec/click-sessions.md)                                                       | Click activity: click-only engine, countoff, subdivisions, setlists, timing guarantees, and qualification                                               |
| [orchestral-audio](spec/orchestral-audio.md)                                                   | Concert-hall playback engine: section pooling, convolution reverb, master bus                                                                           |
| [sound-profiles](spec/sound-profiles.md)                                                       | Partially implemented sound-profile model: instrument identity, VirituraSounds SF2 routing, and future named VST profiles                               |
| [instrument-profiles-vst](plans/instrument-profiles-vst.md)                                    | Remaining mixer, diagnostics, audio-routing, custom-binding, and profile-portability work                                                               |
