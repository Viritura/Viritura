# @viritura/desktop

A [Tauri v2](https://v2.tauri.app) desktop shell that wraps the Viritura web
editor (`@viritura/editor`) in a native window.

The shell keeps the engraving engine in WASM and adds native capabilities that
are unavailable in a browser:

- a native, installable window (no browser chrome);
- cross-origin isolation headers (`COOP`/`COEP`) so the editor's
  `SharedArrayBuffer` (WASM threads) works under the Tauri asset protocol;
- VST3 plugin scanning and hosting;
- native SF2/VST playback, mixing, and convolution reverb;
- MuseScore notation clipboard import on Windows;
- sandboxed Lua articulation mapping; and
- filesystem-backed instrument profiles.

The web build continues to ship in parallel; nothing here changes the editor.

## MuseScore clipboard

On Windows desktop, normal Paste imports notation copied from MuseScore 4.7
(`StaffList` clipboard version `4.70`). Select a passage in MuseScore, copy it,
then paste at the desired Viritura score position. Viritura-to-MuseScore clipboard
export is disabled until a future implementation; Copy and Cut publish only
Viritura's existing text/JSON fragment, not native MuseScore formats.

Supported notation includes pitched notes, chords, rests, dotted durations,
complete tuplets, grace notes, multiple staves and voices, and common
articulations. Source transposition preserves sounding pitches, and explicit
standard accidentals retain their display intent. Complete ties and hairpins,
normal fully-contained event slurs, and chord symbols and dynamics on secondary
staves are supported.
Slurs may overlap, share endpoints, and span tuplets, bars, voices, or staves.
Automatic/up/down placement and solid, dotted, or dashed lines are preserved.
Dynamics retain their written subtype (`p`, `mp`, `mf`, `f`, etc.); source playback
settings (velocity, enablement, and hairpin velocity change and interpolation) are
ignored, and Viritura's audio engine chooses playback from the written notation.
A source-muted dynamic intentionally becomes active in Viritura.
Raw captured XML fixtures retain source velocities as import regression evidence.
Single-note MuseScore clipboard selections are also accepted.

Paste is best-effort, not complete MuseScore format support. Unsupported
embellishments and styles are skipped with a visible warning while supported
notes, rests, annotations, voices, staves, and timing are retained. Unsupported
or incomplete connectors (including partial or grace-note slurs/ties,
cross-track hairpins, edited slur geometry, wide-dashed slurs, and ambiguous
duplicate slur endpoint pairs) are omitted without dropping their notes.
Malformed or unsafe XML, unsupported format versions, and unknown structural
or timing data still stop the paste rather than risk changing the rhythm.
Percussion-kit interchange and annotation-only selections remain unsupported.
Empty or entirely skipped selections do not change the score or paste old history.
Viritura-to-Viritura JSON copy/paste remains unchanged and
prefers the complete internal fragment.

Native MuseScore import is Windows-desktop-only. Browsers and other desktop
platforms retain the existing text/JSON clipboard path; explicitly copied
StaffList XML text can also be imported. No clipboard polling or external
service is involved.

The native reader still accepts only `application/musescore/stafflist`,
`application/musescore/symbol`, and `application/musescore/symbollist`, with
8 MiB payload limits and strict encoding checks. The native writer first clears
all previous clipboard formats, including stale MuseScore data, then publishes
only NUL-terminated `CF_UNICODETEXT`.

The reusable `@viritura/musescore-clipboard` package owns the notation codec.
Its public barrel exposes `readMuseScoreClipboard`, `writeMuseScoreStaffList`,
`looksLikeMuseScoreXml`, MIME constants, typed conversion errors, and portable
notation DTOs. It depends only on `@viritura/core` and `@xmldom/xmldom`, works in
Node.js and browser environments without a global `DOMParser`, and does not
access the clipboard or editor state. Track and annotation offsets are exact
whole-note fractions; physical staff offsets and sounding-pitch transposition
metadata are documented on the DTOs. The editor adapter owns fragment/history
conversion and browser fallback; the desktop host owns native clipboard IO.
The pure `writeMuseScoreStaffList` export codec remains available in the package
but is inactive in application Copy/Cut and native clipboard publication.
`readMuseScoreClipboard` remains strict by default. The editor opts into
`readMuseScoreClipboard(xml, mime, { unsupported: "skip" })` for both native
payloads and recognized XML text, and displays the returned diagnostics as a
warning. Diagnostics are not persisted in score data.

## Layout

```
apps/desktop/
  package.json         @viritura/desktop — Tauri CLI + scripts
  src-tauri/
    Cargo.toml         standalone crate (not part of engine/ workspace)
    tauri.conf.json    dev → editor Vite :5173; build → apps/editor/dist
    build.rs
    capabilities/      Tauri v2 capabilities (default)
    icons/             app icons
    src/
      main.rs          entry point
      lib.rs           Tauri builder
```

## Develop

Requires Rust 1.94.0 or newer for the desktop crate (plus `wasm-pack` / the
`wasm32-unknown-unknown` target for the engine build) and, on Windows, WebView2
(preinstalled on Windows 11). From the repo root:

```sh
pnpm install
pnpm --filter @viritura/desktop dev
```

`tauri dev` runs `beforeDevCommand`, which first builds the WASM engine
(`pnpm -w run wasm:build`) and then starts the editor Vite dev server on
`http://localhost:5173`, and opens the native window pointing at it.

## Build

```sh
pnpm build:desktop
```

The root command prepares WASM and the editor once, then calls the package-local
`build:prebuilt` Tauri command to bundle `apps/editor/dist` into a native
installer. Do not call `build:prebuilt` directly unless those outputs were already
prepared with `pnpm build:desktop:frontend`.

The direct package command remains self-contained:

```sh
pnpm --filter @viritura/desktop build
```

It runs Tauri's normal `beforeBuildCommand` (`pnpm -w run build:desktop:frontend`)
before bundling. Both entry points use the same repository script to prepare WASM
and build the editor and its dependencies through Turbo. The script sets
`VIRITURA_EXTERNAL_SOUNDFONT=true` only in its child environment, before Turbo
computes the editor cache key. No CI-only environment setup is needed, and the
prebuilt path skips the hook rather than preparing the frontend twice.
Preparation also removes any frontend SF2 left by an earlier browser build after
Turbo completes, including cache hits where Vite's output hook does not run.

For direct package `dev` and `build`, the engine is compiled to WASM (canonically into
`engine/viritura-wasm/pkg-browser/`, then staged in
`apps/editor/public/wasm/`, a
gitignored generated artifact) as part of both commands, so a clean checkout
builds and runs without a separate `pnpm wasm:build` step. The build is
content-hash cached — it recompiles only when the Rust engine sources change.

### Offline soundfont

Desktop installers bundle `Shan-SGM-Pro-15.sf2` once as a native resource, not a
second copy in the editor's `dist/sounds`. Native playback and WebAudio playback
share that resource: WebAudio receives its bytes through the fixed, binary
`desktop_soundfont_bytes` Tauri command. The command accepts no caller-supplied
path and does not expose a general asset protocol or broaden filesystem access.
Soundfont loading works offline without an asset CDN.

The native path command (`vst_soundfont_path`) and binary command use the same
resolver: the installed resource is preferred, with a repository soundfont fallback
only in debug builds when the resource is absent. Missing or invalid data produces
an explicit sound-library warning, never a CDN fallback. WebAudio retains one
binary buffer for playback and previews across audio-mode changes; transferring
the font does not serialize it as a JSON array or base64.

Browser builds retain their existing local soundfont behavior,
and hosted browser builds retain their separately configured CDN externalization.
Desktop release CI does not inject hosted API or asset URLs.

### Native chord audition

The shared playback API exposes `previewChord(chord: ChordSymbol): Promise<void>`
for committed edits and click-to-hear. `getChordPlaybackPart(score)` (exported by
`@viritura/playback` and `@viritura/midi`) returns the runtime mixer index and
`CHORDS_PART_ID` from `@viritura/core`, or `undefined` when there are no global
symbols. Unsupported symbols still create the lane and terminate preceding
harmony. Preview uses the same resolved GM0 SoundFont piano and semantic voicing
as playback, lasts 400 ms, respects the effective mixer mute/solo and gain,
and only sounds while transport is not playing. New clicks, transport changes,
score changes, and audio-mode changes cancel the previous audition.

Selection policy is identical on browser and native: full-score playback and a
current-part/view extract include global chords regardless of visual Hide.
Explicit instrument selections exclude chords unless they include **every source
part visible in the current view**; an explicit empty selection includes nothing.
In a single-part view, explicitly selecting that part therefore includes chords.
Selection gates audio only; it does not overwrite saved mixer controls. The
runtime lane is never persisted as a `Part` or assigned a user instrument profile.

`vst_playback_preview_chord({ slotKey, partIndex, notes, velocity, durationMs })` auditions
an already-loaded slot through the existing native mixer. The derived-chords
runtime lane uses an SF2 piano slot (program 0) and the extra part index
`score.parts.length`; it does not add an authored score part. Its stable slot key
is `viritura:derived:chords`, including when all symbols are unsupported and the
schedule is silent. It uses the existing bundled SoundFont resolver, not a VST.

Both this command and
`vst_playback_preview({ slotKey, partIndex, note, velocity, durationMs })`
require `partIndex` (a `u32`, exposed in camelCase over Tauri IPC). It identifies
the originating part, independently of the slot's scheduled events, including
the derived SF2 lane when its schedule is empty.

The editor transport exposes
`previewChord(partIndex, notes, velocity, durationMs): Promise<boolean>`.
The caller prepares the lane using `sf2Parts` first, then supplies the combined
`voiceChordSymbol(chord).leftHand` and `.rightHand` pitches. A missing native
lane returns `false`; mixer-muted lanes return `true` without sounding.

The command accepts 1–16 integer MIDI notes (0–127), velocity 1–127, and duration
1–10000 ms. Duplicate pitches sound once. It accepts no asset paths and never
starts the host or loads a plugin. Unknown slots and active transport return an
error: audition cannot release scheduled notes. A chord atomically releases and
replaces the same slot's previous audition; other slots are unaffected.
The single-note command remains additive for distinct pitches, but retriggering
one pitch replaces its deadline. Load, retain, start, stop, seek, and release
cancel all pending auditions before changing slot or transport ownership.
Muting a part cancels only auditions originating from that part, not all
auditions on a shared slot. This also applies to the derived SF2 lane with an
empty schedule: preview ownership comes from the required `partIndex`, not
from scheduled notes.

### Bundled articulation maps

The Lua scripts in `apps/editor/public/articulations/` are discovered
automatically. `cinematic_studio_strings.lua` drives Cinematic Studio Strings
1.7 in Kontakt. Configure it as follows:

1. Assign `Kontakt 8` as the slot plugin and select the bundled
   `cinematic_studio_strings` map.
2. Open the editor and load one section patch (for example `CSS 1st Violins.nki`)
   on MIDI channel 1 or Omni. Leave CSS Config at its defaults: Keyswitch CC 58,
   dynamics CC 1, and Portamento Velocity 20. Save the slot state.
3. Use one slot per section patch, keeping each slot's catalog instrument set to
   its section so the map can apply section timing. The CSS basses patch sounds
   an octave below the MIDI note it receives, so set the basses slot's
   `transposeSemitones` to `12` in the profile registry. Any slot can carry this
   offset; it shifts notated pitches before the map sees them.

The map selects everything through the documented Keyswitch CC values rather
than keyswitch notes, so transposition and seek chase do not disturb it.
Articulation, legato, and con sordino all share CC 58. Seek chase replays each
distinct value a controller has held, in the order each was last sent, so all
three states are restored. The map also re-sends all three before each new
phrase, always ending with the articulation. CSS also picks the short-note and
pizzicato type from CC 1 when CC 1 arrives after CC 58, so every short note
moves CC 1 to the matching selector position as well. The map holds CC 2
(vibrato) at full vibrato. Each note's articulation and its connection to the
neighbouring notes come from the editor. Those values follow the notation unless
overridden in the inspector's Playback section, which offers all 13 CSS
articulations, including Bartók snap, col legno, and measured tremolo.

Every start is moved earlier so the note is heard on the beat. These delays were
measured by rendering through Kontakt, and several differ from the manual:

- Legato and portamento connections use Low Latency legato. It has the same
  three velocity zones as Expressive mode (slow at 64 and below, medium up to
  100, fast from 101), not the two the manual lists. Transitions start 330, 290,
  and 240 ms early at slow, medium, and fast speed. Portamento uses velocity 10
  and starts 390 ms early. The manual's figure of about 150 ms is when a fast
  glide begins, not when the new note is heard. Leaps land about 50 ms later
  than steps, and individual transitions vary by about 100 ms. These leads are
  for violins and violas. Lower sections glide longer before the new pitch
  settles, so the map adds 90 ms for cellos and 170 ms for basses. It reads the
  section from the slot's catalog instrument, which scripts see as
  `slot.instrument`. Attacks and shorts match across sections.
- Marcato legato ignores the speed zones and starts 180 ms early. Velocity above
  75 accents a note within a run.
- Sustain attacks start 185 ms early at the softest dynamic, shrinking to 90 ms at
  the loudest. Marcato and tremolo start 100 ms early, trills 130 ms, harmonics
  250 ms, and measured tremolo 65 ms.
- Short notes and the pizzicato family start 60 ms early, matching the manual.
- A re-bow on a repeated pitch holds CC 64 so CSS re-bows the note in legato
  mode; it starts 60 ms early, the middle of its three round robins. A re-bow
  onto a new pitch is a fresh attack with no audible gap.

Mapper output may start up to 0.5 s before the score begins. To honour these
leads from bar 1 and from any seek point, the host pre-rolls: on start and seek
it rebuilds plugin state 0.5 s before the playhead and renders up to it faster
than real time, discarding that audio. A note exactly at the playhead is then
already under way instead of arriving late by its whole lead.

- Each note is held back until the next note arrives, so its release fits what
  follows. A note ending in a legato transition overlaps it. A note before a
  legato-mode attack, or before its own pitch, stops just before that note's
  keyswitch, because CSS turns any legato-mode note-on over a held note into a
  transition (switching legato on after a note starts does not help). Any other
  long note rings until 40 ms before the next beat, overlapping the next attack.
  Simultaneous notes turn legato off.
- CSS has no automatic divisi. When a part's voices overlap, as with a divisi
  staff or a second voice, the entering note attacks with legato off and the
  held note sounds to its own end. If the held note began with its own attack,
  its group is switched out of legato as well, so both voices play at the same
  level. A note that sounded without legato never starts a transition.

CSS plays legato mode about 6 dB louder than polyphonic mode, and a note that
starts a phrase keeps swelling for about 250 ms. So the map plays every
single-line sustain and marcato in legato mode, even when detached, keeping
detached notes level with slurred phrases. The cost is a short clearance before
each new bow, where the previous note stops before the next attack begins.

Sustain and marcato are separate recordings, not one sustain with a different
attack. The library ships `Vibsus` and `Nonvib` sustains alongside `Marcato`
samples with their own releases, and the held portion differs in level and
timbre even after a legato arrival. Legato transitions are one sampled set per
dynamic, interval, and direction; the speed zones play different portions of
the same recordings.

Notation does not yet supply a trill interval, so trills use a whole tone. The
map's tuning constants are at the top of the script.

To re-measure them against your own install, the ignored tests in
`src-tauri/src/playback_host/plugin_render_qa.rs` capture a Kontakt patch, render
a short mapped phrase, render a raw MIDI event file, or map and render a part's
captured playback events to a WAV file. The module documentation lists the
environment variables they read.
`mnx/fixtures/integration/string-articulations-demo.mnx` plays each string
technique in turn for listening checks.

### Transport tempo

Before each play the editor sends the score's realized tempo map
(`vst_playback_set_tempo_map`), and the host advertises tempo, meter, and musical
position to every VST strip. Ritardandos and accelerandos follow the same
exponential tempo curve as playback timing. Caesuras hold the musical position,
which relocates when the pause ends. Seeking and starting relocate it as well.
Stopping clears the playing flag. Tempo-synced plugin behaviour, such as
measured tremolo or synced effects, therefore tracks the score. Note timing
does not depend on this, because scheduled MIDI already uses timeline seconds.

## Windows release downloads

Publishing a [GitHub Release](https://github.com/Viritura/Viritura/releases)
starts a build of **that release's tagged commit**, then attaches **Windows x64
only** installers to **the same release**: `Viritura-windows-x64.exe` (NSIS)
and `Viritura-windows-x64.msi`. Install either one, not both. Both stable releases
and prereleases trigger the build; installers appear after the workflow succeeds.
These installers are **unsigned**. Windows SmartScreen may warn, and organization
policies may block installation. Updates are manual; this workflow does not
configure an automatic updater.

`.github/workflows/desktop-release.yml` runs only on `release: published`, not
on pushes, PR merges, or manual dispatch. Merge the workflow first, then publish
a new release whose tag contains it; older tagged revisions do not pick up a
workflow added later. Publication through another workflow's `GITHUB_TOKEN`
normally does not trigger release workflows; publish through the GitHub UI
instead.

The build checks out the release event's immutable commit SHA, not `main` or
`target_commitish` (which can be a branch name). It uses Node 24, the
repository-pinned pnpm version, Rust 1.94.0, and wasm-pack 0.14.0, hydrates Git LFS
resources, tests the desktop crate, and runs the canonical `pnpm build:desktop`.
The soundfont is bundled once as a native resource rather than duplicated in
the web assets. Installers retain the app version committed in source; set the
desired application version before tagging. The workflow does not derive a
version from arbitrary tag text. If Windows refuses to replace an older build
with the same app version, uninstall it first.

Only the separate publishing job receives `contents: write` through the built-in
`GITHUB_TOKEN`; it does not check out or execute the tagged source. The build has
read-only repository permission and does not persist checkout credentials.
Publication targets the event's release ID and fails if its tag changed, the tag
no longer resolves to the built commit, or the release is draft or immutable.
It never moves tags, creates/deletes releases, hides a published release, or
changes the title, notes, stable/prerelease designation, or latest status.

Runs for the same release ID are serialized without cancelling an active
publisher; different releases can build independently. Both installer files,
sizes (nonzero and below 2 GiB), and format headers are validated before any
release write. Reruns preserve matching `uploaded` installers; uploaded assets
with different data are **never deleted**, including older builds. GitHub's
SHA-256 digest is preferred. If it is null or absent, the publisher streams the
asset by ID and verifies its actual byte count and SHA-256, never size alone.
Successful download verification is cached by asset identity and metadata, with
at most two downloads per installer, each limited to the expected bytes and
60 seconds. Malformed metadata, duplicate names, or mismatched bytes fail safely.
Unrelated assets are untouched.

Each installer gets at most three uploads using `gh api --input` against the
event's release ID. The CLI streams the file with `Content-Length`; each process
is limited to 90 seconds and 64 KiB of response output. The token is scoped to
the upload step, with no shell or implicit upload retries. Allowlisted HTTP
status, request ID, retry delay, content length, and a bounded, redacted API
message are logged before reconciliation. Asset observations then log only the
two expected installer names with ID, bounded safe state, size, and validated
SHA-256 digest (including null/missing/invalid markers), or an explicit missing
asset marker. Listings are deterministic and recorded before match validation,
including nonzero starters; ID rechecks are also observed. Raw assets, uploader
details, email, headers, tokens, and stderr are not logged. Stdout read errors
stop the child and clear its timer; interrupted uploads reconcile before retrying,
while an already-read valid success response retains its acknowledged asset ID.
A failed download stream never verifies an asset, even if all expected bytes
arrived before the error.

HTTP 5xx, ambiguous network failures, and HTTP 422 conflicts trigger bounded
reconciliation, including after the last attempt. Settling uses four observations
with one-, two-, and four-second waits; further upload attempts have one- and
two-second backoff. Other HTTP failures stop without retrying the upload.
Acknowledged success binds verification to its returned asset ID, using an
ID lookup if the listing is delayed; it never causes another POST.
Only a digest-less `starter` may be cleaned up after settling, including a
nonzero-size starter. Its release membership, ID, name, and current state are
rechecked before deletion. Unknown states may settle but are never deleted.
Release/tag/commit guards are rechecked before mutations and retries; the final
listing must verify both installer identities and contents. None of this implies
that missing framing caused a particular upstream failure or that nullable
digests become available on a documented schedule.

Starter cleanup and upload are not atomic: the release stays public, so a failed
upload can leave its installer missing or partial, but preserves completed
installers. GitHub provides no conditional state-checked delete, so the immediate
ID recheck cannot eliminate concurrent external changes; avoid other publishers
or manual edits during a run.
Recover using **Re-run failed jobs** on the original **Desktop Release** run
(or rerun all jobs if artifacts expired), not by publishing a different release.
Reruns use the original workflow revision; fixes merged later do not change an
older run's publisher. Persistent storage errors or unexpected asset metadata
require investigation rather than repeated destructive retries. A failed build
leaves release assets untouched. Build artifacts include the source SHA in their
name, are selected by artifact ID from the same run, and are retained for seven days.

Repository policy must allow Actions to write release assets. **Immutable
releases cannot accept assets after publication**, so this publish-triggered
workflow fails explicitly for them without modifying the release or changing
repository policy. No signing credentials or additional secrets are required.

## Notes

- **`src-tauri` is a standalone Cargo crate** (its own `[workspace]`), kept out
  of `engine/Cargo.toml` so the WASM engine build and the desktop shell stay
  decoupled.
- **COOP/COEP** are set in `tauri.conf.json` under `app.security.headers`; the
  editor requires cross-origin isolation for its WASM layout worker.
