# Dynamics — Storage, Engraving, and Playback

Canonical reference for how Viritura stores, engraves, edits, and plays
dynamics. Dynamics are standard MNX dynamic-group variants; Viritura defines
no separate hairpin storage.

> **Upstream baseline:** `w3c-cg/mnx@77e82823534436a29f7e705f2367eb80f449653a`
> (schema 60, 2026-12-01). The schema revision is independent of `mnx.version`;
> the project follows a single rolling-draft policy.

## 1. Storage

Every dynamic — immediate marking, hairpin, relative marking, or accent — is
one entry in `parts[].measures[].dynamics[]`. There is no second stored model.
A hairpin remains a rendering and UI concept, expressed as a `gradual` group.

The four standard group types are:

| Type        | Notated as                           | Required fields    |
| ----------- | ------------------------------------ | ------------------ |
| `immediate` | `p`, `mf`, `fff`, …                  | `value`            |
| `gradual`   | cresc./dim. wedges and `cresc.` text | `end`, `wedgeType` |
| `relative`  | `più p`, `più f`                     | `relativeValue`    |
| `accent`    | `sf`, `sfz`, `fz`, `rfz`, …          | `value`            |

## 2. Canonical model

### 2.1 TypeScript

The canonical `DynamicGroup` union and associated value/placement types live
in [the measure model](../../packages/core/src/model/measure.ts).
Generated raw types mirror the four upstream variants; handwritten format
boundaries preserve their variant-specific fields and metadata.

`PartMeasure.dynamics?: DynamicGroup[]` is the only dynamics collection.

### 2.2 Rust

Generated raw dynamic variants mirror the upstream schema.
[`model::DynamicGroup`](../../engine/viritura-engine/src/model/direction.rs) is
the promoted form: the `type` discriminator plus the shared attribute payload,
`manual_offset` / `avoid_collisions` hoisted out of `_x.viritura`, and a
serialization-skipped `placement_above` hint owned by the condensing layer.
Promotion performs the semantic variant check and supplies an ID when absent.

The discriminator is the MNX wire name `type` in both languages — Viritura does
not introduce a second translation vocabulary such as `kind`.

## 3. Semantic validation

The upstream JSON Schema defines separate variants with their required and
allowed properties. Validation and promotion enforce:

- `immediate` and `accent` require `value`;
- `gradual` requires `end` and `wedgeType`;
- `relative` requires `relativeValue`;
- `end.measure` resolves to a global-measure ID;
- `staff`, when present, addresses an existing staff;
- each glyph name resolves through the supported SMuFL metadata;
- group IDs are unique.

An empty `glyphs` array explicitly suppresses printed dynamic symbols and
must remain distinct from omission on save. Prefix/suffix text can still
appear. These are format diagnostics: invalid input is
reported rather than guessed into another variant.

## 4. Encoding policy

### 4.1 Common markings

- `p`, `mf`, `fff`: `immediate` with the corresponding `value` and preferred
  explicit glyph when authored through the UI.
- `fp`: `accent`, `value: "f"`, `residualValue: "p"`, empty accent prefix/suffix,
  and the explicit forte-piano glyph.
- Crescendo / diminuendo: `gradual` with `wedgeType` and `end`.
- `p < f`: a gradual group with `value: "p"`, plus a separate immediate `f`
  exactly at `end`.
- `più p` / `più f`: `relative` with `relativeValue` and suitable
  `prefix`, optional printed `value`, and preferred explicit `glyphs`.
- `sfz`: `accent`, `value: "f"`, and explicit `glyphs` when exact spelling
  matters.
- Niente: `value: "n"` at the start or endpoint dictated by the musical
  meaning.

### 4.2 Semantics and appearance

Semantic `value` includes `pppppp` through `ffffff`, the mezzo levels and
`n`; it is not a freeform string. Accents also encode prefix, suffix and
residual level structurally. Explicit SMuFL presentation does not replace
those musical fields.

- UI-created markings prefer a precomposed glyph or supported glyph sequence
  alongside the semantic fields.
- Imported semantic-only marks use automatic glyph selection. Explicit
  sequences spelling a recognized dynamic consolidate to its precomposed
  glyph during engraving, without changing the stored sequence. Other custom
  sequences retain their explicit symbols. An equivalent
  explicit precomposed glyph uses the same placement as automatic rendering.
- MusicXML and MuseScore clipboard readers retain automatic standard
  markings rather than imposing the UI authoring preference. Clipboard export
  accepts equivalent explicit standard glyphs, including gradual starts, and
  reports unsupported custom appearances instead of silently discarding them.
- Unedited open/save retains glyph presence/absence and sequence. Unrelated
  edits do not impose Viritura's authoring preference on imported data.
- An explicitly empty glyph list suppresses the printed musical symbols,
  while an absent list selects automatic appearance. Affixes and gradual
  wedges remain visible independently.
- Deliberately changing a printed marking refreshes its glyphs together with
  its semantic fields; changing placement or text does not.
- Existing musical marking choices keep values and preferred glyphs in sync.
  The inspector does not expose glyph arrays or independent appearance editing;
  imported overrides remain transparent to users.
- A gradual group's glyphs display its optional starting marking; they do
  not replace the wedge. Relative groups without a printed value or explicit
  glyphs do not acquire an invented p/f marking.

Playback reads variant semantics and gradual endpoints, never glyph names.
The optional printed value of a relative group does not replace its
louder/softer performance instruction.

## 5. Vendor extensions

Two `_x.viritura` fields live on each standard dynamic-group object, validated
by the `dynamic-group-extensions` definition in
[`viritura-extensions.json`](../../packages/format/schemas/viritura-extensions.json):

- `manualOffset` — MNX has semantic orientation but no user-authored XY
  engraving delta;
- `avoidCollisions` — Viritura's pin/reflow behavior is not represented in MNX.

Gradual groups use the same extension object; there is no hairpin-specific
copy. Text attached grammatically to a dynamic uses standard `prefix`/`suffix`;
standalone directions such as `dolce` or `rit.` remain native part-measure `text[]` items with `type: "expression"`. See
[viritura-extensions.md](viritura-extensions.md).

## 6. Identity and editing

### 6.1 Patches and CRDT

Position is not identity: several groups may start at one position (an accent
and a gradual group, for example). Every group carries a stable UUID-v7 `id`,
and editing is ID-addressed through `SetMeasureDynamicGroupPatch`:

- `groupId` is the identity; `value` is a full group without the duplicated ID,
  or `undefined` to delete;
- changing position or type updates the same group;
- two groups may share a rhythmic position without overwriting each other;
- CRDT projection keys entries by ID and preserves deterministic display order
  `(position, type-rank, id)`.

### 6.2 Selection, navigation, inspector

Storage unifies; the UX keeps the visual distinction:

- immediate, relative, and accent groups classify as `dynamic`;
- gradual groups classify as `hairpin` for hit testing, navigation filters,
  inspector labels, and accessibility;
- both resolve to the same group ID and array;
- Rust keeps `ElementKind::Dynamic` and `ElementKind::Hairpin` as rendering
  concepts, with element IDs `p{part}/m{measure}/dyn{groupId}` and
  `p{part}/m{measure}/hairpin{groupId}`.

The inspector exposes variant-appropriate fields — value/residual value/
affixes for immediate and accent, direction/endpoint/optional start
value/orientation for gradual, louder-softer and affixes for relative, and
staff, voice, orientation, manual placement, and collision pinning for all.

Immediate and accent markings can be entered on explicitly selected notes or
rests, including full-measure rests. They use the selected onset and staff,
so a rest on the upper staff of a grand staff can anchor a dynamic while the
lower staff plays. Multi-selections apply the marking at each selected onset;
range selections continue to skip intervening rests.

### 6.3 Clipboard

Gradual groups are spans:

- capture groups whose start is inside the selection;
- remap both start and `end` measure/position on paste;
- mint a new UUID for every pasted group;
- copy immediate endpoint groups separately;
- drop a gradual group with a diagnostic when its remapped end lies outside the
  target score rather than leaving a dangling measure reference.

## 7. Rendering and layout

One dispatch over `DynamicGroup.type` routes glyph/text rendering for
`immediate`, `relative`, and `accent`, and wedge rendering for `gradual`.

- A dynamic display run is prefix text, zero or more SMuFL glyphs, and suffix
  text. When `glyphs` is present it renders exactly that ordered sequence;
  otherwise the run derives from the semantic fields.
- `n` renders with the SMuFL niente glyph and aligns with adjoining wedges.
- Optical-midline alignment, endpoint shortening, skyline avoidance, shape
  bands, cross-measure/system segmentation, manual offsets, and pinned
  collision behavior apply to both dynamics and wedges.
- Automatic above/below dynamics clear the emitted ink bounds of beam stacks
  and multi-note tremolos, not just estimated stem tips. Pinned dynamics retain
  their authored placement.
- Connected dynamics and wedges share one line (standard engraving practice:
  `p < f > p` reads as a single dynamics line). A wedge connects to a dynamic
  or another wedge that starts or ends at the same rhythmic point; a wedge
  ending on a barline connects to a marking on the next downbeat. Each chain
  takes its outermost member's position, so members only move away from the
  staff. Chains are resolved per staff within one system and never cross a
  system break. Manually offset, pinned, inter-staff (explicit `between` or
  shared automatic), and `staffEnd` groups do not participate. Text expressions
  sitting on a moved dynamic's baseline move with it.
- Connected runs include inline expressive text's full ink extent when
  clearing slurs and ties. Collision clearance moves the whole run outward,
  retaining its common line rather than detaching the text. Manually placed
  expressions and expressions with collision avoidance disabled do not ride
  along.
- A wedge ending at a barline reaches the connected next-downbeat dynamic's
  ink edge, across intervening clefs, key signatures, and other prefix spacing.
  This extends only the engraving, not the stored musical duration. Without a
  matching same-voice, same-side marking, it retains its barline endpoint.

### 7.1 Multi-staff placement

An omitted `staff` leaves visual staff ownership automatic. It does not mean
"staff 1": layout resolves one conventional display lane, while playback still
applies an unscoped group to every applicable lane in the part.

- Explicit `staff`: that staff owns the displayed group and its placement.
- `placement: "above"` / `"below"`: the requested side of the scoped staff, or the
  corresponding outer edge when layout resolves an unscoped group.
- `placement: "between"` remains intact in the model and never fails validation
  based on staff association. Layout uses the gap below its owner, or the gap
  above when the owner is the bottom staff. With automatic ownership, it uses
  the topmost gap. On a single-staff part it degrades to `below`.
- `placement: "auto"` or omitted: a shared group uses the same inter-staff
  lane as `between`, whether its owner is staff 1, staff 2, or chosen
  automatically. A voice-linked group follows that voice's staff unless an
  explicit `staff` overrides it, and keeps independent voice-side placement.
  Explicit `staffEnd` wedges and condensing side hints also retain their
  independent placement. If no adjacent staff of the same part is visible,
  automatic placement uses the usual single-staff rules.
- Inter-staff dynamics and wedges clear ink on both adjoining staves. Layout
  expands their shared gap when needed; they do not automatically move to an
  outer staff side. Wedges spanning a system break do not yet render
  continuation segments; this applies to both automatic and `between`
  placement.

### 7.2 Condensing

Condensing compares complete group semantics. Different type, scope, value,
attack, relative direction, wedge direction/span, glyph sequence, or attached
text is a conflict unless an existing condensing rule explicitly normalizes a
presentation-only difference. See
[condensing-and-doubling.md](condensing-and-doubling.md).

## 8. Playback

Dynamic groups compile into a backend-neutral semantic program before any MIDI
realization; the score model never stores velocity or controller values. The
compiler lives in
[`packages/midi/src/dynamicPlayback/`](../../packages/midi/src/dynamicPlayback).

### 8.1 Per-type realization

- `immediate` — persist `value` from its position onward. With `attackValue`,
  that value drives note-on attack velocity at the onset while the standing
  level becomes `value`.
- `accent` — apply `value` to note-on attacks at that position, then retain the
  previously active standing level. Accents are not a part-wide CC11 spike,
  which would swell unrelated sounding notes.
- `relative` — step one semantic rung louder or softer from the level active in
  the same scope, clamped at `n`/`fff`. Prefix text such as `molto` stays
  presentational.
- `gradual` — begin at its explicit `value` or the active scoped level; end at
  an applicable immediate group exactly at `end`, else the documented one-rung
  directional fallback. Consecutive spans that meet exactly inherit the
  preceding endpoint, giving a continuous messa di voce.
- `value: "n"` — CC11 zero, but a held note beginning at niente still starts a
  very-low-velocity voice so a niente crescendo is possible.

`glyphs`, `prefix`, `suffix`, `placement`, `manualOffset`, and `avoidCollisions`
have no playback effect.

### 8.2 Ordering and scope

Compilation runs against the expanded measure order, so repeats and jumps keep
correct behavior, and a cross-measure gradual end resolves to the nearest
forward expanded occurrence. At equal times:

1. persistent changes process before gradual spans starting at the same time;
2. an immediate group at a gradual endpoint supplies the target level;
3. `staff + voice` is more specific than staff-only or voice-only, and either
   is more specific than part-wide;
4. intersecting equal-specificity scopes emit a `scope-conflict` diagnostic and
   fall back to stable group-ID order;
5. overlapping gradual groups in one effective scope emit an
   `overlapping-gradual` diagnostic instead of silently picking an entry.

### Navigation spans

MNX navigation uses native `dc`, `dcAlCoda`, `dcAlFine`, `dsAlCoda`,
`dsAlFine`, `segno` (D.S.) and `toCoda` jumps. Coda, segno and Fine destinations
have explicit rhythmic locations. To Coda is ignored until an al-Coda replay;
Fine is ignored until an al-Fine replay. Missing, ambiguous or unreachable
required destinations produce navigation errors, not a guessed route.

The shared itinerary records played source-measure beat spans rather than only
measure indices. Playback realizes the compiled events and continuous tempo
model on those spans, omitting unplayed onsets and ending sounding notes at
discontinuous navigation boundaries. Tempo ramps and holds follow the same
performed beat axis. The playhead, seek resolver, click track and picture bars
retain source measure identities; a destination inside a measure does not
become a new written downbeat. Text reading "To Coda" is presentation only and
does not create a jump.

Dynamic declarations and playing-technique changes outside a performed span
do not update persistent state. A relative dynamic in a skipped prefix is not
applied again on replay. Ties continue through contiguous source spans, but a
destination whose tie source was skipped receives a fresh attack. The initial
pass honors repeat/volta expansion; a navigation replay follows score order
without taking those repeats again.

Grace groups follow their principal note's performed-span eligibility, including
the shifted principal of steal-following grace. Anticipation is retained across
continuous barlines but cannot precede a replay destination. Skipped principals
do not leak grace onsets into the route.

Replay restores the destination's inherited tempo, including the shared default
tempo before the first authored marking. Exposed tempo maps retain every played
intra-measure change, omit changes at or beyond a route cut, and express offsets
relative to the performed span's start. Their times come from the same continuous
tempo model used by playback.

### 8.3 Lanes

One MIDI channel carries one CC11 stream, so simultaneous `voice: "1"` at `p`
and `voice: "2"` at `f` need separate streams. A `PlaybackLaneId` identifies
each independently controlled `(part, staff, voice)` lane; parts without scoped
dynamics stay on a single lane.

- An unscoped group compiles into every lane in the part.
- A staff-scoped group applies to every voice sounding on that staff.
- A voice-scoped group follows that named voice across measures and staves.
- A staff-and-voice-scoped group applies to their intersection only.
- Event staff is `event.staff ?? sequence.staff ?? 1`; voice is the authored
  `sequence.voice`. Targeting a voice that does not exist is a `missing-voice`
  diagnostic, not an invented sequence-index match.

Routing, sampler loading, controller chase on seek, view filtering, mute/solo,
and panic all operate per lane. `partIndex` remains the mixer/UI identity.
Panic sends channel-local CC120/CC123 to the lane's channels; synth-global
`stopAll` is reserved for destruction or an explicit global panic.

### 8.4 Level scale, response profiles, automation

Levels are semantic (`n` through `fff`) on a perceptual scale calibrated to the
current ~30 dB orchestral range, projected to MIDI axes at realization time.
Niente approaches amplitude zero smoothly rather than being one more evenly
spaced dB rung.

A runtime `DynamicResponseProfile` — `sustained-expressive`, `struck-plucked`,
`organ-fixed-attack`, or `fallback` — is selected from instrument identity and
sampler capability and is never persisted in MNX. Sustained instruments split
level across velocity and CC11; struck/plucked instruments put most change into
velocity so decaying notes do not swell; fixed-attack instruments hold velocity
and move continuous expression.

Controller ownership: CC11 belongs exclusively to notated dynamics, CC7 is
mixer/spatial channel volume, CC10 is pan, and technique controllers must not
overwrite CC11. Timbre controllers such as CC1 are used only when the
sampler/patch declares a supported dynamic-crossfade controller.

Note velocity samples the semantic curve at the exact onset. CC11 ramps emit
quantization-crossing events — one event when the rounded 7-bit value changes,
at the exact crossing time — so a monotonic span emits at most 127 events and
seek/chase reads exact state. Abrupt persistent CC11 changes get a short
click-prevention slew where the backend does not smooth controllers.

### 8.5 External MIDI degradation

A physical MIDI 1 output has 16 channels. Web MIDI and future SMF export
allocate separate channels to independent lanes while channels remain, preserve
the percussion channel policy, merge only lanes with equivalent dynamic and
program automation when capacity runs out, and emit a visible diagnostic if
inequivalent lanes must merge. Staff/voice dynamics are never silently
collapsed to a part-wide envelope.

## 9. MusicXML conversion

- ordinary `<dynamics>` values → immediate groups;
- `fp`/`sfp`/`sfpp` → `attackValue` + `value`, with glyphs for exact spelling;
- `sf`/`sfz`/`sffz`/`fz`/`rf`/`rfz` → accent groups;
- `<wedge type="crescendo|diminuendo">` start/stop pairs → gradual groups in
  `dynamics[]`;
- `niente="yes"` → `value: "n"` at the appropriate wedge endpoint;
- placement and `<staff>` → `placement` / `staff`;
- associated `<words>` → `prefix`/`suffix` where structurally unambiguous;
- unknown `<other-dynamics>` → a text expression plus a converter diagnostic,
  unless a standard semantic mapping exists.

Unsupported wedge spread, dash, and endpoint engraving attributes continue to
produce diagnostics. See
[mnx-converter-coverage.md](mnx-converter-coverage.md).

## 10. Fixtures and stories

Committed `.mnx` fixtures cover all four variants plus niente, prefix/suffix,
glyph lists, and inter-staff placement, and every committed score validates
against schema 19 (`pnpm --filter @viritura/format test`). Dynamic and hairpin
stories live under `apps/editor/src/stories/mnx-spec/directions/` because
they are standard MNX objects, not vendor extensions.

## References

- [music-notationref-coverage.md](music-notationref-coverage.md) — source-validated feature coverage matrix
- [viritura-extensions.md](viritura-extensions.md) — `_x.viritura` reference
- [file-format.md](file-format.md) — on-disk format strategy
- [id-system.md](id-system.md) — UUID-v7 identity rules
- MNX reference: `../mnx-spec/docs/mnx-reference/objects/dynamic-group/`
