# Project Overview: Viritura

## Vision

Viritura is a web-native, collaborative music notation editor built around the open W3C MNX standard. It enables composers, arrangers, ensembles, and developers to edit, version-control, share, and embed musical scores without proprietary binary lock-in.

## Why This Exists

### Problems with Traditional Notation Tools

| Problem                                             | Impact                                                                                    |
| --------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| **Binary file formats** (.mscz, .sibelius, .dorico) | Cannot be meaningfully diffed, merged, or version-controlled                              |
| **No real-time collaboration**                      | Composers exchange binary files manually and reconcile conflicts by hand                  |
| **Desktop-only distribution**                       | Requires local installation, OS-specific builds, and heavyweight native runtimes          |
| **Vendor lock-in**                                  | Proprietary formats make migrating scores or building external tooling costly             |
| **Limited web presence**                            | Sharing a score usually means exporting a static PDF without playback or live interaction |

### What Viritura Provides

Viritura is **web-first** (including an **installable PWA** with offline startup and SoundFont caching), with an optional **Tauri v2 desktop app** for native audio plugins and an **embeddable viewer SDK** for external sites and tools:

1. **Real-time collaborative editing**: Multiple users edit the same score simultaneously over peer-to-peer WebRTC (`y-webrtc`) backed by Yjs CRDTs, with live awareness cursors and IndexedDB offline persistence.
2. **Text-native format with Git version history**: Scores are stored as single `.mnx` JSON files (W3C MNX schema v57) with documented `_x.viritura` vendor extensions. Local-first Git versioning (`isomorphic-git`), visual/JSON diffs, and GitHub App synchronization bring branching and commit history to music notation.
3. **Publication-quality engraving & multi-format publishing**: A Rust layout engine compiled to WebAssembly (`viritura-engine` / `viritura-wasm`) drives Canvas 2D rendering with SMuFL fonts (Bravura), full-score condensing, part extraction with page-turn optimization, Engrave mode overrides, and batch publishing to PDF (with optional embedded MNX source), MusicXML/MXL, MIDI, and WAV/MP3 audio.
4. **Orchestral browser playback, click sessions, and desktop VST3 hosting**: Browser playback uses a concert-hall audio engine built on SpessaSynth SF2 section pooling, convolution reverb, and a piano-roll editor. The dedicated **Click** activity provides a click-only practice and DAW-recording feed with programmable subdivisions and folder/Gist setlists. The Tauri v2 desktop shell adds native audio output, VST3 plugin hosting, Lua articulation mapping, and filesystem-backed instrument profiles.
5. **Scoring to picture**: The Picture activity links local video files with SMPTE timecode, spotting markers, and an elastic bar timeline synchronized to the shared playback transport.
6. **Open standards and migration paths**: Native W3C MNX editing alongside MusicXML/MXL import and export, Finale `.musx` import (via `denigma-wasm`), and MuseScore clipboard import.
7. **Reviewable AI assistance via MCP**: External MCP clients connect through an OAuth-secured Streamable HTTP relay to opted-in editor tabs. Proposed edits are validated against a shadow score and presented for explicit in-app diff approval (with optional session auto-accept and batched proposals).
8. **Embeddable rendering ecosystem**: Framework-free and React viewer packages (`@viritura/score-engine`, `@viritura/score-viewer`, `@viritura/score-viewer-react`), a VS Code MNX preview extension, and an interactive web playground at `viritura.com/mnx`.

**Differentiator:** Combine Git-friendly open score data, real-time collaboration, publication-quality engraving, and an embeddable WASM renderer in one web-native platform.

## Core Design Principles

1. **Collaboration-first**: The in-memory and persisted data models are designed around stable element IDs (UUID v7) and CRDT synchronization rather than treating collaboration as an afterthought.
2. **Text-native format**: The canonical score representation is human-readable, diffable, and mergeable `.mnx` JSON, enabling standard Git workflows.
3. **Native-grade performance**: Heavy engraving runs in Rust compiled to WebAssembly inside a Dedicated Worker, using retained layout state, binary display lists (PatchFrame v3), and cached Canvas 2D layers.
4. **Local-first and offline-capable**: Scores can be opened, edited, and committed locally without an account; live sessions persist to IndexedDB and sync on reconnect.
5. **Standards-based**: Build directly on W3C MNX and SMuFL, documenting every Viritura extension under `_x.viritura` with a JSON schema.
6. **Progressive complexity**: Keep simple lead sheets and sketches fast to enter while supporting full orchestral condensing, engrave-mode overrides, percussion maps, and scoring to picture.
7. **Host-clean boundaries**: The web editor remains a first-class target; desktop-only capabilities (VST3 hosting, native audio, filesystem profiles) sit behind explicit host boundaries.

## Target Users

- **Composers & Arrangers**: Sketching, full orchestral scoring, version-tracked revisions, and part preparation.
- **Film & Media Composers**: Scoring to picture with local video sync, SMPTE timecode, markers, and VST3 playback on desktop.
- **Ensembles & Bands**: Collaborative score review, rehearsal marks, condensing, and batch PDF part publishing.
- **Music Educators & Theorists**: Interactive web scores, analytical annotations, and live shared editing sessions.
- **Music Publishers**: Publication-quality engraving with Git-tracked editorial history and archival PDFs with embedded MNX source.
- **Developers**: Embedding MNX rendering, SVG export, and playback timelines into web apps, documentation, and editors.

## Quality & Performance Targets

- **Interactive engraving**: Per-edit p50 <= 16.6 ms (60 FPS) for local width-neutral edits on orchestral scores, and p50 < 50 ms for width-changing edits (tracked and measured in [performance-architecture.md](../spec/performance-architecture.md)).
- **Collaborative sync**: Sub-500 ms peer propagation for live edits with offline recovery via IndexedDB.
- **Engraving fidelity**: Publication-quality layout validated against reference scores and the W3C Music Notation Reference coverage matrix ([music-notationref-coverage.md](../spec/music-notationref-coverage.md)).
- **Format interoperability**: High-fidelity MNX compliance plus documented import/export coverage for MusicXML/MXL ([mnx-converter-coverage.md](../spec/mnx-converter-coverage.md)) and Finale `.musx` import ([denigma-musx-vendor-gap-architecture.md](../plans/denigma-musx-vendor-gap-architecture.md)).
