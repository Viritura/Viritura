# Orchestral Audio

How Viritura turns a score into a stereo orchestral mix in the browser. This document describes the **shipped** audio architecture across `packages/audio` and `packages/playback`. It is not a geometric room simulator. The proposed replacement is described in [Browser Room Acoustics](../plans/browser-room-acoustics.md).

For the user-facing transport / mixer UI see [`apps/editor`'s playback components](../../apps/editor/src/components/playback). For impulse-response files and licenses see [`packages/audio/assets/sounds/ir/`](../../packages/audio/assets/sounds/ir).

---

## Design philosophy

The engine is built like a recording engineer's mix, not a 3D-audio simulator:

- **Stereo output.** Instruments are panned with MIDI CC10 and blended with a single shared hall reverb. Per-part delayed cross-ear returns follow wall and ceiling geometry; the renderer does not provide headphone-specific HRTF cues.
- **The hall is half the sound.** Convolution reverb using real concert-hall impulse responses provides the spatial signature; everything else (per-section gain, pre-delay, EQ decorrelation) just feeds that hall sensibly.
- **Per-section pooling, not per-part synths.** Every part in the same orchestra section (e.g. all violins) shares one `Sf2Synth` instance on different MIDI channels. Each synth receives its own transferred copy of the ~119 MiB SoundFont; pooling avoids a copy per part.
- **One shipped SoundFont, swappable tomorrow.** Playback ships [`Shan-SGM-Pro-15.sf2`](../../packages/audio/assets/sounds/Shan-SGM-Pro-15.sf2) (Shan SGM-Pro v15, a GM/GS SoundFont, ~119 MB) staged at application build time under `/sounds/` and fetched at app boot by [`PlaybackContext`](../../packages/playback/src/PlaybackContext.tsx). The sampler interface (`ISampler`) lets us swap the SoundFont layer for higher-quality sample libraries (SFZ banks, Muse Sounds-style streamers) without touching the routing.

---

## Package layout

| Package                                        | Role                                                                                                                                                                                        |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`packages/audio`](../../packages/audio)       | Engine primitives. AudioContext-agnostic building blocks: `Sf2Synth`, `Sf2Sampler`, `LayeredSampler`, `SpatialNode`, `ReverbEngine`, `Metronome`, `Scheduler`, `PlaybackEngine`, GM tables. |
| [`packages/playback`](../../packages/playback) | React orchestration. `PlaybackContext` builds and owns the full graph; `playbackSamplerHelpers.ts` constructs section synths + EQ buses + per-part samplers.                                |
| [`apps/editor`](../../apps/editor)             | Transport / mixer / spatial canvas UI consuming `usePlayback()`.                                                                                                                            |

---

## Signal graph

The full graph built at the start of a playback session, for a score with 3 sections (strings / woodwinds / brass) routed through three of the four shared EQ decorrelation buses:

```mermaid
flowchart LR
  subgraph Sources["Per-part samplers"]
    direction TB
    P1["Sf2Sampler<br/>(violin 1, ch 0)"]
    P2["Sf2Sampler<br/>(violin 2, ch 1)"]
    P3["LayeredSampler<br/>(cello solo<br/>+ 2× ensemble layers)"]
    P4["Sf2Sampler<br/>(flute, ch 0)"]
    P5["Sf2Sampler<br/>(trumpet, ch 0)"]
  end

  subgraph Strings["Strings section synth"]
    SS["Sf2Synth.outputNode"]
    SG["sectionGain<br/>= loudest current member"]
    SP["preDelay<br/>(min 40ms, d×3ms)"]
    SR["reverbSend<br/>(0.05..0.9 by d)"]
  end

  subgraph Winds["Woodwinds section synth"]
    WS["Sf2Synth.outputNode"]
    WG["sectionGain"]
    WP["preDelay"]
    WR["reverbSend"]
  end

  subgraph Brass["Brass section synth"]
    BS["Sf2Synth.outputNode"]
    BG["sectionGain"]
    BP["preDelay"]
    BR["reverbSend"]
  end

  P1 & P2 & P3 --> SS
  P4 --> WS
  P5 --> BS

  SS --> SG --> EQ0["EQ bus 0<br/>(round-robin assignment)"]
  WS --> WG --> EQ1["EQ bus 1<br/>(round-robin assignment)"]
  BS --> BG --> EQ2["EQ bus 2<br/>(round-robin assignment)"]

  SG --> SP --> SR
  WG --> WP --> WR
  BG --> BP --> BR

  EQ0 & EQ1 & EQ2 --> Mix["mixBus<br/>(GainNode)"]

  subgraph Reverb["ReverbEngine"]
    RIN["mono room input<br/>(gain 4)"]
    CONV["ConvolverNode<br/>(IR, normalize=on)"]
    WET["wetGain"]
    HPF["reverbHPF<br/>(highpass 200 Hz)"]
  end

  SR & WR & BR --> RIN --> CONV --> WET --> HPF --> Master

  Mix --> Master["masterOut<br/>(GainNode)"]
  Master --> AIR["airEQ<br/>(highshelf<br/>8 kHz, flat)"]
  AIR --> LIM["limiter<br/>(threshold −8 dB,<br/>ratio 12, attack 2 ms)"]
  LIM --> DEST["ctx.destination"]
```

Built once per `PlaybackContext` mount: [`packages/playback/src/PlaybackContext.tsx`](../../packages/playback/src/PlaybackContext.tsx) (`ensureEngine`, ~line 160). Per-section construction lives in [`packages/playback/src/playbackSamplerHelpers.ts`](../../packages/playback/src/playbackSamplerHelpers.ts) (`buildOneSectionSynth`, `buildSectionSynths`, `buildEqColorBuses`).

---

Technique program changes apply to the primary and all ensemble layers, including
disabled layers so they remain current when re-enabled. Returning to the primary's
baseline program (for example, `arco` after `pizz.`) restores each layer's own
profile-defined program rather than replacing the ensemble voices with solo
strings. This also applies when starting or seeking into an arco region and does
not reset mute filters or mixer controls.

## Spatial layout

The "concert hall" is a flat XY plane in meters with the listener at the origin facing forward (`+Y`, toward the stage). Per-part positions come from the spatial canvas; defaults follow a standard orchestral arrangement.

```mermaid
flowchart TB
  subgraph Stage["Stage (back of plane)"]
    direction LR
    PERC["Percussion / Timpani<br/>y ≈ 8m, refDist 6"]
    BRASS["Brass<br/>y ≈ 6m, refDist 6"]
    WIND["Woodwinds<br/>y ≈ 4m, refDist 3"]
    STR["Strings (arc)<br/>y ≈ 1–2m, refDist 1–2"]
  end
  LIS["Listener (0, 0)<br/>facing +Y"]
  Stage -.-> LIS
```

| Concept                                                                                                              | Mechanism                                                                                                                                                                                                                                                                                                           |
| -------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Per-instrument projection** ([`SpatialNode.ts:FAMILY_PROJECTION`](../../packages/audio/src/SpatialNode.ts))        | `refDistance` table — brass/perc/organ project further (6–8 m) than strings (1–2 m), reflecting their natural acoustic output. Drives both gain attenuation and reverb send.                                                                                                                                        |
| **Section centroid**                                                                                                 | The current average X/Y of all seated parts drives the section's reverb send and pre-delay. It is recomputed after source or listener moves, including saved positions restored when rebuilding the graph. Dry gain is normalized separately.                                                                       |
| **Distance attenuation**                                                                                             | Per-part inverse-distance proximity, bounded by the musical audibility floor in `partLevels.ts`, is combined with mixer gain and pan compensation. The shared section bus uses its loudest member's output gain, with per-channel CC7 encoding relative levels.                                                     |
| **Pre-delay**                                                                                                        | `predelay.delayTime = min(0.04, distance × 0.003)` is an artistic depth heuristic, not a calculated wall-reflection path.                                                                                                                                                                                           |
| **Reverb send level**                                                                                                | `sendLevel = clamp(0.05 + d × 0.075, 0.05, 0.9)` — close instruments stay dry, far instruments get more room sound. Computed per section.                                                                                                                                                                           |
| **Stereo pan**                                                                                                       | In Stage mode, the primary channel's MIDI CC10 follows azimuth: `2 / pi * atan2(dx, abs(dy))`. Equal directions have equal pan regardless of range. Rear positions fold into the front stereo field; there is no front/back cue. Stereo mode retains `dx / PAN_RANGE`. Manual mixer pan remains an additive offset. |
| **String ensemble layering** ([`buildStringEnsembleLayered`](../../packages/playback/src/playbackSamplerHelpers.ts)) | Solo string parts (violin, viola, cello) are wrapped in a `LayeredSampler` with two GM String Ensemble voices (programs 48 / 49) on extra MIDI channels of the same section synth. Each layer gets its own pan offset (triangle or vertical stack for edge instruments) to widen the stereo field.                  |
| **Visualization PannerNode**                                                                                         | `SpatialNode` wraps a `PannerNode` purely so the spatial canvas can read 2D positions. The panner is not in the audio path.                                                                                                                                                                                         |

---

## Reverb engine

`ReverbEngine` ([`packages/audio/src/ReverbEngine.ts`](../../packages/audio/src/ReverbEngine.ts)) is a thin wrapper around `ConvolverNode` plus a 200 Hz high-pass on the wet return (standard orchestral mixing practice to prevent low-end mud buildup from the diffuse tail).

```mermaid
flowchart LR
  S1["sectionReverbSend 1"] --> IN
  S2["sectionReverbSend 2"] --> IN
  S3["sectionReverbSend N"] --> IN
  IN["mono inputNode<br/>(gain 4)"] --> CV["ConvolverNode<br/>buffer = stereo IR<br/>normalize = true"]
  CV --> W["wetGain<br/>(per-preset)"]
  W --> HPF["reverbHPF<br/>highpass 200 Hz<br/>linear Q 0.7071 / Web Audio Q -3.0103 dB"]
  HPF --> M["masterOut"]
```

### Impulse responses

Real-room IRs from [Voxengo Free Impulse Responses](https://www.voxengo.com/free/impulseresponses/) (licensed for free use). Each preset URL is base-relative so it resolves correctly in dev (`/`) and on the deployed app (`/app/`).

| ID                | Name                      | Use case                                        |
| ----------------- | ------------------------- | ----------------------------------------------- |
| `musikvereinsaal` | **Vienna Musikverein**    | Default. Rich, warm orchestral.                 |
| `scala-milan`     | La Scala, Milan           | Bright, clear opera house.                      |
| `french-salon`    | French 18th-Century Salon | Intimate chamber music.                         |
| `masonic-lodge`   | Masonic Lodge             | Smaller ensembles.                              |
| `st-nicolaes`     | St. Nicolaes Church       | Long-tail, dark — choral and organ.             |
| `none`            | No Reverb                 | Dry signal only (e.g. for diagnostic playback). |

Decoded IRs are cached in `cachedIRBuffers`. Only the latest outstanding preset request may connect a room; selecting No Reverb or disposing the graph invalidates pending loads. Failed loads reject without reporting the requested room as loaded.

The room input explicitly downmixes stereo to mono, `(L + R) / 2`, before the
stereo IR. A hard-left source therefore excites both IR channels instead of
leaving the right room channel silent. The dry path keeps its original stereo
image. This also applies to offline exports. It is a shared-room approximation:
the IR's recorded reflections do not move with individual instruments, and
the post-pan send can still change level with pan or phase cancellation in
stereo samples.

Browser playback also taps each part's dry synth channels into five geometric
cross-ear reflections (four walls and the ceiling). One sparse AudioWorklet per
part reads all five fractional-delay taps from a shared stereo history buffer,
instead of running four per-ear/bank convolvers over mostly empty impulses.
Channels belonging to the same part (voices, layers, and instrument changes)
share this processor. Geometry is computed only when source or listener
positions change, with updates coalesced every 25 ms. Tap sets crossfade over
20 ms on the audio thread without allocating in the render callback; updates
arriving during a crossfade retain only the latest target. The shared hall
convolver remains unchanged. Cost and history storage scale linearly with
parts, not pairs of instruments; individual source positions remain exact.

The standalone browser regression renders 30 parts at 44.1, 48, and 96 kHz
and compares both PCM channels against the former convolution graph (maximum
absolute residual below `1e-5`). Its opt-in benchmark measures 30, 60, and 120
parts. On the Windows Chrome validation host, median rendering times for
3 seconds at 48 kHz were:

| Parts | Former convolvers | Sparse worklets |
| ----- | ----------------- | --------------- |
| 30    | 1,410 ms          | 226 ms          |
| 60    | 3,171 ms          | 487 ms          |
| 120   | 6,907 ms          | 1,083 ms        |

These are isolated reflection-DSP measurements, not full-synth playback or a
real-time underrun guarantee. Run the server-independent fixture from the
repository root in PowerShell:

```powershell
$env:PLAYWRIGHT_BASE_URL = "http://127.0.0.1" # disables the app preview server
$env:VIRITURA_AUDIO_BENCHMARK = "1"
pnpm exec playwright test --config playwright.performance.config.ts roomReflections.spec.ts
```

SpessaSynth's built-in reverb and chorus are disabled in browser playback and
exports. The visible room graph is the only added reverb, so Wet = 0 and No
Reverb add no synthesized room tail. Reverb already baked into a sample cannot
be removed this way.

The shared high-pass specification uses linear Q; only the browser node
assignment converts it with `20 * log10(Q)`. Peaking EQ nodes continue to use
linear Q. Offline DSP and browser playback therefore agree at the cutoff.

### Tremolo and controller semantics

Temporary Tremolo Strings patches are selected at note attacks. The next
ordinary note selects its active authored technique, including pizzicato,
without an end-of-tremolo restore timer. Timing humanization cannot let a
late restore overwrite the next note's patch. Selection is scoped to the
playback lane and preloaded instrument.
Parts with three-slash tremolos use independent staff/voice lanes even when
their dynamic markings are shared, so simultaneous ordinary notes do not
inherit the tremolo voice's patch.

Multi-note tremolos alternate at the slash-derived note value, or the explicit
MNX `individualDuration`, rather than distributing a fixed number of attacks
over every outer duration. Tuplet ratios scale both the occupied duration and
the repetitions. The final repetition is clipped to the remaining duration.

Timeline controllers, including expression and sustain, are forwarded to all
borrowed drum-kit channels owned by a sampler, with the original audio-clock
timestamp.

---

## Per-part playback lifecycle

```mermaid
sequenceDiagram
  participant UI as Editor UI
  participant PB as PlaybackContext
  participant SH as playbackSamplerHelpers
  participant SY as Sf2Synth (per section)
  participant RV as ReverbEngine
  participant CT as AudioContext

  UI->>PB: ensureEngine() (first interaction)
  PB->>CT: new AudioContext({latencyHint:"playback"})
  PB->>PB: build masterOut → airEQ → limiter → destination
  PB->>RV: new ReverbEngine(ctx, masterOut)
  RV-->>PB: loadPreset("musikvereinsaal") (fire-and-forget)
  UI->>PB: load score / parts change
  PB->>SH: buildEqColorBuses(ctx, masterOut)
  PB->>SH: groupPartsBySection(parts, positions)
  loop per section
    PB->>SH: buildOneSectionSynth({ ctx, sf2Buffer, parts, eqBusInput, reverb, listenerPos })
    SH->>SY: Sf2Synth.create(ctx, sf2Buffer)
    SY-->>SH: synth.outputNode
    SH->>SH: gain → eqBus + gain → predelay → reverbSend → reverb.input
  end
  loop per part
    PB->>SH: createPartSampler(part, sectionEntry)
    SH->>SY: new Sf2Sampler(synth, channel, program)
    Note over SH: solo strings get LayeredSampler with String Ensemble voices
  end
  PB->>SH: warmUpSectionSynths(sections) (silent note per channel)
  UI->>PB: play()
  PB->>CT: ctx.resume()
  PB->>PB: timeline.start → notes → sampler.noteOn(time)
```

Implementation:

- `PlaybackContext.ensureEngine` — [`PlaybackContext.tsx`](../../packages/playback/src/PlaybackContext.tsx) (~line 155)
- `buildEqColorBuses`, `buildSectionSynths`, `createPartSampler`, `warmUpSectionSynths` — [`playbackSamplerHelpers.ts`](../../packages/playback/src/playbackSamplerHelpers.ts)
- Note scheduling — `PlaybackEngine` + `Scheduler` in `packages/audio`
- Per-part mixer (volume / pan / mute / solo) — `partLevels.ts` in `packages/playback`

The note and metronome scheduler ticks every 25 ms and queues events 500 ms ahead
on the audio clock, in both browser tabs and installed PWAs. This buffer protects
against main-thread scheduling delays shorter than the look-ahead window; it does
not add 500 ms to the Play command. The separate start pre-roll remains 120 ms.
Longer stalls or browser background throttling can still exhaust the buffer.

### Resource lifetime

Stop resets the playhead, cancels pending MIDI (including programs/controllers),
silences voices, and restores baseline timbre and released pedals without destroying
the valid section synth graph. Subsequent
Play and note previews reuse its SoundFont copies and routing. Mixer state remains
independent of transport state. A stopped transport can therefore still report
live synths in memory diagnostics; these are intentionally warm, not playing.

Instrument/profile or playback-lane changes invalidate the graph and dispose its
synths before rebuilding. Provider unmount also disposes the graph and closes its
AudioContext. Synth disposal forwards the vendor's destroy message, clears the
adapter queue, detaches the processor's message handler, and closes its MessagePort.
Leaving that port active can retain the stopped processor's audio-thread resources
until the entire AudioContext closes. The intermediate synth output is disconnected
as well. Ordinary Stop must not use AudioContext closure as a substitute for this
cleanup.

---

## EQ color buses

Four shared EQ buses sit between the section synths and the master output. Built by `buildEqColorBuses` ([`playbackSamplerHelpers.ts`](../../packages/playback/src/playbackSamplerHelpers.ts)) and assigned **round-robin** by `buildSectionSynths` (`eqBuses[sectionCounter % eqBuses.length]`).

### Why they exist

The pooled-synth design means every part within a section shares one `Sf2Synth` instance. Two violins playing in unison on the same SF2 program are sample-accurate copies of each other — when summed they sound like one louder violin, not two players, and the in-phase doubling produces an unnatural "mechanical" timbre (a real string section gets its lush sound from dozens of slightly mistuned, slightly out-of-phase players). The EQ color buses are the **cheap fix**: by routing different sections through filters with different magnitude/phase responses, identical-instrument doublings that happen to be split across sections (e.g. two flute parts in winds vs. a piccolo in another section, or a 2nd-violin part vs. a 1st-violin part if your score organizes them as separate sections) get just enough spectral and phase separation to stop phase-locking.

This is a deliberate trade-off versus the "correct" approach (microtuning every voice, per-voice convolution decorrelation, or per-player ensemble samples) — those are expensive and unnecessary for a notation editor's preview-quality playback.

### Assignment rule

Sections are assigned to buses in iteration order, modulo 4. The mapping is **not** based on instrument family — "brass" doesn't deterministically go to "warm." A score with only strings and woodwinds gets buses 0 and 1; a score with strings, winds, brass, and percussion gets 0, 1, 2, 3 (and a fifth section would wrap back to 0). Within a single section all parts share the same bus, so the trick does **not** help unison parts inside one section (e.g. two violin parts both grouped under `strings`); those rely on the per-part stereo pan (CC10) and the string-ensemble layering trick to differentiate.

### Bus parameters

| Bus | Curve   | Filters                                          | Intent                                          |
| --- | ------- | ------------------------------------------------ | ----------------------------------------------- |
| 0   | Neutral | passthrough                                      | Reference / no coloration.                      |
| 1   | Bright  | highshelf +1.5 dB @ 3 kHz                        | Lifts presence band; shifts high-end phase.     |
| 2   | Warm    | lowshelf +1 dB @ 300 Hz, highshelf −1 dB @ 4 kHz | Body lift + top-end roll-off; shifts both ends. |
| 3   | Nasal   | peaking +2 dB @ 1.2 kHz, Q 1.5                   | Midrange bump; the most aggressive phase shift. |

The gain numbers are deliberately small (1–2 dB). The audible coloration is a side effect — the **phase response** of the biquads is what does the decorrelation work.

---

## Master bus

Every signal — direct and reverb return — converges on `masterOut`, then:

| Stage         | Node                             | Settings                                                       | Why                                                                                            |
| ------------- | -------------------------------- | -------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| `masterOut`   | `GainNode`                       | gain 1.0                                                       | Sum point + headroom hook.                                                                     |
| `airEQ`       | `BiquadFilterNode` (`highshelf`) | freq 8 kHz, gain 0 dB                                          | Flat by default; API retained for playback/export compatibility. No standalone Air EQ control. |
| `limiter`     | `DynamicsCompressorNode`         | threshold −8 dB, ratio 12, knee 6, attack 2 ms, release 180 ms | Controls peaks from the combined direct and room signals; gentle glue.                         |
| `destination` | `ctx.destination`                | —                                                              | The output device.                                                                             |

### Offline audio export

MP3/WAV export (`packages/playback/src/audioExport/`) renders the same chain in a
Worker without Web Audio. `stagePlan.ts` reproduces section pooling, part levels,
EQ color buses, reverb sends, and pre-delay from the shared math in
`partLevels.ts` and `mixChain.ts`; `mixGraph.ts` runs the buses, the convolution
reverb, the air EQ, and the limiter with the pure DSP in
`packages/audio/src/offlineDsp/`. The export snapshots playback's seating,
listener, reverb, and master settings through `getAudioExportSettings`. The
limiter envelope approximates `DynamicsCompressorNode`, the transport volume is
fixed at its default, and VST3 instruments are not rendered.

---

## Pooling & performance trade-offs

| Decision                                                                              | Why                                                                                                                                                                    |
| ------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| One `Sf2Synth` (spessasynth `WorkletSynthesizer`) per orchestra section, not per part | Each synth has its own `AudioWorklet`. Per-part synths would blow the per-context worklet budget in any large score and duplicate the 100–200 MB SF2 buffer.           |
| Section centroid + max-projection for `sectionGain` / `predelay` / `reverbSend`       | Cheap, perceptually close enough — the listener can't tell two violins 0.5 m apart have the same reverb send. Recomputed only when the listener moves significantly.   |
| Per-part stereo via MIDI CC10 inside the shared synth                                 | Free in CPU and gives correct per-part pan within a section; no need for per-part `GainNode`/`StereoPannerNode` chains.                                                |
| Sampler builds preserved across note edits                                            | `samplerPartSignatureRef` keeps a signature of the part list; the expensive `Sf2Synth.create` only runs when instruments actually change, not on every note edit.      |
| `latencyHint: "playback"`                                                             | Score playback optimizes for jitter resistance and smooth output. Live controller audition uses a separate `interactive` context so it does not weaken this guarantee. |
| Eager warm-up                                                                         | `warmUpSectionSynths` plays a silent note on every used MIDI channel to force the SF2 voice allocator to load and initialize the preset before the user hits Play.     |

---

## What this engine doesn't do (deliberate)

- **No HRTF / binaural panning.** Wrong fit for 2D stereo orchestral playback.
- **No per-part SF2 synths.** Too expensive; section pooling + CC10 pan is the right trade-off.
- **No algorithmic Schroeder / FDN reverb.** The implementation is convolution-only against real-room IRs — they already encode early reflections, natural air absorption, and room geometry. (The original plan considered algorithmic reverb as a fallback; in practice the IR set ships with every install so the fallback isn't needed.)
- **No full directional early-reflection renderer.** The per-part tap network provides delayed cross-ear returns only; the shared IR supplies the remaining room character.
- **No stereo decorrelation per part.** String solo widening is handled explicitly by `LayeredSampler` adding ensemble voices; further per-part decorrelation has diminishing returns for the complexity.

---

## Open work

| Item                            | Notes                                                                                                                                                                  |
| ------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Higher-quality sample libraries | Swap GM SF2 for SFZ / streamed sample banks (e.g. VSCO, Sonatina) behind the existing `ISampler` interface — no graph changes needed.                                  |
| Per-articulation samples        | The current SF2 path is one program per part. Hook engraving articulations into program changes (or to keyswitched SFZ groups) for spiccato / pizzicato / con sordino. |
| Reverb UI                       | Expose preset switching in the transport/mixer UI (currently the default Musikverein preset auto-loads, with no in-app picker).                                        |
| Live IR upload                  | Let users drop their own WAV IRs into the preset list (drag-drop into the mixer).                                                                                      |
| Listener motion smoothing       | When the user drags the listener on the spatial canvas, `sectionGain` recomputes step-wise. A short ramp on `setValueAtTime` would reduce zippering on rapid drags.    |

---

## References

- [`packages/audio/src/ReverbEngine.ts`](../../packages/audio/src/ReverbEngine.ts) — convolution reverb + presets
- [`packages/audio/src/SpatialNode.ts`](../../packages/audio/src/SpatialNode.ts) — coordinate system, `FAMILY_PROJECTION`, `OrchestraSection` classification
- [`packages/audio/src/Sf2Sampler.ts`](../../packages/audio/src/Sf2Sampler.ts), [`packages/audio/src/LayeredSampler.ts`](../../packages/audio/src/LayeredSampler.ts) — sampler primitives
- [`packages/playback/src/PlaybackContext.tsx`](../../packages/playback/src/PlaybackContext.tsx) — `ensureEngine`, master bus, reverb init
- [`packages/playback/src/playbackSamplerHelpers.ts`](../../packages/playback/src/playbackSamplerHelpers.ts) — section synths, EQ color buses, per-part construction
- [`packages/playback/src/partLevels.ts`](../../packages/playback/src/partLevels.ts) — per-part volume / pan / mute / solo
- Voxengo Free Impulse Responses — https://www.voxengo.com/free/impulseresponses/
