# Page Layout: Spacing & Pagination

> **Reference / spec.** Describes the shipped layout algorithms — horizontal
> note spacing, vertical system spacing & justification, the first-fit page
> packer, and the page-turn-aware pagination DP. Forward-looking / not-yet-built
> ideas are collected under [Deferred work](#deferred-work).

All layout geometry is computed in the Rust engine
([`engine/viritura-engine/src/layout/`](../../engine/viritura-engine/src/layout))
and handed to the TypeScript renderer as absolute coordinates. The browser
only paints; it never decides where anything goes. Three independent passes
turn a measure stream into placed systems on pages:

1. **Horizontal spacing** — assign every note/rest an x-position within its
   measure (a power-law duration spring + rigid collision struts), then justify
   each system to the page width.
2. **Vertical spacing** — compute each system's height, stack systems on a page,
   and justify the stack to fill the page (or leave it ragged on the last page).
3. **Pagination** — decide which systems begin each page. The default is a
   greedy first-fit packer; **parts** can opt into a page-turn-aware dynamic
   program that chooses page starts so physical turns land in rests.

```mermaid
flowchart TB
    M[measures + events] --> H[Horizontal spacing<br/>power-law spring + struts]
    H --> SH[system breaker<br/>→ system heights + ranges]
    SH --> PT{page-turn<br/>enabled?}
    PT -- "part, opted-in" --> DP[Page-turn DP<br/>choose page starts]
    PT -- "default / full score" --> GP[greedy first-fit packer]
    DP -- forced_page_starts --> GP
    GP --> VJ[Vertical justification<br/>stack + spread systems]
    VJ --> DL[DisplayList: placed systems]
```

Units: lengths are in **staff spaces** (`sp`) at config time and multiplied by
`config.sp` (pixels-per-staff-space) to reach device pixels. Where this document
says "7.0 sp" it means seven staff spaces.

### Responsive reader pairing

The device-only Reader controls keep Navigation visible but disabled in
two-column mode, which always uses screen turns. Returning to one column restores
the saved navigation preference. Cover page offers Auto (default), On, and Off.
Auto shows the first page alone only when the current reflowed layout has a
separate non-music page before the music; it does not copy the publisher's paper
layout. On always shows the first page alone; Off pairs pages from the start.
These controls change screen pairing, not the score or its title-page policy.
Staff size, spacing, and viewport changes reflow the music, so Auto follows the
new result. Painting, hit testing, screen turns, and the playhead share this parity.
One-column vertical scrolling keeps the score horizontally centered in the
reading area, including during dragging and playback following.

Write and Click score controls reveal when the pointer approaches the bottom
edge, or when a touch user taps nearby. The first reveal tap does not activate
the score underneath; tapping elsewhere hides the controls. Open settings and
keyboard-focused controls remain accessible. Click's transport stays independent
of this reveal behavior, including during playback.

Browser fullscreen is available only in Click, from its top navigation.
With Focus in fullscreen enabled, it hides the app header, activity bar,
toolbars, and side panels without discarding panel state. The revealed status
bar's exit button or the browser's Escape action exits focused fullscreen.
Unsupported hosts disable the toggle, and rejected requests report an error.
Click playback still hides app chrome automatically without requiring fullscreen.
During a take, only fullscreen remains in the revealed status bar; score-view
settings return on Stop.

In Responsive screen-turn modes, the reader automatically reduces the
score-derived staff size when measured page overflow would clip notation. An
explicit reader staff-size override disables that fitting. Screen turns remain
vertically fixed when the current screen fits; if either column overflows, the
reader can pan vertically only within that screen's expanded frame.

### Instrument labels in imported print layouts

When a multi-part score uses part-name references but omits them from later
authored system layouts, missing staff references use automatic part names:
full names on the first system and abbreviations on subsequent systems.
This also names an otherwise unlabeled staff in the labeled score. Labels
repeat on every system, including systems sharing a page. Explicit label
text, references, and instrument-name display settings remain authoritative;
a score with only literal labels, an unlabeled score, or a single-part layout
does not opt into this fallback. Named groups retain their authored balance of
group and staff labels instead of acquiring automatic names on unnamed staves.

---

Horizon ignores print system and page breaks and uses the score-level staff
layout for continuous scrolling. Staff changes that target an overridden
page or system layout stay in Page mode when Horizon uses the score-level
layout. Staff changes to the score-level layout retain their authored ranges
without forcing a row break. When an excerpt or a score without a score-level
layout needs authored layouts, compatible adjacent ranges still share a row.
Incompatible staff layouts and changes in physical staff count can require
separate rows.

The renderer can partition a continuous system into retained chunks. These
seams are not musical system breaks: an ottava
crossing one keeps a single label, continuous dashed line, and final endpoint
hook. Cross-chunk ottavas use the same collision-aware geometry as an unchunked
staff and are included in the overlay on both full and retained patch frames.

Paged ottavas use that same geometry separately on each system, clearing the
notes and stems in each fragment. Only the first fragment has a label and only
the final fragment has an endpoint hook. Each fragment retains its source
element ID and selectable bounds, including when a layout changes staff order.
Paged render identities include authored ottava ranges so a placement or
endpoint edit cannot reuse stale continuation geometry from another system.

Alternate-ending brackets also continue across system and page breaks. MNX
`ending.duration` includes the starting measure and the measure carrying the
closing repeat: an ending starting at bar 98 with duration 4 covers bars 98-101.
Only the first fragment carries the number and opening hook; only the final
closed fragment carries a closing hook, aligned with its repeat barline.
Ending numbers use the 2sp default score-text size, and the bracket rises to
leave room for them and for multi-measure-rest counts.
At a system start, ending brackets and their continuations begin at the beat-one
column after the clef, key, and time signatures, matching the anchor used by
tempo and system text rather than the left staff edge or a centered rest.
Endings starting within a system retain their barline alignment. Pedal-line
continuations likewise resume at the new system's beat-one column.
Continuation fragments keep the original ending's selection ID and clear the
notes and stems on their own system. Horizon chunk seams keep one continuous
bracket, and retained frames invalidate continuation geometry when an authored
ending changes outside their system.

## 1. Horizontal spacing

The horizontal pass lives under
[`engine/viritura-engine/src/layout/spacing`](../../engine/viritura-engine/src/layout).
It produces a `LogSpacing { mapping: Vec<(beat, cum_x_sp)>, total_width,
rigid_widths, rigid_total, base_sp }` per measure: a monotone map from beat
position to cumulative x, plus the rigid (incompressible) sub-total. Internally,
all rhythmic facts use the canonical microbeat-rounded `BeatKey`; one shared
sequence traversal builds a geometry/ink snapshot for onsets, tuplets,
tremolos, grace attachment, accidentals, flags, displacement, and annotations.
Spacing estimators consume that snapshot rather than independently walking raw
`SequenceContent`.

Unbeamed flags impose a minimum gap that leaves at least 0.2 sp before vertically
overlapping rhythmic ink at the next onset. Rests use the same ink clearance on
both sides. These collision floors survive compression, but do not become rigid
width: duration springs can still stretch the gap when the system has room.
Clearance is shared across aligned staves. A change-clef column already clears
the preceding flag's full right extent, so it does not add a second flag-to-note
gap.

Measure prefixes use the leading barline's right ink edge, rather than its
anchor or half its total width, with 0.5 sp clearance before a changed key or
time signature. Double barlines straddle their anchor; final and heavy
barlines end at it. Measurement, rendering, and key-signature selection bounds
share this geometry. At system starts the previous system's ending barline
does not contribute prefix space.
Without prefix furniture, first-onset accidentals and displaced chord heads
impose an absolute clearance from the barline ink, not extra padding after the
signature cursor advance.

Whole-bar rests are centered visually, but do not define rhythmic anchors.
Beat-positioned staff and system text (including tempo instructions) and
dynamics use the normal beat-one onset or another voice's rhythmic event,
not the centered rest. Shorter, rhythmically spaced rests remain valid anchors.

Multi-measure rests split before repeat starts and alternate-ending starts,
and after repeat ends. The repeat-bearing measures join the enclosed rest
group; repeat barlines remain visible at its outer edges rather than forcing
those measures to stand alone. The H-bar and its end serif clear repeat-end ink
on the last collapsed measure.
A repeat start that opens a system or the piece, or coincides with a key
change, follows the clef, key, and time signatures. This applies equally to
ordinary measures and MMRs, and the deferred repeat aligns across staves (with
its group connector) even when transposing staves have different key widths.
The changed key's left clearance is measured from the measure boundary anchor,
not from the deferred repeat. The repeat start is the boundary: no additional
ordinary or double barline is drawn before the key. A preceding repeat end
remains visible and the key clears its ink. For MMRs, the H-bar, count, and
bar-number range share a prefix that includes the full repeat-start ink after
any key and time signatures.

Tempo and above-staff system text at an MMR's start may extend over following
MMRs. If a rehearsal mark blocks that span, the minimum horizontal clearance
is reserved before line-breaking and retained during justification. The MMRs
between the text and the rehearsal mark share the additional width
proportionally; an unobstructed span does not widen the rests. System text at
an interior rhythmic position still isolates its measure.

### 1.1 Duration spring — fixed-quarter power law

The natural width contributed by the gap between two consecutive onsets is a
**multiplicative power law** anchored at the quarter note
(`log_duration_width` in `collectors.rs`):

$$ w(\text{gap}) = \text{quarter_note_space} \cdot \left(\frac{\text{gap}}{\text{REFERENCE_BEATS}}\right)^{E} $$

with `quarter_note_space = 3.5` (a `LayoutConfig` setting), `REFERENCE_BEATS = 1.0` (a quarter), and
`E = 0.585 = log2(1.5)`. A zero/negative gap contributes zero.

Why a power law with `0 < E < 1`, and why anchored at a **fixed** quarter
rather than the measure's shortest note:

- **Density monotonicity.** For a fixed measure duration `T` split into `N`
  equal gaps, total natural width is `base · (T/ref)^E · N^(1-E)`. Because
  `1 - E ∈ (0,1)`, this **increases with `N`** — a denser bar is always wider
  than a sparser bar of the same duration. The earlier _additive-log_ spring
  (`shortest + k·log2(gap/shortest)`) had a derivative that could go negative,
  which produced the visible bug of a 4-note bar measuring wider than a 7-note
  bar in the same meter.
- **Scale stability.** Anchoring at the detected shortest note inflated every
  long note/rest whenever fast notes appeared _anywhere_ in the score (e.g.
  32nds elsewhere widened all the quarters). Anchoring at a fixed quarter makes
  a half-note the same width regardless of the surrounding rhythmic vocabulary.

Resulting natural widths (sp), all bounded and sub-linear in duration:
triplet-16th `≈1.25` (floored to the min strut), 16th `1.56`, eighth `2.34`,
quarter `3.5`, half `5.25`, whole `7.9`.

### 1.2 Collision struts (rigid floors)

The spring sets the _natural_ (compressible) width; collisions are prevented by
**rigid struts** that justification can never squeeze below:

- **`min_note_spacing` (1.5 sp)** — a floor on every onset-to-onset advance.
  The power law shrinks dense gaps toward this floor, so it engages exactly
  where notes would otherwise collide.
- **Rigid accidental and grace padding** — physical accidental columns and
  grace runs are accumulated into `rigid_widths` so they survive page-fill
  compression; arpeggio and fermata preferences remain elastic. This is our stand-in
  for full glyph-shape collision: each onset advance is
  `max(duration_spring, min_note_spacing, fermata_pad, xstaff_pad)` plus any
  rigid prefix padding (`builders.rs`).
- **Rigid trailing clearance** — final-onset ink carries an incompressible tail
  to the trailing barline. The solver uses the minimum structural buffer across
  the rendered barline catalog, so raw and resolved spacing entry points remain
  identical while every actual barline clears; it never shifts one staff
  independently, so shared onset columns remain aligned.

Space creation has three explicit solver inputs:

- `MeasureWidthConstraint`: max-folded minimum natural width.
- `OnsetPaddingConstraint`: additive pre-onset width with an explicit rigid
  portion.
- `GapFloorConstraint`: max-folded post-onset minimum, explicitly elastic or
  rigid.

The separate types prevent measure-wide minima, additive ink, and gap floors
from accidentally sharing incompatible reconciliation semantics.

### 1.3 Justification to page width

When a system is justified to fill the line, leftover width is distributed by
scaling the **springs** while the **struts stay rigid** — so compression and
stretch never introduce collisions. This mirrors the squeeze-factor model in
established engravers: springs yield, minimum distances do not.

> **MMR elastic stretch is deferred.** A planned refinement gives multimeasure
> rests a much higher stretch ceiling than note bars (so a justified system
> `[4][4][20][4]` widens the long rest instead of smearing the note groups).
> Not yet implemented — see [Deferred work](#deferred-work).

The display list represents a collapsed multimeasure rest with one measure
bound at the first bar's zero-based index and a `multimeasureRestCount` for
the number of bars it covers. The binary display list preserves that count
when reusing a segment. Editor navigation to any covered bar scrolls to the
shared rest; the collapse does not renumber the underlying measures.

### 1.4 Required regression discipline

Every spacing behavior change must include:

1. a minimal musical fixture containing only the trigger; and
2. a rule-level invariant, not only a display-list snapshot.

Use the shared `minimal_spacing_score` test helper. Choose at least one relevant
invariant such as monotonic onset positions, cross-staff alignment, rigid-floor
preservation, collision clearance, monotonic obstacle effects, merged-spacing
monotonicity, or equivalent tuplet representations. A real-score regression
may supplement the minimal fixture when it protects an interaction that the
small fixture cannot represent; Beethoven 5.1 m39 protects condensed wind
alignment and final-onset clearance at a trailing barline.

---

## 2. Vertical spacing

The vertical pass is `compute_system_y_positions`
([page.rs](../../engine/viritura-engine/src/layout/page.rs)). It places systems
top-to-bottom on each page and decides whether (and how much) to spread them.

### 2.1 System height

A system's height is its measured content bbox when available
(`system_content_heights`), else the fallback

```
height = n_staves · staff_height + (n_staves − 1) · default_inter_staff
```

with `staff_height = 4.0 sp` and `default_inter_staff = 7.0 sp` (the baseline
white space between staves within a system). Per-staff y-offsets within a
system come from `compute_staff_y_offsets_for_system`
([shared.rs](../../engine/viritura-engine/src/layout/mnx_layout/shared.rs)),
which pushes staves apart by content skylines (hanging dynamics, ledger lines,
articulations) but never closes a gap below
`default_intra_staff_clearance = 2.0 sp`.

Paged MNX layouts measure their outer ink through the same staff-content
renderer used for the final display list, after collision flow. The resulting
envelope includes repeat-ending continuations, same-system curves, displaced
dynamics, text, glyphs, and stroke widths, without counting padded selection
boxes as ink. Automatic pagination uses these measured outer extents instead
of nominal annotation estimates; authored-system pagination also retains its
existing conservative content floors. Both paths use the measurement before
page packing and vertical justification, so additional ink
consumes space or pushes systems onto another page rather than being clipped.
Cached envelopes also depend on remote ending, ottava, and lyric sources that
can change a continuation without editing its local measures.

When measured ink invalidates a part's planned pagination, fitting prefix pages
remain unchanged and only the affected suffix is repacked, preserving physical
page-turn parity. Safe repacking may add pages; when partial pages are allowed,
it may also relax the fill floor for pages containing at least two systems to
preserve safe turns. If no safe plan exists, the ordinary optimizer retains its
explicit page-turn warnings.

The WASM layout entry points also measure emitted vertical ink after late
cross-system overlays. Tagged musical ink must fit the printable frame, and
other painted commands must fit the physical page. A residual overflow does not
reject the layout: the display list is returned unclipped with
`page_overflows`, recording each affected page's worst top and bottom excess in
staff spaces. Binary display lists carry this as their final trailer, and
patch frames carry it on the overlay. The editor names the affected pages in
its non-blocking print warning. This includes a single system that cannot fit
after permitted staff-gap compression. Paper dimensions and music scale are
never silently changed.

After same-system slurs are laid out, rehearsal frames move upward to clear
overlapping above-staff slur ink by their configured vertical padding. This
preserves the mark's horizontal anchor and keeps selection geometry aligned
with its rendered frame. An explicit `avoidCollisions: false` disables this
automatic movement.

Repeat-ending extenders pull back by at least 0.5sp from the rendered ink of
the following rehearsal mark when the terminal line or hook overlaps it
vertically. This includes endings over collapsed multimeasure rests and
stitched Horizon chunk boundaries. The mark retains its placement, including
manual offsets; vertically clear extenders keep their normal barline reach.

### 2.2 Inter-system gap & skyline absorption

The default inter-system gap is `config.inter_system_spacing` (**12.0 sp**,
≈3 staff heights). When per-system protrusion extras are available, the gap is
computed by `SystemSpacing` so that a neighbour's overhang **absorbs
into** the default gap rather than adding on top of it:

```
gap = max(min_skyline_clearance, default_inter_staff − below_prev − above_cur)
```

The default `min_skyline_clearance = 1.0 sp` is the floor: an `ff` hanging below one
system and a rehearsal mark atop the next may eat into the gap but never kiss.
Reader overrides can set the preferred system white space and skyline clearance
independently, without scaling the measured ink.

### 2.3 Vertical justification

**Standard engraving convention: every page is justified to fill the page
_except_ the last page of the document.** The last (or only) page justifies only
when its natural content already reaches
`LAST_PAGE_JUSTIFY_THRESHOLD = 0.65` of usable height; below that it stays
top-aligned with a ragged bottom (stretching a near-empty final page looks worse
than leaving it ragged).

An optional reader-level threshold overrides these placement rules for every
page: `0` always spreads, while `1` never spreads. Intermediate values spread
only when natural fill reaches the threshold. This does not disable overfull
page compression or change page breaks. The page-turn optimizer retains its
own threshold for choosing turns; an explicit reader override takes precedence
over its ragged-page placement decisions.

Width-constrained continuous vertical flow is independent of that threshold.
`LayoutConfig.continuous_vertical` (WASM page setup: `continuous_vertical`)
keeps horizontal system wrapping but packs all systems into one content-height
page, ignoring forced page starts. Its height includes collision-safe uniform
system gaps, title, margins, and copyright. It never squishes or justifies to a
viewport height and omits page numbers and automatic page-turn planning. Printed
pagination is unchanged when the flag is absent or false.

When a page justifies, the leftover `usable − natural_height` is distributed
between inter-system and intra-staff gaps by weight:

```
INTER_WEIGHT = 1.5      // between systems — grow faster so systems stay distinct
INTRA_WEIGHT = 1.0      // between staves within a system
extra_per_unit = leftover / (n_inter · INTER_WEIGHT + n_intra · INTRA_WEIGHT)
```

A single-system page (no inter-system gaps) routes all leftover into intra-staff
gaps, which fixes large orchestral scores from wasting half the page.

Grand-staff layouts (where every staff gap lies within one part's grand staff,
such as a piano or harp part) keep their natural, content-aware staff spacing:
page justification puts all surplus space between systems, not between the
staves read together. A lone grand-staff system stays ragged rather than
stretching its internal gap. This also applies to authored pages and explicit
justification-threshold overrides. Scores that also contain gaps between
different instruments keep the weighted distribution above. Overflow
compression is unchanged.

For paged legacy single-part grand-staff layout, the natural gap is the larger
of the content-based gap and the reader's preferred staff spacing. Page packing
and staff placement use that same gap, so widening it does not consume the
space reserved between systems.

Within a grand staff, dynamics, pedal diagrams, and other markings centered
between the staves share one reserved lane, sized like the space below the upper
staff for an ordinary dynamic. That lane is reserved once: its markings do not
also count as ink protruding above the lower staff.

### 2.4 Overflow squish

If natural content _exceeds_ usable height, intra-staff gaps are reduced first,
down to `min_intra_staff_squish = 3.0 sp` (with clearance shrinking
proportionally but never below `min_intra_staff_clearance = 0.5 sp`). Beyond
that, an oversized single system grows its page box (see §3.3).

---

## 3. Pagination — the greedy packer

`compute_page_breaks` / `compute_page_breaks_with_extras`
([page.rs](../../engine/viritura-engine/src/layout/page.rs)) is the default and
the single source of truth for physical page geometry. Everything else (the
page-turn DP, user breaks, MNX `score.pages[]`) feeds it `forced_page_starts`
and lets it produce the final `PageLayout` vec.

### 3.1 First-fit fill

```
for each system i:
    needed = first_on_page ? height[i] : effective_system_gap(i-1, i) + height[i]
    if force_break || (current + needed > usable_height and page not empty):
        finalize page; start new page
    place i; current += needed
```

`usable_height = page_height − margin_top − margin_bottom − title_height`
(title only on page 0). For A4 defaults (`page_height = 297 sp`, top/bottom
margins `15 sp`) that is `267 sp`, less the title block on page 1.

### 3.2 Forced starts

Any system index in `forced_page_starts` forces a break regardless of fit
(index 0 is implicit). This is how user-authored engrave-mode breaks, MNX
`score.pages[]`, and the page-turn DP's chosen starts all enter the same packer.
Forced starts only ever **add** breaks — an enabled layout therefore never has
_fewer_ pages than the greedy baseline (a property locked by
`page_turns_never_reduce_page_count`).

### 3.3 Oversized systems & title block

A single system taller than the usable height never bleeds onto the next page;
instead the page box grows to
`max(configured_height, content + margins + title)`. `FirstPageHeader` lays out
the title, subtitle, credits, and framed part name together. On narrow pages,
conflicting lines move down rather than squeezing the text into columns. A
line is reduced in size only if it cannot fit within the page margins at its
normal alignment. Pagination reserves the resulting header height, including
the gap before the music.

### 3.4 Page margin bands (`margin / inset / frame`)

Paged layouts use three nested vertical bands per page (outer to inner),
implemented in `compute_system_y_positions`
([page.rs](../../engine/viritura-engine/src/layout/page.rs)) and configured via
`page_inset_top` / `page_inset_bottom`
([config.rs](../../engine/viritura-engine/src/layout/config.rs)):

- **`margin`**: Explicit blank edge (`page_margin_*`); page numbers and
  page-turn furniture live here and are exempt from the music clamp.
- **`inset`**: Breathing room that music protrusions (tempo marks, dynamics,
  high/low ledger lines, header/footer text) intentionally extend into. Each
  side is independently `PageInset::Auto` (default) or `PageInset::Manual(sp)`.
- **`frame`**: Derived music box (`frame_top = margin_top + inset_top`,
  `frame_bottom = page_height - margin_bottom - inset_bottom`). The first
  system's top staff line anchors to `frame_top`, and the last system's bottom
  staff line anchors to `frame_bottom` on justified pages.

For plain-music facing spreads, `Auto` inset resolves to the **spread maximum**
of the facing pages' first-system above-extent and last-system below-extent so
top and bottom staff lines align across the spread. Spread parity comes from
the page-turn plan's `first_page_recto` / `title_page` when enabled (falling
back to standard recto parity otherwise). Title pages and pages carrying
header/footer text are exempt from spread matching and self-inset. Single-page
spreads match standalone page placement.

---

## 4. Page-turn-aware pagination (parts)

A printed part is read as two-page spreads, and the player must free a hand to
turn at the **bottom-right (recto)** page of each spread. The conductor score
paginates for density; a part must paginate for **playability** — every physical
turn should land in enough rest for the player to actually turn the page.

This is a **part-only** replacement for the greedy packer's _choice of system
and page starts_ (the packer itself is unchanged). It is gated on
`PageTurnConfig.enabled`, which defaults to `false` in the engine. The built-in
**part** page-setup profile (`DEFAULT_PART_PAGE_SETUP`) turns it on with the
`relaxed` preset, so every part-role score view plans turns unless a profile or
view override disables it. Full scores, Horizon layout, and authored pagination
never use this path, and the planner only runs for a single-player part in paged
layout. The implementation lives in
[`engine/viritura-engine/src/layout/page_turn/`](../../engine/viritura-engine/src/layout/page_turn)
and is wired into automatic flow by
[`page_turn_planning.rs`](../../engine/viritura-engine/src/layout/mnx_layout/page_turn_planning.rs):

```mermaid
flowchart LR
    A[part measures + tempo<br/>+ navigation] --> B["Stage 1: analysis<br/>rest seconds per boundary"]
    G[greedy casting<br/>target system count] --> C
    B --> C["Stage 2: joint planner<br/>systems + pages, parity-aware"]
    C --> D["page starts, title page,<br/>blank parity pages"]
    D --> E["Stage 3: packer +<br/>page sequence"]
    E --> F["measured re-check,<br/>warnings + hints"]
```

### 4.1 Stage 1 — turn-window analysis

For every boundary `b` (between measure `b` and `b+1`) the analysis
([analysis.rs](../../engine/viritura-engine/src/layout/page_turn/analysis.rs))
measures how many **real-time seconds of rest** the player has across it. It
reasons in seconds — not bars — so a tight _volti subito_ (V.S.) window ranks
below a luxurious multimeasure rest but far above a turn that lands on a
sounding note.

Per boundary it computes a `TurnWindow`:

- **`tail_seconds`** — rest _before_ the turn: walk backward from measure `b`,
  summing trailing rest across consecutive full-rest measures. This is the
  natural V.S. (rest, then turn).
- **`head_seconds`** — rest _after_ the turn: walk forward from measure `b+1`
  summing leading rest. Relying on this (rest sits at the top of the next page,
  typically an MMR) forces a printed **"time"** marking — the player turns
  first, then rests.
- **`turn_seconds = tail + head`**, classified into a **quality band**:

  | Band          | Condition                               | Meaning                                               |
  | ------------- | --------------------------------------- | ----------------------------------------------------- |
  | `Comfortable` | `≥ comfortable_secs` (5.0)              | relaxed turn, cost ≈ 0                                |
  | `Vs`          | `[vs_secs, comfortable_secs)` (3.0–5.0) | usable volti subito                                   |
  | `Tight`       | `(0, vs_secs)`                          | desperation turn — allowed, flagged                   |
  | `Impossible`  | `0`                                     | lands on a sounding note — never chosen unless forced |

- **`structural`** — the boundary is touched by a repeat, volta, or jump
  (`structural_boundary_flags` in
  [expansion.rs](../../engine/viritura-engine/src/layout/page_turn/expansion.rs)).
  A turn here is unsafe because the rest may not be free on every pass, so it is
  conservatively disqualified.
- **`fermata_blocked`** — a fermata/caesura at or adjacent to the boundary. These
  are turn-_avoid_ zones (exposed, expressive moments), not bonus windows.
- **`annotation`** — `None | Vs | Time`, the suggested printed mark.

Repeat, alternate-ending and jump playback further constrains each written boundary.
The available time is the minimum over its traversals, including backward
repeat returns and forward skips over an ending. A rest in a first ending
cannot supply turn time on the pass that skips it. A return from a sounding
repeat-end measure to a sounding repeat-start measure supplies zero seconds
to every intervening cut, even if a long rest precedes the cut in written order.
Navigation crossings below the quick-turn/minimum-acceptable threshold also
set `structural`, so a printed multimeasure rest cannot override them. The
overlay reports the limiting traversal's timing. D.C., D.S., al Fine, al Coda
and To Coda follow the playback navigation rules, including marker positions
within a measure. Mid-measure silence is conservatively estimated from the
measure's leading and trailing rest profile. Unresolvable navigation is logged
and all turn windows are marked impossible rather than treated as safe.

Beats→seconds is a thin, tempo-aware resolver (`TempoMap` in
[tempo.rs](../../engine/viritura-engine/src/layout/page_turn/tempo.rs)): tempo is
piecewise-constant between marks; unknown tempo falls back to
`default_bpm = 90`. We deliberately did **not** port the TS `@viritura/midi`
timeline — the analysis needs only the one beats→seconds formula.

Analysis is **single-line**: a boundary is restful only when _every_ voice of
the part is silent across it. We do not model "one hand free" on a grand staff.

### 4.2 Stage 2: the joint planner and optimizer (DP)

The greedy score caster supplies only the **target system count**. The joint
planner (`optimize_natural_part` in
[natural_geometry.rs](../../engine/viritura-engine/src/layout/page_turn/natural_geometry.rs))
keeps that count fixed and, over the retained whole-part natural-width horizon,
evaluates alternative **real** system boundaries together with page boundaries.
It never inserts synthetic systems or splits the baseline casting
destructively. Candidate system heights come from a per-measure ink profile
([system_height.rs](../../engine/viritura-engine/src/layout/page_turn/natural_geometry/system_height.rs))
that applies the same staff placement and content-aware gap rules as the
measured packer. Plans are ranked first by turn playability, counted as
`(bad, non_comfortable)` physical turns, and only then by cost. A printed
multimeasure rest of four or more bars makes a turn playable regardless of the
tempo estimate, but only timing can make it comfortable. Systems whose tempo
markings would not fit are rejected so that measured layout never recasts them.

After selection, the plan is finished in three passes:

- **Spread casting**
  ([spread_casting.rs](../../engine/viritura-engine/src/layout/page_turn/spread_casting.rs))
  balances the systems within each facing pair of dense pages. Sparse spreads
  keep natural first-fit flow instead of producing two equally sparse pages.
- **Sparse-page and turn rebalancing** moves a boundary later when a page below
  the vertical-justification floor can borrow systems from the next page
  without introducing an impossible turn.
- **Measured repagination.** If measured engraving overflows the planned page
  membership, the pages before the first divergence are kept. The remainder is
  re-optimized from actual system heights and skyline gaps, preserving the
  title-page choice and spread parity.

The page-boundary search inside these steps is still the parity-aware DP
described below.

Pagination is framed as: **partition the ordered system list into pages,
minimizing a global additive cost.** `run_dp`
([optimizer.rs](../../engine/viritura-engine/src/layout/page_turn/optimizer.rs))
is a forward dynamic program over system boundaries:

```
dp[i][parity] = min over j of ( dp[j][·] + density_cost(page j..i) + turn_cost(boundary i) )
```

This is **not greedy** — it minimizes the total cost across _all_ pages at once,
so it will accept a locally denser/looser page to avoid a worse page or turn
downstream. For an additive per-page cost this DP is **globally optimal**; there
is nothing a beam search or ILP would improve. When output looks wrong, the fix
is the cost function, not the search. Complexity is `O(S²)` over systems, bounded
tighter by the per-page height limit; parts are short, so it is trivially fast.

#### Density cost — an acceptable _band_, not a single target

`density_cost` treats fill as a band, not a point. Let `fill = content / capacity`:

- **Inside `[min_fill_fraction, 1.0]` (0.75–1.0)** the page is _good_. The only
  term is a gentle convex pull toward `target_fill_fraction` (0.9):
  `density · (fill − target)²`. This breaks ties toward fuller pages and spreads
  slack evenly, but is small enough never to override turn quality on its own.
- **Below the floor** the page is genuinely under-filled (the amateur-looking
  sparse failure). A **steep linear** shortfall penalty fires:
  `sparse · (floor − fill)` with `sparse = 6.0`. Linear, not squared, on
  purpose — a squared penalty stays nearly flat just below the floor, so a 72%
  page would read as "fine"; linear makes the penalty bite the moment fill
  crosses 75%.
- The **last page is exempt** from the floor rule — a short final page is
  expected.
- Under the **professional** preset (`allow_partial_pages = false`) a badly
  sparse page (`fill < 0.6`) additionally takes a `BIG` cliff, forbidding it
  outright.

Why a band and not "minimize Σ|fill − 100%|": (a) the target is below 100%
because vertical justification needs slack and >100% is physically impossible
(it is a _one-sided_ problem — the only failure is under-fill); (b) the in-band
term is squared so the optimizer distributes emptiness evenly instead of
tolerating one glaring half-empty page.

When partial pages are allowed and a natural part plan leaves a non-final page
below the vertical-justification threshold, the planner also tries a denser
system casting. Turn quality remains the first priority, so a sparse page is
retained when it enables a safer turn.

#### Turn cost

`turn_cost` is charged **only at physical turns** — boundaries that fall at the
bottom-right (recto) page of a spread, determined by parity. Spread-internal
(verso→recto) boundaries pay nothing, so the optimizer has slack to push "bad"
boundaries onto no-turn positions and reserve the rests for real turns. This is
why good density and good turns are usually _simultaneously_ achievable — only
half the boundaries are turn-constrained.

Base cost by band: `Comfortable 0.0`, `Vs 0.4`, `Tight 1.5` (or `4.0` below
`min_acceptable_secs`), `Impossible 8.0`; plus `+10` structural, `+6` fermata.
On top of that, a **time-marking penalty** keyed off **head excess**:

```
if viable and head > tail:
    base += time_marking · clamp(head − tail, 0, comfortable_secs) / comfortable_secs
```

This biases the optimizer to pull a rest _before_ the turn (natural V.S.) rather
than lean on the next page's opening rest (which forces a "time" mark). It is
keyed off head excess — _not_ the tail deficit — because a tail-deficit gate
silently vanishes in the exact case it targets (an MMR sitting at the top of the
next page while the outgoing page already ends comfortably). Genuine exceptions
survive: when the post-turn rest is a _leading_ rest with no trailing rest to
turn on, the alternative boundary's far larger base cost dominates the ≤1.0
penalty, so the DP correctly keeps the "time" turn.

#### Title-page parity

The single biggest lever on turn parity is **whether the part opens with a
dedicated title page**. It shifts every subsequent page's recto/verso parity by
one. The binding itself is fixed (a bound volume opens on a recto, so physical
turns fall after even-indexed pages); the title page is the legitimate lever that
flips parity, at the cost of `weights.title_page` (default `0.0`, so turn
quality and density decide). `optimize` runs the DP
for each candidate (`TitlePagePolicy::Auto` tries both with/without; `Always` /
`Never` pin it) and keeps the cheapest. `Auto` resolves to `Never` when the
score has no title, subtitle, composer, lyricist, arranger, or copyright text,
because there would be nothing to print on the title page. A dedicated title
page also frees the inline title-block height on the first music page.

#### Intentional blank pages

When `allow_intentional_blanks` is on, the DP may also insert an empty parity
page before a music page. Of the two page boundaries around a blank page,
exactly one is a physical turn, and both fall in the same rest window, so the
blank costs `weights.blank_page` (0.8) plus that turn's cost. Blank pages are
inserted as empty pages (`insert_blank_pages_before_systems` in
[turn_sequence.rs](../../engine/viritura-engine/src/layout/page/turn_sequence.rs))
and carry no "this page intentionally left blank" caption. They are never
inserted for full scores or authored pagination.

In Engrave mode, open **Page turns** in a score view's Layout style panel (or
in a house-style profile) to edit every `PageTurnConfig` field: the
optimization switch, turn windows, fallback tempo, page density and
vertical-justification thresholds, partial and blank pages, title-page policy,
first-page binding, V.S./"time" marks, and objective weights. The **Title page**
selector maps **Auto**, **Always**, and **Never** to `auto`, `always`, and
`never`. Auto compares both
title-page alternatives; Always and Never rerun the joint system/page planner
with the title page required or excluded, respectively. They do not merely add
or remove a cover from an already chosen plan. The constraint can still leave
unavoidable unsafe turns, which remain flagged. The setting can be edited at
any time, but the automatic part planner is bypassed for full scores, disabled
page-turn optimization, and authored pagination.

Overrides are stored sparsely in the score definition's
`_x.viritura.pageSetup.pageTurns` (or in a layout profile), without copying
page dimensions, margins, staff size, or system breaks. Page-turn fields
inherit the corresponding profile and built-in defaults individually; selecting
Automatic stores `auto` rather than inheriting a forced title-page policy. Other
part-specific settings are preserved. Updating project defaults keeps turn-only
overrides following the new geometry unless custom layouts are explicitly
replaced.

### 4.3 Stage 3: packer integration

In automatic flow, `position_auto_flow_pages`
([page_turn_planning.rs](../../engine/viritura-engine/src/layout/mnx_layout/page_turn_planning.rs))
packs the measured systems while preserving the planned page membership. It
then prepends the dedicated title page, inserts any blank parity pages, and
describes warnings and hints for the final page sequence. Copyright moves to
the foot of the title page when one is present (see
[engrave-mode.md](engrave-mode.md)).

The older single-pass entry point, `plan_forced_starts`
([page_turn.rs](../../engine/viritura-engine/src/layout/page_turn.rs)),
converts the DP's chosen `page_starts` (system indices) into the packer's
`forced_page_starts` and reports whether a title page was elected. When the call
site cannot paint a cover page (`allow_title_page = false`), the optimizer is
forbidden from reserving one; otherwise its parity, and every turn decision,
would be offset by an unrendered page. The packer then produces final geometry
exactly as in §3.

### 4.4 Configuration

`PageTurnConfig`
([config.rs](../../engine/viritura-engine/src/layout/page_turn/config.rs)) has
engine default `enabled = false`; the built-in part profile enables it with the
`relaxed` preset:

| Field                        | Default | Meaning                                                                               |
| ---------------------------- | ------- | ------------------------------------------------------------------------------------- |
| `comfortable_secs`           | 5.0     | upper band edge (relaxed turn)                                                        |
| `vs_secs`                    | 3.0     | lower edge of the V.S. band                                                           |
| `min_acceptable_secs`        | 3.0     | turn-quality floor before density stops yielding                                      |
| `target_fill_fraction`       | 0.9     | comfort anchor the in-band pull targets                                               |
| `min_fill_fraction`          | 0.75    | lower edge of the acceptable fill band                                                |
| `vertical_justify_threshold` | 0.65    | fill at or above which a turn-driven partial page is vertically justified             |
| `allow_partial_pages`        | true    | may end a page below the band to win a turn                                           |
| `allow_intentional_blanks`   | true    | may insert an empty parity page (§4.2)                                                |
| `title_page`                 | `Auto`  | `auto \| always \| never`                                                             |
| `first_page_recto`           | `None`  | override the standard recto-first binding                                             |
| `emit_vs_marks`              | true    | compute turn annotations and paint the "time" courtesy hint (§4.5)                    |
| `default_bpm`                | 90      | tempo fallback                                                                        |
| `weights`                    | -       | `density 1.0, turn 1.0, sparse 6.0, title_page 0.0, blank_page 0.8, time_marking 1.0` |

The `EngravingPreset` convenience flips several at once: **Relaxed** (target 0.9,
floor 0.75, justification 0.65, relief valves on) vs **Professional** (target
0.95, floor 0.85, justification 0.85, relief valves off: no sparse or blank
pages, accept a tighter V.S. before wasting paper). Explicit fields override
the preset.

Every field round-trips through MNX as `_x.viritura.pageSetup.pageTurns` using
camelCase names (`enabled`, `preset`, `comfortableSecs`, `vsSecs`,
`minAcceptableSecs`, `targetFillFraction`, `minFillFraction`,
`verticalJustifyThreshold`, `allowPartialPages`, `allowIntentionalBlanks`,
`titlePage`, `firstPageRecto`, `emitVsMarks`, `defaultBpm`, and `weights`). See
the `page-turn-settings` schema definition,
[parseLayout.ts](../../packages/format/src/mnx/parseLayout.ts), and
[serializeLayout.ts](../../packages/format/src/mnx/serializeLayout.ts).

### 4.5 Output & warnings

The layout result carries `pageTurnWarnings` (mirrored to the display list and
normalized in [wasm.ts](../../packages/renderer/src/wasm.ts)), one per flagged
physical turn with `kind ∈ { tight, impossible, structural, fermata }` and the
available `turn_seconds`. These reach the TS layer but are **not yet painted**
as an editor overlay.

For a "time" turn, where the rest follows the turn, the engine paints a
courtesy hint `⊢N⊣` in the bottom-right margin of the outgoing page. Here `N` is
the number of rest bars that open the next page (`render_page_turn_hints` in
[render_measure.rs](../../engine/viritura-engine/src/layout/render_measure.rs)).
It uses tack characters rather than a miniature multimeasure-rest symbol so it
can't be misread as a performance direction. A literal printed **V.S.** mark for
turns that rest before the page ends is computed but not emitted.

---

## Deferred work

Not yet implemented:

- **MMR splitting.** Cutting a long multimeasure rest at any internal bar (even
  mid-system) to land a turn exactly inside the rest. The joint planner moves
  real system boundaries but generates no `mmr_split` candidates inside a
  collapsed rest.
- **MMR elastic stretch.** A higher horizontal stretch ceiling for MMRs so
  justification widens long rests before smearing note groups (§1.3).
- **Blank-page caption.** Parity blank pages are inserted empty; there is no
  "this page intentionally left blank" text.
- **Printed V.S. mark and the warnings overlay.** The V.S. annotation and
  `pageTurnWarnings` are computed but not rendered (§4.5); V.S. hints belong in
  the `margin` furniture band.
- **Footer/copyright text & UI `inset` controls.** Render footer/copyright text
  in the `inset` band with per-page self-inset, and expose `page_inset_top` /
  `page_inset_bottom` (auto/manual) in TypeScript `PageSetup` and the Page Setup
  UI.
- **Materializing accepted turns to `score.pages[]`** so a chosen pagination
  locks and round-trips, plus engrave-mode lock/unlock and "find a better turn"
  affordances. Until then the plan is recomputed from the current layout, so an
  edit can move later turns.
- **Debounced auto-reflow** while editing in paged view (today: lazy/explicit
  recompute).

## Related

- [data-model-pipeline](data-model-pipeline.md) — how measures/events reach the
  layout engine.
- [performance-architecture](performance-architecture.md) — the layout
  pipeline's place in the render budget.
- [engrave-mode](engrave-mode.md) — user-authored breaks that feed the same
  `forced_page_starts`.
