# System Architecture

> **Status (current).** Most of this document still reflects the shipped system: WASM core engine, binary display-list protocol, Canvas rendering, Yjs CRDT collaboration, MNX as the score format. Four caveats:
>
> 1. The layout engine runs in a **Dedicated Worker** by default, hosted through Comlink with a retained Rust→WASM `LayoutEngine`. A main-thread backend remains as an initialization-failure fallback. Incremental edits use PatchFrame v3 and transferable `Float32Array` buffers; see [`../plans/performance-architecture.md`](../plans/performance-architecture.md).
> 2. Any mention of a separate `.viritura` sidecar file is **obsolete** — the score is a single `.mnx` file with `_x.viritura` vendor extensions. See [`../spec/file-format.md`](../spec/file-format.md).
> 3. **The `SERVER (ASP.NET Core)` subgraph below mixes shipped and future work.** Shipped: auth (ASP.NET Core Identity, Google/GitHub OAuth, TOTP 2FA), the external MCP relay (OAuth-secured, per-tab opt-in), WebRTC signalling endpoint and room snapshot store, and the GitHub App integration (OAuth, installation, git proxy). Today's collaboration runs as **y-webrtc P2P** with IndexedDB persistence; the SignalR collaboration hub, Redis pub/sub, PostgreSQL/SQLite persistence, S3/MinIO blob storage, and server-side export are not built (see [`../plans/crdt-collaboration.md`](../plans/crdt-collaboration.md)). The "Scalability Architecture" section near the bottom of this doc is likewise aspirational.
> 4. The diagram below shows conceptual ownership and data flow. Local edits use dirty-region layout and retained PatchFrame v3 system/staff layers, but publication is not fully incremental: at PR188 HEAD `a06bafa`, compatibility arrays are copied/rebuilt and the complete spatial index is rebuilt before committing the frame and painting. See the [2026-09-18 performance audit](../plans/performance-architecture.md) for scope and measurements.

## High-Level Architecture Diagram

```mermaid
graph TB
    subgraph CLIENT ["CLIENT (Browser)"]
        direction TB
        subgraph UI ["React UI Chrome"]
            AppShell["App Shell"]
            Toolbar["Toolbar"]
            Palette["Palette"]
            Inspector["Inspector"]
        end

        subgraph StateLayer ["State Layer"]
            Zustand["Zustand State Store"]
            UIState["UI State"]
            ScoreState["Score State"]
            PlaybackState["Playback State"]
        end

        subgraph CRDT ["CRDT Layer"]
            YjsDoc["Yjs CRDT Document"]
            YMap["Y.Map‹ScoreDoc›"]
            YParts["Y.Array‹Part›"]
            YMeasures["Y.Array‹Measure›"]
        end

        subgraph Engine ["Score Engine (Main Thread)"]
            Interaction["Interaction Handler"]
            InputFSM["Input FSM"]
        end

        subgraph Layout ["Layout Engine (WASM Worker)"]
            Spacing["Spacing Algorithm<br/>(Rust→WASM)"]
            BeamCalc["Beam/Slur Calc<br/>(Rust→WASM)"]
            SystemBreak["System Breaking"]
            Collision["Collision Avoidance"]
        end

        subgraph Renderer ["Renderer (Canvas 2D)"]
            GlyphCache["Glyph Cache"]
            PaintCmds["Paint Commands"]
            PageMgr["Page Manager"]
            HitTest["Hit Testing"]
        end

        subgraph Audio ["Audio Engine (AudioWorklet)"]
            SoundFont["SoundFont Player"]
            Scheduler["Scheduler"]
            MIDIOut["MIDI Out"]
        end

        UI --> StateLayer
        StateLayer -->|sync| CRDT
        CRDT -->|observe| Engine
        Engine -->|layout request| Layout
        Layout -->|display list| Renderer
    end

    subgraph SERVER ["SERVER (ASP.NET Core)"]
        direction TB
        subgraph API ["ASP.NET Core API"]
            Auth["Auth Middleware"]
            Controllers["REST Controllers"]
            ExportSvc["Export Service"]
        end

        subgraph Collab ["SignalR / WebSocket"]
            RoomMgr["Room Manager"]
            DocPersist["Doc Persistence"]
            Awareness["Awareness Sync"]
        end

        subgraph Services ["Service Layer"]
            ProjectsSvc["Projects Service"]
            VersionsSvc["Versions Service"]
            PermissionsSvc["Permissions Service"]
        end

        subgraph Data ["Data Layer"]
            Postgres["PostgreSQL<br/>(metadata)"]
            Redis["Redis<br/>(pub/sub)"]
            S3["S3 / MinIO<br/>(files/assets)"]
        end

        API --> Services
        Collab --> Services
        Services --> Data
    end

    CRDT <-->|WebSocket + HTTP| Collab
```

---

## Module Architecture

### Client-Side Modules

#### 1. Score Engine (`@viritura/core`)

The central orchestrator on the client. Owns the in-memory score model and coordinates between subsystems.

**Responsibilities:**

- Maintain the canonical in-memory score model (derived from Yjs state)
- Handle user interactions (note input, selection, editing)
- Manage note input state machine (step input, real-time input, repitch mode)
- Dispatch layout requests to the Layout Worker
- Dispatch render commands to the Renderer
- Manage undo/redo (via Yjs undo manager)

**Key interfaces:**

```typescript
interface ScoreEngine {
  // Document management
  loadDocument(ydoc: Y.Doc): void;
  getModel(): ScoreDocument;

  // Interaction
  handlePointerDown(pos: Point, modifiers: Modifiers): void;
  handlePointerMove(pos: Point, modifiers: Modifiers): void;
  handleKeyDown(key: KeyEvent): void;

  // Note input
  enterNoteInputMode(voice: Voice): void;
  exitNoteInputMode(): void;
  setInputDuration(duration: Duration): void;
  addNote(pitch: Pitch): void;
  addRest(): void;

  // Selection
  getSelection(): Selection;
  selectElement(id: ElementId): void;
  selectRange(start: Position, end: Position): void;

  // Editing
  deleteSelection(): void;
  transpose(interval: Interval): void;
  toggleArticulation(type: ArticulationType): void;

  // Layout
  requestLayout(scope: LayoutScope): void;
  getLayoutData(): LayoutResult;

  // Events
  onModelChanged: Signal<ModelChange>;
  onLayoutComplete: Signal<LayoutResult>;
  onSelectionChanged: Signal<Selection>;
}
```

**Deletion orchestration:**

- `apps/editor/src/commands/deletion/` is the shared selection-deletion feature.
  The exhaustive operation registry declares event handlers, leaf handlers, or
  explicit unsupported reasons for every selectable kind. Unknown subobjects
  never fall through to deleting their parent note. MNX and CRDT models remain
  plain data; copy and edit are separate capabilities, not inherited lifecycle
  methods.
- `computeDeleteSelection` computes an immutable result; `executeDeletion`
  applies one score update and the resulting selection policy. Keyboard, Edit
  menu, and Jump Bar adapters read the latest working score and selection.
  Empty or stale selections do not create history entries. Existing history,
  serialization, and collaboration subscribers own persistence.
- Canonical target resolution preserves condensed source provenance and
  expanded-source isolation. Multi-selection batches ordinal annotations before
  removing events and re-resolves event identity after rest merges or container
  unwrapping. Rectangular bar clearing retains its canonical part/staff scope;
  it does not implicitly broadcast to every condensed source.
- Explicit bar removal is separate from clearing bar contents and retains one
  empty bar when the entire document is selected. Physical note-input
  Delete/Backspace remains a retraction command. Jump Bar **Delete Selection**
  always acts on the score selection, including during note input. An active
  Engrave break marker owns an unmodified physical deletion key before ordinary
  score selection; text fields and dialogs retain their own key handling.
- Add regression cases through actual selection dispatch when introducing a
  selectable kind: prove removal, parent/unrelated-content preservation,
  single/multi selection, stale-target no-op, and condensed/expanded scope.
  Registry membership alone is not a behavior test.

#### 2. Layout Engine (`@viritura/engine-wasm`)

Runs in a **Web Worker** as a **Rust→WASM** module for near-native performance. This follows Figma's architecture where the core computational engine is compiled to WebAssembly. Receives score model data, computes spatial layout, and returns a display list of render commands.

**Multi-rate layout contract (see [`../plans/performance-architecture.md`](../plans/performance-architecture.md) for measurements):**

These are targets, not current-HEAD guarantees. July's accepted headed-Chrome
measurements are historical; the September Node/no-op-paint harness does not
revalidate browser latency or 60 FPS.

- **Local, width-neutral edits:** retained incremental layout; the production-Chrome Rhapsody gate requires authoritative p50 ≤16.6 ms.
- **Width-changing edits:** optimistic local feedback within one frame, followed by bounded authoritative reconciliation with a p50 <50 ms gate.
- **Structural/global edits:** asynchronous full fallback; correctness and UI responsiveness take priority over a one-frame completion promise.

**WASM and transport model:**

- The worker retains the promoted score, layout caches, system/staff render layers, Horizon-global staff summaries, and patch-frame state across edits.
- Authored systems also retain normalized single-source measure geometry and unchanged-position staff content. Keys include content, shared rhythm spacing, prefix/width, system-onset state, ottava ranges, lyric dependencies, and instrument/support state. Staff lines, connectors, shared spanners, and cross-system capture are recomputed; shared accidental ordering is retained. Condensed staves, cross-staff events, mid-system layout changes, and staff-local meters keep their uncached render path. Authored layouts still transfer full frames rather than system patch frames.
- PatchFrame v3 transfers a tagged `Float32Array` with fresh systems plus reuse/transform records. Comlink transfers ownership of the buffer; `SharedArrayBuffer` is not required by the current hot path.
- The main thread consumes deferred compatibility finalization even for suppressed stale results, so subsequent reuse remains valid. For a current result it builds the complete spatial index, commits matching display-list/index refs, then paints retained Horizon layers.
- Shape-stable compatibility updates copy the previous arrays before replacing changed ranges; other updates rebuild them. Translated retained segments are cloned, preserving older frames. There is no public immutable per-layer spatial-update API yet; a small patch payload does not imply bounded publication cost.

**Note-entry identity and preview boundary (PR188 follow-up):**

- MNX remains the canonical persisted format. Parsed stable event IDs survive
  immutable edits to `workingScore`; published React score/MNX can lag while the
  delta coalescer advances the worker's retained promoted score.
- Rendered staff identities come from the finalized frame's source-part indices
  resolved against that request's captured source score, not authored layout
  positions or the latest model. Deferred Horizon finalization records this
  mapping before the matching frame/index commit; superseded results cannot
  publish it. This covers automatic staff splitting and condensed sources.
- Rust owns preview noteheads, stems, flags, dots, accidentals and grace geometry.
  TypeScript selects the input snap/pitch and paints the Rust commands with
  viewport scale/translation; it does not independently engrave those shapes.
  Committed graces and previews share chord rendering with resolved display
  pitches, without rewriting source pitches. The isolated preview has an explicit
  accidental and cannot predict sequence beams/slurs or measure-state suppression.

**Responsibilities:**

- Horizontal spacing (note spacing within measures)
  uses duration-based springs, including a full-bar spring for `fullMeasure`
  rests so their width matches an equivalent explicit rest. Bar rests remain
  centered in the rhythmic space after visible clef, key, or time signatures.
- System break calculation (which measures fit on each system/line)
- Page break calculation
- Beam angle and subdivision calculation
- Slur/tie control point calculation
- Lyrics and text placement
- Collision avoidance (autoplace)
- Staff distance optimization

**Design inspired by standard practice pipeline:**

1. **Measure layout** — space each measure internally (note spacing algorithm)
2. **System layout** — fit measures into systems (line-breaking algorithm, similar to TeX)
3. **Page layout** — fit systems into pages
4. **Element layout** — position every element (beams, slurs, dynamics, lyrics)
5. **Autoplace** — collision detection and avoidance
6. **Finalize** — compute final coordinates for every element

**Worker communication:**

```typescript
// Main thread → Worker
interface LayoutRequest {
  type: "full" | "patch";
  scoreData?: SerializedScore; // Full/reseed only
  patchJson?: string; // Incremental part/global-measure patch
  pageSize: PageDimensions;
  style: EngravingStyle;
}

// Worker → Main thread
interface LayoutResult {
  frame: Float32Array; // Tagged full display list or PatchFrame v3
  metrics: LayoutMetrics;
}
```

#### 3. Renderer (`@viritura/renderer`)

Paints the score to a Canvas 2D context. Manages the visual viewport and canvas lifecycle.

**Responsibilities:**

- Paint music glyphs (SMuFL font rendering)
- Paint lines, arcs, bezier curves (beams, slurs, ties, hairpins)
- Paint text (lyrics, dynamics, tempo markings, chord symbols)
- Manage viewport / virtual scrolling (only render visible pages)
- Hit testing (which element did the user click?)
- Cursor rendering (note input cursor, selection highlights)
- Collaboration cursors (other users' cursors and selections)
- Export rendering (generate SVG or PDF via canvas-to-PDF library)

**Renderer pipeline per frame:**

1. Determine visible pages/systems from viewport
2. For each visible page, draw in order:
   a. Staff lines
   b. Barlines
   c. Clefs, key signatures, time signatures
   d. Notes, rests, chords (including stems, flags, beams)
   e. Articulations, ornaments, dynamics
   f. Slurs, ties, hairpins, other spanners
   g. Lyrics, text, chord symbols
   h. Selection highlights
   i. Collaboration cursors
3. Blit off-screen pages from cache

**Editor canvas interaction contracts:**

- Ghost-rail hover and click share `findGhostRailHitFull`: inclusive half-boxes
  of 16 layout pixels for a single hidden staff and 26 for a multi-staff rail.
  Staff-eye clicks retain priority when controls overlap.
- Page and spread selection overlays use the explicit source voice index, not
  the first selected element's rendered voice. Measure selection takes priority
  over element selection. Tile painting also passes the display-list version
  so incremental edits invalidate selection ink.
- Spread drag previews use the same page clip and engine-to-page translation
  as notation and selection overlays. Page placement geometry is shared with
  pointer coordinate conversion.
- Viewport hooks share point-anchored zoom and two-touch geometry. The single
  viewport retains safe-area clamps, horizontal trackpad scrolling, drag locks,
  and user-interaction callbacks; synchronized viewports retain shared dimensions
  and their existing gesture policy.

#### 4. Audio Engine (`@viritura/audio`)

Runs in an **AudioWorklet** for low-latency, glitch-free audio. Controlled from the main thread.

**Responsibilities:**

- Load and parse SoundFont2/SF3 files
- Map instruments to sound presets
- Schedule note events against a musical timeline
- Handle real-time note preview (click a note → hear it)
- MIDI input processing (Web MIDI API)
- MIDI output to external devices
- Metronome click generation

**Architecture:**

```mermaid
graph LR
    subgraph MainThread ["Main Thread"]
        PlaybackCtrl["PlaybackController<br/>• play/pause<br/>• seek<br/>• schedule<br/>• events[]"]
    end

    subgraph WorkletThread ["AudioWorklet Thread"]
        SynthProcessor["SynthProcessor<br/>• SoundFont bank<br/>• Voice allocator<br/>• Mixer<br/>• Output buffer"]
    end

    PlaybackCtrl <-->|MessagePort| SynthProcessor
```

#### 5. CRDT Layer (`@viritura/crdt`)

Bridges the score model to Yjs shared types.

**Responsibilities:**

- Map score model types → Yjs types (Y.Map, Y.Array)
- Observe Yjs changes → emit model change events
- Apply local edits → Yjs mutations
- Manage Yjs UndoManager for undo/redo
- Handle sub-documents (one per part or per page range for large scores)
- Sync awareness state (cursor position, selection, user info)

See `05-collaboration-system.md` for full CRDT mapping.

---

### Server-Side Modules

#### 1. API Server (ASP.NET Core)

```
Controllers:
  POST   /api/auth/login
  POST   /api/auth/register
  GET    /api/projects
  POST   /api/projects
  GET    /api/projects/{id}
  PUT    /api/projects/{id}
  DELETE /api/projects/{id}
  GET    /api/projects/{id}/versions
  POST   /api/projects/{id}/versions        (snapshot)
  GET    /api/projects/{id}/versions/{vid}
  POST   /api/projects/{id}/export/{format}  (pdf, musicxml, mnx, midi, png)
  GET    /api/projects/{id}/collaborators
  POST   /api/projects/{id}/collaborators
  WS     /ws/collab/{projectId}              (Yjs WebSocket sync via SignalR)
```

#### 2. Collaboration Server (SignalR + Yjs) — **planned**

> 📋 **Not built.** Today's collaboration is y-webrtc P2P with IndexedDB persistence — no central hub, no Redis backplane, no server-side persistence of Yjs state. The section below describes a possible managed server architecture.

- Manages WebSocket connections per score document via SignalR hubs
- Persists Yjs document state to PostgreSQL
- Broadcasts updates between connected clients
- Handles reconnection and state catch-up (SignalR handles this natively)
- Redis backplane for multi-instance scaling (SignalR scale-out)

#### 3. Version Service

- Creates named snapshots (like Git tags) of score state
- Stores diffs between versions for efficient storage
- Supports branching: fork a score version for experimentation
- Enables "compare versions" feature in the UI

#### 4. Export Service

- Server-side rendering of scores to PDF, PNG, SVG using SkiaSharp
- The same Rust WASM engine can optionally be compiled as a native Rust library for server-side layout
- Queued processing for large scores via background services (`IHostedService`)
- MusicXML, MNX, and MIDI export run as pure computation

---

## Data Flow Patterns

### 1. Local Edit Flow

```mermaid
sequenceDiagram
    actor User
    participant Canvas as Renderer (Canvas)
    participant Engine as Score Engine
    participant CRDT as CRDT Layer (Yjs)
    participant Store as Zustand Store
    participant React as React UI
    participant Layout as Layout Worker (WASM)

    User->>Canvas: Click note on canvas
    Canvas->>Engine: hit-test → Element ID
    Engine->>CRDT: Update model (Yjs mutation)
    CRDT->>Store: Observer fires → state update
    Store->>React: Re-render (inspector updates)
    Engine->>Layout: requestLayout(incremental)
    Layout-->>Canvas: New positions (display list)
    Canvas->>User: Paint updated frame
```

### 2. Remote Edit Flow (Collaboration)

```mermaid
sequenceDiagram
    participant Remote as Remote User's Yjs
    participant WS as WebSocket (SignalR)
    participant CRDT as Local Yjs Client
    participant Store as Zustand Store
    participant React as React UI
    participant Layout as Layout Worker (WASM)
    participant Canvas as Renderer

    Remote->>WS: Yjs update via WebSocket
    WS->>CRDT: Apply remote update
    CRDT->>Store: Observer → ModelChange
    Store->>React: Re-render
    CRDT->>Layout: requestLayout(incremental)
    Layout-->>Canvas: Updated display list
    Canvas->>Canvas: Paint + remote cursor
```

### 3. Playback Flow

```mermaid
sequenceDiagram
    actor User
    participant Ctrl as PlaybackController
    participant Model as Score Model
    participant Worklet as AudioWorklet (SynthProcessor)
    participant Canvas as Renderer

    User->>Ctrl: Click Play
    Ctrl->>Model: Read score, generate NoteEvent timeline
    Ctrl->>Worklet: Send events via MessagePort
    loop Every scheduled event
        Worklet->>Worklet: Play note at scheduled time
    end
    Ctrl-->>Canvas: Emit playhead position
    Canvas->>Canvas: Update playhead cursor
    Canvas->>Canvas: Auto-scroll to follow
```

---

## Security Architecture

### Authentication

- ASP.NET Identity with OIDC providers (Google, GitHub, email/password)
- JWT access tokens (short-lived, 15 min)
- Refresh tokens (HttpOnly cookies, 7 days)
- CSRF protection via anti-forgery tokens

### Authorization

- Per-project role-based access: Owner, Editor, Commenter, Viewer
- WebSocket connections authenticated via JWT
- Rate limiting per user and per IP

### Data Security

- All traffic over TLS
- Yjs document state encrypted at rest (AES-256)
- S3 objects served via signed URLs (time-limited)
- GDPR-compliant data export and deletion

---

## Scalability Architecture — **planned**

> 📋 **None of this is deployed.** No load balancer, no SignalR servers, no Redis, no PostgreSQL fleet. The section below documents a possible scale-out topology, not infrastructure that exists today. Today's collaboration is direct browser-to-browser via y-webrtc — the server is not in the data path.

### Horizontal Scaling

```mermaid
graph TB
    LB["Load Balancer<br/>(sticky sessions by project ID)"]
    LB --> S1["Server 1<br/>(SignalR)"]
    LB --> S2["Server 2<br/>(SignalR)"]
    LB --> S3["Server 3<br/>(SignalR)"]
    S1 --> Redis["Redis<br/>(pub/sub for cross-server sync)"]
    S2 --> Redis
    S3 --> Redis
    Redis --> PG["PostgreSQL"]
```

- Sticky sessions route all WebSocket connections for a given project to the same server
- Redis backplane bridges SignalR + Yjs updates across server instances
- Stateless HTTP requests can go to any server
- Auto-scaling based on WebSocket connection count

### Performance Targets

These are design targets for the "Beethoven's 9th" scaling ceiling (1,200 measures,
24 parts, ~400 pages), not a claim that every target has been validated. Measured
Rhapsody and Beethoven-5 workloads, environment limits and current failures are
listed in [`../plans/performance-architecture.md`](../plans/performance-architecture.md).

| Metric                             | Target                           |
| ---------------------------------- | -------------------------------- |
| Note input → visual feedback       | < 16ms (1 frame)                 |
| Collaboration sync latency         | < 200ms (p95)                    |
| Full score layout (100 measures)   | < 500ms                          |
| Full score layout (1,200 measures) | < 3s (background, progressive)   |
| Incremental layout (1 measure)     | < 30ms                           |
| Page render time                   | < 8ms (within 16ms frame budget) |
| Time to interactive (initial load) | < 3s (first page editable)       |
| Offline → online sync              | < 2s                             |
| Memory (Beethoven 9th full score)  | < 512 MB                         |
| WASM module size (gzipped)         | < 2 MB                           |

---

## Implementation Snapshot (pre-editor)

> **Heads-up:** the tables below are a historical snapshot from before the interactive editor, audio playback, and selection engine landed. They are kept only to document the staged build-out of the layout pipeline and rendering optimizations; inspect the current implementation and specifications for present behavior.

The architecture above describes the target system. This section documents what was implemented at the snapshot point:

### What's Built

| Component         | Target                                                                      | Snapshot State                                                                                                                                                    |
| ----------------- | --------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Score Engine**  | `ScoreEngine` interface with interaction handler, input FSM, selection      | **Read-only viewer** — no interaction, no input, no selection (selection, input, and interaction have since shipped — see roadmap)                                |
| **Layout Engine** | 6-stage pipeline (measure → system → page → element → autoplace → finalize) | **5 stages done** — measure layout, system breaking, page breaking, element layout, skyline-based autoplace. Multi-system vertical stacking with brackets/braces. |
| **Layout Tiers**  | Tier 1 (<16ms), Tier 2 (<200ms incremental), Tier 3 (background full)       | **Full recompute only** — no incremental layout, no background workers                                                                                            |
| **Renderer**      | Off-screen canvas cache, glyph atlas, dirty rectangles, hit testing         | **Glyph atlas + page cache done** — OffscreenCanvas 5-page sliding window, SMuFL glyph atlas. Hit testing has since shipped.                                      |
| **WASM Bridge**   | SharedArrayBuffer zero-copy display list, arena allocator                   | **Binary transfer done** — Float32Array typed array protocol. JSON fallback preserved. No SharedArrayBuffer yet.                                                  |
| **Viewport**      | Scroll + zoom                                                               | **Done** — wheel/shift+wheel scroll, ctrl+wheel/pinch zoom (0.25x–4.0x), zoom indicator UI                                                                        |
| **State Layer**   | Zustand + Yjs bidirectional bridge                                          | **None at snapshot** — collaboration is queued                                                                                                                    |
| **Audio**         | Web Audio API + samplers                                                    | **Snapshot: empty stub.** Basic audio playback has since shipped — see roadmap.                                                                                   |
| **Server**        | ASP.NET Core + SignalR + PostgreSQL + Redis                                 | **None** — queued                                                                                                                                                 |
| **Collaboration** | Yjs CRDT with awareness, per-user undo                                      | **None** — queued                                                                                                                                                 |

### Layout Pipeline Build-out

The 6-stage layout pipeline. All stages below are ✅ shipped today; the column annotates the historical order they came online.

| Stage             | Description                                                                                          | Built in   |
| ----------------- | ---------------------------------------------------------------------------------------------------- | ---------- |
| 1. Measure layout | Note spacing (logarithmic), stem direction, prefixes                                                 | Round 1 ✅ |
| 2. System layout  | Greedy line-breaking with justification                                                              | Round 2 ✅ |
| 3. Page layout    | Page breaking with margin management                                                                 | Round 2 ✅ |
| 4. Element layout | Beams (quanted), slurs, ties, dynamics, lyrics, tuplets, grace notes, voltas, articulations (3-pass) | Round 2 ✅ |
| 5. Autoplace      | Skyline-based collision avoidance, multi-voice rest conflict resolution                              | Round 2 ✅ |
| 6. Finalize       | Final coordinate computation                                                                         | Round 2 ✅ |

### Rendering Optimizations

| Optimization     | Description                                                 | Status                                       |
| ---------------- | ----------------------------------------------------------- | -------------------------------------------- |
| Full repaint     | Clear canvas + redraw all commands                          | ✅ Shipped                                   |
| Glyph atlas      | Pre-rasterize common SMuFL glyphs                           | ✅ Shipped                                   |
| Off-screen cache | Pre-render pages to OffscreenCanvas (5-page sliding window) | ✅ Shipped                                   |
| Dirty rectangles | Only repaint changed regions                                | Queued (alongside editor interaction polish) |
| WebGL            | GPU rendering for very large scores                         | Speculative                                  |

### WASM Transfer

| Strategy          | Description                            | Status                                     |
| ----------------- | -------------------------------------- | ------------------------------------------ |
| JSON string       | `serde_json::to_string` → `JSON.parse` | ✅ Shipped (kept as fallback)              |
| Binary protocol   | Float32Array via `Transferable`        | ✅ Shipped                                 |
| SharedArrayBuffer | Zero-copy shared memory                | Queued (when <16ms frame budget is needed) |
| Arena allocator   | Bump allocation for layout temporaries | Queued                                     |
