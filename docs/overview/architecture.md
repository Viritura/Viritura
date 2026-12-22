# System Architecture

This document describes Viritura's **shipped system architecture**: the Rust-to-WASM layout engine, Canvas 2D renderer, React editor, Tauri v2 desktop host, Yjs P2P collaboration layer, embeddable viewer SDK, and ASP.NET Core backend. Planned cloud-collaboration and scale-out work is separated into its own section at the end.

For deep dives into individual subsystems, see:

- [Data Model Pipeline](../spec/data-model-pipeline.md) and [File Format](../spec/file-format.md)
- [Performance Architecture](../spec/performance-architecture.md) (single source of truth for worker retention, PatchFrame v3, and measured latency)
- [Collaboration System](../spec/collaboration-system.md) and [CRDT Collaboration Plan](../plans/crdt-collaboration.md)
- [Orchestral Audio](../spec/orchestral-audio.md), [Click Sessions](../spec/click-sessions.md), and [Desktop Delivery](../plans/desktop-delivery.md)
- [Authentication](../spec/auth.md) and [MCP Integration](../spec/mcp-integration.md)
- [Developer Overview](../developers/overview.md) (embeddable packages)

## High-Level Architecture Diagram

```mermaid
graph TB
    subgraph CLIENT ["CLIENT (Browser or Tauri v2 Desktop)"]
        direction TB
        subgraph EditorApp ["Editor App (apps/editor, React + Zustand)"]
            UI["Activities: Write / Engrave /<br/>Play / Click / Picture / Publish"]
            Stores["Zustand Stores<br/>(document, selection, noteInput,<br/>viewState, project, history)"]
            Git["Local-First Git<br/>(isomorphic-git)"]
            McpHost["Opted-in MCP Tab Host<br/>(shadow validate + diff review)"]
        end

        subgraph ModelFormat ["Model & Format Packages"]
            Core["@viritura/core<br/>(in-memory model, patches, IDs)"]
            Format["@viritura/format<br/>(MNX JSON + _x.viritura)"]
            Importers["@viritura/musicxml<br/>@viritura/musx-import<br/>@viritura/musescore-clipboard"]
        end

        subgraph CRDT ["CRDT Layer (@viritura/crdt)"]
            YjsDoc["Yjs Doc (yProjection)<br/>+ Awareness + UndoManager"]
            YTransport["y-webrtc P2P<br/>+ y-indexeddb"]
        end

        subgraph Layout ["Layout Engine (Dedicated Worker via Comlink)"]
            Wasm["viritura-wasm -> viritura-engine<br/>(Rust -> WASM retained LayoutEngine,<br/>PatchFrame v3 Float32Array)"]
        end

        subgraph Renderer ["Renderer (@viritura/renderer)"]
            Canvas["Canvas 2D + SMuFL Bravura<br/>PatchReconstructor + Spatial Index"]
        end

        subgraph Media ["Audio, Playback & Picture"]
            Playback["@viritura/playback + @viritura/midi<br/>@viritura/audio (SpessaSynth SF2 + Reverb)<br/>@viritura/piano-roll + @viritura/video-sync"]
            DesktopAudio["Desktop Host (apps/desktop, Tauri v2)<br/>Native VST3 / SF2 + Lua Mapping"]
        end

        UI --> Stores
        Stores <--> Core
        Core <--> Format
        Importers --> Format
        Stores <--> YjsDoc
        YjsDoc <--> YTransport
        Stores -->|full / incremental patch| Wasm
        Wasm -->|PatchFrame v3| Canvas
        Stores --> Playback
        Playback -.->|desktop only| DesktopAudio
        McpHost --> Stores
    end

    subgraph SERVER ["SERVER (server/Viritura.Api, ASP.NET Core)"]
        direction TB
        Auth["Identity + Cookie Auth + 2FA<br/>Google / GitHub OAuth"]
        GitHubBFF["GitHub App BFF &<br/>Smart-HTTP Git Proxy"]
        McpRelay["MCP Streamable HTTP Relay<br/>+ OpenIddict OAuth"]
        Signaling["WebRTC Signaling (/live/signal)<br/>+ In-Memory Room Snapshots"]
        DB["EF Core Database<br/>(SQLite dev / PostgreSQL prod)"]

        Auth --> DB
        GitHubBFF --> DB
        McpRelay --> DB
    end

    Peers["Other Browsers (WebRTC P2P)"]
    ExtMCP["External MCP Clients"]
    GitHub["GitHub.com"]

    YTransport <-->|WebRTC DataChannels| Peers
    YTransport <-->|WSS signaling + HTTP snapshots| Signaling
    Stores <-->|Cookie + XSRF| Auth
    Git <-->|Smart-HTTP proxy| GitHubBFF
    GitHubBFF <--> GitHub
    ExtMCP <-->|OAuth PKCE + Streamable HTTP| McpRelay
    McpRelay <-->|user-scoped relay| McpHost
```

---

## Monorepo Map

| Area                           | Path                                                                                                      | Role                                                                                                                                 |
| ------------------------------ | --------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| **Rust engraving core**        | `engine/viritura-engine/`                                                                                 | Data model, MNX parser, layout engine, collision avoidance, SMuFL render commands                                                    |
| **WASM bridge**                | `engine/viritura-wasm/`                                                                                   | `wasm-bindgen` exports and binary display-list / PatchFrame v3 encoder (`pkg-browser/`)                                              |
| **Schema codegen**             | `engine/viritura-codegen/`                                                                                | Generates typed Rust/TS bindings for raw MNX and `_x.viritura` schemas                                                               |
| **Web editor**                 | `apps/editor/`                                                                                            | Main React + Vite application (Write, Engrave, Play, Picture, Publish, History, MCP review)                                          |
| **Desktop app**                | `apps/desktop/`                                                                                           | Tauri v2 shell bundling `apps/editor` with native VST3/SF2 playback, Lua articulation mapping, and filesystem profiles               |
| **Marketing & tooling site**   | `apps/website/`                                                                                           | Public site (`viritura.com`), `/docs` user guide, `/developers` SDK docs, `/mnx` playground and examples                             |
| **Server UI**                  | `apps/server-ui/`                                                                                         | Server-rendered admin and OAuth consent pages                                                                                        |
| **VS Code extension**          | `apps/vscode-mnx-viewer/`                                                                                 | Custom editor previewing `.mnx` files inside VS Code                                                                                 |
| **Model & format packages**    | `packages/core`, `format`, `musicxml`, `musx-import`, `musescore-clipboard`                               | Typed score model, MNX parser/serializer, MusicXML/MXL converter, Finale `.musx` importer (`denigma-wasm`), MuseScore clipboard      |
| **Rendering & embeddable SDK** | `packages/renderer`, `score-engine`, `score-viewer`, `score-viewer-react`, `ui`                           | Canvas 2D painter, PatchFrame reconstructor, spatial index, framework-free & React viewer packages, shared UI primitives             |
| **Audio, playback & media**    | `packages/audio`, `midi`, `playback`, `piano-roll`, `video-sync`, `instrument-profiles`, `sound-profiles` | SpessaSynth SF2 orchestral engine, convolution reverb, MIDI timeline, click track, piano roll, video sync, instrument/sound profiles |
| **Collaboration**              | `packages/crdt`                                                                                           | Schema-blind Yjs projection (`yProjection`), `y-webrtc` transport, `y-indexeddb` persistence, awareness                              |
| **Backend (.NET)**             | `server/Viritura.Api`, `Viritura.GitHub`, `Viritura.Infrastructure`                                       | ASP.NET Core API, Identity/2FA, OpenIddict MCP OAuth + relay, GitHub App + git proxy, WebRTC signaling + room snapshots              |

---

## Core Subsystems

### 1. Data Model, Format & Importers

The canonical persisted format is a single `.mnx` JSON document (W3C MNX) with application-specific data stored under `_x.viritura` vendor dictionaries (documented in [viritura-extensions.md](../spec/viritura-extensions.md) and validated against `packages/format/schemas/viritura-extensions.json`).

- **`@viritura/core`**: Owns the typed in-memory score model, enums, constants, Immer-backed score patches (`applyPatchesToScore`), domain operations, and UUID v7 stable element IDs. It does not own React UI state or worker orchestration.
- **`@viritura/format`**: Parses and serializes `.mnx` JSON to and from the `@viritura/core` model, preserving unknown MNX fields and `_x.viritura` extensions.
- **Importers & Exporters**:
  - `@viritura/musicxml`: Isomorphic MusicXML/MXL to MNX importer and selected-score/part MusicXML/MXL exporter.
  - `@viritura/musx-import`: Imports Finale `.musx` files via `denigma-wasm` (`build/denigma-wasm/`) with structured Denigma gap-report adaptation.
  - `@viritura/musescore-clipboard`: Parses MuseScore clipboard payloads into Viritura model structures.
- **Codegen**: `engine/viritura-codegen` keeps raw Rust and TypeScript schema types synchronized with the MNX (v57) and Viritura extension schemas.

### 2. Editor Orchestration, State & Local-First Git (`apps/editor`)

The React editor coordinates user interactions, stores, and host capabilities (and ships as an installable PWA with offline startup and automatic SoundFont caching):

- **Zustand stores (`apps/editor/src/store/`)**: Focused stores manage the active document (`documentStore`), selection (`selectionStore`), note input state (`noteInputStore`), view/engrave state (`viewStateStore`), spatial hit-test index (`spatialStore`), mixer (`mixerStore`), undo/redo (`historyStore`), and Git project state (`projectStore`).
- **Layout coalescing (`layoutCoalescer.ts`)**: Coalesces rapid edits and dispatches incremental part/measure patches or full reseeds to the layout worker.
- **Local-first Git (`apps/editor/src/git/`)**: Uses `isomorphic-git` (with delta-compressed push packs) behind `FsAdapter` and `ProjectAdapter` for folder-backed and standalone projects, supporting real Git commits on save, visual dual-canvas + JSON commit diffs, branches/tags, and GitHub push/fetch via the API's constrained smart-HTTP proxy (see [git-versioning.md](../plans/git-versioning.md)).
- **Publish & Export**: Client-side batch publishing supports PDF (separate files, single combined PDF, ZIP archive, and optional embedded MNX source), MusicXML/MXL, whole-document MIDI, and WAV/MP3 audio export.

**Deletion orchestration:**

- `apps/editor/src/commands/deletion/` is the shared selection-deletion feature. The exhaustive operation registry declares event handlers, leaf handlers, or explicit unsupported reasons for every selectable kind. Unknown subobjects never fall through to deleting their parent note. MNX and CRDT models remain plain data; copy and edit are separate capabilities, not inherited lifecycle methods.
- `computeDeleteSelection` computes an immutable result; `executeDeletion` applies one score update and the resulting selection policy. Keyboard, Edit menu, and Jump Bar adapters read the latest working score and selection. Empty or stale selections do not create history entries. Existing history, serialization, and collaboration subscribers own persistence.
- Canonical target resolution preserves condensed source provenance and expanded-source isolation. Multi-selection batches ordinal annotations before removing events and re-resolves event identity after rest merges or container unwrapping. Rectangular bar clearing retains its canonical part/staff scope; it does not implicitly broadcast to every condensed source.
- Explicit bar removal is separate from clearing bar contents and retains one empty bar when the entire document is selected. Physical note-input Delete/Backspace remains a retraction command. Jump Bar **Delete Selection** always acts on the score selection, including during note input. An active Engrave break marker owns an unmodified physical deletion key before ordinary score selection; text fields and dialogs retain their own key handling.
- Add regression cases through actual selection dispatch when introducing a selectable kind: prove removal, parent/unrelated-content preservation, single/multi selection, stale-target no-op, and condensed/expanded scope. Registry membership alone is not a behavior test.

**Score review with Scorelint (`apps/editor/src/scorelint/`):**

- [Scorelint](https://github.com/Viritura/scorelint) stays an editor-agnostic analyzer. The editor runs the published `@viritura/scorelint-wasm` package in its own Dedicated Worker (`analysisWorker.ts`), separate from the layout worker. The worker initializes the module from the bundled `scorelint_wasm_bg.wasm` asset, which the PWA precaches, so checks also run offline in the browser.
- `analysisSession.ts` debounces the live `workingScore`, including unsaved and collaborative edits, serializes it to MNX, and tags each request with a monotonically increasing revision. Responses for any revision other than the latest pending one are discarded, and a document switch invalidates all outstanding work.
- `anchors.ts` resolves finding selectors against the exact MNX snapshot that was analyzed, not the current score. A finding that cannot be placed reliably stays in the Issues panel without a canvas marker. `ScoreCanvas/scorelintMarkers.ts` paints markers for placed findings, and click-to-jump scrolls to and selects the anchored note or measure.
- The shared **Issues** panel is available in Write and Engrave. `issueGroups.ts` filters (severity, measure, current selection) and groups findings (by rule, part, or severity) into collapsible sections of single-line rows; the selected row expands its detail inline so the panel reads the same docked at the side or the bottom. Its one-line coverage summary (`coverageDigest.ts`) reports rules that were checked, partially checked, not checked, or disabled, and folds per-part reasons into counts. Rules that are unavailable in WASM, such as external plug-ins and native-only checks, appear as not checked rather than passed.
- Findings are local UI state. They are never written into the score, Yjs/CRDT data, or history.
- Both analysis and fix proposals use `scorelint.json` from the open project folder. Use **Issues > Rules** to see reported or configured rules and their coverage, reload external changes, or set a project-level override. Finding details offer the same severity control and a **Disable rule** action. These edits save to `scorelint.json`, not to the score, and preserve per-part settings, which can still override the project level. Standalone scores use the analyzer defaults. The pinned WASM build treats a sole `extends: ["scorelint:default"]` as its built-in defaults without rewriting the file. It does not expose a rule catalog or resolve other `extends` entries or CLI score sidecars.
- Fix proposals: after a revision's report arrives, the session asks a second instance of the same worker for `proposeFixes` on the identical serialized source, so a slow proposal run on a large score never delays findings for the next edit. An obsolete proposal run is terminated. The worker drops any set whose `source.sha256` differs from the SHA-256 of the bytes it analyzed, and `proposals.ts` pairs each proposal with its finding by rule, selector, and message. Packages without `proposeFixes` report fixes as unavailable.
- Nothing is applied automatically. **Preview fix** (one proposal) and **Fix all** (every proposal for a rule) open the shared `ScoreReviewDialog`. `fixCommit.ts` applies the MNX JSON Patches to copies of only the touched part measures of the analyzed snapshot, parses those parts with every global measure through `parseMnx` as validation, and emits `setSequenceContent` and `setPartMeasureField` (`beams`) patches. Accept commits them through `commitPatches` as one undo step, and the live bridge projects them onto only those measures, so collaborators' edits elsewhere survive. Proposals that change other measure data are rejected rather than committed as a whole-document replacement.
- Proposals are bound to the analyzed score object, document generation, and config. If either the score or config changes while a review is open, Accept is disabled and the normal debounce reruns Scorelint.

### 3. Layout Engine (`engine/viritura-engine` + `engine/viritura-wasm`)

Engraving runs in a **Dedicated Worker** by default via Comlink, hosting a retained Rust-to-WASM `LayoutEngine` (with a main-thread fallback if worker initialization fails).

**Layout pipeline stages:**

1. **Measure layout**: Duration-based spring spacing with minimum clearances for overlapping ink, including augmentation dots before accidentals. A full-bar spring keeps `fullMeasure` rests centered after visible clef/key/time signatures. This stage also resolves stem directions, accidentals, prefixes, and voice collisions.
2. **System layout**: Line-breaking and horizontal justification (or continuous Horizon chunking).
3. **Page layout**: Page-turn-aware pagination DP and vertical staff/system spacing (see [page-layout.md](../spec/page-layout.md)).
4. **Element layout**: Quanted beams, slurs, ties, dynamics, lyrics, tuplets, grace notes, voltas, articulations, and condensing/doubling (see [condensing-and-doubling.md](../spec/condensing-and-doubling.md), [slur-engraving.md](../spec/slur-engraving.md)).
5. **Autoplace**: Skyline-based collision detection and avoidance.
6. **Finalize & encode**: Emits a compact binary display list or **PatchFrame v3** `Float32Array` transferred back to the main thread.

**Multi-rate layout contract and transport:**

- **Local, width-neutral edits**: Retained incremental layout targeting authoritative p50 <= 16.6 ms in production Chrome.
- **Width-changing edits**: Optimistic local feedback within one frame, followed by bounded authoritative reconciliation targeting p50 < 50 ms.
- **Structural/global edits**: Asynchronous full fallback prioritizing correctness and UI responsiveness.
- **Transport & retention**: The worker retains the promoted score, layout caches, system/staff render layers, Horizon-global staff summaries, and patch-frame state. Authored systems also retain normalized single-source measure geometry and unchanged-position staff content (keyed by content, shared rhythm spacing, prefix/width, system-onset state, ottava ranges, lyric dependencies, and instrument/support state; authored layouts still transfer full frames rather than system patch frames). PatchFrame v3 transfers a tagged `Float32Array` with fresh systems plus reuse/transform records (`SharedArrayBuffer` is not required on the layout hot path). On the main thread, `PatchReconstructor` applies retained layers, rebuilds/updates the spatial index, and commits matching display-list and index refs before painting. See [performance-architecture.md](../spec/performance-architecture.md) for current measurements and remaining publication-path work.
- **Note-entry identity & preview boundary**: Parsed stable event IDs survive immutable edits to `workingScore`. Rendered staff identities resolve from the finalized frame's source-part indices against that request's captured source score (covering automatic staff splitting and condensed sources). Rust owns preview noteheads, stems, flags, dots, accidentals, and grace geometry; TypeScript selects snap/pitch and paints the Rust commands with viewport transforms.

### 4. Renderer & Embeddable SDK (`@viritura/renderer`, `@viritura/score-*`)

- **`@viritura/renderer`**: Paints display lists to Canvas 2D using SMuFL glyphs (`Bravura`), manages off-screen page/layer caching and glyph atlases, reconstructs PatchFrame v3 frames (`patchFrame.ts`), builds the hit-testing spatial index (`hitTest.ts`), and renders selection overlays and remote collaboration cursors.
- **Embeddable 3-layer SDK** (published on npm; see [developers/overview.md](../developers/overview.md)):
  - `@viritura/score-engine`: Framework-free kernel for MNX layout (WASM), ink-only Canvas paint, SVG export, geometry queries, and playback timeline.
  - `@viritura/score-viewer`: Adds paper presentation, page/horizon arrangements, zoom, virtualized scrolling, and playhead tracking on top of the engine.
  - `@viritura/score-viewer-react`: React 19.2+ components (`<ScoreViewer>`, `<ScoreView>`) and `useScoreEngine` hook, also powering the `/mnx/playground` and [apps/vscode-mnx-viewer/](../../apps/vscode-mnx-viewer/).

**Editor canvas interaction contracts:**

- Ghost-rail hover and click share `findGhostRailHitFull`: inclusive half-boxes of 16 layout pixels for a single hidden staff and 26 for a multi-staff rail. Staff-eye clicks retain priority when controls overlap.
- Page and spread selection overlays use the explicit source voice index, not the first selected element's rendered voice. Measure selection takes priority over element selection. Tile painting also passes the display-list version so incremental edits invalidate selection ink.
- Spread drag previews use the same page clip and engine-to-page translation as notation and selection overlays. Page placement geometry is shared with pointer coordinate conversion.
- Viewport hooks share point-anchored zoom and two-touch geometry. The single viewport retains safe-area clamps, horizontal trackpad scrolling, drag locks, and user-interaction callbacks; synchronized viewports retain shared dimensions and their existing gesture policy.

### 5. Audio, Playback, Click Sessions, Piano Roll, Video Sync & Desktop Host

- **Browser orchestral playback**:
  - `@viritura/midi`: Expands repeats/jumps, dynamics, hairpins, tempo ramps, swing, glissandos, and fermatas into a performance timeline and supports MIDI export.
  - `@viritura/audio`: Built on `spessasynth_lib` (`AudioWorklet`), providing `Sf2Synth`, `Sf2Sampler`, `LayeredSampler`, `ReverbEngine` (convolution hall IRs), `Metronome`, `Scheduler`, and offline WAV/MP3 export, using the bundled GM/GS SoundFont (`Shan-SGM-Pro-15.sf2`).
  - `@viritura/playback`: React `PlaybackContext` that pools one `Sf2Synth` per orchestra section, routes through EQ decorrelation buses and hall reverb, manages the click track and dedicated Click sessions (`ClickView`, folder/Gist setlists, see [click-sessions.md](../spec/click-sessions.md)), and drives transport/playhead state (see [orchestral-audio.md](../spec/orchestral-audio.md)).
- **Piano Roll (`@viritura/piano-roll`)**: Synchronized piano-roll view for note timing, velocity, and expression editing.
- **Scoring to Picture (`@viritura/video-sync`)**: Local video playback (with native Picture-in-Picture), SMPTE timecode, spotting markers, and elastic bar timeline synced to the shared transport.
- **Desktop host (`apps/desktop`, Tauri v2)**: Wraps the same `apps/editor` bundle and WASM layout engine while routing audio through a native Rust host supporting VST3 plugin scanning/hosting, native SF2/VST mixing and convolution reverb, Lua articulation mapping, and filesystem-backed instrument profiles (`@viritura/instrument-profiles`, `@viritura/sound-profiles`).

### 6. CRDT Collaboration (`@viritura/crdt`)

Bridges the score model to Yjs shared types for peer-to-peer live editing:

- **Schema-blind structural projection (`packages/crdt/src/yProjection/`)**: Projects MNX JSON structures into nested `Y.Map` / `Y.Array` trees and observes remote mutations back into the editor state.
- **Transport & persistence**: Uses `y-webrtc` for direct browser-to-browser sync, `y-indexeddb` for local offline persistence, and ephemeral HTTP room snapshots (`PUT`/`GET /live/room/{roomId}/snapshot`) to handle large initial states beyond the WebRTC SCTP message cap.
- **Awareness & undo**: Synchronizes remote cursors/selections via `y-protocols` awareness and scopes undo/redo per client.

See [collaboration-system.md](../spec/collaboration-system.md) for the full CRDT design and room security limits.

### 7. Backend Server (`server/Viritura.Api` + `Viritura.GitHub` + `Viritura.Infrastructure`)

The ASP.NET Core backend is intentionally thin: it does not sit in the real-time editing hot path or persist user scores.

**Shipped route groups:**

```text
Auth & Account (ASP.NET Core Identity + EF Core)
  /auth/*                      Login, logout, registration, email verification, password reset, CSRF token
  /auth/external/*             Google OAuth flow
  /auth/recent/*               Recent-authentication elevation checks
  /account/*                   Profile, password management, linked-provider management
  /2fa/*                       TOTP setup, verification, recovery codes, trusted-device cookies

GitHub App & Git Proxy (Viritura.GitHub)
  /github/auth/*               GitHub OAuth identity and linking
  /github/app/*                GitHub App installation flow
  /github/*                    Connection status and repository listing (/github/repositories)
  /github/git/{**target}       Constrained smart-HTTP Git proxy for isomorphic-git
  /github/webhooks             Signed webhook receiver with delivery deduplication

External MCP Relay & OAuth (OpenIddict)
  /oauth/register              Dynamic client registration
  /oauth/token                 Authorization Code + S256 PKCE token exchange
  /mcp                         Streamable HTTP MCP endpoint for external clients
  /mcp/sessions                Opted-in browser tab registration and relay

Live Collaboration Support (ephemeral, in-memory)
  WS  /live/signal             y-webrtc-compatible WebSocket signaling relay
  GET /live/room/{roomId}/snapshot
  PUT /live/room/{roomId}/snapshot  Bounded in-memory Y.Doc snapshot bootstrap (up to 16 MB)

Operational
  GET /health                  Health check
```

Supporting server projects:

- **`server/Viritura.Infrastructure`**: EF Core `VirituraDbContext` (SQLite in development, PostgreSQL in production) storing `AspNetUsers`, `AspNetUserLogins`, `AspNetUserTokens`, OpenIddict entities, `McpDynamicClientLifecycle`, and encrypted `UserGitHubInstallation` tokens, plus email dispatch (Console / Resend).
- **`apps/server-ui`**: Server-rendered UI for OAuth consent and administrative flows.

---

## Data Flow Patterns

### 1. Local Edit & Incremental Layout Flow

```mermaid
sequenceDiagram
    actor User
    participant Canvas as Renderer (Canvas 2D)
    participant Editor as Editor Stores & Coalescer
    participant CRDT as Yjs (when live)
    participant Worker as Layout Worker (Rust->WASM)

    User->>Canvas: Click / key input
    Canvas->>Editor: Hit-test via spatial index -> command
    Editor->>Editor: Apply typed patch to workingScore
    opt Live session active
        Editor->>CRDT: Project delta to Y.Doc
    end
    Editor->>Worker: Coalesced incremental patch (Comlink)
    Worker-->>Editor: PatchFrame v3 Float32Array (transferable)
    Editor->>Canvas: PatchReconstructor + spatial index commit + paint
    Canvas->>User: Updated frame
```

### 2. P2P Live Collaboration Flow

```mermaid
sequenceDiagram
    participant PeerA as Client A (Editor + Yjs)
    participant API as Viritura.Api (/live/signal + /live/room)
    participant PeerB as Client B (Editor + Yjs)

    PeerA->>API: WebRTC signaling (/live/signal)
    PeerB->>API: WebRTC signaling (/live/signal)
    PeerA->>API: PUT /live/room/{roomId}/snapshot (optional large bootstrap)
    PeerB->>API: GET /live/room/{roomId}/snapshot
    PeerA<<->>PeerB: Direct WebRTC DataChannel (Yjs updates + awareness)
    PeerB->>PeerB: Update store -> Layout Worker -> Canvas + remote cursor
```

### 3. External MCP Proposal Flow

```mermaid
sequenceDiagram
    participant Client as External MCP Client
    participant API as Viritura.Api (/mcp)
    participant Tab as Opted-in Editor Tab
    participant User as User (In-App Review)

    Client->>API: Streamable HTTP tool call (OpenIddict bearer token)
    API->>Tab: User-scoped relay to selected sessionId
    Tab->>Tab: Read score or validate proposed patches against shadow score
    alt Read-only tool
        Tab-->>API: Result payload
        API-->>Client: Tool response
    else Mutation proposal
        Tab->>User: Show in-app diff review (McpProposalReview)
        User->>Tab: Accept or reject
        Tab->>Tab: Commit via normal patch/Yjs path (if accepted)
        Tab-->>API: Proposal status
        API-->>Client: Proposal status
    end
```

### 4. Playback Flow

```mermaid
sequenceDiagram
    actor User
    participant Playback as PlaybackContext (@viritura/playback)
    participant Midi as Timeline (@viritura/midi)
    participant Audio as Audio Engine (@viritura/audio or Desktop VST3)
    participant Canvas as Renderer / Piano Roll / Video Sync

    User->>Playback: Play
    Playback->>Midi: Build performance timeline from score
    Playback->>Audio: Schedule events (section-pooled Sf2Synth or native VST3)
    loop During playback
        Audio->>Audio: Render audio through EQ buses + convolution reverb
        Playback-->>Canvas: Publish transport time -> playhead, auto-scroll, video sync
    end
```

---

## Security Architecture

Full details are maintained in [auth.md](../spec/auth.md) and [mcp-integration.md](../spec/mcp-integration.md).

- **Web session authentication**: ASP.NET Core Identity with opaque DataProtector-encrypted HttpOnly cookies (`viritura.sid`, `SameSite=Lax`, `Secure` in production), plus `viritura.2fa.uid` / `viritura.2fa.rem` cookies for TOTP two-factor authentication and trusted devices.
- **CSRF protection**: All state-changing `/auth/*`, `/account/*`, `/2fa/*`, and `/github/*` endpoints require a header-paired `X-XSRF-TOKEN` matching the `viritura.antiforgery` cookie.
- **External sign-in & GitHub BFF**: Google and GitHub OAuth use DataProtector-signed state parameters. GitHub OAuth access/refresh tokens are encrypted at rest with ASP.NET Core Data Protection and never leave the server; browser Git operations go through `/github/git/*`.
- **MCP OAuth**: External MCP clients authenticate via OpenIddict Authorization Code + S256 PKCE with audience-bound reference tokens (with token refresh) scoped to `score:read`, `selection:read`, and `score:propose`. There is no direct-write MCP scope; every editor tab must opt in explicitly, and proposals require in-app approval unless the user enables session auto-accept.
- **Live collaboration rooms**: Anonymous capability rooms identified by a 16-character (~80-bit entropy) room ID carried in the URL fragment (`#live=<roomId>`), keeping room IDs out of HTTP request targets and referrer headers. Signaling and snapshot endpoints enforce rate limits, payload caps, and idle/absolute expiry.

---

## Performance Targets

These are design targets for orchestral-scale scores (up to Beethoven's 9th: 1,200 measures, 24 parts, ~400 pages), not a claim that every target is currently validated on every workload. Measured Rhapsody in Blue and Beethoven 5 workloads, harness caveats, and remaining bottlenecks are tracked in [performance-architecture.md](../spec/performance-architecture.md).

| Metric                             | Target                          |
| ---------------------------------- | ------------------------------- |
| Local width-neutral edit (p50)     | <= 16.6 ms (1 frame at 60 FPS)  |
| Width-changing edit (p50)          | < 50 ms (after 1-frame preview) |
| Collaboration sync latency (p95)   | < 200 ms                        |
| Full score layout (100 measures)   | < 500 ms                        |
| Full score layout (1,200 measures) | < 3 s (background, progressive) |
| Page render time                   | < 8 ms (within 16 ms budget)    |
| Time to interactive (initial load) | < 3 s (first page editable)     |
| Memory (Beethoven 9th full score)  | < 512 MB                        |
| WASM module size (gzipped)         | < 2 MB                          |

---

## Planned Cloud Backend & Scale-Out

> **Not yet built.** Today's collaboration is peer-to-peer (`y-webrtc`) with IndexedDB local persistence and ephemeral in-memory signaling/snapshots on `Viritura.Api`.

Future managed cloud collaboration, read-only cloud score sharing, and multi-instance scale-out are tracked in:

- [crdt-collaboration.md](../plans/crdt-collaboration.md): Managed server-backed Yjs sync, durable document persistence, and authenticated room permissions.
- [read-only-sharing.md](../plans/read-only-sharing.md): Shareable read-only score links backed by cloud storage.
- [production-infrastructure.md](../plans/production-infrastructure.md): Deployment topology, Cloudflare static hosting, and scaling plans.
