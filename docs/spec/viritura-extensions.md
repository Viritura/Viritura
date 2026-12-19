# Viritura MNX Vendor Extensions Reference

Viritura extends the [MNX specification](https://mnx.formats.music/docs/) using the standard `_x` vendor extension mechanism defined in MNX's [global attributes](https://mnx.formats.music/docs/mnx-reference/objects/global-attrs/). All Viritura extensions live under the `"viritura"` vendor key.

> **Why `_x`?** MNX objects set `unevaluatedProperties: false`, which means adding custom top-level properties fails schema validation. The `_x` vendor dict is the only spec-sanctioned way to extend MNX objects.

> Dynamics are standard MNX `dynamic-group` objects — hairpins are gradual
> groups and dynamic-attached text uses standard `prefix`/`suffix`. Viritura
> adds only engraving placement under each group's `_x.viritura` dict; see
> [dynamics.md](dynamics.md).

## Quick Reference

| MNX Object                                         | JSON Path                                       | Extensions                                                                                                                                                              |
| -------------------------------------------------- | ----------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [score (root)](#score-root-extensions)             | `_x.viritura`                                   | metadata, textStyles, barNumbers, chordSymbolStyle, timeSignatures, instrumentChangeStyle, instrumentNameDisplayDefaults, soundProfile, mixer, videoSync, lyricWorkflow |
| score definition                                   | `scores[]._x.viritura`                          | pageSetup, barNumbers, instrumentNameDisplay, layoutBreaks, textFrames                                                                                                  |
| [source part](#source-part-extensions)             | `parts[]._x.viritura`                           | instrumentId, midiProgram, solo, family, spatial, chordSymbolVisibility, transpositionInName, instruments, initialInstrument                                            |
| [measure-global](#global-measure-extensions)       | `global.measures[]._x.viritura`                 | rehearsalMark, markerText, chordSymbols                                                                                                                                 |
| [time signature](#time-signature-extensions)       | `global.measures[].time._x.viritura`            | beatStructure, groupingDisplay, display                                                                                                                                 |
| [part-measure](#part-measure-extensions)           | `parts[].measures[]._x.viritura`                | pedals, harpPedals, condensingOverride, condensingLabels, groupingDisplayOverrides, staffMeters, instrumentChanges                                                      |
| positioned text                                    | `parts[].measures[].text[]._x.viritura`         | frame, pagePosition, manualOffset, avoidCollisions                                                                                                                      |
| formatted-text chunk                               | `parts[].measures[].text[].text[]._x.viritura`  | style, smuflStyle                                                                                                                                                       |
| positioned staff configuration                     | `parts[].measures[].staffConfigs[]._x.viritura` | staffLineRangeRestore                                                                                                                                                   |
| [dynamic-group](#dynamic-group-extensions)         | `parts[].measures[].dynamics[]._x.viritura`     | manualOffset, avoidCollisions                                                                                                                                           |
| [full-measure rest](#full-measure-rest-extensions) | `...sequences[].fullMeasure._x.viritura`        | caesura                                                                                                                                                                 |
| [event-markings](#event-markings-extensions)       | `...content[].markings._x.viritura`             | staccatissimoWedge, trill, ornaments, fingerings                                                                                                                        |
| [event](#event-extensions)                         | `...content[]._x.viritura`                      | glissandos                                                                                                                                                              |
| [slash notehead](#slash-notehead-extensions)       | `...content[].notes[].notehead._x.viritura`     | slashNotation                                                                                                                                                           |
| [tuplet](#cross-barline-tuplet-fragments)          | `...content[]._x.viritura`                      | span                                                                                                                                                                    |
| [slur](#slur-extensions)                           | `...content[].slurs[]._x.viritura`              | shape                                                                                                                                                                   |
| [kit-component](#kit-component-extensions)         | `parts[].kit[]._x.viritura`                     | drumKit                                                                                                                                                                 |
| [layout staff](#layout-staff-extensions)           | `layouts[].content[]..._x.viritura`             | tablature                                                                                                                                                               |

**Schema**: [`packages/format/schemas/viritura-extensions.json`](../packages/format/schemas/viritura-extensions.json)

## Full-Measure Rest Extensions

`fullMeasure._x.viritura.caesura` stores a caesura belonging to a single
full-measure rest. Its optional `shape` and `marks` properties use the same
values as an MNX event caesura. The mark appears and pauses playback at the
end of the measure, and prevents that measure from being hidden in a
multimeasure rest. It does not create a global score-wide notation.

```json
{
  "content": [],
  "fullMeasure": {
    "visualDuration": { "base": "whole" },
    "_x": { "viritura": { "caesura": { "shape": "short" } } }
  }
}
```

## Time Signature Extensions

Extensions on an MNX `time` object. Schema def: `time-extensions`.

### `beatStructure`

An ordered array of positive integers describing the meter's beat groups in
units of `time.unit`. The values must sum to `time.count`.

```json
{
  "time": {
    "count": 9,
    "unit": 8,
    "_x": {
      "viritura": {
        "beatStructure": [2, 3, 2, 2]
      }
    }
  }
}
```

This example remains a 9/8 measure but establishes beat boundaries after 2,
5, and 7 eighth notes. Automatic beaming consumes these boundaries. The
extension records metric meaning only — `groupingDisplay` below and the
house-style `nonDefaultGroupingDisplay` control how (or whether) that
grouping is shown. When omitted, Viritura resolves a conventional structure
for the meter: 5/8 as 3+2, 7/8 as 3+2+2, 8/8 as 3+3+2, other multiples of
three (6/8, 9/8, 12/8, 6/4) in dotted beats, other eighth-or-shorter meters in
quarter-note groups, and everything else one beat per unit. When present, the
authored structure is interpreted literally, even if its values match the
meter's conventional beat structure.

Automatic rest grouping treats an on-beat rest as free to run to the next
primary division. Authored and irregular groupings (such as 3+3+2) make every
group primary. Meters with equal beats expose the half-bar when they have an
even number of beats (4/4, 6/8, 12/8) and only the barline otherwise (3/4,
9/8). Off-beat rests always stop at the next beat.

### `groupingDisplay`

Explicit per-occurrence override of how this time signature's beat grouping
is presented. One of `standard`, `additive`, or `annotation` (see
[Grouping Display](#grouping-display) below). Forces the named mode
regardless of the document's house style — subject only to the safety
fallback that keeps a symbolic display (`common`/`cut`/`senzaMisura`/`note`)
or a single-group structure engraving as `standard` even when forced.

```json
{
  "time": {
    "count": 7,
    "unit": 8,
    "_x": {
      "viritura": {
        "beatStructure": [3, 2, 2],
        "groupingDisplay": "annotation"
      }
    }
  }
}
```

### `display`

Set to `note` to engrave the denominator as its note value instead of a
numeral. This presentation is stored in the time signature's vendor dictionary
because MNX currently standardizes only `common` and `cut` symbolic displays.

## Grouping Display

How a meter's beat grouping is _presented_ is independent of its semantic
`beatStructure`: automatic beaming always follows `beatStructure` (or the
conventional default), while `groupingDisplay` only controls what is drawn.
Schema def: `grouping-display`.

| Value        | Effect                                                                                                                       |
| ------------ | ---------------------------------------------------------------------------------------------------------------------------- |
| `standard`   | Ordinary numeric (or symbolic) meter — no grouping decoration.                                                               |
| `additive`   | Numerator written as its beat groups joined by `+` (e.g. `3+2+2` over `8`), replacing the count.                             |
| `annotation` | Ordinary numeral engraved as usual, plus generated bold system text (e.g. `3+2+2`) above it in the style of a tempo marking. |

Resolution precedence, highest first:

1. A per-staff occurrence override (`groupingDisplayOverrides` on the part
   measure — see [`groupingDisplayOverrides`](#groupingdisplayoverrides)).
2. The time signature's own occurrence override (`groupingDisplay` above).
3. The document's house style (`nonDefaultGroupingDisplay` under
   [`timeSignatures`](#timesignatures)) — applied **only** when the meter's
   resolved beat structure is structurally non-default for its count/unit.
   An ordinary 4/4 (or any meter whose authored structure merely duplicates
   the automatic default) always stays `standard` under the house style, so
   it never engraves `1+1+1+1`.
4. `standard`.

A symbolic display (`common`/`cut`/`senzaMisura`/`note`) or a resolved beat
structure of a single group has nothing for `additive`/`annotation` to show,
so both fall back to `standard` unconditionally — even under an explicit
occurrence or staff override.

## Cross-barline Tuplet Fragments

MNX tuplets are sequence-content containers and therefore cannot cross a
part-measure boundary. The upstream notationref matrix currently calls the
feature supported, but [MNX issue 173](https://github.com/w3c-cg/mnx/issues/173)
remains open and the sequencing rules require both tuplets and measures to end
at their declared durations. Viritura consequently stores each measure's notes
in a normal tuplet fragment and links the fragments with `_x.viritura.span`.

```json
{
  "type": "tuplet",
  "inner": { "duration": { "base": "eighth" }, "multiple": 3 },
  "outer": { "duration": { "base": "eighth" }, "multiple": 2 },
  "content": [{ "id": "note-a", "duration": { "base": "eighth" }, "rest": {} }],
  "_x": {
    "viritura": {
      "span": { "id": "cross-bar-triplet", "type": "start" }
    }
  }
}
```

Every logical span has at least a `start` and `stop` fragment. Intermediate
measures use `continue`. Fragments must occupy contiguous measures in the same
sequence and repeat identical ratio and display settings. Each fragment applies
the shared `outer / inner` timing ratio to its own content, so events remain
owned by the measure in which they appear. The renderer draws one number, joins
fragments to barlines, and uses the shared span ID for selection. Invalid or
incomplete chains fail semantic validation instead of being flattened.

This representation follows the practical distinction exposed by current
notation applications: Dorico models a native spanning tuplet and controls
cross-barline beaming separately, while Sibelius and MuseScore use split or
simulated measure-local tuplets. See the
[Dorico spanning-tuplet documentation](https://www.steinberg.help/r/dorico-se/6.1/en/dorico/topics/notation_reference/notation_reference_tuplets/notation_reference_tuplets_span_barline_allow_disallow_t.html),
[Sibelius plug-in documentation](https://www.sibelius.com/download/plugins/index.html?plugin=597),
and [MuseScore feature request](https://github.com/musescore/MuseScore/issues/19234).

## Score Definition Extensions

`_x.viritura` on an entry in `scores[]`. Schema def: `score-extensions`.

### `textFrames`

The currently supported page-positioned specialization of the shared text
container belongs to an individual score definition (a full-score
or part view), not to a staff or to a semantic expression. Each frame has a
stable ID and exactly one locator: a zero-based index into the final rendered
page array (`{ "type": "page", "pageIndex": 0 }`), a global measure ID
(`{ "type": "globalMeasure", "measureId": "m3" }`), or a part-scoped event ID
(`{ "type": "event", "partId": "P1", "eventId": "e3" }`). A musical locator's
page is resolved after pagination. Authored `scores[].pages` constrain
pagination but do not define independent physical coordinates; a page-index
locator refers to the resulting page whether those breaks were authored or
automatically generated. Reflow does not rewrite the stored page index. A
frame whose target is absent from the current layout remains authored but is
not drawn.

The locator determines **which page**. `placement.anchor` chooses an edge or
corner of that page's printable area inside its margins;
`placement.offset: { x, y }` translates the frame in staff spaces (+x right,
+y down). Required `width` is either
`{ "unit": "staffSpaces", "value": 24 }` (multiplied by the resolved score
spatium) or `{ "unit": "textColumnFraction", "value": 0.5 }` (half the
available printable text-column width). Optional `padding` is an interior
inset in staff spaces. Height grows with word-wrapped content; literal
newlines in `content` are authored breaks and must not be rewritten as
automatic wrapping changes. An unbreakable word wider than the text box
overflows horizontally rather than being split. `horizontalAlignment` positions the frame at
its page anchor independently of `paragraphJustification` within its text
box. Optional `border` is `none` or `solid`. The order of `textFrames` is
the paint/layer order, with later frames above earlier frames. These
first-slice frames neither reserve music space nor avoid collisions with
notation or one another.

Optional boolean `eraseBackground` requests erasure of underlying ink within
the frame rectangle, including padding, before painting the frame's border and
text. Omission or `false` preserves existing transparent behavior. The model
stores this intent only, not a background color. Canvas and vector exports mask
earlier ink rather than painting a white rectangle, leaving the actual paper
color, texture, or transparency intact. Later frames remain above earlier ones.
This does not change collision avoidance or reserve musical space.

Create frames with **Write > Palettes > Text & tempo > Page text frame**.
The tile creates and selects a frame on the current viewport page and opens
Properties automatically. Horizon has no pages, so creation there starts on
page 1 and the frame remains editable in Properties while hidden on the canvas.
All text, formatting, page attachment, placement, size and layer controls live
in Properties rather than the palette. **Page selection** can change the fixed
page or make the frame follow a measure/event.
**Engrave > Properties** edits existing frames; there is no dedicated text-frame
tab or creation action in Engrave. Selecting a painted frame opens its Properties.
The existing-frame list also exposes frames whose targets are unplaced.

Ordinary staff text and page text share **Position relative to: Staff / Page**
in Properties. Switching to Page is one undoable move: it removes the staff
expression (which was shared across score/part views) and creates a page frame
only in the active view. It does not leave a second staff marking behind.
If the document uses the implicit full-score view (no authored `scores`),
the conversion materializes a full-score definition without inventing a layout.
New page positioning follows the original measure's page, starts at **Top left**
with zero page offset, and uses the staff's fixed width or 20 staff spaces when
the staff width was auto. **Page selection** chooses a fixed page or a musical
page locator; **Page anchor** can place the frame as a header or footer. These
are single-page objects, not repeating headers/footers.

Both editors preserve rich runs, named glyphs, authored newlines, padding,
border, alignment, and background-erasure intent. Conversions materialize
inherited text slant so changing the owning text role does not change its
appearance.

Optional `staffAttachment` is inactive editor restoration data: stable
`partId` and global `measureId`, an `expression` snapshot containing rhythmic
position, staff, voice, above/below/auto/between placement, manual offset and collision
intent, and optional staff-space `width` (omission remembers auto width).
It does not render a staff annotation while the frame is page-positioned.
Switching back restores the original destination by IDs, including after
reordering. If its part, measure, or staff is missing, or there was no original
staff attachment, select a destination note/rest or staff measure and then
select the frame in the list. A missing destination is an explicit editing
error, not a guessed attachment. A note/rest supplies its rhythmic location;
a measure selection uses the start of that measure.
Converting staff text to global system text requires above or below placement;
auto and between placement must be resolved first because system text has
only top and bottom positions.

The staff expression retains optional `pagePosition` restoration data:
`id`, `locator`, `placement`, `width`, optional paint-order `layer`, and optional
`sourceReference`. Restoring a saved layer clamps its index to the current frame
count rather than silently putting a returning frame on top.
This preserves separate page geometry and page-column width while staff
positioning uses its own +y-up offsets and auto/staff-space width. Switching
to Page again restores that geometry, using a new ID only if the saved ID is
already occupied. Inactive restoration data is schema-validated and round-trips
through MNX; layout uses only the active owner. System-wide text scope and
repeating furniture are separate capabilities.

Horizon mode has no pages and therefore does not paint page-relative frames.
The editing UI exposes hidden frames near their measure/event locator and
provides a document-level list for frames located by page index. A musical
locator does not turn a page-relative frame into staff-attached or
system-attached semantic text; implementation of those attachment kinds is tracked in
[issue #282](https://github.com/Viritura/Viritura/issues/282).

#### Shared text model and scope boundary

The in-memory model separates `TextBlock` (shared `TextContent` plus optional
`TextFramePresentation`) from `TextFrame` (its page-positioned specialization).
Presentation includes optional width, block alignment, paragraph justification,
padding, border, and `eraseBackground` intent. A plain annotation and a bordered instruction box should
use the same attachment model, differing only in these optional settings.
Border and padding do not confer staff/system scope or imply music-space
reservation.

`TextFrame` still requires width, ID, locator, and page placement. This type
extraction does not change its JSON shape, defaults, ownership, or rendering.
`TextBlock` is a reusable in-memory contract, not a new persisted object or an
additional supported attachment kind. Existing staff expressions support this
presentation through their optional `frame` property, retaining their musical
attachment. System-text scope and part propagation remain in #282.

The shared design distinguishes attachment/scope from placement:

| Kind                   | Attachment determines                   | Geometry relative to            |
| ---------------------- | --------------------------------------- | ------------------------------- |
| Page text              | Explicit rendered page                  | Printable page area             |
| Music-linked page text | Page holding a measure/event            | Printable page area             |
| Staff text             | Musical location and a particular staff | Musical location on that staff  |
| System text            | Musical location with system-wide scope | Musical location on that system |

Music-relative text must remain available in Horizon and follow its musical
attachment through reflow. System text is globally owned and projected once at
the visible top or bottom boundary in score, part and Horizon views, rather than
copied into per-view page frames. Page-frame locators remain a separate
attachment model; system/staff scope is not encoded as a frame locator.

Width omission and alignment defaults belong to the owning text role, not to
the shared container. The current `textColumnFraction` reference is the page's
printable column; its applicability to music-relative text must be settled
before that attachment is implemented. Likewise, page offsets retain +y down,
while existing staff expressions retain their +y up engraving convention.
Sharing presentation must not silently change either convention.

Specialized tempo and dynamics retain their musical semantics even when they
reuse text presentation. Collision avoidance and automatic space reservation
are a separate layout concern and remain outside the floating-frame slice.

### Native tempo ramps

Global measures may carry `_x.viritura.gradualTempo`. This is a score-wide
playback span, independent of the printed instruction:

```json
{
  "position": { "fraction": [0, 1] },
  "end": { "measure": "m2", "position": { "fraction": [0, 1] } },
  "endRatio": 0.8,
  "curve": "smooth",
  "systemTextId": "rit-label"
}
```

Exactly one target is required: `endBpm` (absolute quarter-note BPM) or
`endRatio` (a positive multiplier of the starting tempo). `0.8` means 80% of
the starting tempo, not 80% slower. Relative targets are resolved again when
the preceding tempo changes. Optional `startBpm` overrides the inherited
quarter-note tempo; otherwise the actual tempo at the start is inherited,
including any preceding ramp's held target. Legacy `endBpm` ramps remain valid.

Progress `u` follows musical quarter-note beats across the span, not wall-clock
seconds. Playback interpolates BPM using:

| `curve`            | Progress function |
| ------------------ | ----------------- |
| `linear` (default) | `u`               |
| `early`            | `1 - (1 - u)^2`   |
| `late`             | `u^2`             |
| `smooth`           | `3u^2 - 2u^3`     |

Nonlinear curves compile into linear-BPM segments with a conservative
0.1 ms integration-error budget per ramp. The shared continuous tempo model
drives note timing, beat/time inversion and click placement.

The target holds after the span. An explicit BPM marking inside a ramp
interrupts it without compressing its curve or restoring its discarded target
later. Text-only and swing-only instructions do not interrupt ramps.
Overlapping ramps, nonpositive targets and invalid endpoints are rejected.
This initial model permits one ramp start per global measure.

Playback resolves curves in written-score order before realizing the repeat
and jump itinerary. Each played interval retains its source curve progress;
repeating or skipping bars does not create overlapping copies of the ramp or
stretch its curve to reach an endpoint on a later pass. Fermata and caesura
holds are then inserted for each played occurrence.

`systemTextId`, when present, references an ordinary `systemText` entry on the
owning measure. The editor creates, moves and removes that owned label with
the ramp while preserving other system text. Printed wording has no implicit
playback effect: rit., rall., accel., stringendo and custom text use the same
explicit target and curve controls. An empty label creates a playback-only ramp.
Ramp-owned labels inherit the tempo text weight (bold by default); explicit
rich-text weights override that default. Unrelated system text is unchanged.
Deleting the owned printed label also removes its tempo ramp, so playback does
not retain the deleted instruction. Unrelated system text and explicit tempo
markings are preserved.

In Notation Properties, select notes or bars and use **Tempo ramp** to create
the span. Note ranges include the final selected note; bar ranges include the
final selected bar. A single note starts at its onset and extends to the end of
the bar. Edit the start/end bars and zero-based quarter-note offsets, target,
curve and printed text, then apply the edit. Select the starting bar or its
printed system text to edit or remove an existing ramp. Edits participate in
normal undo/redo, save/reload and collaborative document persistence.

Deleting a ramp's endpoint bar removes the surviving ramp and its owned printed
label, preserving unrelated system text. Deleting bars inside a stable-ID span
keeps its endpoints and shortens the span; legacy numeric endpoints shift with
the deletion. These changes are part of the same bar-deletion edit, so undo
restores both the bars and their ramp.

MusicXML/MXL import and reconstruction of sampled tempo automation are outside
this feature's scope. Ramps do not imply MIDI velocity or dynamics changes.

### Tempo-owned click subdivisions and grouping

Tempo markings carry optional `_x.viritura.clickSubdivision`, an integer from
0 to 5. Unified vendor tempo entries and `systemText[].tempo` carry the same
property directly. Without a custom grouping, positive values specify evenly spaced clicks per meter-grouped beat,
not per metronome note value. For example, 3 splits each dotted-quarter beat of
6/8 into three eighth-note clicks. **0 means no clicks**, including during
keep-clicking fermata holds. It does not stop playback, remove elapsed time,
or change the tempo model: use it for an unclicked ritardando or free-time
passage. Starting in a silent passage skips the synthetic countoff/count-in.

Optional `clickGrouping` specifies a repeating whole-bar pattern. With a
grouping present, `clickSubdivision` instead divides the time-signature
denominator note into grid units. Each positive integer in the grouping is
the duration until the next click, in those units. An explicit division from
1 to 5 is required, and the groups must sum to `time.count * clickSubdivision`.
The parser and playback compiler reject mismatches rather than rescaling them.

For 6/8, this gives two dotted eighths followed by three eighths:

```json
{
  "bpm": 85,
  "value": { "base": "quarter" },
  "_x": {
    "viritura": {
      "clickSubdivision": 2,
      "clickGrouping": [3, 3, 2, 2, 2]
    }
  }
}
```

The grid unit is a sixteenth, the total is 12, and the five click onsets are
0, 3, 6, 8, and 10 sixteenths into the bar. The same grouping in 12/8 with
division 1 uses eighths. A grouping overrides click positions only, not meter
beaming: measure starts are accented, positions coinciding with meter beats
use the beat sound, and other positions use the subdivision sound. Synthetic
countoff bars use the same grouping. Partial bars and partial-bar jump visits
clip the nominal bar grid rather than stretching it to their played duration.

Omission on a tempo with BPM means 1 (beats only): each such tempo sets the
click setting only until the next one, so grouping or silence never carries into a
following BPM-bearing tempo without an explicit setting. Instructions without BPM (click-only or swing-only system
text) change the click setting only when they set it; an explicit 1 there resets
to beats only until the next tempo. Co-located instructions use the last
explicit setting. Every explicit subdivision without grouping clears any
previous grouping, including 0 to silence clicks. A carried grouping must
remain valid for each bar's meter; reset or replace it when changing meters
if its total no longer fits. Changes take effect at the marking's exact rhythmic position;
inside a grouped beat, the new subdivision grid begins at that position and
resets at the next grouped-beat boundary. Custom grouping remains anchored to
the written bar start, even when enabled mid-bar. Repeats and jumps use the setting
effective at the destination in the written score. Starting partway through
the score uses that position's setting for the synthetic countoff too, and
the countoff cue reports the actual number of clicks, including subdivisions.

These settings affect the Click activity and editor metronome. They do not change note timing,
swing, printed tempo markings, or the continuous tempo model; click timestamps
still follow tempo changes and ramps. Existing explicit session resolution
rules override score-owned click settings from their starting measure onward.

Edit **Clicks per beat** (0 to 5, default 1) in the selected tempo's Notation
Properties. On a tempo with BPM, choosing 1 removes the stored setting. System
text without BPM also offers **Follow tempo**, which removes the click change
and returns click-only text to ordinary text; choosing 1 there stores an
explicit reset. Enter a pattern such as `3+3+2+2+2` in **Click grouping**, choose
its **Click grid division**, and select **Apply click grouping**. Invalid
patterns show an error without changing the score. Clearing the grouping and
applying restores regular meter clicks. **No clicks (free time)** stores 0
and clears the grouping without altering BPM or swing.

For a single-bar exception, place a click-only system instruction at that
bar's start and restore the previous setting at the following bar's start.
For example, in grouped 6/8, `{ "clickSubdivision": 3 }` replaces the pattern
with six evenly spaced eighth-note clicks; the next bar can restore
`{ "clickSubdivision": 2, "clickGrouping": [3, 3, 2, 2, 2] }`.
Neither instruction needs BPM. Set `showText: false` on the system text to
keep this playback metadata out of the printed score. These are explicit
positioned changes, not automatically expiring overrides.

### Tempo-owned swing instructions

Tempo markings carry optional `_x.viritura.swing`:

```json
{
  "bpm": 90,
  "value": { "base": "quarter" },
  "_x": {
    "viritura": {
      "swing": { "mode": "swing", "subdivision": "16th", "ratio": [3, 2] }
    }
  }
}
```

`mode: "straight"` is an explicit reset and has no subdivision or ratio.
Omission means inherit, not reset. Swing subdivision (`eighth` or `16th`) is
independent of the metronome's beat unit and dots. Ratios are exact pairs of
positive safe integers; they are retained without normalization or rounding.
Printed rich tempo text is independent and never establishes a ratio.

A swing-only tempo marking has no BPM or beat value. If any such marking is
present in a measure, the **entire ordered tempo collection** is serialized
under the global measure's `_x.viritura.tempos`, with tempo presentation and
swing fields directly on its entries. Standard measure `tempos` must then be
absent. This preserves order, including coincident instructions, without
manufacturing a BPM reset. Parsing reunifies both wire representations into
the domain `Tempo[]`; BPM-free entries do not interrupt tempo ramps.

The domain separates shared tempo presentation from instruction variants
(`MetronomicTempo` and `SwingOnlyTempo`). A future metric-modulation variant,
such as quarter = dotted quarter at a 4/4 to 12/8 transition, can carry its
own typed relationship without pretending to be an absolute BPM or swing.
Metric modulation is not implemented by this extension.

#### Shared playback realization

Browser/MIDI and native performance generation use one deterministic,
written-source rhythm compiler. The audio scheduler does not interpret swing;
the continuous tempo model remains a score-beat/time clock, not an alternating
BPM map. Native VST/Lua and native SF2 receive the resulting onset and release
timestamps through the same performance-event path.

Only **complete adjacent equal undotted event pairs** of the selected nominal
subdivision on the source metric grid are eligible, per voice. Notes and rests
both count; chord heads remain simultaneous. Eighth pairs span one quarter
beat; sixteenth pairs span **half a quarter beat**. At quarter = 90, a
sixteenth pair lasts 333.333333 ms: straight gives 166.666667/166.666667 ms,
3:2 gives 200/133.333333 ms, and 2:1 gives 222.222222/111.111111 ms.
Pair endpoints, ordinary eighth boundaries for swung sixteenths, and barlines
remain fixed. Ratios divide score beats; a tempo ramp can therefore change the
ratio of elapsed seconds without changing the requested beat ratio.

Unequal/dotted rhythms, spaces, incomplete/off-grid pairs, explicit tuplet
contents, and generated tremolo/trill rhythms remain literal. Voices containing
grace groups remain entirely literal, conservatively preserving the generators'
existing different grace policies. Cross-staff events cannot form an eligible
pair with their sequence's ordinary staff events. Open-meter cadenzas have no
metric swing grid and remain literal.

The opening `number: 0` pickup is right-aligned to its nominal meter; its partial
pairs are literal. Subsequent bars restart their own source grid. A swing
instruction strictly inside a pair (including its midpoint) makes that pair
literal; instructions at its start apply in coincident array order, and those
at its end apply to the following pair. Changing subdivision does not infer or
rewrite already unequal notation. BPM-only or text-only markings inherit swing.
Repeats/jumps resolve swing at the **written source position**, never from a
leaking expanded-traversal state. Entering or exiting a pair through a partial
navigation span makes that pair literal; subsequent complete source-grid pairs
remain eligible, regardless of expanded linear beat phase.

Onset **and release** beats are realized before tempo integration, browser
articulation/legato, and existing deterministic humanization. Tied continuations
extend the existing lifetime without reattack, including across continuous
barlines. Native events retain their full realized duration and articulation
flags for the instrument mapper; native SF2 uses the provided lifetime without
adding browser humanization or browser articulation scaling.
Fermata/caesura insertion points retain their score-clock positions. A hold
strictly inside a pair leaves the pair literal, including when the hold comes
from another voice. At a pair endpoint, normal releases precede an insertion;
fermata carriers explicitly ring through its resume time in both generators.
BPM-free swing anchors and continuous inherited bars do not synthesize BPM
resets or truncate an active ramp.

Derived chord-symbol attacks/releases, continuous controllers, instrument and
technique directions remain literal **score-clock anchors**, not inferred
subdivision pairs. Note dynamics are sampled at the realized attack. Standard
metronome clicks and count-in are never swung. Playhead/seek and selection
coordinates use the unchanged continuous score clock; event schedules carry
realized audio timestamps and preserve nominal score-event metadata. Native
content-addressed caches include the changed event times and invalidate on
ratio/instruction edits.

Global swing does **not** implement staff-scoped swing. Sequences with an
effective local staff meter remain literal and report
`swing-staff-meter-unsupported` with written part/measure/staff coordinates
in timeline diagnostics. Native generation reports this through
`TimelineOptions.onDiagnostic`, or throws when no collector is supplied.
This does not change the explicit MusicXML scope diagnostics below.

The compiler and synthetic regression fixtures are independently authored.
No MuseScore implementation source or third-party fixtures were used, and no
compatibility is asserted for unverified edge cases.

#### Explicit MusicXML import

With Viritura extensions enabled, `<sound><swing>` imports its exact positive
`first`/`second` ratio and `swing-type`; omitted `swing-type` means `eighth`
per MusicXML, not the metronome beat unit. `<straight>` imports an explicit reset.
BPM-free directions remain BPM-free. Both bare measure sounds and nested
direction sounds are handled; metronome markings retain their beat unit and
take precedence over a duplicate sound tempo in the same direction.

Playback offsets follow MusicXML: a direction offset affects sound only with
`sound="yes"`; an offset inside sound takes precedence. Backup/forward positions
and coincident instruction order are retained. Cosmetic words remain editable
independently. Exact text-only `Swung 16ths` produces a configuration suggestion,
never a guessed ratio; arbitrary prose does not enable swing.

Initial swing ownership is score-wide, following the existing first-part global
tempo import surface. Explicit staff instructions and secondary-part swing are
not silently promoted to global scope: the diagnostic collector reports
`musicxml-swing-scope`, or conversion throws if no collector can report the
unsupported scope. Staff-specific tempo ownership and inspector scope controls
are not implemented in this slice. Disabling vendor extensions reports explicit
swing loss through the existing import diagnostics.

MusicXML export writes explicit swing instructions in tempo sound elements.
The existing MuseScore clipboard adapter
does not transport tempo directions; this change does not invent clipboard
source encodings. Native MNX persistence retains the full unified collection.

Behavioral references verified from public documentation only:
[MusicXML swing](https://www.w3.org/2021/06/musicxml40/musicxml-reference/elements/swing/),
[swing-type default](https://www.w3.org/2021/06/musicxml40/musicxml-reference/elements/swing-type/),
and [offset playback](https://www.w3.org/2021/06/musicxml40/musicxml-reference/elements/offset/).
No black-box MuseScore comparison has been performed.

#### Tempo inspector

Selecting any tempo marking exposes Inherit (no instruction), Straight, and
Swing. Swing controls offer independent eighth/sixteenth subdivision,
the explicit application preset 60% (3:2), exact triplet 2:1, and a custom
positive-integer long:short ratio. Invalid drafts display an error and are not
committed. Inherit mode shows the effective setting and originating written bar;
explicit modes do not repeat their selected settings in a status paragraph.
Scores without any instruction remain straight.

The inspector uses flat Tempo, Playback and Appearance groups within its glass
panel. BPM, beat unit and dots share a compact responsive row. Playback uses a
ratio selector; the exact custom ratio field appears only for Custom or an
already-authored non-preset ratio. Preset provenance is available through
contextual help rather than a permanent warning. Printed text and visibility
remain accessible together under Appearance.

The Text & tempo palette combines Tempo and System text into one
System text / tempo tile, using the same lightweight popover as Shift+T.
Shared Properties controls provide advanced editing. Set tempo explicitly enables BPM, beat unit and dots;
turning it off removes the BPM without discarding text or framing. With no
BPM and rhythm set to Inherit, the instruction has no timing effect and does
not interrupt tempo ramps. New instructions use `systemText.tempo`; legacy
native and extension `Tempo[]` remain readable. Editing a legacy tempo migrates
only that selected marking, retaining rich text, visibility, offset, collision
intent and explicit text-role styling. Other tempo anchors are untouched.

Normal-mode Shift+T retains lightweight text-only popover entry. Explicit
syntax such as `q=180`, `q.=90`, or `Allegro q=180` supplies playback semantics;
words alone create ordinary system text and remove prior metronomic playback
semantics. BPM-free Swing/Straight settings are preserved when editing their
words, because the inline field does not expose those rhythm settings; set
rhythm to Inherit in Properties to remove them.
Explicit tempo tokens are recognized anywhere in the input, including within
parentheses (`words here (q=180)`). Extraction preserves the surrounding words
and removes parentheses enclosing only the token; the metronome mark is composed
separately. Multiple explicit tempo tokens are rejected as ambiguous.
Bare numeric BPM input remains supported. The popover does not infer a BPM
from tempo words or default plain text to 120. Advanced controls remain in
Properties rather than a separate palette insertion dialog.

BPM-free Swing/Straight markings without authored text receive a generated
selectable label. This engraving label does not alter the saved payload or
infer a source ratio.

MUSX/Denigma mapping follows in a separate adapter change when representative
source payloads and units are available. Optional `sourceReference` retains a
source `unit` and `referenceStaffSize` for loss-aware conversion. Finale
page-text assignments may span page ranges, select odd/even pages, or have
different offsets on right pages; those semantics and arbitrary source
frame shapes are **not** native to this first slice. An importer must
diagnose unsupported geometry or formatting instead of flattening it
silently.

### `layoutBreaks`

Stores forced starts within otherwise automatic layout flow. Each entry names
the measure that must begin a new `system` or `page`; a page start also implies
a system start. Measures before, between, and after entries continue to use
automatic casting and pagination.
Horizon ignores these starts without removing them from the score.

```json
{
  "_x": {
    "viritura": {
      "layoutBreaks": [
        { "measure": "m17", "kind": "system" },
        { "measure": "m41", "kind": "page" }
      ]
    }
  }
}
```

### `instrumentNameDisplay`

Overrides the house-style instrument labels for one score view, independently
on the first and subsequent systems. Both `firstSystem` and `subsequentSystems`
accept `full`, `short`, or `hidden`. To set an override, open the **Instrument
Labels** category in **Engrave > Layout**. **Use house style** removes it so the view inherits
[`instrumentNameDisplayDefaults`](#instrumentnamedisplaydefaults) again.

Standard MNX has no hidden label: a layout hides a label by omitting `label`
and `labelRef`, and `labelRef: auto` lets the renderer choose between the
name and short name. Viritura therefore keeps a view's standard labels in step
with its effective display, so other MNX software sees matching labels:
hidden on every system omits the reference, full-only writes `name`,
short-only writes `shortName`, and any other combination writes `auto`. Layouts
shared with other views are cloned before their labels change. For a named
single-instrument group, full and short policies use the instrument's name and
abbreviation without repeating the preserved group label.

```json
{
  "name": "Full Score",
  "layout": "full-score",
  "_x": {
    "viritura": {
      "instrumentNameDisplay": {
        "firstSystem": "hidden",
        "subsequentSystems": "short"
      }
    }
  }
}
```

### `autoHideEmptyParts`

Lists the part IDs eligible for automatic empty-staff hiding in this score
view. Configure the list in **Engrave > Layouts > Auto-hide empty staves**.

The Rust cutaway proof of concept is separate from this extension. It accepts
in-memory `LayoutConfig.staff_cutaways` ranges on named staves in explicit MNX
systems. Ranges use half-open, zero-based written measure indices. The engine
suppresses staff lines and rests in those ranges without rewriting MNX. Notes
still render, with a `cutaway_warnings` entry in the Rust/JSON display list.

Authored MNX `staffConfigs` changes produce the same result: a measure whose
staff has zero lines throughout is cut away, and a later change back to a
nonzero line count brings the staff in again. This covers ossia and divisi
staves without a vendor extension. A staff that re-enters mid-system draws an
full-size clef and key signature before its opening barline, extending the
staff lines left only as far as the signatures need. A time signature due at
the entry is included there too; an unchanged meter is not restated.
Entry signatures do not displace the notes or shared barlines.
They retain the shared half-space ink clearance from the barline.
Its last visible measure ends with its own barline.
An ossia can be another staff of the same instrument. Keep both staves in the
same layout group to connect every barline while the ossia is visible,
including its entry and exit. A group with `symbol: "noSymbol"` connects the
barlines without adding a brace. Separate layout groups keep barlines apart.

When an eligible staff has zero lines for the whole system and no notes or
independent notation, the engine can remove its vertical slot, even on system
one. This also applies to authored zero-line staves in explicit MNX systems.
The prototype retains the system's staves if every row would otherwise vanish.
It does not compact routed, condensed or tablature staves or systems using
explicit multimeasure rests. No cutaway intent is saved in the document.
Checkboxes update immediately while layout runs in the background; rapid
changes are coalesced into the latest selection.
The setting is saved on the score definition, so a full score, condensed
score, and individual part can have independent choices even if they share
an MNX system layout.

In paged views, an opted-in instrument is hidden on systems containing only
unmarked rests or spaces, including the first system. All of a multi-staff
instrument's staves must be empty. Notes, staff-specific text, dynamics,
fermatas, other markings, and continuing hairpins, pedals, ottavas, slurs,
or glissandos keep the instrument visible. Shared staves remain visible if
any source is unselected or nonempty. At least one whole instrument remains on a silent
system. Horizon views and score content are unchanged.

Visibility is computed after system breaking and before pagination; it is
not saved as a destructive removal or a manual system-layout override.
Adding music automatically restores the instrument. Existing manually
omitted staves remain omitted.

The instrument list, first-system choice, and per-system `keepVisible`
decisions belong to one score view and are edited independently for each view.

```json
{
  "name": "Full Score",
  "layout": "full-score",
  "_x": {
    "viritura": {
      "autoHideEmptyParts": ["flute", "piano"]
    }
  }
}
```

### `autoHideEmptyStaves`

Per-view decisions that refine `autoHideEmptyParts`. Schema def:
`auto-hide-empty-staves`.

| Field         | Type                   | Meaning                                                                                             |
| ------------- | ---------------------- | --------------------------------------------------------------------------------------------------- |
| `firstSystem` | `"hide"` \| `"show"`   | `"show"` keeps every staff on the first system, as in a full-score opening. Omitted means `"hide"`. |
| `keepVisible` | `{ measure, parts }[]` | Keeps the listed parts on the system containing global measure `measure`, even when empty.          |

Precedence, highest first:

1. Manual omissions from an explicit or per-system layout always win. The
   automatic policy only removes staves; it never restores a staff a layout
   omits.
2. `firstSystem: "show"` and matching `keepVisible` entries keep a staff.
3. Otherwise, selected empty instruments hide.

`keepVisible` is keyed by measure ID, not system index, so decisions follow
the music when systems reflow. A decision whose measure no longer starts a
system still applies to whichever system now contains it. In page view, a
hidden staff appears as a ghost rail; clicking it adds a `keepVisible`
entry, and hiding that staff from the rail again removes the entry. Entries
with an empty measure ID, no parts, or duplicate parts are rejected; IDs that
match nothing are ignored.

```json
{
  "_x": {
    "viritura": {
      "autoHideEmptyParts": ["flute", "oboe"],
      "autoHideEmptyStaves": {
        "firstSystem": "show",
        "keepVisible": [{ "measure": "m9", "parts": ["oboe"] }]
      }
    }
  }
}
```

Finale import maps hidden empty staves to this policy. When Finale omits an
instrument's staves from whole systems where they are empty, Viritura
restores the full system layout and opts the instrument in, with
`keepVisible` or `firstSystem` decisions for systems where Finale showed it
empty. Systems Finale hid while the staff had music, partial-system
collapses, and reordered system layouts keep Finale's explicit staff lists.
Cutaway staves import fully visible with a warning; see
[#574](https://github.com/Viritura/Viritura/issues/574).

## Source Part Extensions

`_x.viritura` on an MNX source part (`parts[]`). Schema def: `part-extensions`.
Instrument identity and placement use `instrumentId`, `midiProgram` (0–127),
`family`, and `spatial` (`{ x, y }` in stage meters).

`solo: true` identifies a soloist rather than a section. The built-in profile
uses a single solo string sound instead of ensemble layers. This is separate
from mixer solo. When `instruments` is present, set `solo` on the active
instrument definition instead.

`instrumentId` is a [MusicXML standard sound ID](https://www.w3.org/2021/06/musicxml40/listings/sounds.xml/)
(for example `wind.reed.clarinet.bflat`, `brass.french-horn`,
`strings.contrabass`). Viritura uses the MusicXML hierarchy rather than a
private catalog so that identity survives MusicXML round-trips and consumers
can fall back by walking up the dotted hierarchy (`wind.reed.clarinet.bflat` →
`wind.reed.clarinet` → `wind.reed`) before falling back to `midiProgram` and
finally the part name. Pre-MusicXML Viritura catalog IDs (such as
`bflat-clarinet`) are not recognized.

### `instruments` and `initialInstrument` (provisional)

Provisional model for doubling within one player's part (flute ↔ piccolo,
oboe ↔ English horn, A ↔ B♭ clarinet, percussion instrument changes). MNX has
no instrument object yet (see [w3c-cg/mnx#466](https://github.com/w3c-cg/mnx/issues/466));
this extension prototypes one so Viritura can map to it if MNX adopts a
similar model.

- `instruments`: map from a document-local key to an `instrument-definition`:
  `instrumentId` (required MusicXML sound ID), optional `name`, `shortName`,
  `transposition` (same shape as MNX `part-transposition`), `midiProgram`, and
  `solo`.
- `initialInstrument`: key of the instrument active at the start of the part.
  Required when `instruments` is present.

Native MNX fields keep describing the **initial** state so plain MNX readers
see a correct part: `part.name`, `part.shortName`, and `part.transposition`
should match the initial instrument, and `_x.viritura.instrumentId`, when
present, must equal its `instrumentId`. The validator rejects a mismatched
`instrumentId` or initial transposition. The part's `kit` stays part-level.

```json
{
  "id": "P1",
  "name": "Flute",
  "measures": [],
  "_x": {
    "viritura": {
      "instrumentId": "wind.flutes.flute",
      "initialInstrument": "fl",
      "instruments": {
        "fl": { "instrumentId": "wind.flutes.flute", "name": "Flute", "shortName": "Fl." },
        "picc": {
          "instrumentId": "wind.flutes.flute.piccolo",
          "name": "Piccolo",
          "shortName": "Picc.",
          "transposition": { "interval": { "halfSteps": -12, "staffDistance": -7 }, "prefersWrittenPitches": true }
        }
      }
    }
  }
}
```

See [`instrumentChanges`](#instrumentchanges-provisional) for switching
between them.

### `chordSymbolVisibility`

Controls projection of the single document-wide chord progression for this
source part:

- `auto` (or omitted): show the progression on the first displayed staff of
  each source part whose initial instrument has a recognized piano, bass, or
  guitar identity. Other and unrecognized instruments are hidden.
- `show`: show the progression on this source part's first displayed staff.
- `hide`: suppress the progression for this source part.

Automatic recognizes the MusicXML sound IDs `keyboard.piano`, `pluck.bass`,
`pluck.guitar`, and `strings.contrabass`, including dot-delimited descendants
of each. It reads the source part's `instrumentId`, or the definition named by
`initialInstrument` if `instrumentId` is absent. It does not infer an identity
from the part name or change visibility during mid-part instrument changes. On
load, the editor may fill a missing identity from a recognized catalog name.

This policy persists wherever the source part appears. It is not a per-layout
or per-chord switch, and it does not mute chord playback. Explicit `show` and
`hide` settings override the automatic policy.
Changes in Setup, including filtered instrument previews, carry through to
Write and Engrave without reloading the document.
The Horizon chord track is an additional concert-pitch editing lane; enabling
it does not suppress eligible staff chord symbols or their selection targets.

The decoded TypeScript field is `Part.chordSymbolVisibility`; serialization
stores it under the source part's `_x.viritura`, not as a top-level MNX field.
Adding or pasting a chord sets affected source parts to `show`, overriding
previous `hide` and revealing the entire progression rather than only the new
event.

The editor exposes **Chord Symbols** → **Automatic**, **Show**, or **Hide** in
Setup. Chord Properties instead controls the selected symbol's individual
`hide` flag; it does not change source-instrument visibility.

```json
{
  "id": "piano",
  "name": "Piano",
  "measures": [],
  "_x": {
    "viritura": {
      "chordSymbolVisibility": "show"
    }
  }
}
```

### `transpositionInName`

Controls whether the automatic score and part names for this source part state
the instrument's key ("Trumpet in C", "Clarinet in B♭"):

- `auto` (or omitted): follow standard engraving practice for the initial
  instrument identity. Instruments built in several keys always state the key,
  including "in C": `brass.cornet`, `brass.french-horn`, `brass.trumpet`,
  `brass.wagner-tuba`, `wind.reed.basset-horn`, and `wind.reed.clarinet`.
  Other recognized conventions omit only their usual key and state any
  different key, including C:
  - B♭: baritone horn, flugelhorn, bass and contrabass clarinets, soprano,
    tenor, and bass saxophones.
  - E♭: alto and contra-alto clarinets, sopranino, alto, baritone, and
    contrabass saxophones.
  - F: English horn and oboe da caccia.
  - A: oboe d'amore.
  - G: alto flute.
  - C: flute (including piccolo and bass flute) and euphonium's default
    concert-pitch notation.

  These keys describe the note sounding for written C, irrespective of
  octave. Each entry also matches its dot-delimited descendants, and the
  longest match wins. Saxophone conventions are specific to each size;
  an unspecified saxophone has no assumed default key. Other and
  unrecognized instruments state the key only when the part transposes by
  something other than whole octaves.

- `show`: always state the key, using "C" for concert-pitch or
  octave-transposing parts.
- `hide`: never state the key.

The identity comes from the definition named by `initialInstrument` when
present, otherwise from `instrumentId`. In the engraved score, the definition
active at each system is used instead. The policy affects only derived
names; it never edits `name` or `shortName`, and labels for parts with
instrument changes still state each key.

The decoded TypeScript field is `Part.transpositionInName`; serialization
stores it under the source part's `_x.viritura`. The editor exposes **Key in
name** → **Automatic**, **Show**, or **Hide** in Setup for pitched parts.

```json
{
  "id": "trumpet",
  "name": "Trumpet",
  "measures": [],
  "_x": {
    "viritura": {
      "instrumentId": "brass.trumpet.c",
      "transpositionInName": "auto"
    }
  }
}
```

## Layout Staff Extensions

Neither `chordSymbolVisibility` nor `globalChordSymbolVisibility` is accepted
on a layout staff. Chord events also have no `displayStaff` property.

### `tablature` (provisional)

Chooses how this layout staff presents fretted sources that have a native
`stringConfigs` tuning. It stays provisional until MNX layouts can select
tablature staves (w3c-cg/mnx#581).

- `notation`: standard notation only. Any `note.tab` data is kept but not shown.
- `tab`: a TAB staff replaces the notation staff. Rhythm stems and beams are
  drawn below the TAB staff.
- `both`: TAB is paired below the notation staff. A bracket and a
  system-start barline join the pair at the start of each system, the way a
  brace joins a grand staff. An enclosing group bracket steps outside it.
- Omitted: `both` once any source note has native `tab` data, otherwise
  `notation`. A tuning alone never requests TAB display.

When a staff shows TAB, notes with native `tab` data keep their string. Notes
without it are drawn at a default placement: one note per string, at the
lowest and most compact fret position within 24 frets, using strings that
authored notes leave free. Default placements are display-only and are not
written to `note.tab`. Notes that no free string can reach still take a rhythm
stem in TAB-only display but show no fret.

Because the setting lives on the layout staff, each score definition can
choose independently. For example, the full score can show notation only while
one guitar part variant shows TAB only and another shows notation only.

The decoded TypeScript field is `LayoutStaff.tablature`. Serialization stores
it under the layout staff's `_x.viritura`.

A fretted instrument newly added from the editor's catalog (guitar, electric
guitar, electric bass, ukulele, or mandolin) starts with its standard tuning on
the first bar and `both` on each of its new staves. Opened and imported scores
are not changed. When the editor rebuilds score layouts, such as after adding
an instrument, each existing staff keeps its previous choice.

The editor sets it from the staff menu in **Setup → Scores**: **Tablature** →
**Automatic**, **Notation only**, **TAB only**, or **Notation and TAB**. The
menu appears only for staves whose sources have a tuning. Tunings are edited
with **Edit string tuning** in **Setup → Instruments** or **Edit String
Tuning** in the **Setup → Scores** staff menu. **Remove String
Tuning** in the same menus removes all tuning configurations for the
instrument throughout the piece, including later tuning changes, in every
score layout. Notes and their string assignments are retained.

```json
{
  "type": "staff",
  "sources": [{ "part": "guitar" }],
  "_x": {
    "viritura": {
      "tablature": "tab"
    }
  }
}
```

## Layout Group Extensions

### `showGroupName`

Stored on a layout group's `_x.viritura` dictionary. Groups keep their native
MNX `label` or `labelRef`; placement is automatic on each system:

- With no visible descendant staff or group labels, the name is horizontal,
  centered across the group's staves, in the same column as ordinary staff
  names. This includes a group collapsed to one staff, with or without a symbol.
- With visible descendant names, the group name occupies an enclosing column
  to their left. Multi-instrument section names read vertically, bottom to top.
  Single-instrument group names remain horizontal.

For groups containing multiple source instruments, an omitted `showGroupName`
uses the name only as a shared name, not as an additional section name.
`showGroupName: true` also shows section names, and `showGroupName: false`
explicitly hides the name even when its descendant names are absent. Hidden
names reserve no horizontal space. A hidden instrument-name display policy
also hides automatically shown shared names; an explicit `showGroupName: true`
continues to show a multi-instrument group name.

In the Layouts panel, right-click a group and choose **Rename** to name it, then
**Group name > Automatic**, **Hidden**, or **Show** to control engraving.
Hiding a name does not remove its bracket, change its Layouts-panel name, or
alter mixer grouping. This setting belongs to the layout group, so score and
part layouts can choose independently.

Groups containing only one source instrument, such as a piano grand staff, keep
their horizontal instrument label and follow the instrument-name display policy.
Their section-name visibility menu is disabled. Instrument-name controls do not
delete group names or change section-name visibility.

This automatic placement also applies to existing files. An omitted setting
previously hid all multi-instrument group names; it now renders a shared name
when no descendant names are visible. Explicit Hidden remains hidden.

```json
{
  "type": "group",
  "symbol": "bracket",
  "label": "Woodwinds",
  "_x": { "viritura": { "showGroupName": true } },
  "content": [
    { "type": "staff", "labelRef": {}, "sources": [{ "part": "flute" }] },
    { "type": "staff", "labelRef": {}, "sources": [{ "part": "oboe" }] }
  ]
}
```

---

## Score Root Extensions

### `barNumbers`

Document-wide defaults live at `_x.viritura.barNumbers`. Each score view can
override individual fields at `scores[]._x.viritura.barNumbers`; omitted fields
inherit the document house style. Engrave mode exposes both scopes under
**House Style > Bar Numbers**. Resetting a layout's overrides restores inheritance.

| Field                 | Values                                                                      | Default                                                               |
| --------------------- | --------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| `frequency`           | `systemStarts`, `everyBar`, `hidden`                                        | `systemStarts`                                                        |
| `placement`           | `aboveSystem`, `belowSystem` (legacy `belowTopInstrument` remains readable) | `belowSystem`                                                         |
| `placements`          | array of system placements; empty disables system copies                    | inherits `placement` when omitted                                     |
| `aboveGroups`         | arrays of member part IDs for outermost brackets, per layout                | no additional group copies                                            |
| `horizontalAlignment` | `barline`, `center`                                                         | `barline` for ordinary bars; rest ranges always centered on the H-bar |
| `distance`            | non-negative staff spaces                                                   | placement attach gap (normally 0.5); 0.5 for rest ranges              |
| `onStaff`             | boolean, reserve a vertically justified number row                          | `false`                                                               |
| `showStaffLine`       | boolean, paint the reserved row's line                                      | `true`                                                                |
| `showFirst`           | boolean, prints bar 1 when eligible                                         | `false`                                                               |
| `style`               | sparse `size`, `family`, `bold`, `italic` overrides                         | inherits `textStyles.barNumber`                                       |
| `enclosure`           | `none`, `box`, `circle`                                                     | `none`                                                                |

Bar-number typography is the `barNumber` text-style role stored at
`_x.viritura.textStyles.barNumber`. Its size is stored in staff spaces like
other text roles, so it scales with the score. A score view's
`barNumbers.style` overrides only the fields it specifies. The style controls
show the equivalent point size for the selected layout's staff size while
continuing to store staff spaces. Older flat `family`, `size`, `bold`, and
`italic` fields remain readable for compatibility; new edits write the shared
style representation.

The **Classical** preset restores the default frequency, below-system placement,
barline alignment, unenclosed italic serif text, and content-following spacing.
The **Film score** preset uses every bar, **Show on first bar**, separate space
with a visible staff line, centered boxed numbers, and 8 pt bold upright serif text.
It selects the outer Strings bracket when available, identified by its label
or member instrument identities, otherwise falling back to below the system.
Presets replace settings in the current scope. House-style presets preserve
existing layout overrides; Film score adds per-layout placement only where
placement has not already been overridden. The point size is converted using
the selected layout's staff size and remains proportional when staff size changes.

The Classical default places numbers below the whole system.
The obsolete `belowTopInstrument` value is read as `belowSystem`.
Whole-system placement uses the outer visible staff, including grand
staves and systems whose staff membership changes. Numbers clear clefs and
other musical ink, including rehearsal frames, by moving away from the staff.
Bar 0 remains unprinted, including when `showFirst` is enabled. Collapsed
multimeasure rests retain their range labels rather than printing each hidden
bar; `hidden` suppresses those labels as well.

For ordinary bars, `center` uses the complete printed measure width, including
its opening signatures. `barline` alignment follows the visible barline after
any pre-barline clef change and is the default. Multimeasure-rest ranges are
always centered on the H-bar, regardless of the horizontal alignment setting.
`distance` is the minimum gap from the musical staff to the number
ink; collision clearance can increase it.

`placements` is a multi-selection: above and below the system can be combined.
A layout override can additionally
choose individual outermost bracket groups through `aboveGroups`. These choices
use member part IDs, not group labels or tree positions, and stay specific to
that score view. Hidden member staves do not remove a group's numbers while
other selected members remain visible. Groups with identical member part IDs
share a selection. Coincident locations share one copy.
The editor labels each bracket choice with its group name, falling back to the
first instrument's name in layout order (or its part ID if unnamed).
An explicit empty array clears the corresponding inherited choices.
Legacy `placement` remains supported; an explicit legacy layout placement
replaces inherited `placements`.

The editor's **Bar number vertical alignment** options are **Follow musical content** and
**Reserve separate space**. With `onStaff` (**Reserve separate space**), each selected location creates a
source-free display row, not a musical or playback part. Numbers are vertically
centered together. `showStaffLine: false` hides only the line, preserving the
same row geometry and spacing; when shown, the line breaks around text and
enclosures. Without a reserved row, numbers follow local musical content and
clear collisions individually. The whole reserved row clears
musical ink together. Its measured envelope participates in normal inter-staff
spacing and page fitting, so a row below the top instrument pushes subsequent
instruments down as needed. A row above a bracket similarly reserves space
between that group and the preceding group. Frequency and first-bar visibility still apply;
`hidden` removes the line as well as its labels.

```json
{
  "_x": {
    "viritura": {
      "barNumbers": { "placement": "aboveSystem", "family": "sans-serif" }
    }
  },
  "scores": [
    {
      "name": "Rehearsal layout",
      "layout": "orchestra",
      "_x": {
        "viritura": {
          "barNumbers": { "frequency": "everyBar", "showFirst": true, "enclosure": "box" }
        }
      }
    }
  ]
}
```

`_x.viritura` on the top-level score object. Schema def: `root-extensions`.

### `instrumentNameDisplayDefaults`

House-style instrument labels, keyed by `score` and `part`, each an
[`instrumentNameDisplay`](#instrumentnamedisplay) value. Set them in **Engrave >
House Style > Instrument Labels** for the score or part profile. A score view
uses, in order: its own `instrumentNameDisplay` override, the default for its
role, and otherwise its layout's standard MNX labels. The last step keeps files
from other MNX software rendering as authored. When nothing is stored the editor
presents the built-in defaults: scores show full names on the first system and
abbreviations afterwards, and individual parts hide system labels because their
names appear in the first-page part header.

On opening an existing file without a stored default, uniform MNX label policies
that differ from the built-in house style become explicit
`instrumentNameDisplay` overrides. The original layout labels are preserved.
Mixed references and literal instrument labels remain custom MNX layout overrides.
Both forms appear in the layout's custom-setting count and **Review** dialog,
and offer **Use house style**. That action, or **Reset**, removes the layout's
label override and rewrites its labels to match the house style. Labels already
matching the built-in default are treated as inherited.

Changing a default rewrites the standard MNX labels of every view of that role
without an override. New score views adopt the stored default for their role.

```json
{
  "_x": {
    "viritura": {
      "instrumentNameDisplayDefaults": {
        "part": { "firstSystem": "hidden", "subsequentSystems": "hidden" }
      }
    }
  }
}
```

### `pageSetupDefaults` and `layoutProfiles`

Page geometry inherits through three layers, one field at a time:

1. Built-in defaults for the role (A4 portrait; parts use a larger staff and page-turn-aware pagination).
2. The layout profile assigned to the score view.
3. The score view's own `scores[]._x.viritura.pageSetup` overrides.

`pageSetupDefaults` holds the two default profiles, keyed by `score` and `part`.
`layoutProfiles` adds named profiles (`id`, `name`, `role`, optional `pageSetup`),
such as a large-print part. A score view selects one with
`scores[]._x.viritura.layoutProfile`; when absent, missing, or a different role,
the default profile for the view's role applies. Named profiles inherit built-in
defaults directly, not the default profile.

Every `pageSetup` value at every layer is sparse: width/height in millimetres,
orientation, each margin side, `spatiumMm`, and `pageTurns` can be stored
independently. Omitted fields inherit, so editing a profile reaches every layout
that does not override that field. Margins merge per side and page-turn settings
merge per key. Explicit values are preserved on serialization even when equal to
application defaults, so an A4 override over a Letter profile stays A4.
For `pageTurns.firstPageRecto`, omission inherits and `null` explicitly selects
standard recto-first binding, even when the profile forces the first page verso.
The full `pageTurns` field set (turn windows, page density, title and blank
page policy, objective weights) is defined by the `page-turn-settings` schema
and described in [page-layout.md §4.4](page-layout.md#44-configuration).

Engrave edits these layers in place: the Layout panel edits the current score
view, its profile picker assigns a profile and matches the view's role to it,
and the house-style editor edits the profiles. Switching profiles preserves the
view's overrides. Resetting a field removes it from that layer. These changes
are document edits and participate in saving, collaboration, and undo.
The optional score-definition `pageSetupRole` (`score` or `part`) disambiguates
solo-player extracts and section scores. New editor-created layouts record their
role. Older documents retain layout-membership inference: a layout referencing
fewer parts than the document total uses part defaults; otherwise score defaults.
The same role identifies the first-page instrument header for a part, including
an extract from a single-instrument document; score roles do not receive that
header. Missing project profiles retain the built-in A4 defaults.

### `metadata`

Score-level bibliographic metadata (`score-metadata`). The engine consumes `title`, `subtitle`, `composer`, `arranger`, and `copyright`; the remaining fields are preserved verbatim from MusicXML import for round-tripping.

| Field            | Type   | Notes                                                      |
| ---------------- | ------ | ---------------------------------------------------------- |
| `title`          | string | Display title (movement title, falling back to work title) |
| `subtitle`       | string | Work subtitle                                              |
| `composer`       | string | Composer credit                                            |
| `lyricist`       | string | Lyricist credit                                            |
| `arranger`       | string | Arranger credit                                            |
| `copyright`      | string | Copyright notice                                           |
| `workTitle`      | string | MusicXML `work-title`                                      |
| `workNumber`     | string | MusicXML `work-number`                                     |
| `movementTitle`  | string | MusicXML `movement-title`                                  |
| `movementNumber` | string | MusicXML `movement-number`                                 |

### `textStyles`

Per-document text style overrides (`text-styles`), keyed by role. Each entry is a partial [`text-style`](#text-style) merged over the engine's built-in stylesheet at layout time — a document only stores the properties it changes, so adding style properties never requires a model migration.

Roles: `title`, `subtitle`, `composer`, `arranger`, `staffLabel`, `pageNumber`, `tempo`, `rehearsalMark`, `pedalText`, `barNumber`, `copyright`.

`rehearsalMark` defaults to 2.8sp bold sans-serif. Sans-serif text uses
`Arial, sans-serif` in the browser without bundling a sans-serif font.
Per-mark rich-text formatting overrides the house style. Boxed and circled marks
center their labels within the frame independently of the text alignment setting.

#### `text-style`

| Field    | Type                                   | Notes                                             |
| -------- | -------------------------------------- | ------------------------------------------------- |
| `size`   | number                                 | Font size in staff spaces (spatium-relative), > 0 |
| `family` | `serif` \| `sans-serif` \| `monospace` | Generic font family                               |
| `bold`   | boolean                                | Bold weight                                       |
| `italic` | boolean                                | Italic/oblique slant                              |
| `color`  | string                                 | CSS hex triplet, e.g. `#000000`                   |
| `align`  | `left` \| `center` \| `right`          | Horizontal alignment relative to anchor           |

Canvas uses bundled Libertinus Serif for `serif` and the `Arial, sans-serif`
stack for `sans-serif`. SVG export outlines bundled serif styles where the
bundled faces cover the text, but keeps unbundled sans-serif and monospace
as text, dependent on the viewer's fonts.
PDF export substitutes the standard Helvetica and Courier families for these
unbundled families; their metrics and glyphs may differ from Canvas. Characters
missing from a selected face use an available Libertinus serif face; PDF
export fails explicitly if no supplied face supports a character.

```json
{
  "_x": {
    "viritura": {
      "metadata": { "title": "Rhapsody in Blue", "composer": "George Gershwin" },
      "textStyles": {
        "tempo": { "family": "sans-serif", "size": 3.0 },
        "title": { "color": "#222222" }
      }
    }
  }
}
```

### Inline text content

Text on semantic score objects (currently text expressions, rehearsal marks,
tempo labels, and authored navigation-marker text) is an ordered array of text and
SMuFL-glyph chunks. There is
no plain-string form: even a single unstyled run is written as
`[{ "text": "dolce" }]`. Each chunk can carry inline text styling; glyph names
stay separate from Unicode text and private-use code points.

For display compatibility, the engraver renders supported literal SMuFL
metronome characters in text runs as music glyphs. This does not change the
stored text or imply a playback tempo; new content should use named glyph runs.

Documents written before this extension existed may still carry a bare string
in these positions. Readers widen such a string to a single-chunk array before
schema validation, so older files keep loading; writers always emit the array
form.

Native positioned text writes inline formatting under each chunk's
`_x.viritura`; SMuFL chunks also have `type: "smufl"`. Readers repair
MusicXML-converted files that placed formatting directly on native chunks or
omitted the glyph type. MusicXML import omits inline formatting when vendor
extensions are disabled.

Inline `size` is a positive multiplier over the owning text role's resolved
size. It is a **relative** unit — the CSS `em` equivalent — not an absolute
point size, so score text keeps its proportion when the staff size changes.
Because each role's default is itself expressed in staff spaces (see
[`text-style`](#text-style)), an inline size ultimately resolves to staff
spaces. `font` selects one of `serif`, `sans-serif`, or `monospace`; omitted
style properties inherit from that role.

> Note the deliberate difference from [`text-style`](#text-style), where `size`
> is an absolute count of staff spaces for a whole role. Inline `size` scales
> a single run relative to whatever that role resolved to.

`decorations` is a set, not a single value: MusicXML carries `underline`,
`overline` and `line-through` as independent attributes, and Finale carries
underline and strikeout independently, so a run may need several at once.

```json
[{ "text": "con ", "style": { "fontStyle": "italic" } }, { "glyphs": ["dynamicMezzoForte"] }, { "text": " subito" }]
```

This is the Viritura vendor-content representation. Native positioned text
uses MNX formatted-text chunks and keeps the optional styling in vendor
extensions. Text frames with wrapping and geometry remain separate objects;
measure- and page-anchored text frames are not navigation-marker text.

#### Text size across formats

Font sizing is the least settled part of any text proposal, so the unit choice
above is deliberate rather than incidental.

| Format   | Unit                                                        | Staff-relative |
| -------- | ----------------------------------------------------------- | -------------- |
| MusicXML | absolute points, or one of seven CSS keywords               | no             |
| MNX      | undecided — the schema currently has no text styling at all | proposed       |
| Viritura | multiplier over the owning role's staff-space size          | yes            |

MusicXML's `font-size` is a union of `xs:decimal` (points) and `css-font-size`,
with no percentage or em option. It anchors positions and distances to the
staff through `tenths`/`<scaling>` but leaves text size absolute. That
asymmetry is why imported text size cannot be trusted without knowing the
source application's unscaled staff size.

MNX's active proposal ([w3c-cg/mnx discussion #459][mnx-459]) arrives at the
same flat chunk array used here, with a `style` dictionary that is explicitly
not CSS. Its most developed sizing proposal adds a document-level `staffSpace`
plus CSS-analogous relative units: `ssp` (resolves against the document staff
space, like `rem`) and `sp` (staff-scaled, like `em`), alongside literal `pt`
and `mm`. Nothing there is ratified — there is no schema entry and no editor
resolution — so Viritura stores a bare number and defers the unit tag. A future
adapter maps inline `size` to whichever relative unit MNX settles on.

[mnx-459]: https://github.com/w3c-cg/mnx/discussions/459

#### What importers carry

Both the MusicXML and MUSX/Finale readers import the unit-free part of run
formatting — bold, italic, the decoration set, enclosure, colour, and SMuFL
glyph runs — and deliberately import **neither `size` nor `font`**.

MusicXML has no recoverable staff-relative size at all: its `font-size` is
absolute and, unlike positions, is not scaled through `<scaling>`. Finale
_can_ express a size relative to the preceding run, so importing it would be
possible in isolation — but doing so would leave the same visual property with
two fidelity levels depending on the source format, and would bake in a unit
MNX has not yet chosen. Font family is omitted for the parallel reason: our
`font` is three generic keywords, so a named family cannot round-trip. Both
importers report the omission as a partial outcome rather than silently
approximating. When MNX ratifies a sizing unit, both readers gain it together.

### `chordSymbolStyle`

Score-wide chord-symbol engraving style. Omitted fields use Viritura's
conventional default: uppercase roots, `m` for minor, SMuFL triangle/circle/
slashed-circle/plus quality symbols, and superscript extensions.

| Field            | Values                        | Default       |
| ---------------- | ----------------------------- | ------------- |
| `rootCase`       | `uppercase`, `lowercaseMinor` | `uppercase`   |
| `majorSeventh`   | `triangle`, `maj`, `M`        | `triangle`    |
| `minor`          | `m`, `min`, `minus`, `none`   | `m`           |
| `diminished`     | `symbol`, `dim`               | `symbol`      |
| `halfDiminished` | `symbol`, `minorFlatFive`     | `symbol`      |
| `augmented`      | `plus`, `aug`                 | `plus`        |
| `extensions`     | `superscript`, `baseline`     | `superscript` |

The editor exposes these fields under **Engrave → House Style → Chord
Symbols**, with Conventional, Jazz symbols, Plain text, and Lowercase minor
presets.

### `timeSignatures`

Time signature settings (`time-signature-styles`) are chosen separately for
full scores and single-part layouts. Each side contains an orthogonal
`time-signature-settings` object; omitted fields use standard digits, one per
staff, vertically centered, at 1× scale.

| Field   | Type                      | Notes                                          |
| ------- | ------------------------- | ---------------------------------------------- |
| `score` | `time-signature-settings` | Settings used when engraving a full score      |
| `parts` | `time-signature-settings` | Settings used when engraving a one-part layout |

#### `time-signature-settings`

| Field                       | Values                                                            | Default    | Effect                                                                                                                                                                              |
| --------------------------- | ----------------------------------------------------------------- | ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `renderStyle`               | `standard`, `narrow`, `outsideStaff`, `singleNumber`, `noteValue` | `standard` | Selects glyph treatment only. `outsideStaff` uses the music font's tall, tightly condensed digits intended for enlargement outside a staff.                                         |
| `distribution`              | `perStaff`, `perGroup`                                            | `perStaff` | Engraves one meter on every staff or one per top-level staff group.                                                                                                                 |
| `grandStaff`                | `include`, `exclude`                                              | `include`  | Under `perGroup`, treats brace groups as one grand staff or splits them into its staves.                                                                                            |
| `position`                  | `center`, `top`, `bottom`, `above`                                | `center`   | Aligns final meter ink to the target staff/group; `above` is distribution-independent.                                                                                              |
| `scale`                     | number from 0.25 through 12                                       | `1`        | Multiplier over the render style's normal optical size. Outside-staff film-score meters commonly use 6–10×.                                                                         |
| `senzaMisura`               | `open`, `hidden`                                                  | `open`     | Whether standard MNX `display: "senzaMisura"` engraves its open-meter X glyph or remains unprinted.                                                                                 |
| `nonDefaultGroupingDisplay` | `standard`, `additive`, `annotation`                              | `standard` | House-style [grouping display](#grouping-display), applied only when a meter's resolved beat structure is structurally non-default. Ordinary/default meters always stay `standard`. |

This separation allows, for example, standard digits at 1.5× on every staff,
narrow digits centered once per bracket group, or single-number meters above
each staff. Choosing a group distribution no longer changes the glyph design
or forces a particular size.

The original **Spanning staff groups** preset used Bravura's `ss04` large-time-
signature digit cut. That cut remains available as `renderStyle:
"outsideStaff"` and legacy `spanning` values migrate to it together with
`distribution: "perGroup"` and `scale: 2`.

The controls live in **Setup → Music**, beside the shared score canvas rather
than in the modal application settings. Changes re-engrave the open document
immediately; the Setup score switcher selects the full-score or part layout
used for visual comparison.

Setup presents recognizable styles first and keeps the orthogonal object as an
advanced customization layer:

| Setup style         | Effective settings                           |
| ------------------- | -------------------------------------------- |
| Standard            | Standard digits, per staff, centered, 1×     |
| Large on each staff | Standard digits, per staff, centered, 1.5×   |
| Film score          | Film-score numerals, per group, centered, 8× |
| Above each group    | Standard digits, per group, above, 1×        |

Changing any field under **Advanced** makes the displayed style **Custom**.
Compact numerals, single-number meters, and note-value denominators remain
available there without competing with the four primary engraving styles.
The four styles are shown as miniature engraved systems in an accessible
visual radio group, so their staff/group behavior is visible before selection.
Advanced numeral design uses the same visual radio-card language for Standard,
Condensed, Film-score, Single-number, and Note-value designs. Distribution,
grand-staff behavior, position, and scale remain ordinary controls.
Scale is a constrained number field (0.5–12× in 0.25× increments) that commits
on blur or Enter, avoiding a full score re-layout for every pointer movement.
Those specimens share the production palette's staff/time-signature renderer:
five lines one staff-space apart, Bravura metadata advance widths, and stacked
digit origins at one and three spaces within a centered staff. Multi-staff
presets extend the same geometry rather than using hand-positioned mockups.
The stored file remains the same orthogonal `time-signature-settings` object;
presets are a clearer authoring workflow, not another file-format layer.

A time signature is engraved only where the meter changes — it is not restated
at the start of each system, unlike a clef or key signature — so these styles
apply at the point of change.

```json
{
  "_x": {
    "viritura": {
      "timeSignatures": {
        "score": {
          "renderStyle": "standard",
          "distribution": "perGroup",
          "grandStaff": "include",
          "position": "center",
          "scale": 1.5
        },
        "parts": {
          "renderStyle": "standard",
          "distribution": "perStaff",
          "position": "center",
          "scale": 1
        }
      }
    }
  }
}
```

Legacy `normal`, `large`, `narrow`, `aboveStaff`, `spanning`, `singleNumber`,
and `noteValue` strings remain readable and are migrated to the equivalent
object. New serialization always writes the object form.

Which settings apply are decided by the layout being engraved: score definition 0
is the score, and any later score definition whose layout draws exactly one
part — what the editor's "add part" flow produces — reads `parts`. Everything
else (a condensed score, a custom subset) is engraved as a score.

### `mixer`

Score-scoped channel, family-group, and master controls are saved in root
`_x.viritura.mixer`. `channels` is keyed by stable MNX part ID; the derived
Chords channel uses `viritura:derived:chords`, never a persisted part index.
Each channel may specify `volume` (linear gain, 0 to +6 dB), `pan` (-1 to 1),
`muted`, `solo`, `ensembleEnabled`, and `spatialMode` (`stereo` or `stage`).
`groups` is keyed by family label and saves `volume`, `muted`, and `solo`.
`masterVolume` and `masterMuted` control the output bus.

Omitted controls retain editor defaults: channels start at -6 dB, centered,
unmuted, not soloed, ensemble enabled, in stage mode. The derived Chords channel
starts muted to avoid doubling authored accompaniment; a saved explicit unmute
overrides that default. Group and master gain
start at unity. Opening a different document restores its own settings rather
than carrying over the previous mix. Mixer edits mark the document unsaved and
use the normal save and collaboration paths. Hidden Chords retain their saved
controls without participating in solo. This payload does not store stage
coordinates or global audio effects (reverb, EQ, limiter).

Playback and mixer restoration consume the same live document score. Saved
controls, including Chords mute, apply before the first playback after opening
and must not be cleared when a deferred JSON snapshot catches up.

Renaming a part or changing its instrument preserves its channel controls as
long as its MNX part ID is unchanged. Part deletion removes the channel entry
immediately; adding a genuinely new part starts with default controls. Family
membership is re-derived after mutations: remaining family buses keep their
controls, new families start at defaults, and obsolete family entries are
removed. The reserved Chords entry is retained even without chord symbols.

### `soundProfile`

Score playback assignment (`sound-profile-assignment`). `profileId` and
`profileVersion` identify the profile rules; `parts` maps a stable MNX part ID
to a profile-defined `sourceId`. A source assignment changes playback only: it
does not change the part's notation identity, name, transposition, or family.
`sourceId` is intentionally not a MIDI program number and cannot contain local
paths or plug-in state.

```json
{
  "_x": {
    "viritura": {
      "soundProfile": {
        "profileId": "viritura-sounds",
        "profileVersion": 1,
        "parts": {
          "clarinet-1": { "sourceId": "brass.tuba-primary" }
        }
      }
    }
  }
}
```

Omitting a part from `parts` selects the profile's notation-based default.
Existing scores without this extension use VirituraSounds and their notation
instrument choice. Never use a part-array index as a key.

### `videoSync`

Score-to-picture synchronization settings (`video-sync`) for film/TV scoring.
MNX has no concept of picture, so the whole feature lives in **one versioned
vendor object** rather than scattering unrelated extensions across the document.

| Field                  | Type                                          | Required | Notes                                                                            |
| ---------------------- | --------------------------------------------- | -------- | -------------------------------------------------------------------------------- |
| `version`              | integer ≥ 1                                   | **Yes**  | Schema version of this payload                                                   |
| `pictureOffsetSeconds` | number                                        | **Yes**  | Media time corresponding to score time zero; may be negative                     |
| `pictureAudioEnabled`  | boolean                                       | No       | Whether the picture's production audio is audible. Default `false`               |
| `startTimecodeSeconds` | number                                        | No       | **Display-only** offset for the timecode readout (e.g. a `01:00:00:00` delivery) |
| `frameRate`            | enum                                          | No       | Declared frame rate of the delivery. See below                                   |
| `hitPoints`            | [hit-point](#hit-point)[]                     | No       | Spotted moments in the picture, in no guaranteed order                           |
| `media`                | [video-media-identity](#video-media-identity) | No       | Attached picture. Absent when a score remembers an offset but no picture         |

`frameRate` is one of `23.976`, `24`, `25`, `29.97`, `29.97df`, `30`, `50`,
`59.94`, `59.94df`, `60` — an identifier rather than a decimal, for two reasons.
NTSC rates are rational: 23.976 is exactly 24000/1001, and storing the decimal
drifts more than a frame per hour. And drop-frame is a labelling convention
rather than a distinct speed, so it rides along in the same id rather than
becoming a separate boolean that could contradict the number beside it.

It is absent by default rather than defaulting to 24.
`MediaTrackSettings.frameRate` is not used because it describes a capture
stream, not the selected file. Viritura instead reads the container metadata
through MediaInfo and persists a high-confidence standard rate automatically.
VFR, non-standard rates, and NTSC rates without an explicit QuickTime `tmcd`
drop-frame flag remain user-confirmed. The persisted value is therefore still a
declaration, whether adopted from authoritative metadata or chosen manually;
an assumed 24 that looks confirmed is worse than no value.

#### `hit-point`

A moment in the picture the music is being written against.

| Field            | Type    | Required | Notes                                                            |
| ---------------- | ------- | -------- | ---------------------------------------------------------------- |
| `id`             | string  | **Yes**  | Stable identity, so a hit survives being renamed or moved        |
| `pictureSeconds` | number  | **Yes**  | Media time of the moment                                         |
| `label`          | string  | No       | What happens here ("door slams")                                 |
| `locked`         | boolean | No       | Whether the solver must land a downbeat here. Defaults to `true` |

Hits are stored in **picture** time, not score time, because they describe the
film. They must survive any amount of rewriting of the music — that is the whole
point of spotting before composing. `locked` distinguishes a commitment from a
note to self: only locked hits define solvable spans and only locked hits
produce streamers, because flashing a cue for a maybe teaches a conductor to
distrust the system.

#### `video-media-identity`

| Field             | Type              | Required | Notes                                                                   |
| ----------------- | ----------------- | -------- | ----------------------------------------------------------------------- |
| `displayName`     | string            | **Yes**  | File or clip name shown in the UI. **Never a path**                     |
| `contentHash`     | `sha256:<64 hex>` | No       | Sampled hash of a local file plus its byte length; verifies a relink    |
| `demoSourceId`    | string            | No       | Clip from Viritura's demo catalog; streams from a public URL, no relink |
| `durationSeconds` | number > 0        | No       | Media duration when known at attach time                                |

```json
{
  "_x": {
    "viritura": {
      "videoSync": {
        "version": 1,
        "pictureOffsetSeconds": 120,
        "pictureAudioEnabled": false,
        "frameRate": "23.976",
        "hitPoints": [{ "id": "h1", "pictureSeconds": 12.5, "label": "door slams", "locked": true }],
        "media": {
          "displayName": "picture-lock-v12.mp4",
          "contentHash": "sha256:…",
          "durationSeconds": 150.5
        }
      }
    }
  }
}
```

**No local paths, no media bytes.** A score must open on another machine and
round-trip through any MNX reader, so a local video stays a _device-local
binding_ the user relinks; `contentHash` is what makes that relink verifiable
rather than a guess. Timing itself is never stored: score position comes from
the tempo model, and `pictureOffsetSeconds` is the only scalar joining the two
timelines. See [`video-sync.md`](video-sync.md).

### `lyricWorkflow`

Source and repair metadata for previewed lyric distribution
(`lyric-workflow`). Standard MNX event lyrics remain authoritative for visible
text. This root index retains information that MNX event lyrics cannot express:
the verbatim pasted source, stable token identity, explicit melisma skips, and
the event/voice anchor last confirmed by the user.

| Field     | Type                              | Required | Notes                                     |
| --------- | --------------------------------- | -------- | ----------------------------------------- |
| `sources` | object of `lyric-workflow-source` | **Yes**  | Keyed by stable source ID, never by index |

Each source contains `id`, `lineId`, verbatim `text`, optional BCP 47
`language`, and a `tokens` array. A token always has a stable `id`; visible
tokens carry `text` and optional MNX syllabic `type`, while explicit
underscores carry `skip: true`. `eventId`, `partId`, and `sequenceIndex`
describe the last confirmed anchor. Omitting those anchor fields detaches a
token for review without discarding it.

```json
{
  "_x": {
    "viritura": {
      "lyricWorkflow": {
        "sources": {
          "0199-source": {
            "id": "0199-source",
            "lineId": "verse-1",
            "text": "Hal-le _",
            "language": "en",
            "tokens": [
              {
                "id": "0199-token-1",
                "text": "Hal",
                "type": "start",
                "eventId": "event-12",
                "partId": "soprano",
                "sequenceIndex": 0
              },
              {
                "id": "0199-token-2",
                "skip": true,
                "eventId": "event-13",
                "partId": "soprano",
                "sequenceIndex": 0
              }
            ]
          }
        }
      }
    }
  }
}
```

Keeping sources and tokens in ID-keyed records lets concurrent work on
different lyric lines merge without index renumbering. If an anchored event is
deleted or revoiced, the editor reports the source token as orphaned or moved
instead of silently choosing another voice.

---

## Global Measure Extensions

Extensions on `global.measures[]._x.viritura`.

### `fermatas`

Global fermatas are shared ensemble holds, distinct from local MNX event
fermatas. The default Fermata action creates a global object; **Local fermata**
creates staff-only notation and never inserts playback time.

```json
{
  "_x": {
    "viritura": {
      "fermatas": [
        {
          "id": "shared-fermata",
          "position": { "fraction": [3, 4] },
          "multiplier": 2,
          "clickBehavior": "silent",
          "leadInBeats": 3
        }
      ]
    }
  }
}
```

`position` is a fraction of a whole note from the measure start, not a fraction
of the bar or a reference to an event. Re-rhythming does not move it. At that
instant, every voice projects a symbol onto its sounding main event or rest,
including events that began earlier and full-measure rests. Grace notes do not
consume this time axis. A global fermata breaks a multi-measure rest. Missing
carriers are reported by score validation instead of inventing a rest.

The driver is the latest-onset event sounding at the position across the
ensemble; equal onsets choose the shortest duration. Playback inserts
`(multiplier - 1) * driverDuration` at the driver's end, using the tempo at that
insertion beat, including within tempo ramps. The default multiplier is 2;
finite values at least 1 are supported. Longer overlapping notes sustain
through the hold. Explicit global holds also work in open-meter measures;
local cadenza notation remains timing-neutral. Caesuras retain their existing
pause behavior.

`clickBehavior` defaults to `silent`. `keepClicking` continues the current
metronome pulse/subdivision at the insertion tempo while musical position is
held, then resumes the score grid. Ungrouped clicks keep the active pulse's
phase and beat/subdivision accents when the insertion falls between pulses,
rather than restarting the pulse at the insertion. Session tempo scaling
applies to both music and hold clicks. Explicit hold lengths and tap-to-resume
are not implemented.

Optional `leadInBeats` fits that many main-meter beat clicks backwards from the
hold's resume time at the resume tempo and meter (the new tempo/meter at a bar
boundary). Subdivisions are not added to these cue beats. The entire span from
the fermata anchor to resume is otherwise unclicked, overriding `clickBehavior`;
instruments continue sustaining. The cue uses the existing notated duration plus
inserted hold, never adds time, and scales with session tempo. Compilation reports
an error if the requested cue cannot fit. Zero or omission disables the cue.
The value must be a nonnegative 32-bit integer.

Equal measure/position entries are one fermata, including equivalent fractions.
The lexicographically lowest id wins with its settings, independently of CRDT
insertion order. Projected symbols select this shared object; inspector edits
apply to all staves. Bar insertion/removal moves or removes the containing
global measure. Clipboard data carries presence, never the shared object:
pasting merges with existing settings at the destination or creates a default
global fermata at a new position.

Legacy import promotes strictly same-onset fermatas across staves. A lone
fermata is promoted only when every other sounding staff is silent or resting.
Non-aligned annotations remain local with `unmerged-local-fermata` notices.
MNX duration hints seed multipliers: `none` 1, `veryShort` 1.25, `short` 1.5,
`normal`/`auto`/omitted 2, `long` 2.5, `veryLong` 3. Imported non-normal symbols
and explicit placement/pointing remain local overrides after promotion.

MNX export retains the global array and materializes notation on every
projected event/full-measure rest. On the **fermata object**,
`_x.viritura.globalFermataId` identifies the shared source and
`_x.viritura.localOnly: true` preserves intentional local notation or a local
override. Re-import removes export-only projected symbols and retains the
exact global anchor/settings. Local-only exports use the same explicit marker
to avoid accidental promotion. Standard duration hints approximate arbitrary
multipliers for other readers; the extension preserves the exact value.

MusicXML materializes standard `<fermata>` notation too. A
`miscellaneous-field` named `viritura-global-fermatas` retains the global
per-measure arrays; hidden `other-notation` records starting with
`viritura-fermata:` retain shared/local identities. Import with vendor
extensions enabled restores these exact anchors rather than inferring them
from overlapping notes. Strict MusicXML-to-MNX conversion keeps standard
local notation; Viritura's MNX parser subsequently applies the legacy
auto-merge rules.

### `systemText`

The #282 follow-up introduces globally owned music-relative text. One authored
instruction belongs to a global measure, not a source part or a per-view page
frame. Its contract is shared across full-score and derived part views without
duplicating independent copies into parts.

| Property          | Type                         | Required | Description                                                                                                          |
| ----------------- | ---------------------------- | -------- | -------------------------------------------------------------------------------------------------------------------- |
| `id`              | nonempty string              | **Yes**  | Stable identity within the owning measure.                                                                           |
| `text`            | `TextContent`                | **Yes**  | Existing rich text/glyph runs; authored newlines are preserved.                                                      |
| `position`        | rhythmic position            | **Yes**  | Nonnegative numerator and positive denominator; music-relative, not a page locator.                                  |
| `placement`       | `"above"` / `"below"`        | No       | Visible system boundary, not a particular staff. Default: below, matching existing musical text.                     |
| `manualOffset`    | `[dx, dy]`                   | No       | Staff spaces: +x right, +y up.                                                                                       |
| `avoidCollisions` | boolean                      | No       | Existing dependent-placement intent; omission/true permits automatic outward placement.                              |
| `frame`           | `StaffTextFramePresentation` | No       | Shared natural/fixed staff-space width, automatic height, padding, border, alignment, justification and ink erasure. |
| `tempo`           | `SystemTempo`                | No       | Optional playback: positive finite `bpm` and `value`, optionally `swing` and `showMetronomeMark`; or `swing` alone.  |
| `showText`        | boolean                      | No       | Omission/true prints the authored text; false hides it independently of metronome visibility.                        |

Staff/voice identifiers, page locators and page-column widths are invalid here.
Plain text omits `frame`; advanced instruction boxes do not create a second
formatting model. Tempo semantics are optional on this bounded musical
instruction, not on page text frames. Dynamics, rehearsal and navigation
markings retain their separate semantic owners.

The Text palette's **System text** button creates an above-system instruction
at the selected note or rest's rhythmic position, or at the start of a selected
bar. **Tempo** opens the same editor with Set tempo enabled; **System text**
opens it without playback. Text alone never infers BPM. Metronome-only
instructions use an empty text run (`[{ "text": "" }]`), not placeholder prose.
**Staff text** remains the separate staff-scoped action.

Rendering emits one occurrence above the top visible staff or below the bottom
visible staff in every score/part view, including Horizon. Hidden or condensed
source staves do not own the instruction. Reflow follows the measure and
rhythmic position; an always-at-system-start option is deferred. The Properties
inspector exposes system/staff scope conversion, shared text/frame editing,
manual placement, selection, navigation and deletion. Legacy staff expressions
and page frames retain their existing ownership and behavior.
Conversion to staff text is rejected while playback settings or hidden text
would be lost. Switching BPM on/off preserves rich text, framing, placement,
manual offset and collision settings.

Above-system instructions use the same outer collision layer as legacy tempo
markings, including clearance from neighboring staff ink, multimeasure-rest
counts, curves, rehearsal frames and tuplets. This applies with or without
playback or a visible metronome. `avoidCollisions: false` pins the instruction
instead of applying the automatic collision pass.

A visible metronome mark, including its parentheses, uses the score's Tempo
text weight (bold by default), matching standalone tempo markings. Authored
text runs keep their own formatting.

MusicXML `<direction system="only-top">` words map to global system text only
when their placement is above or omitted. `system="none"` and directions with
no `system` attribute retain the existing staff-expression mapping.
`system="also-top"` requires both a staff copy and a top-system copy, while
`only-top` with below placement targets the top staff's lower side; neither can
be represented faithfully by the current single-boundary global-text model.
Those cases preserve the words as staff text and emit a
`musicxml-system-relation` warning instead of silently changing their scope.

Denigma's explicit `top-staff` and `bottom-staff` generic-text scopes map to
above- and below-system text for complete expression gaps, with a partial
outcome because the gap does not provide vertical placement relative to that
staff. When one source assignment reports both system and staff placements,
the adapter also reports the unpreserved staff copies. Existing staff text
referenced by a partial gap remains staff-scoped with a partial outcome.
Other unsupported or unspecified generic-text scopes retain visible text with
a partial outcome. The pinned Denigma exporter normally writes generic text
as native positioned text without a scope gap, so its floating scope cannot
yet be recovered in that path.

Denigma's rectangular-block adapter and representative measure/page fixtures
remain deferred until Denigma emits the source payloads and establishes their
geometry and units; no frame geometry or units are inferred.

### `rehearsalMark`

A rehearsal mark displayed above the staff.

| Property | Type                                  | Required | Description                       |
| -------- | ------------------------------------- | -------- | --------------------------------- |
| `text`   | string                                | **Yes**  | Label text (e.g. "A", "B", "1")   |
| `style`  | `"boxed"` \| `"circled"` \| `"plain"` | No       | Display style. Default: `"boxed"` |

```json
{
  "time": { "count": 4, "unit": 4 },
  "_x": {
    "viritura": {
      "rehearsalMark": { "text": "A", "style": "boxed" }
    }
  }
}
```

### Native navigation

MNX stores `coda` and `jump` directly on the global measure. Coda is a
destination, distinct from the `toCoda` jump instruction. Jump types are `dc`,
`dcAlCoda`, `dcAlFine`, `dsAlCoda`, `dsAlFine`, `segno` (plain D.S.), and
`toCoda`. Navigation is not stored in vendor extensions.

The Repeats palette and radial menu author every native instruction. Segno
and coda destinations use the selected event's onset; Fine and jump
instructions use its end. Measure selections use the opening/closing boundary;
barline selections put destinations after and concluding instructions before
the boundary. The inspector exposes the exact whole-note fraction, jump type,
segno/coda SMuFL glyph and applicable color, independently of authored text.
These changes and marker deletion use the editor's normal undo/redo pipeline.

MusicXML/MXL navigation sound attributes preserve these native destinations
and instructions without enabling Viritura extensions. D.C./D.S. directions
combine explicit sound routing with their al Fine/al Coda qualifier; authored
"To Coda" text alone never creates a trigger.

### `markerText`

Authored display text belongs to a navigation marker on the same global
measure: its segno, coda, fine, or jump. It does not create a separate
free-text object or change navigation semantics; the owning marker remains
authoritative for playback, and moving or deleting the marker carries its text
with it.

`markerText` is an object keyed by owner. Each present key requires that marker
on the measure (native MNX `segno`, `coda`, `fine`, or `jump`).

| Property    | Type                                        | Required | Description                                       |
| ----------- | ------------------------------------------- | -------- | ------------------------------------------------- |
| `content`   | [Inline text content](#inline-text-content) | **Yes**  | Ordered authored text and SMuFL glyph runs        |
| `placement` | `"before"` \| `"after"` \| `"replace"`      | **Yes**  | Position relative to the generated glyph or label |

For the glyph markers (segno, coda), `before` and `after` set the text on the
same line as the sign, centred on its ink. Labeling a coda destination
"To Coda" does not turn it into a trigger: use native `jump.type: "toCoda"`.
For the text markers (fine, jump), the authored content is
joined to the generated label with a word space. `replace` prints only the
authored content. Blank authored content leaves the generated glyph or label
unchanged.

```json
{
  "jump": { "type": "dsAlCoda", "location": { "fraction": [1, 1] } },
  "coda": { "location": { "fraction": [0, 1] } },
  "_x": {
    "viritura": {
      "markerText": {
        "coda": { "content": [{ "text": "ending" }], "placement": "after" },
        "jump": { "content": [{ "text": "with repeats" }], "placement": "after" }
      }
    }
  }
}
```

### `chordSymbols`

Array of time-anchored harmony events, stored **only** at
`global.measures[]._x.viritura.chordSymbols`. The decoded TypeScript location is
`GlobalMeasure.chordSymbols`. Events are independent of notes and voices;
there is no part-measure chord collection or per-chord `displayStaff`.
Source-part [`chordSymbolVisibility`](#chordsymbolvisibility) controls display.

Roots and slash bass notes are canonical **concert pitch**. Written entry
converts both using the inverse of the source part's MNX sounding-to-written
interval. Rendering projects both into written pitch when the view requires
it, without changing stored harmony.

Visible chord symbols use the shared above-staff collision flow: they rise
above music ink and overlapping expression text, while tempo and rehearsal
marks occupy the outer layers. Ottava lines crossing Horizon render chunks
also participate. Inter-staff spacing reserves the final lifted chord ink.
Each symbol clears its own obstacles; symbols are not aligned to a common
baseline across a system.

| Property       | Type                                   | Required | Description                                                    |
| -------------- | -------------------------------------- | -------- | -------------------------------------------------------------- |
| `position`     | [RhythmicPosition](#rhythmic-position) | **Yes**  | Exact rhythmic position, including optional grace index        |
| `root`         | [ChordRoot](#chord-root)               | No       | Structured concert root; parser requires `root` or `rawText`   |
| `rawText`      | string                                 | No       | Preserved authored text, including unsupported symbols and NC  |
| `quality`      | [ChordQuality](#chord-quality)         | No       | Omitted quality on a structured root means major               |
| `kindText`     | string                                 | No       | Authored suffix, including add/omit and altered degrees        |
| `bass`         | [ChordRoot](#chord-root)               | No       | Concert slash bass note                                        |
| `extension`    | `6` \| `7` \| `9` \| `11` \| `13`      | No       | Chord extension                                                |
| `textOverride` | string                                 | No       | Display override, not a replacement for the underlying harmony |
| `fretboards`   | Fretboard[]                            | No       | Instrument-specific authored chord diagrams                    |
| `hide`         | boolean                                | No       | Kept in the score but not engraved; defaults to false          |

`hide` marks authored harmony that is not printed, such as MusicXML
`<harmony print-object="no">`. Arrangers use it for playback, for example
repeating a chord on every rhythm slash so another application strikes it
there. A hidden symbol is retained (so it round-trips) but takes no space and
draws nothing. When imported harmony from several parts meets at one onset, a
printed symbol wins over a hidden one before the topmost-part rule applies.

Write mode uses a shared editor-only hidden-item presentation for these symbols
and standard MNX spaces (hidden rests). Hidden items are revealed in the layout
copy, colored gray, and retain selectable source locations. This does not change
the saved `hide` flag, playback, or export. Engrave mode, print preview, PDF, and
SVG continue to omit hidden notation. Source-part chord visibility still applies.
Selecting **Hide** in chord Properties preserves the selected chord in gray in
Write mode; **Show** restores its normal appearance.

#### Fretboard diagrams

`fretboards` is a temporary, MusicXML `<frame>`-shaped extension. Each diagram
has a `partId` referencing an existing instrument, with at most one diagram per
instrument on a chord occurrence. The shared harmony still belongs to the global
progression. Identical imported harmonies combine diagrams from different instruments;
conflicting harmonies retain the existing topmost-source policy and diagnostics.
Different diagrams for the same instrument retain the first source diagram and
produce a separate diagram-conflict diagnostic.

| Property       | Type                                     | Description                                                                                                |
| -------------- | ---------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `partId`       | string                                   | Source instrument ID, not a layout or staff index                                                          |
| `frameStrings` | integer, 2–12                            | Number of strings                                                                                          |
| `frameFrets`   | integer, 1–12                            | Number of displayed fret spaces                                                                            |
| `firstFret`    | `{ fret, text?, location? }`             | First displayed absolute fret, default 1; optional label and `left`/`right` side                           |
| `frameNotes`   | `{ string, fret, fingering?, barre? }[]` | String 1 is rightmost; fret 0 is open; a lower-fret barre endpoint may share a string with its played note |
| `unplayed`     | string                                   | Indicator for omitted strings; default `x`, empty string hides it                                          |

Stopped frets must fit inside the displayed range, bounded by absolute fret 36.
Fingerings are strings up to 8 characters; first-fret labels allow 16 characters;
unplayed indicators allow 8 characters. A barre uses paired `start` and `stop`
markers on notes at the same stopped fret, starting on the higher-numbered string.
The model supports one barre per fret and one played position per string. When a
barre endpoint string is played at a higher fret, it has an additional frame
position at the barre fret carrying the endpoint marker. This lower position
describes the barre contact, not a second sounding note. No other duplicate
string positions are valid.

```json
{
  "partId": "guitar",
  "frameStrings": 6,
  "frameFrets": 4,
  "firstFret": { "fret": 3, "text": "III", "location": "left" },
  "frameNotes": [
    { "string": 6, "fret": 3, "fingering": "1", "barre": "start" },
    { "string": 5, "fret": 5, "fingering": "3" },
    { "string": 4, "fret": 5, "fingering": "4" },
    { "string": 3, "fret": 4, "fingering": "2" },
    { "string": 2, "fret": 3 },
    { "string": 1, "fret": 3, "barre": "stop" }
  ]
}
```

Diagrams follow their occurrence through chord-track moves, text edits and undo;
removing an instrument removes its diagrams. Physical frets are not transposed
when chord labels are projected into written pitch. Editing harmony retains authored
fingerings, so authors must revise diagrams when changing the musical voicing.
Diagrams do not change synthesized chord playback and contain no inferred tuning.
They render above the chord label, using the same source-part visibility and
selection identity, with their complete extent included in collision geometry.

MusicXML import/export maps these fields to `<frame>` and its children. Source
page coordinates, size, color and special fingering presentation produce explicit
import diagnostics rather than pretending to preserve appearance. Unsupported
duplicate-string frames that do not encode a lower-fret barre endpoint are
diagnosed and omitted while retaining harmony.
All-unplayed diagrams are valid in the extension but cannot be exported as a valid
MusicXML frame, which requires at least one frame-note; export diagnoses the omission.
Unsupported harmony exported as text also diagnoses a diagram omission.

When native MNX fretboards stabilize, a versioned migration must preserve source
instrument association, absolute fret numbering, open/unplayed states, labels,
fingerings and paired barres. Keep this extension readable until an equivalent native
mapping exists; do not rename it automatically or synthesize tuning. Migration
fixtures and bidirectional round-trip tests are required before changing storage.

The schema requires `position`; the parsers additionally enforce the
`root`-or-`rawText` constraint. Rootless text does not acquire an invented root.
Authored spelling is retained; explicit transposition changes recognized root
and bass spellings while retaining unsupported suffixes.
Core splits whitespace, suffix, and slash-bass boundaries before parsing roots,
avoiding backtracking on long malformed text without imposing a text-length cap.

`resolveChordSymbol` in `@viritura/core` is the semantic authority for editor
feedback and audio. Its results are `supported`, `silent`, or `unsupported`.
It checks agreement among structured fields, `rawText`, `kindText`, and
`textOverride`; an unknown quality or contradictory/unsupported override is
not silently played as a major chord. Unsupported text remains authored data.
`NC` and `N.C.` resolve to intentional silence when not contradicted by other
fields.

For degree modifiers, `quality` and `extension` retain the base harmony and
`kindText` retains the complete suffix. For example, `Cadd79omit5/E` stores
major quality, no extension, `kindText: "add79omit5"`, and bass E. The resolver
adds only the named degrees (added seventh is minor), then removes named
omissions; `add9` and `add13` do not imply lower extensions. `Cadd6` normalizes
to major quality with extension 6. No additional schema fields are needed.
Both base and modified harmony must agree across structured and text descriptions.

Altered fifths, ninths, elevenths and thirteenths accept `b`/`#` or Unicode
flat/sharp signs, directly or in parentheses: `C7b9`, `C7#9`, `Cmaj7#11`,
and `C7(b9,#11)`. An alteration replaces that degree's natural tone; it does
not imply other extensions. Explicit additions remain additive, and an
omission removes all variants of its degree. `D7b9/F#` stores dominant quality,
extension 7, `kindText: "7b9"` and the F-sharp bass. Older documents that stored
these labels with `quality: "other"` need to be re-entered/reparsed; an explicit
unknown or contradictory structured quality is not silently promoted.

Semantic accidentals use Bravura SMuFL glyphs; literal display overrides remain
text. Unsupported symbols receive an editor-only red warning and the message
“Unsupported chord: cannot play this symbol.” This diagnostic is not persisted
as engraving color and does not appear in print preview, print, PDF, or SVG.
Unsupported and no-chord events produce no notes but still terminate the
preceding harmony.

```json
{
  "time": { "count": 4, "unit": 4 },
  "_x": {
    "viritura": {
      "chordSymbols": [
        {
          "position": { "fraction": [0, 1] },
          "root": { "step": "C" },
          "quality": "major",
          "rawText": "C"
        },
        {
          "position": { "fraction": [2, 4] },
          "rawText": "N.C."
        }
      ]
    }
  }
}
```

#### Import, paste, and export

MusicXML, MuseScore clipboard, and Finale gap-adapter imports consolidate
incoming harmony into this global collection. Equivalent harmony at the same
exact rational position is coalesced; conflicting incoming symbols keep the
topmost source part/staff and produce a warning. Grace indices distinguish
separate grace onsets. No conflicting part-local progression is retained.
Paste compares incoming sources only: it replaces destination symbols at
incoming onsets and leaves unrelated existing changes intact.

MNX serialization retains the canonical fields and authored text. PDF/SVG
export lays out the current model for the selected score definition, applying
source-part visibility and concert/written root and bass projection without
copying editor diagnostics into the output.

MuseScore StaffList clipboard harmony uses concert-pitch root and bass TPCs;
the receiving application applies destination written transposition. Unsupported
content exports with preservation warnings, using raw text or disambiguating
root/bass structure. Conversion fails if that representation would silently
change the harmony's meaning. MusicXML/MXL export projects root and bass for the
selected score view, uses standard chord kinds and degree operations where
representable, and retains unsupported harmony as text with diagnostics.

#### Derived playback

Any global chord symbols create a runtime-only **Chords** mixer lane, including
when all symbols are unsupported or silent. Its identity is
`viritura:derived:chords`, with runtime part index `score.parts.length`; it is
never serialized as a `Part` or assigned a user instrument profile. It starts
muted unless restored from `_x.viritura.mixer`, and uses the GM program 0
SoundFont piano on web and native playback.

`voiceChordSymbol` uses a fixed-register voicing: one root/slash bass at MIDI
36–47, and every semantic chord tone at MIDI 60–71, sorted and deduplicated.
The right hand includes the root unless explicitly omitted by degree 1 and
excludes a non-chord slash bass. This is
not voice-leading or an adaptive arrangement.

Click/commit auditions use the same voicing for 400 ms while transport is not
playing and respect effective mixer mute, solo, and gain. Playback includes the
lane in unselected full-score and current-view extracts regardless of visual
Hide. An explicit selection includes it only when every visible source part
is selected; partial selections exclude it, and an explicitly empty selection
includes nothing. Selection filtering does not overwrite mixer controls.

---

## Dynamic Group Extensions

Extensions on each standard `parts[].measures[].dynamics[]` object.

| Property          | Type               | Required | Description                                                |
| ----------------- | ------------------ | -------- | ---------------------------------------------------------- |
| `manualOffset`    | `[number, number]` | No       | User-authored `[dx, dy]` engraving offset in staff spaces. |
| `avoidCollisions` | boolean            | No       | Unset/true enables automatic reflow; false pins placement. |

```json
{
  "type": "gradual",
  "position": { "fraction": [0, 1] },
  "end": { "measure": "m2", "position": { "fraction": [2, 4] } },
  "wedgeType": "increasing",
  "_x": { "viritura": { "manualOffset": [0.5, -0.25] } }
}
```

## Positioned Staff Configuration Extensions

Extensions on `parts[].measures[].staffConfigs[]._x.viritura`.

### `staffLineRangeRestore`

The editor sets this boolean to `true` on the synthetic restoration event after
a bounded multi-bar staff-line edit. It carries no engraving semantics beyond
the standard MNX `staffConfigs` event. The marker lets a later “Remove selected
changes” command remove the generated boundary without deleting a pre-existing
explicit staff-line change.

---

## Part Measure Extensions

Extensions on `parts[].measures[]._x.viritura`.

### `pedals`

Array of piano pedal markings.

| Property   | Type                                                  | Required | Description                                                                        |
| ---------- | ----------------------------------------------------- | -------- | ---------------------------------------------------------------------------------- |
| `type`     | `"sustain"` \| `"sostenuto"` \| `"una-corda"`         | **Yes**  | Pedal type                                                                         |
| `position` | [RhythmicPosition](#rhythmic-position)                | **Yes**  | Start position                                                                     |
| `end`      | [MeasureRhythmicPosition](#measure-rhythmic-position) | **Yes**  | End position                                                                       |
| `style`    | `"text"` \| `"bracket"`                               | No       | Display style. `"text"` = Ped/\*, `"bracket"` = line with hooks. Default: `"text"` |
| `staff`    | integer (≥1)                                          | No       | Staff number                                                                       |
| `voice`    | string                                                | No       | Voice name                                                                         |

**SMuFL glyphs**: U+E650 (Ped), U+E655 (\*), U+E659 (Sost.)

Pedal endpoints snap to nearby event onsets using performed tuplet timing, not
nominal note durations. A named `voice` restricts snapping to that sequence.
Positions without a nearby onset retain proportional rhythmic placement.
Ottava labels use the same onset lookup; their end hooks retain proportional
placement so the line spans the written rhythmic interval.

### `harpPedals`

Full seven-pedal snapshots for a double-action harp, shared by all voices and
staves of the part. These are separate from piano `pedals` and MIDI CC64.

```json
{
  "harpPedals": [
    {
      "id": "harp-setting-1",
      "position": { "fraction": [0, 1] },
      "tuning": { "D": -1, "C": 0, "B": -1, "E": -1, "F": 0, "G": 0, "A": -1 },
      "source": "manual"
    }
  ]
}
```

`id`, `position`, and `tuning` are required. All seven tuning letters must be
present, each with alteration `-1` (flat), `0` (natural), or `1` (sharp).
Positions use non-negative integer fractions with a positive denominator;
grace positions are not supported. IDs must be unique throughout the score,
and equivalent fractions cannot define two settings in one part measure.
Optional `source` is `"manual"` (also the meaning of omission) or `"calculated"`.
Optional `staff` must reference a staff of the part and affects printing only.

Optional `placement` uses the dynamic placement values `"above"`, `"below"`,
`"between"`, or `"auto"`. Omission and `"auto"` place the marking in an
available inter-staff gap, otherwise below the associated staff. Explicit
`"between"` uses that gap when available and falls back below when it is not.
When `staff` is omitted, `"above"` uses the top staff and `"below"` the bottom
staff; an explicit `staff` makes those placements relative to that staff.
Optional `manualOffset` is a `[dx, dy]` adjustment in spatia (sp), with positive
`dy` moving up; `avoidCollisions` defaults to `true`.
In engrave mode, harp markings use the same drag and numeric offset controls
as dynamics. Dragging sets `avoidCollisions` to `false`; resetting the position
clears both fields and restores automatic placement.

Diagram order is D C B, divider, E F G A.
Bravura glyphs U+E680 (flat), U+E681 (natural), U+E682 (sharp), and U+E683
(divider) share a baseline and one-staff-space advance. Layout reuses the
positioned-annotation placement, collision, and selection geometry pipeline.
Between staves, the horizontal pedal bar is centered in the gap before manual
offsets and collision avoidance.
An automatic diagram starts at its rhythmic anchor. An immediate dynamic
without prefix or suffix text at the same position and in the same effective
above, below, or inter-staff lane moves the diagram to the right of the dynamic.
Hairpins and text-affixed dynamics do not trigger this horizontal adjustment.
If the diagram would extend past its measure's barline, including after that
adjustment, it returns to its rhythmic anchor above its associated staff.
Pinned manual placement overrides these automatic rules.

Optional `display` selects how the setting is printed:

| Value       | Printed as                                                                      |
| ----------- | ------------------------------------------------------------------------------- |
| `"diagram"` | Pedal diagram (also the meaning of omission).                                   |
| `"names"`   | All seven pedal names in foot order, feet separated: `D♭ C♮ B♭ \| E♭ F♮ G♮ A♭`. |
| `"changes"` | Only the pedals that differ from the preceding setting: `C♯ F♮`.                |

Names are upright letters followed by SMuFL accidentals. The full `"names"`
display erases underlying ink within its text frame by default. `"changes"`
compares against the latest earlier setting of the same part in written order;
repeats and jumps are not followed. It prints all seven names when there is no
earlier setting or no pedal differs, so the marking never disappears. `display`
affects printing only; the stored `tuning` is always the full snapshot.

Selecting a harp-pedal marking exposes Display (Pedal diagram, Note names,
Changes only), Placement (Automatic, Above, Between staves, Below), and Staff
controls in Notation Properties. Staff selection affects printing only, not
the part-wide pedal tuning. Automatic staff selection restores the placement
rules described above; single-staff parts omit the staff selector and the
Between staves choice unless those values are already saved.

Manual pedal editing, ranked whole-part calculation, harp-pedal glissando
playback, and red notehead mismatch overlays are implemented. Calculation
keeps tie-chain spelling coherent and respects notated sustain, and ranks complete
spelling-preserving, minimally respelled, and minimum-pedal-cost alternatives.
Auto runs in a cancellable worker; no provisional result is applied.

MusicXML `<harp-pedals>` import and export are implemented behind the
vendor-extension toggle. Export always writes full seven-pedal diagrams in
D C B E F G A order; `names` and `changes` displays export as diagrams with an
info diagnostic, because MusicXML has no pedal-name form. Import fills pedals
omitted from a partial diagram from the part's last known tuning and marks that
setting `display: "changes"`. A partial diagram whose remaining pedals are
still unknown never becomes a snapshot: it is kept as staff text and reported
with a `musicxml-harp-pedals` diagnostic. Diagrams on a staff clamped away as
empty move to the last remaining staff, and duplicate diagrams at one instant
merge.

Bounded-region restoration remains planned.
See [the harp plan](../plans/harp-support.md).

### Positioned text (`text[]`)

Staff text expressions and performance directions use native MNX
`part-measure.text[]` items. The retired `_x.viritura.expressions` array is no
longer read; documents containing it fail validation.

Staff-text selection addresses the item in its source part measure, even when
the item has its own MNX `id` or is displayed on a projected staff. The authored
`id` is preserved in the score.

The native `type` defaults to `"general"` and may be `"expression"`. Expression
text remains a separate object from dynamics; layout may place matching
expression text inline with a dynamic at the same rhythmic position, but no
stored link is created. Viritura presentation metadata lives under each item's
`_x.viritura`; run styles live under each text chunk's `_x.viritura.style`
(and `smuflStyle` for SMuFL chunks).

| Property                                                                           | Type                                   | Required | Description                                        |
| ---------------------------------------------------------------------------------- | -------------------------------------- | -------- | -------------------------------------------------- |
| `text`                                                                             | MNX formatted text                     | **Yes**  | Text and SMuFL chunks (e.g. "dolce", "rit.")       |
| `type`                                                                             | `"general"` \| `"expression"`          | No       | MNX text type. Default: `"general"`                |
| `position`                                                                         | [RhythmicPosition](#rhythmic-position) | No       | Rhythmic position. Default: measure start          |
| `placement`                                                                        | `"above"` \| `"below"` \| `"auto"`     | No       | Position relative to staff; `"auto"` renders below |
| `staff`                                                                            | integer (≥1)                           | No       | Staff number                                       |
| `voice`                                                                            | string                                 | No       | Voice name                                         |
| `_x.viritura.frame`                                                                | object                                 | No       | Optional rectangular presentation; see below       |
| `_x.viritura.pagePosition`                                                         | object                                 | No       | Page-frame restoration geometry                    |
| `_x.viritura.manualOffset`                                                         | [dx, dy] in sp                         | No       | Manual offset after automatic placement            |
| `_x.viritura.avoidCollisions`                                                      | boolean                                | No       | `false` pins manually placed text. Default: `true` |
| Below-staff text defaults to italic serif; above-staff text uses upright serif.    |
| Rich-text run styles remain available inside either a plain expression or a frame. |

`frame` shares the page-frame presentation vocabulary, but its width, when
specified, is `{ "unit": "staffSpaces", "value": <positive number> }`.
Page-column fractional widths are not supported for staff text. Omit width for
natural-width text; set it to wrap words to the frame's inner width. Height is
automatic and authored newlines are retained. A word wider than the inner width
overflows without splitting.

Optional `padding` is a nonnegative staff-space value. `border` is `"none"`
(default) or `"solid"`; `horizontalAlignment` is `"left"`, `"center"`, or `"right"`
around the rhythmic anchor. Omission preserves automatic alignment: left at
notes, right for end-of-measure instructions. `paragraphJustification` is
`"left"` (default), `"center"`, `"right"`, or `"justify"`.
Optional boolean `eraseBackground` has the same intent and default as on page
frames: `true` erases underlying ink within the rectangle including padding;
absent or `false` leaves it intact. No color is persisted. Erasing staff frames
paint above musical ink, including barlines emitted later in layout, and below
page furniture. Canvas caches and retained Horizon frames preserve this layering.

The frame stays music-relative in paged and Horizon views; it does not become
page furniture. Existing `manualOffset` (+x right, +y up) and `avoidCollisions`
continue to apply. Selection and automatic placement use the full rectangle,
including padding. With `frame` absent, single-line rendering is unchanged;
authored newlines use the same automatic-height block layout without wrapping.
No fixed height, page locator, or new staff/system scope is introduced.

In Write mode, create ordinary staff text in the Text palette. Select it and use
Properties to set **Fixed width (sp)**, padding, border, alignment,
paragraph justification, and **Erase background** alongside the multiline rich-text editor.
An empty width means natural (auto) width; a number enables wrapping to that fixed
width. Enter and pasted line breaks are retained. Paragraph center/right alignment
also works on shorter authored lines at natural width; **Justify** is offered only
with a fixed width, and leaves the last line of each paragraph unstretched.
The glyph picker opens from **Insert notation glyph** and preserves named glyph runs.
**Reset frame** removes only presentation, preserving text and musical attachment.

```json
{
  "type": "expression",
  "text": [{ "text": "Play freely\nThen resume the pulse", "_x": { "viritura": { "style": { "weight": "bold" } } } }],
  "position": { "fraction": [0, 1] },
  "placement": "above",
  "_x": {
    "viritura": {
      "frame": {
        "width": { "unit": "staffSpaces", "value": 20 },
        "padding": 0.5,
        "border": "solid",
        "paragraphJustification": "center"
      }
    }
  }
}
```

Text attached grammatically to a dynamic uses the standard dynamic-group
`prefix`/`suffix` fields instead of a text-expression extension.

### `condensingOverride`

User-specified override for a part measure on a condensed staff. The mode
overrides replace the auto-computed mode; `stemmedSolo` changes how solo notes
are engraved without changing that mode (see
[Condensing & Instrument Doubling](./condensing-and-doubling.md)).

This is the currently supported whole-measure representation. A
position-bearing, layout-staff-scoped replacement is planned in
[Condensing & Instrument Doubling](condensing-and-doubling.md#position-bearing-condensing-changes);
it is not yet part of the extension schema. Existing overrides must remain
readable and retain their behavior during migration.

| Value         | Meaning                                                                           |
| ------------- | --------------------------------------------------------------------------------- |
| `unison`      | Force **a2** rendering even if pitches/markings differ                            |
| `solo1`       | Render only source 1 ("1." label); source 2 stays silent on the condensed staff   |
| `solo2`       | Render only source 2 ("2." label)                                                 |
| `amalgamate`  | Force chord amalgamation even if markings differ                                  |
| `divisi`      | Force split-stem divisi even if pitches/markings would amalgamate                 |
| `stemmedSolo` | Keep automatic condensing, but use stem direction instead of a solo player number |

Set `stemmedSolo` on the first source's part measure of a two-player condensed
staff. It engraves solo notes for the first player stem-up and solo notes for
the second player stem-down, with the other player's rests visible. This
works in full solo measures and in passages with a solo/unison handoff.
Explicit stem directions still take precedence. Shared notes still use a
single stem, and “a 2” markings and instrument names remain visible.
The override does not affect the players' separate parts.

### `condensingLabels`

Display overrides for labels the engraver generates on a shared staff, such as
"a 2", "1.", "+2", "div." or the framed instrument name shown when one player
of a mixed-instrument staff enters. The music and the condensing decision are
unchanged; only the printed label is replaced or hidden.

Each label belongs to one source part measure:

- An entry label belongs to the measure whose condensing state it announces.
  A solo label belongs to the soloing part; every other entry label belongs to
  the staff's first source part. When an "a 2" is drawn early, at a unison
  onset in the previous bar, it still belongs to the measure it announces.
- A mid-measure unison label ("a 2" where players join) belongs to the first
  source part.

| Property | Type                | Required | Description                                         |
| -------- | ------------------- | -------- | --------------------------------------------------- |
| `slot`   | `entry` \| `unison` | **Yes**  | Which generated label the entry overrides.          |
| `text`   | string              | No       | Literal text replacing the generated text.          |
| `hidden` | boolean             | No       | `true` hides the label. Absent or `false` shows it. |

At most one entry per slot is allowed in a part measure. Empty text keeps the
generated text. An override that does not match a generated label has no
effect, so it is harmless when later edits change the condensing decision.

```json
{
  "_x": {
    "viritura": {
      "condensingLabels": [
        { "slot": "entry", "text": "unis." },
        { "slot": "unison", "hidden": true }
      ]
    }
  }
}
```

Rendered labels use the selection address
`p{part}/m{measure}/expr-condlabel-{slot}`, so selecting a label edits its
override in the Notation Properties panel and deleting it sets `hidden`.

### `groupingDisplayOverrides`

Array of per-staff grouping-display occurrence overrides for this part
measure. Each entry targets one staff and forces that staff's meter to the
named mode — presentation only, never the semantic `beatStructure`. This is
the highest-precedence input to the [Grouping Display](#grouping-display)
cascade.

| Property          | Type                                     | Required | Description                            |
| ----------------- | ---------------------------------------- | -------- | -------------------------------------- |
| `staff`           | integer (≥1)                             | **Yes**  | 1-based staff number within this part. |
| `groupingDisplay` | `standard` \| `additive` \| `annotation` | **Yes**  | Forced grouping-display mode.          |

```json
{
  "_x": {
    "viritura": {
      "groupingDisplayOverrides": [{ "staff": 1, "groupingDisplay": "standard" }]
    }
  }
}
```

A grand-staff piano part might author its own irregular grouping globally
(via `time._x.viritura.groupingDisplay`) but want only the upper staff to
show the annotation — this override lets one staff opt out (or in)
independently of its sibling staves.

### `staffMeters`

Array of per-staff synchronous local meter changes/resets, effective from
this measure onward until changed or reset again — declarations inherit
exactly like `time` on a global measure. A staff-local meter lets one staff
of a part notate its own time signature while every staff's barlines stay
locked to the shared global measure grid; **non-aligning/independent
polymeter is explicitly out of scope**. Each entry is a union: either sets a
staff-local meter and its synchronization mode, or resets the staff back to
following the global meter.

**Set** (`{staff, meter, synchronization}`):

| Property          | Type                             | Required | Description                                                             |
| ----------------- | -------------------------------- | -------- | ----------------------------------------------------------------------- |
| `staff`           | integer (≥1)                     | **Yes**  | 1-based staff number within this part.                                  |
| `meter`           | `{count, unit, beatStructure?}`  | **Yes**  | The staff-local meter. Same shape/rules as an MNX `time` signature.     |
| `synchronization` | `sharedDuration` \| `fitMeasure` | **Yes**  | How this staff's measure duration relates to the shared global measure. |

**Reset** (`{staff, useGlobal: true}`):

| Property    | Type         | Required | Description                                            |
| ----------- | ------------ | -------- | ------------------------------------------------------ |
| `staff`     | integer (≥1) | **Yes**  | 1-based staff number within this part.                 |
| `useGlobal` | `true`       | **Yes**  | Marks this entry as a reset rather than a declaration. |

**Synchronization modes:**

- `sharedDuration` — the staff-local meter's measure duration
  (`count * 4 / unit` quarter-note-equivalent beats) must equal the global
  measure's duration exactly. Ordinary written note durations need no
  scaling; e.g. local 6/8 (6·4/8 = 3 beats) over global 3/4 (3·4/4 = 3 beats).
  Validated strictly — an unequal duration is a semantic error, not merely a
  presentation choice.
- `fitMeasure` — one complete staff-local measure maps onto one complete
  global measure by a derived exact ratio (`global measure duration / local
measure duration`, kept as an exact rational fraction). E.g. local 6/8 (two
  dotted-quarter pulses, 3 beats) over global 2/4 (two quarter-note pulses,
  2 beats) derives ratio 2/3; local 12/8 (4 beats × 3, 6 beats) over global
  4/4 (4 beats) derives the same 2/3 ratio. The staff's own conventional note
  values and beat structure are unaffected — only spacing and playback
  positions are scaled by the ratio so the staff's pulses land under the
  correct global beat columns.

```json
{
  "_x": {
    "viritura": {
      "staffMeters": [{ "staff": 2, "meter": { "count": 6, "unit": 8 }, "synchronization": "fitMeasure" }]
    }
  }
}
```

Resetting staff 2 back to the global meter on a later measure:

```json
{ "_x": { "viritura": { "staffMeters": [{ "staff": 2, "useGlobal": true }] } } }
```

Declarations inherit per staff independently: setting staff 2's meter does
not disturb staff 1, and a later measure with no `staffMeters` entry for
staff 2 keeps that staff's most recently declared meter (or the global meter,
if never declared or already reset).

### `instrumentChanges` (provisional)

Ordered list of `instrument-change` entries that change the active
instrument, the active transposition, or both, from `position` (a
[rhythmic position](#rhythmic-position); absent means the start of the
measure). Each entry must set `instrument`, `transposition`, or both:

| Entry                            | Meaning                                                                                                      |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `instrument` only                | Switch to that key in the part's `instruments`; transposition resets to that instrument's default.           |
| `transposition` only             | Keep the instrument, change its transposition (horn/trumpet crooks, rotary change). No `instruments` needed. |
| `instrument` and `transposition` | Switch instrument with an explicit transposition overriding its default.                                     |

A zero interval (`{ "halfSteps": 0, "staffDistance": 0 }`) returns to concert
pitch. Changes persist until the next change and apply from their own
position onward; ties, slurs, and hairpins are not expected to cross them.
The optional `instruction` carries the authored change text
(`{ "text": "muta in Picc." }`) or `{ "hidden": true }` to suppress the default
label. Positions must be unique within a measure, and `instrument` must name
a key in the part's `instruments`.

The independent optional `reminder` uses the same `{ text?, hidden? }`
shape. Absence or `{}` inherits house-style visibility with automatic text;
`{ "hidden": true }` explicitly suppresses it and `{ "hidden": false }`
explicitly shows it. Root `_x.viritura.instrumentChangeStyle` sets the
score-wide `showChangeLabel` and `showAdvanceReminder` defaults (both true
when omitted). **Engrave → House Style → Instrument Changes** edits these
defaults. Change-point labels use the same visibility inheritance rule.
Neither its custom text nor its visibility changes the `instruction` label
at the declaration. Automatic advance reminders use `To ` followed by the active
instrument's `shortName` (or its automatic abbreviation). At the change itself,
the label uses the full instrument name without `To `. When switching
instruments they do not add the tuning, for example `To E.Hn.` and `English Horn`.
When the same instrument changes tuning, they include the new key, for
example `To Cl in A` and `Clarinet in A`. Keyed catalog variants of the same
instrument count as one instrument; register-qualified IDs such as bass
clarinet remain distinct.
Authored label text is preserved. The initial label, system names, and
frontmatter retain meaningful tuning information. An instrument's default
octave transposition is implicit in its name, so a piccolo label reads `Picc.`
rather than `Picc. in C (sounds C5 for written C4)`. Unusual octave-distinct
tunings of the same instrument remain distinguishable; their labels use
sounding pitch for written C, not numeric MNX interval counts.
Generated labels participate in the same text-expression collision rules as
authored directions, including on multimeasure rests. In-score instrument
labels and advance reminders erase underlying ink, including barlines, by default.

An enabled reminder automatically attaches **just after the last preceding
sounding notehead**, so the player can use the following rest. It stays
attached to that note, never to a preceding or following rest or barline.
Rests and invisible spaces are not sounding anchors. All voices and staves
are considered, including tied continuations, dotted notes, and tuplets.
The note anchor can be fractional and in an earlier measure; it never
moves the authored bar-start declaration or changes the instrument timeline.
If no previous sounding note exists, or its release leaves no gap before
the change (including a tie sounding across it), the reminder is omitted:
there is no valid advance anchor. Grace-only material does not establish
an independent notated release anchor. Excerpts show a reminder only when
its original anchor measure is included; they do not invent a new position.

```json
{
  "_x": {
    "viritura": {
      "instrumentChanges": [{ "instrument": "picc", "instruction": { "text": "muta in Picc." } }]
    }
  }
}
```

```json
{
  "_x": {
    "viritura": {
      "instrumentChanges": [
        {
          "transposition": { "interval": { "halfSteps": 9, "staffDistance": 5 } },
          "instruction": { "text": "in Es" }
        }
      ]
    }
  }
}
```

The decoded TypeScript field is `PartMeasure.instrumentChanges`;
`resolveActiveInstrument(part, measureIndex, position)` and
`listInstrumentChanges(part)` in `@viritura/core` resolve the active
instrument and transposition at any point.

Engraving currently supports **bar-start changes only**. The provisional
schema and TypeScript resolver can preserve nonzero fractions for future
support, but full Rust parsing and measure-patch promotion reject them with
an explicit unsupported-instrument-change error rather than drawing
incorrect written pitches. Omitted positions and zero-numerator fractions
with positive denominators are supported.

#### Editing bar-start changes

Select a single bar in one source part (or a note in that bar), then choose
**Change instrument or tuning** from **Edit**, the score's
context menu, or the Jump Bar. These commands insert or edit the change at
the **start** of the selected bar; they do not transpose the sounding notes
or replace the whole part. Changes persist until another declaration.

The single wide dialog opens with the instrument and tuning active at the
selected bar, preserving inherited custom tuning. Selecting an instrument
applies its catalog-default transposition and clefs.
Its optional **Customize tuning** section offers
instrument-aware presets and exact sounding pitch/octave controls before
applying the instrument and tuning together in one score update. Selecting
a different instrument resets tuning to that instrument's default;
**Use instrument default** removes a custom override. Reopening an existing
override preserves it and opens the tuning section.
The shared instrument picker offers one default-first choice for tuning
variants: **Trumpet** defaults to B-flat and **Clarinet** to B-flat, with C
trumpet and A clarinet available through tuning customization instead of
separate picker rows. Horn and cornet likewise use key-free picker labels.
Register-distinct instruments such as piccolo clarinet, bass clarinet, and
the saxophone sizes remain separate choices. Existing MusicXML sound IDs,
including tuning-specific identities, remain valid and are not rewritten
merely by opening the picker.
Editing tuning or printed labels keeps instrument identity and clefs unless
another instrument is explicitly selected or its catalog defaults restored.
Tuning can override the default, including an explicit zero interval. The sign
convention is MNX's **concert-to-written** interval: B-flat clarinet is
`+2` semitones / `+1` staff step; piccolo is `-12` / `-7`.
The controls present this musically as the sounding pitch corresponding to
written C, with its octave and accidental, rather than asking for semitone
and staff-step counts; MNX intervals remain the stored representation.
The dialog uses the standard wide-dialog header and offers **Use house style /
Show / Hide** for each label, plus independent custom text. Preset names omit
the exact sounding octave suffix and mark the catalog default with a badge;
register distinctions such as horn alto/basso remain in the preset names.
The sounding-pitch menu offers common natural, sharp, and flat spellings,
preserving a current uncommon spelling without listing all uncommon options.
Side-by-side **Concert pitch** and **Written pitch** previews engrave the
same sounding notes through the score renderer with the selected interval,
clef, and key-flip threshold. Pure-octave written preference is deliberately
omitted from the concert-preview score so the comparison remains literal.
Reopening the dialog offers **Remove change**, which removes the entire
bar-start declaration while preserving later-positioned declarations.

The command applies to the part, including all its staves, not just the
clicked staff. Instrument choices must keep the same staff count and be
pitched instruments. Percussion-map swaps and changes of staff count need
separate source parts; this extension does not define per-instrument kits.
Changing instrument also sets the catalog's clefs and staff-line counts at
the bar start, preserving later-positioned staff changes. A clef is inserted
only when it differs from the clef already in effect on that staff, so
flute/piccolo changes do not repeat the treble clef. Removing a change
restores the previous instrument's catalog defaults without redundant clefs.

Setup's **Change instrument** still replaces the starting instrument for the
whole part; its **Customize tuning** section edits the starting transposition.
Catalog-default tuning is summarized before opening those optional controls.
These
edits preserve later instrument definitions and timed changes, including
later returns to the old starting instrument.

Written-pitch layout uses the active transposition for notes, accidentals,
key signatures, and harmony. Concert-pitch layout
keeps sounding notation unless the active instrument prefers written pitches
(for example piccolo). Authored/automatic change instructions participate in
normal annotation placement; hidden instructions do not print. A change also
breaks a multimeasure rest so it remains visible.
An enabled reminder's anchor also interrupts a multimeasure-rest group.
Both labels use the normal centralized expression annotation, spacing,
collision, and rendering paths.

When a part actually uses multiple instrument identities or tunings, its
automatic staff names show only the instrument and tuning **active at the
first bar of that system**: full names on the first system and abbreviated
names on later systems. Changes later in the system do not alter its staff
label. Frontmatter lists **all required states** in first-use order.
Returning to the same instrument and interval does
not repeat its entry; unused instrument definitions and unchanged-state
reminders do not add entries. Different octave tunings of the same instrument
remain distinct:
B-flat horn uses **alto** / **basso**, and E-flat clarinet uses
**piccolo** / **alto**. Other octave-distinct tunings state the sounding
pitch for written C4; the default octave transposition of a different
instrument needs no such explanation. Explicit author-supplied layout labels
remain intact.
Nontransposing instruments likewise omit a derived `in C` suffix when using
their default tuning, so a piccolo/flute player's header reads `Piccolo` and
`Flute`. Authored names and nondefault or octave-distinct tunings remain intact.

Extracted parts use the same required-state list in the boxed instrument
header on the first page, including a dedicated title page. Automatic
player numbers appear on every line. The frame fits the widest line and
the complete text stack, with space reserved above the first music system.
Explicitly renamed score definitions and work-title metadata remain intact.

Such a part also prints its initial short name and tuning above its first
bar, independent of concert/written display. A first-bar instrument or
transposition declaration supplies that bar's instruction instead, avoiding
a duplicate automatic initial label. Parts without actual state changes
retain their existing labels and do not acquire an initial instruction.
These rules apply to direct part/full-score layout and MNX layout paths;
they do not alter sounding notes, stored instrument state, or playback.

Editing an instrument/transposition timeline revalidates cached layout
throughout the displayed part, including subsequent systems. Local-bar
cache shortcuts apply only while the timeline is unchanged; inserting,
editing, or removing a declaration must update later written pitches and
signatures without requiring a view-mode switch.

Playback preloads the instruments used by the part and routes each note to
the active sound at its authored position, including seeks and repeat
playback. Transposition-only changes never shift sounding MIDI pitches.
The initial instrument retains its authored sound-profile source assignment;
later instrument switches use the profile's defaults for that instrument.
Entry and selected-note previews also use the active instrument and sounding
pitch. Parts with timed instrument switches currently use browser SoundFont
playback instead of native/VST playback, with an explicit notification.

---

## Event Markings Extensions

Extensions on `event.markings._x.viritura`. These are articulation-like markings that apply to individual notes/rests.

> **Note (MNX v15):** `fermata` is now a native MNX field at the event level
> (`event.fermata`), no longer under `markings._x.viritura`. See the MNX
> spec — `fermata-symbol` and `fermata-duration` are independent enums.

### `staccatissimoWedge`

Staccatissimo wedge articulation variant (SMuFL `articStaccatissimoWedge`). MNX
has native `staccatissimo`, but not the wedge glyph variant.

| Property | Type                               | Required | Description                                |
| -------- | ---------------------------------- | -------- | ------------------------------------------ |
| `orient` | `"above"` \| `"below"` \| `"auto"` | No       | Vertical orientation relative to the staff |

### `trill`

A trill marking, optionally followed by a wavy extension line. The initial
symbol is shown by default. Set `showSymbol` to `false` when preserving an
extension-only line. The target can be the trill event itself with
`targetEdge: "end"` to span the written duration of one note.

| Property               | Type                 | Required | Description                                                  |
| ---------------------- | -------------------- | -------- | ------------------------------------------------------------ |
| `accidental`           | `-1` \| `0` \| `1`   | No       | Auxiliary note accidental: -1 = flat, 0 = natural, 1 = sharp |
| `showSymbol`           | boolean              | No       | Whether to show the initial trill symbol; defaults to `true` |
| `extension.target`     | string               | No       | Event ID whose rhythmic edge anchors the line end            |
| `extension.targetEdge` | `"start"` \| `"end"` | No       | Target event edge; defaults to `"start"`                     |

**SMuFL glyphs**: U+E566 (ornamentTrill) and U+EAA4 (wiggleTrill). Extension
rendering uses the active engraving font rather than preserving a
source-application font choice. In the editor, the extension is a selectable
spanner whose end handle snaps to the start or end edge of note events.

### `ornaments`

Array of ornament type strings. Each renders its corresponding SMuFL glyph above the note.

**Values**: `"turn"`, `"invertedTurn"`, `"mordent"`, `"invertedMordent"`, `"shortTrill"`, `"trillMordent"`, `"delayedTurn"`, `"schleifer"`

**SMuFL glyphs**: U+E567–U+E56F (ornament range)

```json
{
  "markings": {
    "_x": {
      "viritura": {
        "ornaments": ["mordent"]
      }
    }
  }
}
```

### `fingerings`

Array of fingering annotations on a note.

| Property | Type          | Required | Description                                              |
| -------- | ------------- | -------- | -------------------------------------------------------- |
| `finger` | integer (0–5) | **Yes**  | Finger number: 0 = thumb/open, 1–5 = index through pinky |

**SMuFL glyphs**: U+ED10–U+ED15 (fingering digits)

---

## Slash Notehead Extensions

Slash noteheads always sit at the staff center, regardless of stored pitch,
clef, transposition, or staff line count. They do not show pitch accidentals.
The inspector's **Slash notation** control writes
`notes[].notehead._x.viritura.slashNotation`:

- `rhythm` (default): keep stems and written attacks; realize the active chord
  with the part's instrument. A chord change releases the previous voicing
  without adding an unwritten attack.
- `free`: hide stems, flags, beams, and duration dots; generate accompaniment
  only within that slash event's duration. Piano uses short quarter-note comping,
  guitar strums the full tuned chord shape in an eighth-note strumming pattern
  chosen per part from the filename seed (upstrokes sound only the top four
  strings), and bass uses quarter-note walking tones
  with chromatic approaches to the next chord.

Harmony is the score-wide concert-pitch progression and carries across bars
until changed or cancelled by NC. Generated notes are playback-only and never
replace the authored slash pitches. Ordinary notes and rests remain unchanged.
Percussion kit slashes retain their existing mapped playback.

Guitar shapes use native part-measure `stringConfigs[].config.strings`, including
inherited and positioned tuning changes, or standard six-string guitar tuning
when no tuning is provided. Shapes use open/muted strings and a four-fret hand
position, honor slash basses, and prioritize thirds and sevenths. Bass uses the
provided tuning or standard four-string bass tuning.

The document filename (without its directory) seeds repeatable walking-tone and approach choices in browser playback, native playback, MIDI export, and audio export.
Unnamed scores use a stable fallback. Playback patterns are instrument defaults,
not saved styles; regeneration controls and style customization are deferred.
The independent global Chords lane remains sustained piano and can be unmuted
in the mixer.

## Event Extensions

Extensions on `event._x.viritura` (on the event object itself, not inside markings).

### `glissandos`

Array of glissando/portamento lines connecting this event to target events.

New lines created in the editor default to wavy for glissando and straight for
portamento. Outside a shared repeat, the editor orders selected endpoints by
musical time. When both endpoints are in the same repeated section, selection
order determines the direction: select the source first and the target second.
This applies to both multi-selections and two-note ranges.

Repeat-return lines extend to just before the repeat-end barline, projecting
the target pitch from the source staff. At the target, the incoming repeat
fragment is omitted when a forward glissando already reaches that note, so
the two playback paths do not produce duplicate engraved approaches.

Copy/paste and repeat assign fresh IDs to both endpoints and retarget each copied
line to the copied target, including across selected staves and voices. Lines
whose targets are outside the copied selection are omitted from the pasted events.

| Property       | Type                                                               | Required | Description                                                                                               |
| -------------- | ------------------------------------------------------------------ | -------- | --------------------------------------------------------------------------------------------------------- |
| `target`       | string                                                             | **Yes**  | ID of the target event                                                                                    |
| `kind`         | `"glissando"` \| `"portamento"`                                    | No       | Semantic kind, independent of its label. Default: glissando                                               |
| `style`        | `"straight"` \| `"wavy"`                                           | No       | Line style. Default: `"straight"`                                                                         |
| `playbackType` | `"chromatic"` \| `"diatonic"` \| `"pitch-bend"` \| `"harp-pedals"` | No       | Default: harp pedals for active harp glissandos, diatonic for other glissandos, pitch bend for portamento |
| `text`         | string                                                             | No       | Optional text label (e.g. "gliss.", "port.")                                                              |
| `showText`     | boolean                                                            | No       | Whether to display the label. Default: `true`                                                             |

Playback runs from the source onset to the target onset. Chromatic playback
visits every intermediate semitone; diatonic playback follows the source key
signature. The inspector offers harp-pedal playback instead of diatonic playback
on active harp parts; other instruments offer diatonic playback instead of harp
pedals. Existing explicit settings remain unchanged, with an instrument-inappropriate
choice shown as a disabled saved setting until another playback type is chosen.
Harp-pedal playback walks the physical spelled strings between
matching note indices and resolves each interior attack against the pedal
setting at that score position. Distinct enharmonic strings remain distinct
attacks. Chromatic and diatonic chord endpoints pair notes in ascending pitch
order, reusing the highest target note if the source chord has more notes.
Transitions use an isolated lane per source note, so other voices are not
detuned or released.
A line from a repeat-end measure to the matching repeat-start downbeat plays
only on passes that take that repeat. The final pass retains ordinary source-note
playback. An earlier entry source and the repeat-return source can target the same
downbeat without duplicating its attack. The repeat-return engraving extends its
outgoing fragment to just before the repeat-end barline, projecting the target
pitch. It adds a short incoming fragment before the repeat-start downbeat only
when no forward glissando already reaches that note. The fragments continue
across system breaks and horizon chunks.
Other playback jumps are not crossed. Missing, unsupported backward, simultaneous,
percussion, or unsupported harp-pedal endpoints produce a playback diagnostic.
Unknown harp tuning preserves the authored endpoints without inventing interior
pitches. Text visibility and line style do not affect sound.
Repeated lines between the same endpoints with the same effective playback type
play once. Adding a line to an existing endpoint pair updates that line instead
of adding a duplicate, preserving playback settings not explicitly changed.

The line inspector exposes the playback type for both glissando and portamento.
Desktop native/Lua playback does not yet support these transitions; parts with
glissando-family lines use browser SoundFont playback with a notification.

```json
{
  "id": "ev1",
  "duration": { "base": "quarter" },
  "_x": {
    "viritura": {
      "glissandos": [{ "target": "ev2", "style": "straight" }]
    }
  },
  "notes": [{ "pitch": { "step": "C", "octave": 4 } }]
}
```

---

## Slur Extensions

Extensions on a slur object, i.e. an entry of `event.slurs[]._x.viritura`.

### `shape`

Per-handle bezier overrides for engrave-mode handle drags. Each field is a
`[dx, dy]` delta in spatia (sp) applied on top of the engine-computed point
for that handle, so manual adjustments **compose** with automatic collision
avoidance (re-running layout still respects the user's tweak as an additive
offset rather than an absolute position).

| Property | Type               | Required | Description                      |
| -------- | ------------------ | -------- | -------------------------------- |
| `p0`     | `[number, number]` | No       | Start endpoint delta in sp       |
| `p1`     | `[number, number]` | No       | First control point delta in sp  |
| `p2`     | `[number, number]` | No       | Second control point delta in sp |
| `p3`     | `[number, number]` | No       | End endpoint delta in sp         |

```json
{
  "target": "ev3",
  "_x": {
    "viritura": {
      "shape": {
        "p1": [0.0, -0.8],
        "p2": [0.0, -0.8]
      }
    }
  }
}
```

The engine surfaces the _computed_ spine bezier (post-overrides) as part of
the display list (`SlurGeometry`), which engrave mode reads to paint drag
handles and to hit-test edits without re-decoding the painted crescent.

---

## Kit Component Extensions

Extensions on `parts[].kit[]._x.viritura` (on a drum-kit component).

### `drumKit`

An optional GS drum-kit program (0 through 127) overriding the percussion
part's default kit for this component's sound.

```json
{
  "id": "kc-hh",
  "name": "Hi-Hat",
  "sound": "hihat-closed",
  "staffPosition": 5,
  "_x": {
    "viritura": {
      "drumKit": 49
    }
  }
}
```

---

## Shared Types

### Rhythmic Position

A position within a measure expressed as a fraction.

```json
{ "fraction": [0, 1] }
```

`[0, 1]` = start of measure, `[1, 4]` = beat 2 in 4/4 time, `[3, 4]` = beat 4.

### Measure Rhythmic Position

A rhythmic position that references a specific measure by ID.

```json
{
  "measure": "m2",
  "position": { "fraction": [2, 4] }
}
```

### Chord Root

A note name with optional chromatic alteration.

```json
{ "step": "F", "alter": 1 }
```

`step` is one of: A, B, C, D, E, F, G. `alter` is semitones: -1 = flat, 1 = sharp.

### Chord Quality

One of: `"major"`, `"minor"`, `"dominant"`, `"diminished"`, `"augmented"`, `"half-diminished"`, `"minor-major"`, `"power"`, `"suspended2"`, `"suspended4"`

---

## Rationale

These features are universally supported by major notation software (industry-standard engravers, Finale, Sibelius) but are not yet part of the MNX specification. Rather than inventing a proprietary format or polluting the MNX namespace with non-standard properties, we use the `_x` vendor extension mechanism that the MNX spec explicitly provides for this purpose.

If and when the W3C MNX group adds these features to the specification, we will migrate from `_x.viritura` to the standard properties.
