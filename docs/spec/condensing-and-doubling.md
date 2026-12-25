# Condensing & Instrument Doubling

> **Reference / spec.** Describes the shipped architecture and records the remaining polish work.
> Sections marked **Planned** describe intended behavior that the engine does not implement yet.

Both **instrument doubling** (one player covering Flute/Piccolo) and **score condensing** (Fl 1 + Fl 2 sharing a staff in the conductor's score) use the same underlying mechanism: a staff that lists multiple parts in its `sources[]` array. The behavior — doubling vs. merging — is determined by _which score is being rendered_, not by any flag on the data.

```mermaid
graph TB
    subgraph Data ["Score Data (MNX)"]
        P1["Part: Flute 1"]
        P2["Part: Piccolo"]
        P3["Part: Flute 2"]
    end

    subgraph FS ["Full Score layout"]
        FSStaff1["Staff: sources=[P1, P2]<br/>(P1 + P2 = one player)"]
        FSStaff2["Staff: sources=[P3]<br/>(P3 = one player)"]
    end

    subgraph CS ["Condensed Score layout"]
        CSStaff["Staff: sources=[P1, P2, P3]<br/>(3 source parts, 2 players)"]
    end

    P1 --> FSStaff1
    P2 --> FSStaff1
    P3 --> FSStaff2

    P1 --> CSStaff
    P2 --> CSStaff
    P3 --> CSStaff

    FS -->|"rendering context:<br/>doubling behavior"| Doubling["Active-instrument switching<br/>+ instrument change labels"]
    CS -->|"rendering context:<br/>condensing behavior"| Condensing["Merge analysis<br/>(unison / shared stem / split stems)"]

    style Data fill:#E3F2FD,stroke:#1565C0
    style FS fill:#E8F5E9,stroke:#2E7D32
    style CS fill:#F3E5F5,stroke:#7B1FA2
```

The MNX representation is just:

```json
{ "type": "staff", "sources": [{ "part": "P1" }, { "part": "P2" }] }
```

No `_x.viritura` vendor extension involved — this is native MNX.

## 1. Doubling

A doubling player (one human, multiple instruments) is modeled as **separate parts** grouped by a native MNX `performers` entry (MNX v67). The performer's `instrumentChanges` record which part is active from the start and where the player switches; only the active part has music. See [Performer instrument changes](./viritura-extensions.md#performer-instrument-changes) for the document shape, generated labels, and the remaining house-style extension.

### Placement on staves

In the full-score layout the performer's parts are `sources` of one staff; the engine shows whichever part is active at each point. Documents may instead route the active part with `system.staffChanges`. A switching performer counts as **one player** when a condensed staff references several of its parts, so merge analysis operates on player count, not raw source count.

Without native performers, a separate full-score layout supplies the fallback grouping: parts that share a full-score staff represent one player. A standalone layout without that context treats its parts as independent players.

```json
{
  "performers": [
    {
      "id": "player-fl1",
      "parts": ["P1", "P2"],
      "instrumentChanges": [
        { "part": "P1", "location": { "measure": "m1", "position": { "fraction": [0, 1] } } },
        { "part": "P2", "location": { "measure": "m9", "position": { "fraction": [0, 1] } } }
      ]
    }
  ]
}
```

A performer with no `instrumentChanges` (for example a multi-percussion setup) means its parts may sound simultaneously; they keep their own staves.

### UI

- **Setup → Performers** lists every player on one line, with the instruments it holds as secondary text; single-instrument players are rows too. A player opens a page with its names, instruments and change-label visibility; an instrument opens a page with its type, names, transposition and tuning, and change-label text.
- **Setup → Scores** adds or removes a doubling by creating, extending, or removing the performer, and builds the staff tree from performers.
- **Switch instrument** is a submenu listing the performer's instruments (the active one checked); picking one switches at the selected bar with no dialog. **New instrument** adds a new part to the performer and switches to it; **New tuning** adds a transposition-only part (such as a horn crook). Setup's **Replace instrument** is different: it changes a part's instrument for the whole piece.
- A player's page in Setup lists its instrument changes by bar; clicking one shows that bar in the score, and the player's staves are highlighted while the page is open. A performer whose parts share a staff is presented as a doubling even before its first change.

## 2. The condensed score is a score definition, not a toggle

A condensed score appears alongside the full score and individual parts as a peer:

```json
"scores": [
  { "name": "Full Score",      "layout": "full-score" },
  { "name": "Condensed Score", "layout": "condensed-score" },
  { "name": "Flute",           "layout": "L-P2" }
]
```

The condensed score's layout uses multi-source staves:

```json
{
  "id": "condensed-score",
  "content": [
    {
      "type": "group",
      "symbol": "bracket",
      "content": [
        { "type": "staff", "sources": [{ "part": "P2" }, { "part": "P3" }] },
        { "type": "staff", "sources": [{ "part": "P4" }, { "part": "P5" }] }
      ]
    }
  ]
}
```

### Why a score definition, not a toggle

| Concern            | Toggle approach (rejected)        | Score definition approach                                |
| ------------------ | --------------------------------- | -------------------------------------------------------- |
| Persistence        | Recomputed each time              | Saved in the MNX file                                    |
| Per-system layouts | Needs separate state              | Uses `pages[].systems[].layout` natively                 |
| Multiple views     | One condensed view only           | Multiple condensed scores (conductor, rehearsal, pocket) |
| Custom groupings   | Fixed instrument pairing          | Any combination of parts on staves                       |
| UI                 | Special mode toggle               | Just another score tab                                   |
| Data model         | Separate condensing state to sync | Everything in the MNX model                              |

### Merge decisions happen at render time

There is no synthesized condensed-parts data. The Rust layout engine computes merge mode (unison / shared stem / split stems) from the source parts' music as it renders.
The intended unit of decision is a **segment** bounded by beam breaks, not a whole measure; see
[Segments and switch minimization](#8a-segments-and-switch-minimization-planned).

```mermaid
flowchart TD
    Start([Two sources playing in this segment]) --> Q1{Same pitches<br/>+ same rhythm<br/>+ same markings?}
    Q1 -->|Yes| A2["**Unison**<br/>Single voice, 'a 2' label"]
    Q1 -->|No| Q2{Same rhythm<br/>+ compatible markings<br/>+ uncrossed pitches?}
    Q2 -->|Yes| Shared["**Shared stem**<br/>Single voice, combined chord<br/>'+2' courtesy label"]
    Q2 -->|No| Q3{"Readable as two voices<br/>on one staff for this system?<br/>(decided per system)"}
    Q3 -->|Yes| SplitStems["**Split stems**<br/>Two voices (stems up/down)<br/>'1.' / '2.' labels"]
    Q3 -->|No| SplitStaves["**Split staves**<br/>One staff per player<br/>for the whole system"]

    style A2 fill:#C8E6C9,stroke:#2E7D32
    style Shared fill:#FFF9C4,stroke:#F9A825
    style SplitStems fill:#FFCCBC,stroke:#D84315
    style SplitStaves fill:#E1BEE7,stroke:#6A1B9A
```

| Music relationship                                                    | Merge mode       | Rendering                          |
| --------------------------------------------------------------------- | ---------------- | ---------------------------------- |
| Identical content                                                     | **Unison**       | Single voice, "a 2" text           |
| Same rhythm, different pitches in player order                        | **Shared stem**  | Single voice, combined chords      |
| A lower-numbered player crosses below a higher-numbered player        | **Split stems**  | Separate player stems              |
| Different rhythms                                                     | **Split stems**  | Two voices (stems up / stems down) |
| Independent lines that crowd one staff for most of a system (Planned) | **Split staves** | One staff per player, per system   |

Split staves are a per-system choice, not a per-segment mode: staff count
cannot change mid-system, so the solver weighs split stems against split staves for
the whole system ([Splitting onto separate staves](#splitting-onto-separate-staves)).

Mode names describe the notation, not a performance instruction. _Divisi_ is a
string-section instruction to divide the players, so it is not used as a mode
name; it survives only as the string-section `Div.` label. Stored
`condensingOverride` values (`"divisi"`, `"amalgamate"`) and the editor's
condensing popover keep the old names until the
[position-bearing condensing changes](#position-bearing-condensing-changes)
migration renames them.

Merge analysis considers the **full musical content** at each evaluation point — pitches, rhythms, dynamics, articulations, slurs, hairpins, text expressions, ornaments, and other markings. Conflicting markings force split stems even when pitches/rhythms could share a stem. See [§8](#8-merge-analysis-non-note-content) for the full rules.

## 3. Per-system condensing

The condensed score can reference **different layouts per system**, allowing different condensing groupings across the piece.

```json
{
  "name": "Condensed Score",
  "pages": [
    {
      "systems": [
        { "measure": "m1", "layout": "cond-fl12-ob12" },
        { "measure": "m17", "layout": "cond-fl1-fl23" },
        { "measure": "m33", "layout": "full-score" }
      ]
    }
  ]
}
```

Layout definitions are reusable templates. Identical groupings reuse the same layout ID — the engine deduplicates.

### Three layers of control

```mermaid
graph TB
    subgraph L1 ["Layer 1 — Auto-condensing (default)"]
        Auto["Engine analyzes each system →<br/>selects/generates optimal layout"]
    end

    subgraph L2 ["Layer 2 — Condensing changes (manual override)"]
        Change["User inserts condensing change at barline →<br/>overrides auto from that point"]
    end

    subgraph L3 ["Layer 3 — Parts Panel per-system state"]
        Panel["Selected system shows active layout →<br/>per-row toggles"]
    end

    Auto -.->|"overridden by"| Change
    Change -.->|"toggled via"| Panel

    style L1 fill:#E8F5E9,stroke:#2E7D32
    style L2 fill:#FFF9C4,stroke:#F9A825
    style L3 fill:#E3F2FD,stroke:#1565C0
```

**Layer 1 — auto.** For each system, the engine examines each instrument group, checks whether they can share a staff (same rhythm? same notes? independent?), and selects or generates a layout definition.

Automatic layout generation pairs the initial instruments by catalog identity
and transposition, falling back to names for legacy parts. Display labels such
as "Oboe" and "Oboe in C" do not prevent pairing. For continuous player parts
using instrument changes, the engine separates incompatible active instruments
and rejoins compatible ones: Oboe 1 + Oboe 2 share a staff, split while player 2
plays English horn, then share again on returning to oboe. Automatic flow adds
system breaks at these staff-count transitions; authored systems retain separate
staves if any measure within that system requires the split.

**Layer 2 — manual override.** `Alt+C` opens the condensing popover
([§5](#5-the-condensing-popover--routing--changes)) for the current selection;
choosing a mode stores a whole-measure override. (Planned: a barline context
action, "Insert Condensing Change", that opens the popover at a chosen
position.)

**Layer 3 — Parts Panel (Planned).** When a system is selected on the canvas,
the Parts Panel would show the active layout for that system with toggle
affordances. Today the panel shows the selected score's layout.

### Many-to-many flexibility

Condensing is _not_ a fixed pairing. Any combination of source instruments can map to any number of condensed staves, and this mapping can change at every condensing change point. Three things vary independently at each change:

1. **Which sources share a staff** — any grouping, not just pairs.
2. **How many condensed staves** — can increase or decrease.
3. **Staff ordering** — sources can appear in any order.

```
m1:   Staff 1 [Fl 1, Fl 2]   Staff 2 [Fl 3/Picc]        ← 2 staves
m17:  Staff 1 [Picc]   Staff 2 [Fl 1]   Staff 3 [Fl 2]  ← 3 staves, all separate
m33:  Staff 1 [Fl 1, Fl 2, Fl 3]                        ← 1 staff, all together
m49:  Staff 1 [Fl 1]   Staff 2 [Fl 2, Fl 3/Picc]        ← 2 staves, new grouping
```

**Improvement over Dorico:** Dorico only allows condensing changes at system breaks. Viritura supports condensing changes **mid-system** — merge mode, voice allocation, and instrument labeling can change at any barline within a system, and (planned) at any segment boundary within a measure. Changing the _number of staves_ mid-system is a stretch goal blocked on ossia-staff rendering infrastructure.

## 4. Expandable source staves

When viewing a condensed score, each condensed staff can be expanded to reveal its individual source staves directly on the canvas. A chevron toggle beside the condensed staff, labeled **Expand {staff}** or **Collapse {staff}**, switches it.

```
┌─────────────────────────────────────────────┐
│ ⌄ Fl. 1, 2  ║ ♩ ♩ ♩ ♩   (condensed)        │  ← always visible
│    Fl. 1    ║ ♩ ♩ ♩ ♩                       │  ← shown on expand
│    Fl. 2    ║ ♩ ♩ ♩ ♩                       │
└─────────────────────────────────────────────┘
```

- Expansion is **per condensed staff** (Fl 1+2 expanded while Ob 1+2 stays collapsed).
- Expansion state is **transient** — not saved in MNX; treated like zoom level.
- Source staves render as **full independent staves** (own clefs, key sigs, time sigs, all notation) so the condensed and expanded views always match.
- Edits propagate both ways live (edits target source parts; condensed staff re-renders from sources).

| Edit target                   | What happens                                                      |
| ----------------------------- | ----------------------------------------------------------------- |
| Condensed staff (a2)          | Edit broadcasts to both source parts → source staves update       |
| Condensed staff (split stems) | Edit goes to the specific source part → that source staff updates |
| Expanded source staff         | Edit goes to that source part → condensed staff re-renders        |

## 5. The condensing popover — routing & changes

A single popover handles both **condensing labels** (routing input) and **condensing changes** (layout overrides). Entry points:

| Use case                  | Entry point                                    | Status  |
| ------------------------- | ---------------------------------------------- | ------- |
| Set routing or override   | `Alt+C` toggles the popover for the selection  | Shipped |
| Insert condensing change  | Barline context action                         | Planned |
| Edit existing label       | Click label on score                           | Planned |
| Change label text or hide | Select a generated label → Notation Properties | Shipped |

```
┌─────────────────────────────────────────────┐
│ Condensing — Flutes                          │
│  ● a 2      All sources in unison           │  ← routes input to all sources
│  ○ 1.       Solo — source 1 only            │  ← routes to source 1 only
│  ○ 2.       Solo — source 2 only            │  ← routes to source 2 only
│  ○ +2       Same rhythm, combined chords    │  ← routes to all sources
│  ○ divisi   Separate voices (stem up/down)  │  ← voice-based routing
│  ─────────────────────────────────────────  │
│  Staff grouping                             │  ← Planned: not wired in the app
└─────────────────────────────────────────────┘
```

`a N` and `+N` show the staff's source count. Selecting a mode sets input
routing and stores a whole-measure condensing override.

### Routing modes during note input

```mermaid
flowchart LR
    Input([Note input on<br/>condensed staff]) --> Mode{Active<br/>routing mode}
    Mode -->|a 2 or +2| All["Write to<br/>ALL source parts"]
    Mode -->|1.| S1["Write to<br/>source 1 only"]
    Mode -->|2.| S2["Write to<br/>source 2 only"]
    Mode -->|divisi| Voice{Active<br/>voice}
    Voice -->|voice 1| V1[source 1]
    Voice -->|voice 2| V2[source 2]

    style All fill:#C8E6C9,stroke:#2E7D32
    style S1 fill:#E3F2FD,stroke:#1565C0
    style S2 fill:#E3F2FD,stroke:#1565C0
    style V1 fill:#F3E5F5,stroke:#7B1FA2
    style V2 fill:#F3E5F5,stroke:#7B1FA2
```

The routing mode persists until the user changes it or reaches a new condensing label. Labels themselves are not stored; they are re-inferred from the resulting music on re-render. Only display overrides are stored: selecting a generated label lets the Notation Properties panel replace its text or hide it ([`condensingLabels`](./viritura-extensions.md#condensinglabels)). The routing shortcut is a composition convenience that produces the right notes-in-the-right-source-parts.

### Smart default routing

When no explicit mode is set:

1. **Voice 1** broadcasts to all sources, as in `a 2`.
2. **Voice 2 and later** write to the source with the same index, as in split stems.
3. (Planned) The status bar shows the active routing.

### Auto mode switching

Breaking a unison by changing a pitch automatically triggers re-render with split stems — no user action needed. The merge analyzer runs every render.

## 6. Editing in condensed view

Because condensing is layout-only, every rendered element retains **provenance** — which source part it came from.

| Mode            | Click target               | Edit behavior                                        |
| --------------- | -------------------------- | ---------------------------------------------------- |
| **Split stems** | Voice 1 / Voice 2          | Unambiguous — each voice maps to one source          |
| **Shared stem** | Specific notehead in chord | Engine tracks which note = which source              |
| **a2**          | Single rendered note       | Broadcasts to all sources (correct: a2 = same thing) |

The provenance plumbing lives in `apps/editor/src/score/condensingRouter.ts`.

## 7. The Parts Panel is the single source of truth

There is no separate Score Setup Dialog. All score setup, instrumentation, grouping, and score management happen inline in the Parts Panel with live canvas feedback. The panel lists the scores, then the selected score's layout tree with groups and brackets. Concert or written pitch is toggled from the status bar, not the panel.

### Score list

- **Click** a row to switch to that score view; the active row is highlighted.
- **Add score** offers Full score, Condensed score, Custom score, Section
  score (when available), and Instrumental part (a submenu of instruments).
- **Right-click** offers Rename, Duplicate, and Delete (not for the first
  score), plus instrument management and layout reset.
- **Drag** to reorder.

### Adding a condensed score — auto-generation rules

Implemented in `apps/editor/src/app/condensedLayout.ts`. Within each group,
each staff pairs greedily with the next unpaired staff of the same instrument
identity and transposition.

| Instrument group                        | Condensed staff                |
| --------------------------------------- | ------------------------------ |
| 2 of same instrument (Fl 1, Fl 2)       | One staff, two sources         |
| 3 of same instrument (Fl 1, Fl 2, Fl 3) | Default: Fl 1+2, Fl 3 separate |
| 4 of same instrument (Hn 1–4)           | Hn 1+2, Hn 3+4                 |
| String sections                         | Never condensed                |
| Solo instrument (Picc, Timp)            | Own staff unchanged            |
| Multi-staff instrument (Piano)          | Own staves unchanged           |

After creation, users customize via condensing changes.

### Score-context-aware panel

The layout tree always shows the selected score's layout: one staff per
instrument in a full score, multi-source staves in a condensed score, and only
that part's staves in a part. Switching scores updates the tree, grouping
bars, and context-menu actions.

## 8. Merge analysis: non-note content

Merge analysis evaluates the **full musical content**, not just pitch and rhythm. The engine considers all attached markings when deciding merge mode.

| Category             | Examples                          | Identical                 | Conflicting                            |
| -------------------- | --------------------------------- | ------------------------- | -------------------------------------- |
| **Dynamics**         | f, pp, sfz, fp                    | Same marking → shared     | Different dynamics → split stems       |
| **Hairpins**         | cresc., dim., < >                 | Same span + direction     | Different direction/span → split stems |
| **Articulations**    | staccato, accent, tenuto, marcato | Same set on note → shared | Different articulations → split stems  |
| **Slurs**            | Slur start/end                    | Same start+end points     | Different slur spans → split stems     |
| **Text expressions** | "dolce", "espress."               | Same text → shared        | Different text → split stems           |
| **Ornaments**        | trill, turn, mordent              | Same ornament → shared    | Different ornaments → split stems      |
| **Tremolos**         | single/double/buzzroll            | Same type → shared        | Different types → split stems          |
| **Technique**        | pizz., arco, con sord.            | Same technique → shared   | Different techniques → split stems     |

### Decision rules

1. **All identical** (same notes, same markings) → **a2** — render once, shared markings.
2. **Same rhythm + compatible markings + uncrossed pitches** → **Shared stem** — combined chord, shared markings.
3. **Same rhythm + conflicting markings** → **Split stems** — pitches could share a stem, but markings force separation.
4. **Different rhythms** → **Split stems**.

These rules decide which modes are _feasible_ for one segment. Which feasible
mode is engraved depends on the surrounding passage; see
[Segments and switch minimization](#8a-segments-and-switch-minimization-planned).
The engine currently applies them once per measure, with two special cases
that the segment model generalizes: an established unison may keep a matching
opening (including a complete triplet) on one stem until the rhythms split at
a beat boundary that does not break a beam, and a player who begins with rests
and joins the other in the same rhythm at a new beam group keeps the opening
rests and shares a stem where the players join.

### Key principle

Two sources playing identical notes with the same rhythm but **different dynamics** (Fl 1 at _ff_, Fl 2 at _pp_) render with split stems — not a2 — because the dynamics need separate placement. The same applies to conflicting articulations, slurs, or any other per-voice marking.

System-level markings (tempo, rehearsal marks, time/key signatures) are not part of merge analysis — they belong to the system, not to individual voices.

### Shared stems with shared markings

When sources share a stem (same rhythm, different pitches, same markings), the marking renders **once** on the combined chord — not duplicated.
Matching tuplets retain one tuplet group, with both players' pitches on each
shared stem.

- Fl 1: C5 staccato, _ff_
- Fl 2: E5 staccato, _ff_
- Result: C5+E5 chord, single staccato, single _ff_.

## 8a. Segments and switch minimization (Planned)

Merge mode is chosen per **segment**, not per measure, and the choice is made
for the whole passage at once so the score switches modes only when the music
requires it or the switch clearly improves legibility.

Standard engraving practice avoids distracting changes of presentation, but a
change does not have to wait for a complete rest. Engravers often switch where
one player pauses, at a strong beat, or where the texture changes, even while
the line continues. Viritura therefore does not hard-code a phrase definition.
Like the [page-turn planner](page-layout.md#4-page-turn-aware-pagination-parts),
which chooses page breaks by cost before laying out each page, the condensing
solver chooses its own **breakpoints** from candidate boundaries, then engraves
each passage between them in one mode. Which modes are acceptable at all
(crossed voices, single-stem unisons, hidden rests, separate staves, label
wording) is a house-style choice, described under
[House-style options](#house-style-options).

### Segment boundaries

A condensed staff's timeline is cut into segments at:

- every barline;
- every point inside a measure where **all** sources have a beam break: no
  beam, tuplet, or sounding note of any source spans the point. Rests do not
  span a boundary. Beam breaks follow the authored beaming where present and
  the meter's automatic beam grouping otherwise;
- every authored condensing change position (see
  [Position-bearing condensing changes](#position-bearing-condensing-changes)).

A boundary inside a held note, beam, or tuplet of any source is never valid,
because one stem or beam cannot change voice allocation part-way through. Ties
may cross a boundary; the tie connects the shared stem to the continuing
player's voice. A measure with no internal boundary is a single segment, which
reproduces today's measure-level behavior.

### Breakpoint cost

Every segment boundary is a candidate breakpoint. Its cost comes from the
musical cues present there; the cheapest cue present wins:

| Cost      | Cues at the boundary                                                                                           |
| --------- | -------------------------------------------------------------------------------------------------------------- |
| None      | Authored condensing change (a required breakpoint)                                                             |
| Very low  | Every player rests; double barline, rehearsal mark, key or meter change; fermata, caesura, or breath mark      |
| Low       | One player rests, enters, or ends a slur while another continues; a slur ends in every player                  |
| Medium    | Downbeat or primary beat of the meter                                                                          |
| High      | Any other beam break                                                                                           |
| Very high | Inside a slur, tie, or hairpin of any player; still valid, used only when no single mode can span the boundary |

A longer rest lowers the cost further, and a system start lowers any
boundary's cost by one step, since the reader re-orients there. These are
costs, not rules: a rest in every player is a cheap place to break, but the
solver breaks there only if the passages on either side are cheaper apart than
together.

### Feasible modes per segment

Each segment is analyzed with the [§8 decision rules](#decision-rules) applied
to that segment's content only, producing a **set** of feasible modes rather
than one answer:

| Mode        | Feasible when                                                                |
| ----------- | ---------------------------------------------------------------------------- |
| AllRest     | No source sounds in the segment                                              |
| Solo(p)     | Only player `p` sounds; the others rest throughout the segment               |
| Unison      | All sounding sources match pitch, rhythm, and markings                       |
| Shared stem | Same rhythm, compatible markings, crossing within tolerance, no shared pitch |
| Split stems | Always (except AllRest, which needs no voices)                               |

A pitch both players sound together would print as one notehead on one stem
inside a chord and read as a single player, so by default it makes Shared stem
infeasible for that segment; the segment needs Unison or Split stems, where the
shared notehead takes two stems. The house-style option **Unison inside
chords** can allow it instead.

Markings that span segments (slurs, hairpins, text expressions) are compared
over their full extent. A spanning marking that conflicts between players makes
every single-voice mode infeasible in each segment it touches.

A crossing (a lower-numbered player sounding below a higher-numbered player)
makes Shared stem infeasible, which matches the current engine: a chord reads
from the top down as players 1, 2, so a crossed chord names the wrong player.
The only way to show a crossing on one stem is a **voice-order label**, the
player numbers stacked in pitch order (`2.` above `1.`) over the crossed note.
It is strongly discouraged; the house-style option **Crossing tolerance**
permits it at high cost. Stemless notes (whole notes and longer) are the
exception: split stems cannot show who plays which notehead, so a crossing
of stemless notes always takes a voice-order label, in any mode.

A brief unison inside a split-stems passage stays Split stems; the shared pitch is
engraved as one notehead with two stems. Whether a longer unison collapses to a
single stem with `a 2` is decided by the solver, and the house-style option
**Single-stem unison** can restrict it to low-cost breakpoints.

### Choosing breakpoints and passages

The solver partitions each condensed staff into **passages** between chosen
breakpoints and gives each passage one mode. A mode is feasible for a passage
when it is feasible for every segment in it; all-rest segments are compatible
with any mode. Split stems is feasible for every passage that sounds, so a
solution always exists.

The total cost of a partition is the sum of:

- **Mode cost.** Simpler notation is cheaper: Unison < Solo < Shared stem <
  Split stems, scaled by the passage's duration, so a long unison is worth more
  than a one-beat unison.
- **Breakpoint cost.** The [cost](#breakpoint-cost) of each boundary where a
  new passage starts. Adjacent passages must differ in mode; otherwise
  joining them is always cheaper.
- **Label cost.** Each label a passage prints at its start (`a 2`, `1.`, `+2`,
  `Div.`), which depends on the previous passage's mode and the label style.
  Labels close together compound: each further label in the same phrase
  (the stretch between very-low-cost breakpoints) costs more than the last.
  One divergence inside a unison costs two labels (the chord and the `a 2`
  that restates the unison after it) and stays a unison; several divergences
  in one phrase cost more than split stems for the whole phrase, so the phrase
  goes to split stems. See [Passing chords](#passing-chords).
- **Rest visibility.** A split-stems passage shows a resting player's rests; a Solo
  passage hides them and prints a player label. Solo is infeasible for a rest
  shorter than the house-style minimum hidden rest length.
- **Authored changes.** An authored condensing change is a required
  breakpoint with a fixed mode until the next change or a return to automatic.

The solver is a dynamic program over boundaries, keyed by boundary and the mode
of the passage ending there (the previous mode decides the next label). For
each end boundary it scans start boundaries backward, intersecting segment
feasibility as it goes, so the run time is `O(boundaries × passage length ×
modes²)`. A maximum passage length (a few systems) bounds the scan without
changing results in practice; longer passages in one mode are still possible
as a chain of same-mode-feasible candidates through a cheap boundary.

Because each passage carries one mode, frequent labels inside a short figure
are never cheaper than one mode for the whole figure:

- a short figure whose notes would alternate `a 2`, shared stem, `a 2` is one
  split-stems passage with no labels inside it, because two extra breakpoints and
  two labels cost more than split stems over a few notes;
- a passage that is mostly split stems does not flip to `a 2` for one matching beat
  and back;
- a long unison that diverges for one beam group breaks only around that
  group, because the unison on either side outweighs two breakpoints;
- a brief rest in one player inside a split-stems passage keeps split stems with a
  visible rest instead of switching to `1.` and back;
- ties are broken deterministically: prefer fewer passages, then cheaper
  breakpoints, then earlier ones.

**Incremental re-evaluation.** Authored changes are fixed breakpoints, so the
solver runs independently between them. Within a region, the forward
dynamic-programming states before an edit are reused; the solver recomputes
from the edited segment forward and stops once its states match the previous
solve's, so the cost of an edit tracks how far its effect actually reaches.

### Splitting onto separate staves

Some passages read better on separate staves than as split stems on one. Staff
count is decided per system, because changing it mid-system needs ossia-style
infrastructure ([§11](#mid-system-staff-count-changes)). Within each system,
the passage solver still chooses modes for whichever staves exist.

For each system, the engine compares candidate groupings of a condensed
staff's players: the full group, and splits that keep players adjacent in
score order (for players 1-3: `1.2.3`, `1.2 + 3`, `1 + 2.3`, `1 + 2 + 3`). The
group-pairing rules in [§7](#adding-a-condensed-score--auto-generation-rules)
seed the full group. A grouping's cost is the optimized mode cost of each of
its staves plus a cost per added staff for the vertical space it takes.

**Forced splits.** A grouping is infeasible on one staff when:

- players with incompatible transpositions sound at the same time;
- more independent lines sound at once than the staff's voice capacity;
- an authored layout or condensing change requires separate staves.

Different clefs are not a forced split: the condensed staff uses the top
player's clef ([Clef handling](#clef-handling)).

**Preferred splits.** Split stems cost more on one staff when the players'
rhythms are independent for most of the system, their ranges need many ledger
lines in opposite directions (including lines caused by the shared clef),
chords in both voices collide, or crossing
exceeds the house-style tolerance for long stretches. When these costs exceed
the cost of the added staff, the system splits.

**Stability.** Changing a staff's split between adjacent systems costs extra,
so the score does not alternate staff counts system by system. Authored
systems keep today's behavior: they split if any measure requires it.

**Line breaking.** A split changes system height, which can move system
breaks. The engine chooses groupings for a system with its breaks fixed and
reflows once. If a reflow would change the grouping again, it keeps the
previous grouping, so layout always converges.

**Labels.** Split staves use the individual players' staff names. When players
rejoin, the condensed staff name returns at the system start and the mode
label (`a 2`, `1.`) marks the first entry.

### Labels from the chosen path

Labels are derived from the transitions in the chosen path, not from a
measure-to-measure comparison:

- A label attaches to the first sounding note of the segment where the new
  mode begins, including mid-measure, and is placed above the staff.
- Restating a continuing label at a system start, after rests, or at a page
  turn is a [house-style option](#house-style-options).
- Returning to Unison after any divergence restates `a 2`, whether the
  players diverged by pitch (a chord) or by rhythm (split stems). Without it
  the reader cannot tell whether the line is still shared. This is a fixed
  rule, not a house-style option.
- A crossing that the chosen mode cannot show by stem direction takes a
  [voice-order label](#feasible-modes-per-segment): the player numbers
  stacked in pitch order above the crossed note.
- An all-rest stretch inside a passage does not end it. After a rest at least
  as long as the house-style restatement threshold (default one measure), the
  label is restated at the next entry.
- Solo labels use the **player number** from player identity
  ([§1](#1-doubling)), not the source's position in `sources[]`, and stay
  correct when a source has no content in a measure.
- The `a 2` / `+2` / `1.` / `Unis.` / `Div.` choices follow
  [Player labels and rest handling](#player-labels-and-rest-handling) and the
  string-section idiom, applied to the new segment's mode and the previous
  sounding segment's mode.
- With three or more players, labels name the players involved (`1.2`, `a 3`,
  `1.2 a 2` while player 3 rests), so a partial unison is never read as all
  players.
- For string sections, `Tutti` restores the full section after a solo or
  subgroup; it is not a synonym for `Unis.`, which restores a single line after
  `Div.`.
- Generated labels keep their [`condensingLabels`](./viritura-extensions.md#condensinglabels)
  display overrides, keyed by the segment position at which they are placed.

### House-style options

Engraving sources agree on the goals (player ownership is never ambiguous,
markings keep their meaning and scope, and presentation is stable within a
phrase) but leave many choices to house style. Store these on the condensed
score definition, so a conductor's score and a study score can differ, with
these defaults:

| Option                        | Values                                                | Default            |
| ----------------------------- | ----------------------------------------------------- | ------------------ |
| Unison wording                | `a 2`, `a2`, `à 2`, `zu 2`, custom                    | `a 2`              |
| Solo player wording           | `1.`, `I`, `1°`, `1. solo`, custom                    | `1.`               |
| Return-to-chord courtesy      | Off, `+2`, `a 2`                                      | `+2` after a solo  |
| String section idiom          | Auto by instrument, always, never                     | Auto by instrument |
| Restate at system start       | On, off                                               | Off                |
| Restate after rest            | Off, from a minimum rest length                       | From one measure   |
| Restate at page turn          | On, off                                               | Off                |
| Single-stem unison            | Always, only at low-cost breakpoints, never           | Always             |
| Shared-stem chords            | Allowed, never                                        | Allowed            |
| Crossing tolerance            | None, voice-order label                               | None               |
| Voice-order label placement   | Stacked above, split above and below the staff        | Stacked above      |
| Player label wording          | Numbers, performer names                              | Auto by instrument |
| Octave doublers on one staff  | Never, string basses, any octave pair                 | Never              |
| Unison inside chords          | Two stems (split stems), single stem                  | Two stems          |
| Hide rests of a silent player | Off, from a minimum length                            | From one measure   |
| Switch stability              | Low, normal, high (scales breakpoint and label costs) | Normal             |
| Maximum players per stem      | 2, 3, 4                                               | 2                  |
| Split staves                  | Only when forced, when clearer, eagerly               | When clearer       |
| Condensed staff clef          | Top player, per-staff override                        | Top player         |
| Staff-count stability         | Low, normal, high                                     | Normal             |

Instrument detection for the string idiom uses the instrument catalog
identity rather than matching part names. **Player label wording** defaults to
performer names for voices (`Mabel`, `Both`) and to numbers for instruments.
Options that change feasibility
(crossing, unison inside chords, shared-stem chords, hidden-rest length,
maximum players per stem, separate staves, octave doublers)
change which modes or groupings the solver may choose; switch stability scales
its costs; wording, clef, label placement, and restatement options affect
presentation only. Splitting voice-order labels above and below the staff
needs below-staff labels and a rule for three or more voices
([§11](#below-staff-and-voice-order-labels)).

### Doublings

A performer's [instrument changes](#1-doubling) take part in condensing:

- **A switch is a required breakpoint.** The engine already starts a new
  passage there. A switch always falls in the player's rests, so it is also a
  very-low-cost place for the other players to change mode.
- **Groupings can change at a switch.** Transposition compatibility is
  checked for the instrument active in each passage, so the same player can
  share a staff, need a separate staff after a switch, and rejoin later.
  [Staff-count stability](#splitting-onto-separate-staves) does not resist a
  split forced by a switch.
- **Condensing and instrument-change labels combine.** On a condensed staff
  the change warning and entry label name the player: `2. to Flgh.`, then
  `2. Flgh.` at the entry. The texts come from the performer's change-label
  templates. A warning that falls inside the other player's solo goes above
  the staff with the player number.
- **One performer playing two parts at once** (a performer with no
  instrument changes) keeps the parts as independent voices; they are never
  merged as a unison or a solo.

### Octave doublers

Instruments an octave apart (piccolo and flute, contrabassoon and bassoon,
double bass and cello) are written in the same octave when they double, so in
written pitch their lines coincide. When the house-style option **Octave
doublers on one staff** allows a pair, it may share a staff even though the
transpositions differ, because they differ only by octaves. Any other
transposition difference still forces separate staves.

- Labels name the instruments, never `a 2`: `Picc. + Fl.`, `Vc. + Cb.`,
  `2. + Cbsn.`. `a 2` would say the same instrument plays the same pitch.
  When one of the pair rests, the other is named (`Vc.`).
- A doubler can share one voice of a multi-player staff: two bassoons in
  split stems with the contrabassoon doubling Bassoon 2's voice.
- Defaults follow common practice. Cellos and basses sharing a staff is
  common in older orchestral scores; flute and piccolo in written unison
  appears in band scores but rarely in orchestral ones; a contrabassoon shares
  a bassoon staff only occasionally. The option is off by default, and score
  templates may enable it (string basses for a classical orchestra, any
  octave pair for a band).

Universal rules are not options: source parts are never changed by
condensing, ties and durations are preserved through every switch, markings
merge only when meaning and scope match, and transpositions that differ by more
than octaves never share a stem.

### Worked examples

Each example is the target the engine must reproduce. Its image shows four
staves: **Intended**, the hand-written condensed staff (the spec, with the
[default house style](#house-style-options)); a contrasting staff; and the
players as written below them. The contrasting staff has one of two roles:

- **Wrong**: a plausible condensing that no house-style option produces,
  because it misrepresents the music or breaks a fixed rule. It shows what
  feasibility and the fixed rules exclude.
- **Alternative**: the intended output under another house style, named with
  the [option](#house-style-options) and value that select it. It shows that the
  default is a preference, not a rule, and becomes a second acceptance target
  once that option is implemented.

The sources live in [`mnx/fixtures/condensing/`](../../mnx/fixtures/condensing/),
one `.mnx` per example with its rendered `.svg` beside it. Each document has
two views: **Spec**, the image shown here, where the Intended and contrasting
staves are engraved from separate hand-written parts rather than by the
condenser; and **Condensed**, the players on one staff condensed by the engine,
which acceptance tests compare against the Intended staff. Regenerate the
images with `pnpm --filter @viritura/website generate:condensing-examples`.

Each derivation lists the segments, the modes feasible in each, and why the
solver's cheapest partition is the intended one. Unbeamed quarter notes make
every beat a segment boundary unless a longer note spans it.

#### Unison

![One line marked a 2](../../mnx/fixtures/condensing/unison.svg)

Every segment allows Unison. One Unison passage needs no breakpoint and one
`a 2` label, which no other partition beats.

**Alternative** (Single-stem unison: never): split stems throughout, one
notehead with two stems and no label. Some editions prefer it because each
player's stem is always visible; the default reads more cleanly.

#### Shared stem

![Shared-stem chords](../../mnx/fixtures/condensing/shared-stem.svg)

Every segment has the same rhythm, no shared pitch, and no crossing, so
Shared stem is feasible throughout. One shared-stem passage prints no label,
because the previous mode is not a solo.

**Alternative** (Shared-stem chords: never): split stems for matching rhythms.
Some editions keep each player on its own stem throughout so voice leading is
explicit; by default it costs more than Shared stem and doubles every stem.

#### Split stems

![Opposite stems](../../mnx/fixtures/condensing/split-stems.svg)

Flute 1's half notes span the quarter-note boundaries, so each half-bar is one
segment, and in each the rhythms differ. Only Split stems is feasible.

**Wrong:** chords in the faster player's rhythm. Repeating Flute 1's half notes
as quarters changes what Flute 1 plays, so it is never a feasible mode.

#### Crossing

![Split stems for the whole bar](../../mnx/fixtures/condensing/crossing.svg)

Beat 3 crosses (Flute 1 below Flute 2), so only Split stems is feasible there; the
other beats also allow Shared stem. Shared stem, Split stems, Shared stem would need
two high-cost breakpoints at weak beam breaks inside one measure, which costs
more than Split stems for three extra beats.

**Wrong:** chords throughout. On beat 3 the chord C5+E5 reads as Flute 1 on
E5, but Flute 1 plays C5. A chord can show a crossing only with a
voice-order label (`2.` stacked above `1.`), which the default Crossing
tolerance does not allow for stemmed notes; see
[Crossed whole notes](#crossed-whole-notes) for where it is required.

#### Crossed whole notes

![2. above 1. over a crossed whole-note chord](../../mnx/fixtures/condensing/crossing-whole-notes.svg)

Flute 1 and Flute 2 swap pitches in whole notes. Whole notes have no stems,
so split stems would look the same as the chord; only a label can show who
plays which note. The crossed bar takes the voice-order label `2.` above `1.`
over the chord. The first bar is not crossed and needs none.

**Wrong:** the crossed chord without a label, which reads as Flute 1 on E5.

A house style may instead print `2.` above the staff and `1.` below it. That
needs below-staff labels and a rule for three or more voices, which are
[not yet specified](#below-staff-and-voice-order-labels).

#### Short figure

![Split stems with no labels](../../mnx/fixtures/condensing/short-figure.svg)

The unison hits allow Unison or Split stems (a shared pitch rules out Shared stem);
the beat-3 hit allows Shared stem or Split stems; the shared rests are compatible
with anything. `a 2`, chord, `a 2` needs two breakpoints and two `a 2` labels
within a few beats. One split-stems passage needs none, so it wins even though the
rests make those breakpoints cheap. The unison hits take one notehead with two
stems.

**Alternative** (Switch stability: low): `a 2`, chord, `a 2` restated at the
next bar. It states the texture of every hit exactly, at the cost of three
label changes inside one short figure. [Passing chord](#passing-chord) shows
the opposite outcome: one divergence in a longer unison keeps `a 2`.

#### Cadence split

![a 2, then split stems at the cadence](../../mnx/fixtures/condensing/cadence-split.svg)

The first six beats allow Unison. Flute 1's final half note spans beat 4, so
beats 3 and 4 of bar 2 form one segment where the rhythms differ: Split stems only.
Unison for six beats, then Split stems, costs one medium breakpoint (a primary beat)
and one label; Split stems throughout would pay Split stems' cost over the whole line.

**Alternative** (Switch stability: high): split stems for the whole line
because its last two beats diverge, avoiding a mid-line change.

#### Brief rest

![Split stems with a visible rest](../../mnx/fixtures/condensing/brief-rest.svg)

The opening half-bar has only Flute 1 sounding, so Solo(1) would be feasible,
but the rest is shorter than the default one-measure minimum for hiding rests.
Every other segment is Split stems only, so the passage stays Split stems and Flute 2's
rest stays visible.

**Alternative** (Hide rests of a silent player: from half a measure): `1.`
over the first half-bar with Flute 2's rest hidden, then split stems. By
default a half-bar solo label inside a split passage costs a label and a
breakpoint to save one rest. Under this option, or when an authored override
forces `1.`, the solo note takes its default stem direction and no rest is
drawn. **Wrong** under any option: a forced up-stem with the rest hidden; stems
are forced up or down only where both voices are drawn.

#### Solo entry

![1. then a 2](../../mnx/fixtures/condensing/solo-entry.svg)

Bar 1 allows Solo(1) (a whole-measure rest meets the minimum) or Split stems; bar 2
allows Unison or Split stems. Solo then Unison costs one breakpoint where a player
enters (low cost) and two labels, `1.` and `a 2`; Split stems throughout would show
a bar of rests and lose the unison.

**Alternative** (Hide rests of a silent player: off): split stems throughout,
with a whole-bar rest for Flute 2. Showing every rest avoids labels entirely.

#### Top player's clef

![Shared chords in tenor clef](../../mnx/fixtures/condensing/top-clef.svg)

The derivation matches [Shared stem](#shared-stem). The clefs differ, which
never forces a split: the staff uses Bassoon 1's tenor clef, and Bassoon 2's
part keeps its bass clef.

**Wrong:** split stems because the source clefs differ (what the engine does
today). A clef difference never selects a mode; the clef option only chooses
which clef the staff shows.

#### Double stop and divisi

![A double stop, then div. and unis.](../../mnx/fixtures/condensing/double-stop-divisi.svg)

Two desks of first violins on one staff. In bar 1 both desks play the same
double stop, so the chord is played by every player: Unison, no label. In bar
2 the desks divide into two lines in the same rhythm: Shared stem, which the
string idiom labels `div.`; the half note rejoins as `unis.`.

**Wrong:** `div.` on the double stop. A chord that every player plays is not
a division; the label follows the players, not the number of noteheads.

#### Three players

![a 3, then 1.2 and 3. on split stems](../../mnx/fixtures/condensing/three-players.svg)

Three flutes enter in unison (`a 3`) and play three-note chords. In bar 2
Flutes 1 and 2 play one line in unison and Flute 3 another. Split stems with
`1.2` on the upper voice and `3.` on the lower name the players of each line.

**Wrong:** two-note chords. With three players on two noteheads, the reader
cannot tell which note Flute 2 plays. A two-note chord on a three-player
staff always needs labels or split stems.

The lower voice's `3.` is printed below the staff, which needs
[below-staff labels](#below-staff-and-voice-order-labels).

#### Vocal duet

![Mabel, Edith, Both](../../mnx/fixtures/condensing/vocal-duet.svg)

Two singers share a staff and trade a line: Mabel sings, Edith answers before
Mabel's last note ends, and both sing the final note. Voices are labeled by
performer name (the default **Player label wording** for voices), and each
voice keeps its own lyrics. The overlap uses split stems, as in
[Overlapping handoff](#overlapping-handoff); the final note is a chord labeled
`Both`.

**Wrong:** the same notes with no names. The reader cannot tell who sings
which line, and the lyric line below the staff mixes both singers' words.

#### Doubling on a shared staff

![2. to Flgh., then 2. Flgh.](../../mnx/fixtures/condensing/doubling-shared.svg)

Trumpet 2 switches to flugelhorn, which is also in B♭, so the player stays on
the condensed trumpet staff. The switch falls in Trumpet 2's rest, where
Trumpet 1 continues as `1.`. The change warning names the player
(`2. to Flgh.`), and the entry label names both the player and the instrument
(`2. Flgh.`). See [Doublings](#doublings).

**Wrong:** `To Flgh.` and `Flgh.` without the player number, which reads as
both trumpeters changing.

#### Doubling that joins a group

![Oboes 1.2 with a separate English horn, then a 3](../../mnx/fixtures/condensing/doubling-joins-group.svg)

The third oboist starts on English horn, which is in F and cannot share a stem
with the oboes while both sound. The first system shows Oboes 1.2 with the
English horn on its own staff. At the switch to oboe, the player joins the
group: the second system has one staff, `Oboes 1.2.3`, and the next entry is
`a 3`. The spec image shows both target staves in one system; the acceptance
test engraves the target as two systems.

**Wrong:** the English horn's written notes on the oboe staff. Its written
pitches sound a fifth lower than the oboes', so the chord misstates the
harmony.

#### Octave doublers: flute and piccolo

![Picc. + Fl. in written unison](../../mnx/fixtures/condensing/flute-piccolo.svg)

A band score with **Octave doublers on one staff** enabled. The piccolo sounds
an octave higher but is written in the same octave, so the written unison is
one line labeled `Picc. + Fl.`. In bar 2 the lines diverge into chords.
See [Octave doublers](#octave-doublers).

**Wrong:** `a 2`, which says two of the same instrument play one pitch.

#### Octave doublers: bassoons and contrabassoon

![Bassoon 1 above, 2. + Cbsn. below](../../mnx/fixtures/condensing/bassoons-contrabassoon.svg)

The contrabassoon doubles Bassoon 2 an octave below and shares its voice,
labeled `2. + Cbsn.`; Bassoon 1 has the upper voice. When the contrabassoon
rests in bar 2, the lower voice is labeled `2.` alone. These labels are below
the staff, which needs [below-staff labels](#below-staff-and-voice-order-labels).

**Wrong:** no labels, which hides that a third instrument doubles the lower
line and when it stops.

#### Octave doublers: cellos and basses

![Vc. + Cb. on one staff](../../mnx/fixtures/condensing/cellos-basses.svg)

A classical orchestral score where cellos and basses share the bass line.
While both play, the shared staff name says so and no label is needed. When
the basses rest, the line is labeled `Vc.`; when they return, `Vc. + Cb.`.

**Wrong:** `1.` and `a 2`. Cellos and basses are sections of different
instruments, not numbered players.

### Judgment calls (Decisions needed)

These examples have more than one defensible answer. Each states a provisional
**Intended** choice and the reasoning; the solver's costs are tuned to these
only once each decision is confirmed.

#### Passing chord

![a 2, chord, a 2](../../mnx/fixtures/condensing/passing-chord.svg)

A unison line in which Flute 2 takes a lower note for one beat, in the same
rhythm. **Intended:** `a 2`, the chord, then `a 2` restated on the next beat.
The restatement is [required](#labels-from-the-chosen-path): without it the
reader cannot tell whether the line after the chord is still shared.
**Wrong:** the chord with no restatement, which leaves the unison unclear.

One divergence costs one extra label, which is cheaper than split stems for
the whole line. [Passing chords](#passing-chords) shows where that stops
being true.

#### Passing chords

![Split stems for a line with several divergences](../../mnx/fixtures/condensing/passing-chords.svg)

The same texture with a divergence on almost every other beat. **Intended:**
split stems for the whole phrase, with matching notes on one notehead with two
stems. **Alternative** (Switch stability: low): `a 2` restated after each
chord. It is correct, but three `a 2` labels in six notes crowd the line.

_Decision needed._ How label cost compounds within a phrase, so that one
divergence keeps `a 2` and several turn the phrase to split stems. The
[label cost](#choosing-breakpoints-and-passages) proposes that each further
label in a phrase costs more than the last; the rate needs tuning against
this pair of examples, [Rhythmic blip](#rhythmic-blip), and
[Rhythm flips](#rhythm-flips).

#### Rhythmic blip

![a 2, split stems for one beat, a 2](../../mnx/fixtures/condensing/rhythmic-blip.svg)

A unison line in which Flute 1 divides one quarter into two eighths.
**Intended:** `a 2`, split stems for that beat, then `a 2` restated on beat 4
where the players rejoin. **Wrong:** no restatement after the split, which
leaves the reader unsure whether beat 4 is shared.

This follows the same rule as [Passing chord](#passing-chord), with a rhythmic
divergence instead of a pitch divergence. With several such divergences in
one phrase, the phrase goes to split stems, as in
[Passing chords](#passing-chords).

#### Overlapping handoff

![1., overlap, 2.](../../mnx/fixtures/condensing/overlapping-handoff.svg)

Flute 1 finishes a phrase as Flute 2 enters, overlapping by one beat.
**Intended:** `1.`, split stems for the overlap bar, then `2.`.
**Alternative** (Hide rests of a silent player: off): split stems for all three
bars, with a whole-bar rest for each player in turn.

_Decision needed._ Where `2.` goes: at Flute 2's entry inside the split bar (on
its voice) or where it becomes the only player (shown here).

#### Rhythm flips

![split stems, then a 2](../../mnx/fixtures/condensing/rhythm-flips.svg)

The players match on beats 1 and 3 and differ in rhythm on beats 2 and 4, then
rejoin in bar 2. **Intended:** split stems for bar 1, `a 2` at bar 2.
**Alternative** (Switch stability: low): `a 2` restated on every matching
beat. Each restatement is correct, but the repeated `a 2` is the label
density the solver must avoid.

This is the rhythmic counterpart of [Passing chords](#passing-chords) and
follows from the compounding label cost: four breakpoints and three labels in
one bar cost more than split stems for four beats.

#### Solo gap

![a 2, 1., a 2](../../mnx/fixtures/condensing/solo-gap.svg)

Flute 2 drops out for one full bar of a unison line. **Intended:** `a 2`, `1.`,
`a 2`, one label per bar. **Alternative** (Hide rests of a silent player: from
two measures): split stems throughout with a whole-bar rest.

_Decision needed._ Whether a one-bar gap is worth two label changes. The
default one-measure minimum for hiding rests says yes; a house style that
prefers fewer labels might show the rest instead.

#### Soloist joins the chorus

![Edith with Altos, then Edith with Sopranos](../../mnx/fixtures/condensing/soloist-joins-chorus.svg)

A soloist sings with the chorus, first doubling the altos and then the
sopranos, as in the Act I finale of _The Pirates of Penzance_. Her part
doubles a section's line, so it adds no notes; only a label shows which line
she sings. **Intended:** `Edith with Altos` below the staff, then
`Edith with Sopranos` above it at the change. **Wrong:** no labels, which
loses where the soloist is.

_Decision needed._ The wording, and whether the label follows the voice
(below for the lower line, which needs
[below-staff labels](#below-staff-and-voice-order-labels)) or always goes
above. A soloist with an independent line keeps a voice of her own, as in
[Vocal duet](#vocal-duet).

Not yet illustrated: automatic splits onto separate staves on their own
(Doubling that joins a group shows one forced by a switch), and the
house-style options no Alternative staff covers yet (wording, restatement at
system starts and page turns, and the clef override).

### Editing and routing

Note-input routing ([§5](#5-the-condensing-popover--routing--changes)) uses the
mode of the segment at the input position. Because a change of notes can
change segment feasibility, routing is recomputed after each edit, as it is
today per measure. Layout-only transitions never modify the source parts.

## 9. Other engraving rules

### Voice capacity

- Up to **4 independent voices** on a condensed staff (matches the multi-voice input system). Handles two instruments × two internal voices each.
- **Unlimited shared-stem chords** — a4, a6, or larger chords stack naturally. Hollywood scores routinely use a6 for string sections.
- For normal orchestral instruments, multi-voice + condensing is unusual. If an instrument uses internal multi-voice writing, it typically shouldn't be condensed.

### Player labels and rest handling

| Scenario                                | Rendering                          | Label                            |
| --------------------------------------- | ---------------------------------- | -------------------------------- |
| Only player 1 playing                   | Normal stems (no direction forced) | `1.`                             |
| Player 2 joins in unison                | Single voice                       | `a 2`                            |
| Player 2 joins in harmony (same rhythm) | Single voice, combined chord       | `+2` (courtesy)                  |
| Players diverge (different rhythms)     | Split stems (stems up/down)        | `1.` / `2.` on respective voices |

Player labels attach to the first sounding note of the passage, not to an
opening rest. This includes entries inside tuplets; labels for a mid-measure
unison entry remain attached to the point where the players join.

**Rest hiding rule.** Prefer hiding rests by showing a player label (`1.`) when the other player rests through a passage. A rest that only lasts part of a split-stems passage stays visible rather than causing a switch; the [passage solver](#choosing-breakpoints-and-passages) decides between the two.

A hidden rest and a forced stem direction never appear together. A solo
segment, chosen by the solver or by an authored override, uses default stem
directions and draws no rest for the silent player, even inside a measure that
splits stems elsewhere. Stems are forced up or down only while both voices
are shown.

In split-stems mode, only entirely resting sequences are suppressed. Notes inside
tuplets (including nested tuplets) and multi-note tremolos count as active music;
a sequence containing those notes plus ordinary rests must remain visible.
This includes trailing rests when one player stops while the other continues.

Visible rests use the same clearance rules as ordinary multi-voice staves:
upper-voice rests move upward and lower-voice rests downward in staff-line
increments until they clear horizontally overlapping note and beam ink.
This preserves voice order even in crossed or extreme registers, includes
beams spanning a later rest, and honors explicitly authored rest positions.

### Transposition constraints

Instruments with incompatible written transpositions cannot share a staff
while both contribute notes to the same measure. An authored multi-source
staff with that conflict renders as separate staves for the affected layout
range.

An authored staff can share sources that **take turns by measure**. Each
sounding source sets the staff's written pitch and key, and the staff retains
that written context through rests. When different instruments take turns,
their entries use the instrument's short name (or full name if none is given)
instead of a player number.
Rests, including measures with text but no sounding notes, do not cause the
same instrument label to repeat at its next entry.
Instrument entry labels erase underlying ink so a barline cannot print through
the name. Player markings such as `a 2` retain their usual presentation.
This does not infer a single doubling player or insert "To ..." reminders.

- B♭ Cl 1 + B♭ Cl 2 → can condense.
- Ob 1 + English Horn → can share when alternating by measure, not while both sound in the same measure (Ob in C, EH in F).
- Ob 1 + Ob 2 → can condense.

They _can_ share a condensing **group**, however. When an EH player doubles on Oboe 3, they can condense with Ob 1+2 while they're on Oboe; they get their own staff while on English Horn.

Auto-condensing still never pairs incompatible transpositions, and the
condensing-change dialog grays out invalid pairings.

### Clef handling

On a shared staff where different instruments alternate, an entry uses the
sounding source's clef, even if the source declared it in an earlier measure.

If source parts use different clefs while sharing a condensed staff, the staff
engraves every player in the **top player's clef**; each source part keeps its
own clef. Standard engraving practice routinely gives a condensed score a
different clef from the parts. Clef conflicts never force split stems or split staves by
themselves; ledger-line burden in the shared clef feeds the
[split cost](#splitting-onto-separate-staves) instead. (Planned: the engine
currently forces split stems when source clefs differ.)

Scores can **override the clef** for a condensed staff — e.g., Bassoon 1+2 share tenor clef in the condensed score while Bassoon 2's individual part keeps bass clef. The clef override lives on the condensed staff's layout definition and does not affect source parts.

### Grand staff condensing

Grand-staff instruments (piano, harp, organ) condense as a unit — both staves of a piano are one source. Piano 1 + Piano 2 condensed produces a grand staff with up to 4 voices (2 per piano × 2 staves). Rare but occurs in large orchestral scores (Mahler, Strauss).

### Instrument add/remove cascade

Adding an instrument in the full score automatically places it in all condensed score definitions, using the §7 auto-generation rules. Removing a source instrument cleans up all references across all score definitions.

## 10. Key data types

```typescript
// @viritura/core
interface LayoutStaff {
  type: "staff";
  id?: string;
  sources: LayoutSource[];
}

interface LayoutSource {
  part: string;
  staff?: number;
  stem?: string;
  voice?: string;
}

interface SystemDefinition {
  layout?: string; // layout at system start
  measure: string; // start measure
  staffChanges?: StaffChange[];
}

interface StaffChange {
  staff: string; // ID of a staff in the system layout
  start: MeasureRhythmicPosition; // inclusive
  end?: MeasureRhythmicPosition; // exclusive; defaults to the system end
  sources: LayoutSource[]; // replace that staff's sources for the range
}

interface ScoreDefinition {
  name?: string;
  layout?: string; // default layout
  pages?: PageDefinition[]; // per-page/system overrides
}
```

Staff changes do not alter the system's staff count, order, grouping, symbols,
or barline connections. Changes on different staves may overlap, but ranges on
the same staff must not overlap. The obsolete `layoutChanges` form is rejected;
use `staffChanges` for source changes or a new system for structural changes.

Orchestral staff splitting remaps replacement sources onto the split players
when the targeted staff survives. The split is rejected if a target no longer
has a single surviving staff, a source or label cannot be mapped, or the
transformation would discard a score view containing authored staff changes.

## 11. Remaining work

### In-measure staff changes

The explicit engraving path projects sources at exact rhythmic positions
without changing the system's physical staff structure. It retains the
original beat cursor and source identity when a voice is only partly visible.
The projected content drives the merge mode for each span. Written pitches,
clef changes, and chord-symbol ownership follow the active sources.

### Beam-break-granularity merge analysis

Implement [§8a](#8a-segments-and-switch-minimization-planned). Merge mode is
currently evaluated per measure, with additional boundaries at performer switches
and staff changes. Labels use the staff's player order, so missing measures and
inactive doubling parts do not shift player numbers. The first applicable
condensing-mode override in player order wins; an inactive doubling part cannot
override its player's active part. String-section idiom is still chosen by
matching part names, octave doublers never share a staff, labels never combine
with instrument-change labels, and `a 2` is not restated after a divergence.

Before implementing this, replace the provisional whole-measure override shape
described below so manual and automatic transitions use the same positional
model. House-style options need a schema entry on the score definition
(`scores[]._x.viritura`) in
[viritura-extensions.md](viritura-extensions.md) and a settings surface for
the condensed score.

Acceptance starts from the [worked examples](#worked-examples): the engine's
condensed view of each example must engrave the same as its intended view.
It should also cover unison-to-split-stems and split-stems-to-unison transitions within
one measure, including automatic beam breaks, player labels, and conflicting
markings; passages where switching is avoided (one matching beat inside
split stems, a brief rest inside split stems, a unison inside a slur, a short phrase with
rests whose fragments would alternate `a 2` and shared-stem chords); a condensed staff
in the top player's clef while the parts keep theirs; switches
preferred where one player rests or at strong beats over weak beam breaks;
each restatement option; automatic splits onto separate staves, their
stability across systems, and convergence after reflow; three-player labels;
each house-style option's
effect on mode choice or wording; and incremental re-evaluation matching a
full recompute. Confirm that edits in the condensed view still reach the
intended source parts and that parts remain unchanged by layout-only
transitions. Measures with no internal segment boundary keep their current
output.

### Position-bearing condensing changes

Manual overrides currently live on
`parts[].measures[]._x.viritura.condensingOverride`, even though the decision
belongs to a multi-source layout staff rather than one source part. Use
[`stemmedSolo`](viritura-extensions.md#condensingoverride) when stem direction
should identify a solo player without forcing split stems or splitting a shared
unison. Replace the whole-measure representation
with `global.measures[]._x.viritura.condensingChanges[]`, where each entry has a
rhythmic `position`, stable layout-staff reference, and mode.

The migration requires stable optional IDs on `LayoutStaff`, schema and TS/Rust
model changes, dual-read/new-write parser behavior, engine consumption, editor
popover mutation updates, fixture migration, and corresponding updates to
[viritura-extensions.md](viritura-extensions.md). Group-wide UI actions should
emit one entry per staff rather than complicating the wire format with a second
scope.

The new shape is planned, not a supported extension yet. Migration must preserve
existing whole-measure overrides and their behavior when older documents are
opened. Add round-trip and old-document migration tests before switching writes.

### Below-staff and voice-order labels

Condensing labels are placed above the staff today. Several targets need
labels below it: the lower voice's player label with three players, an
octave doubler sharing the lower voice, a soloist doubling a lower section,
and the split voice-order style (`2.` above the staff, `1.` below). Specify
below-staff placement, collision with lyrics and dynamics, and how
voice-order labels stack with three or more voices before implementing the
split style. The stacked voice-order label above the staff needs only the
existing above-staff placement.

### Mid-system staff-count changes

Merge mode and voice allocation can change at a mid-system barline, but adding
or removing staves still forces a system break. Supporting variable staff count
within a system depends on ossia-style infrastructure: staff lines that begin
or end at barlines, variable local system height, and mid-system bracket
adjustment. Do not begin this work before that infrastructure exists.

## References

- Engine condensing analysis: `engine/viritura-engine/src/layout/condensing/`
- Per-system layout resolution: `engine/viritura-engine/src/layout/mnx_layout/explicit.rs`
- Click-to-source routing & note-input routing: `apps/editor/src/score/condensingRouter.ts`
- Condensing popover: `apps/editor/src/components/CondensingPopover.tsx`
- Staff grouping dialog: search workspace for `StaffGroupingDialog`
- Layout types: `packages/core/src/model/layout.ts`
- Parts Panel: `apps/editor/src/components/PartListPanel.tsx`
- MNX spec (external): `../mnx-spec/`

### Engraving practice sources

- Dorico condensing: [calculations and phrases](https://www.steinberg.help/r/dorico-pro/6.2/en/dorico/topics/page_formatting/page_formatting_condensing_calculations_considerations_c.html),
  [notation options](https://www.steinberg.help/r/dorico-pro/6.2/en/dorico/topics/page_formatting/page_formatting_condensing_notation_options_r.html),
  [player labels](https://www.steinberg.help/r/dorico-pro/6.2/en/dorico/topics/page_formatting/page_formatting_condensing_player_labels_c.html),
  [groups](https://www.steinberg.help/r/dorico-pro/6.2/en/dorico/topics/page_formatting/page_formatting_condensing_groups_c.html)
- [Scoring Notes: Dorico 3 condensing review](https://www.scoringnotes.com/reviews/dorico-3-feature-condensing/)
- [MOLA Guidelines for Music Preparation](https://mola-inc.s3.eu-west-1.amazonaws.com/files/mola3/MOLA-Guidelines-for-Music-Preparation.pdf)
- [Orchestration Online: divisi vs. double stops](https://orchestrationonline.com/orchestration-tip-divisi-vs-double-stops/)
