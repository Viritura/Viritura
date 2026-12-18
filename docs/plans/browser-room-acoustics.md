# Browser Room Acoustics

> **Status: Partially implemented.** The shipped browser audio is documented in
> [Orchestral Audio](../spec/orchestral-audio.md). Browser score playback now
> adds bounded first-order cross-ear returns from isolated dry channel taps.
> The existing summed synth output remains the direct signal, and the late
> reverb route is unchanged. Playback currently uses a fixed 20×30×15 m room.
> In the editor, **Play → Room demo** allows adjustable room dimensions and
> compares **Direct only**, **Walls and ceiling**, and **Full hall**. The demo
> does not affect score playback or export. Master FX exposes a persisted
> close-reflection trim for live browser playback; score-playback geometry
> remains fixed. A sparse AudioWorklet per part now renders these returns;
> this reduces live processing cost without extending reflection support to
> offline score export. Listening calibration and the full room model remain
> open.
> Native/VST hosting is outside this revision.

## Goal

Make source and listener positions describe an acoustic scene, not just
horizontal pan and a distance-dependent reverb slider. Moving a violin toward
the left wall should change reflection arrival directions, timing, and color.
The opposite output channel should receive reflected sound without arbitrarily
crossfeeding the direct signal.

Preserve score timing, independent dynamics, controllable mix levels, and
real-time/offline parity. Do not equate adding HRTF with simulating a room:
binaural rendering models the listener's head, not wall reflections.

## What the current fixes do and do not do

- Fix accidental tremolo patches, repetition rates, borrowed-kit controllers,
  hidden synth effects, filter-unit mismatch, and stale room loads.
- Use azimuth for the primary instrument's Stage pan.
- Refresh section room sends after position edits.
- Excite both stereo IR channels through a mono room send.

The last change prevents a silent opposite-ear return from the shared hall
reverb. That hall tail is still independent of wall geometry; the separate
close-reflection path follows each part's position. Section centroids still
drive the hall send and cannot describe two players at opposite ends of a
section. Ensemble layers retain
their separately controlled absolute pans. The current depth gain floor,
pan compensation, and pre-delay are mixing heuristics, not acoustic laws.

## Proposed signal graph

```mermaid
flowchart LR
  S["Shared sample bank / synth"] --> E["Independent source stems"]
  E --> D["Direct path: distance, direction, air absorption"]
  E --> R["Early paths: image sources, wall loss, delay, direction"]
  E --> L["Room excitation before output panning"]
  L --> T["Shared diffuse late field"]
  D & R & T --> O["Stereo output renderer"]
  O --> M["Master EQ and safety limiter"]
```

Each audible source is a part, or a separately seated ensemble layer. Voices
that share one seat can share a stem while retaining their independent MIDI
controllers. Synth pooling and sample storage must remain independent of
source routing; do not allocate another 119 MiB SoundFont copy per seat.

### 1. Establish reliable source stems first

The current vendor API exposes `connectChannel`, but documents it as a
visualization output that may disappear when insertion effects are enabled,
and rolls channel numbers above 15 over the existing outputs. Do not assume
it is a production stem API, especially for overflow synths.

Prototype and qualify the dry channel outputs with all vendor effects disabled,
then either explicitly support that restricted contract or extend the existing
scheduling worklet to emit stable dry stereo stems. Confirm channel identity,
voice tails, mute, program changes, and overflow allocation. The summed synth
output must not also be mixed, or every voice will be doubled.

This is the prerequisite for per-source room paths. Section-level reflections
can be a temporary preview, but must not be presented as the final model.

### 2. A small, explicit room model

Start with a rectangular room on the existing XY meter plane:

- Room bounds and source/listener coordinates share one reference frame.
- Listener orientation defaults to facing +Y.
- Each wall has frequency-dependent absorption, with explicit defaults.
- Source reference level and musical projection remain separate from wall
  absorption and late-field decay.
- Positions outside the room require an explicit UI policy; do not silently
  project a player through a wall.

The demo adds source, listener, and ceiling heights without replacing XY
editing. The ceiling has a single mirror path; the floor is not modeled.
Resizing width or depth moves the opposing walls equally: source and listener
coordinates shift by half the size change, preserving their separation unless
shrinking requires clamping to the half-meter surface margin. Height changes
move only the ceiling; source and listener heights remain floor-relative.

### 3. Direct sound

Compute direction from the source-listener vector and spreading loss from
distance. Output mode determines how that direction becomes two channels:

- Stereo speakers: equal-power pan with an explicit stage-angle mapping.
- Optional future headphones: HRTF rendering for each arrival direction.

Treat source width explicitly. Some SF2 samples are stereo; blindly collapsing
them can cancel anti-phase content, while treating the original left/right
channels as two infinitely wide point sources is also wrong. Qualify mono
collapse and bounded stereo-emitter alternatives against the shipped bank.

Saved manual layer pans and pan offsets need a migration policy before this
ships. They must not silently fight seat-derived direction. Keep a legacy
Stereo mode, and make the new Room mode an explicit choice.

### 4. Early reflections: actual room bouncing

Use the image-source method for the four walls. For each source/listener pair:

1. Mirror the source across each wall and compute the reflected path length.
2. Derive arrival direction from that virtual source.
3. Apply delay from path length and speed of sound, approximately 343 m/s.
4. Apply spreading loss and each encountered wall's amplitude reflection
   coefficient, `sqrt(1 - absorption)`, independently by frequency band.
5. Render that arrival independently of the direct path's pan.

Begin with first-order reflections. Add a bounded set of valid second-order
paths only after measuring their perceptual benefit and cost. Exclude duplicate
and invalid paths, and bound total reflected energy rather than normalizing
every reflected path to equal loudness.

For musically aligned playback, keep direct arrivals at authored onsets and
delay reflections by `(reflectedDistance - directDistance) / 343`. This
preserves the physical direct/reflection gap, not absolute flight time between
different instruments. Absolute propagation can be a later option only with
explicit transport/video latency compensation.

Movement must update coefficients smoothly. Crossfade between delay taps
instead of sweeping one delay time if Doppler pitch shifts are not desired
when dragging an icon. Maintain audio-clock scheduling and bounded work per
update.

### 5. Diffuse late field

After several bounces, a shared diffuse field is a useful approximation.
Drive it from source energy before direct panning and before the direct-path
distance attenuation. Source position may shape coupling, but a distant player
should not lose all room excitation merely because its direct path is quiet.

Retain recorded halls as optional late-field color only after separating their
direct and early arrivals. Simply adding geometric early reflections to the
complete current IR would count those arrivals twice. Trimming an IR also needs
to preserve its timing and use a fade at the split, not move the tail to time
zero. An algorithmic frequency-dependent feedback-delay network is another
option when room dimensions and decay need to agree.

Choose measured-tail versus algorithmic late field after a prototype and
listening comparison. The present recording labels alone do not provide
calibrated geometry, wall materials, or trustworthy decay parameters.

The current score-playback late reverb already has a distance-shaped send and
pre-delay per orchestra section. Its master control scales the wet return
additively; it does not attenuate the direct signal. Keep this separate from a
dry/wet crossfade, which would counteract the distance-shaped send and change
the direct balance. The Master FX UI calls this control **Return** to make its
semantics clear.

### 6. Controls and compatibility

- Room geometry/materials control reflection paths and decay.
- Room amount controls the reflected/late contributions, not dry instrument
  volume. No Room disables both early and late paths.
- Stage distance follows geometry. A separate musical balance mode may retain
  an audibility floor, clearly distinguished from physical attenuation.
- Source spread describes ensemble size, not a fixed extra pan independent
  of the listener.
- Keep current saved settings in legacy mode until a deliberate migration.
  Existing hall recordings must remain selectable without inventing their
  dimensions.

## Implementation sequence and acceptance gates

1. **Stem qualification.** Offline tests verify channel isolation and master
   separation with effects disabled. The live API is guarded to channels 0–15
   and tracks disconnects. Playback uses these taps only for reflections,
   while the summed synth output remains the direct signal. Still pending:
   browser qualification of tails, mute, program changes, and overflow
   allocation.
2. **Pure acoustic plan.** First-order image positions, path lengths, relative
   delays, arrival azimuths, and frequency-band wall gains are implemented in
   `packages/audio/src/roomAcoustics/`. Tests cover symmetry, coincidence,
   absorption, and out-of-room positions.
3. **Early-reflection prototype.** The audio package has an offline mono
   renderer with band-dependent wall losses, fractional delays, and
   independently panned arrivals. Live browser playback currently uses the
   path planner to create bounded, frequency-flat cross-ear returns. It keeps
   the source's stereo channels separate, does not alter direct sound, and
   bypasses the late-reverb send. Live browser playback confirms separate
   direct and dry-channel worklet outputs, with measurable left and right
   reflection-return energy on real score audio. This is intentionally a small
   audibility correction, not full image-source panning. Listening calibration
   and offline score export remain pending. The live Master FX panel has a
   0–150% close-reflection trim that survives activity switches. The base
   plan reserves headroom so the entire range is usable and even maximum
   trim stays within the reflection tap RMS bound.
4. **Late-field integration.** The demo fades out the recorded early arrivals
   while keeping the tail at its original timing relative to the direct sound.
   Its mono send comes before distance attenuation and pan. The send estimate
   uses room volume and the recording's measured decay; this does not change
   the recorded decay to match the new room. Direct sound has no distance EQ.
   Still pending: listen and calibrate the direct/reflected balance for score
   playback, and compare measured and algorithmic tails.
5. **Editor and migration.** Add Room mode and musician-facing controls only
   after semantics and performance are established.

Required measurements before release:

- An impulse's first reflection arrives within one sample of its planned
  delay at both 44.1 and 48 kHz.
- A source near the left wall has an audible, delayed right-channel return;
  the dry-only signal does not acquire artificial crossfeed.
- Mirror the source and listener in a symmetric room: channels swap with
  matching energy and arrival times.
- Increasing wall absorption reduces reflected energy in the affected bands.
- Live offline-context renders and export DSP agree on timing and transfer
  functions within documented numerical tolerances.
- Rapid source/listener moves introduce no discontinuities, unintended pitch
  sweep, or abandoned processing nodes.
- Measure worst-case render time and memory at realistic orchestral voice
  counts on a declared low-end device. Set source/path budgets from those
  measurements, not desktop-only listening.

These are proposed acceptance gates, not claims about the current renderer.
Live channel taps and nonzero reflection output have been verified with score
playback. The next steps are listening calibration, then offline score export,
before exposing room controls.
