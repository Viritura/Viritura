# Scores, Parts, &amp; Layouts

Viritura keeps the music for your instruments together in one document. You
can work with that music in a full score, section scores, and individual
instrumental parts.

## Terminology

- A **document** contains the piece, its instruments, scores, parts, and settings.
- An **instrument** has its own music and settings, such as a flute or piano.
- A **full score** brings the ensemble together. A **section score** shows a
  group of instruments, such as the strings or percussion.
- An **instrumental part** shows the music for one instrument, prepared for a
  performer. It can contain more than one staff, as in a piano part.
- A **layout** determines which instruments and staves appear in a score or
  part, their order, and how they are grouped.

An instrument can appear in the full score, section scores, and its own part.
Edits to its music show up in each of those views. Removing it from a score
changes that score's layout, but keeps the instrument and its music in the
document.

## Where options live

Different settings apply to different parts of your work:

| Applies to        | Examples                                                                             |
| ----------------- | ------------------------------------------------------------------------------------ |
| **Document**      | Project details, bars, tempo, and opening key and time signatures                    |
| **Instrument**    | Music, names, staff count, transposition, and written-pitch preference               |
| **Layout**        | Included instruments and staves, their order, groups, brackets, and condensing       |
| **Score or part** | Name, chosen layout, concert or written pitch, page setup, and measure-rest settings |

For example, set a B-flat clarinet's transposition on the instrument. The full
score and clarinet part can then independently use concert or written pitch
and have different page setups.

## The Setup panel

In Setup, **Performers** lets you add and configure instruments. A player
who doubles on several instruments, such as flute and piccolo, appears as one
entry. Click a player to expand their instrument list and any instrument-change
settings below the entry. Click an instrument to expand its own settings within the
player, or click either row again to collapse it. For a player with one
instrument, edit the name in the instrument's settings.

For a player who switches instruments, **Change warning** controls the marking
before the switch. Use `{instrument}` in **Warning text** to insert the incoming
instrument's short name, as in `To {instrument}`. **Entry label** controls the
marking at the switch. Choose **Long name** or **Short name** for that label.

To reorder players, drag them or right-click a player and choose **Move up**
or **Move down**. **Remove player** is in the same menu and at the bottom of
an expanded player. To reorder a player's instruments, right-click an
instrument and choose **Move up** or **Move down**.
Moving an instrument within a player changes only the list in Setup for the
open document, not the score or the order of instrument changes. Click a staff
in the score to expand its player while the Performers tab is active. If several
players share the staff, the panel leaves the current player open.

**Scores**
controls which staves appear in scores and parts, as well as their order and
grouping. **Project** holds the project details.

See [Getting Started](/docs#setup-mode) for the Setup workspace
orientation.

## Add an instrument

In **Setup → Performers**, click **Add player** and pick from the catalog. Viritura
adds it to the document and creates its instrumental part automatically. To
give an existing player another instrument (a doubling, such as Flute 2 also
playing Piccolo), open the player and choose **Add instrument for this player**.

If the document contains multiple full or section scores, choose which of those
multi-instrument scores should include the new instrument. This checklist
updates only the selected score layouts; it does not decide whether the
instrument or its instrumental part exists.

When you add a multi‑piece percussion kit, the percussion-map editor opens so
you can map sounds and noteheads right away.

To add several instruments at once, use an **ensemble template** (string
quartet, concert band, …) from the Performers tab. Templates are not
restricted to score creation — adding one to an already‑populated score is a
single undoable edit.

## Replace an instrument

In **Setup → Performers**, open the player, then open the instrument and
choose **Replace** next to **Instrument**. The instrument's right-click menu
offers **Replace instrument** too. This changes the
instrument for the whole piece; to have the player pick up another instrument
partway through, see
[Instrument changes](/docs/notation-and-editing#instrument-changes). Compatible
replacements keep the existing
music — for example, Flute to Oboe. Percussion-to-percussion changes rebind
existing hits to the nearest position in the replacement map after confirmation.

The picker labels each choice **Compatible**, **Review**, or **Add instead**
before selection. Expanding a one-staff instrument to a multi-staff instrument
is safe: existing music stays on staff 1 and the additional staves start empty.

Viritura blocks destructive staff-count reductions such as Piano to Flute, and
a populated pitched instrument cannot be changed directly to unpitched
percussion. Use **Add instead** to create a new destination instrument, then
move or rewrite the music deliberately.

When MusicXML identifies percussion only by staff position, import opens each
uncertain **Percussion Map** for review. Confirm or edit the inferred sounds;
recognized MusicXML instrument-sound mappings import without interruption.

## Tablature and string tuning

Guitar, electric guitar, electric bass, ukulele, and mandolin added from the
catalog start in standard tuning, with TAB below the notation. Any other
pitched instrument that has a tuning, such as an imported fretted part, can
use TAB too.

To change the strings, open the player in **Setup → Performers**, right-click
the instrument, and choose **Edit string tuning**. In **String Tuning**:

- Pick a **Tuning** preset (guitar standard, drop D, DADGAD, 4- or 5-string
  bass, ukulele, mandolin, 5-string banjo, and others), or edit the strings
  directly.
- **Add higher string** and **Add lower string** go up to ten strings. Retune
  or remove a string on the board.
- Click a pitch to hear it, or drag across the strings to strum. Pitches are
  sounding pitches.
- Leave **Place notes without tablature on strings automatically** checked to
  give existing notes a string and fret, then choose **Apply**.

**Remove string tuning** in the same menu removes every tuning from the
instrument, including later tuning changes.

To choose what a score shows, open **Setup → Scores**, right-click the staff,
and choose **Tablature**:

- **Notation and TAB** pairs a TAB staff below the notation staff.
- **TAB only** replaces the notation staff with TAB, with rhythm stems below it.
- **Notation only** hides TAB while keeping the string and fret data.
- **Automatic** shows notation and TAB once notes have string and fret data,
  otherwise notation only.

Each score and part keeps its own choice, so the full score can show notation
while the guitar part shows TAB. Notes without a string are drawn at the most
compact position within 24 frets. The staff menu also has **Edit String
Tuning**.

You can't yet type or edit a note's string or fret, and bends and other
tablature techniques aren't supported.

## Instrument ranges

While editing, regular pitched noteheads are red when they fall outside the
catalog range for their instrument or in a gap within it. Yellow marks an
optional extension or a register that may need extra care, such as a flute
B-foot joint, a bassoon low-A extension, or trombone pedal notes. Notes are
checked at sounding pitch, even when you display written pitch. Grace notes and
instruments without a recognized catalog range are not checked. If an
instrument changes during a multi-note tremolo, the warning uses the instrument
at the tremolo's start.

These ranges are guides: instruments and players vary. For example, a bassoon
low-A extension often makes its low B-flat unavailable.

For a modern F/B-flat double horn, sounding F1 through B-flat1 (written C2
through F2) are yellow pedal notes. Below sounding F1 is red as a practical
writing limit, though some players can play lower.

For tenor trombone, E1 through E-flat2 are yellow, except B1, which is red.
This models the B-natural gap on a normally tuned single-F attachment. Retuning
the attachment to E or using a different valve setup can make B1 available.

Bass trombone notes below B-flat1 are yellow pedal notes. For a four-valve
euphonium, B-flat1 through D-sharp2 are yellow: B-flat1 is a low pedal, and B1
through D-sharp2 require the fourth valve.

For tuba, B0 through E-flat1 are yellow as an extended low register. Whether
these notes are pedals or low valve notes depends on the tuba's key, valve
system, and playing technique. Below B0 is red as a practical writing limit,
though some instruments can play lower pedal notes.

For bowed strings, yellow marks high notes beyond typical section writing but
within the full ranges used here: violin above A6 through E7, viola above A5
through E6, and cello above E5 through A5. These upper limits vary with the
player and source.

For double bass, sounding G-sharp4 through D5 are yellow. Above D5 is red as a
writing guideline, not an absolute physical limit. Sounding B0 is yellow for a
five-string bass; C1 through D-sharp1 are yellow for a five-string bass or a
low-C extension. Below B0 is red. Standard four-string basses begin at E1.

## Percussion maps

Choose **Edit percussion map** from the **Instrument actions** menu on an
unpitched instrument to configure its playback sounds, staff positions, and
noteheads. See
[Percussion Maps](/docs/percussion-maps) for the complete workflow.

## Manage a score's instruments

In **Setup → Scores**, right‑click a score header and choose **Manage
Instruments**. The checklist shows every instrument in the document by family,
with the score's current instruments checked. Check to add, uncheck to remove.
Removing an instrument here takes it out of that score only; the instrument and
its music stay in the document.

You can also right‑click an individual staff for **Remove from this Score**, or
use the score header's **+ Add instrument** menu to add an instrument that is
not yet present.

## Build a section score

To create a score for a subset of instruments, such as a percussion section,
use **Add score → Section score**:

1. Name the score.
2. Tick the instruments to include — grouped by family.
3. **Create.**

You get a new section score containing exactly those instruments, with
multi‑member families bracketed together (so glock + timpani share one
_Percussion_ bracket). The other instruments and outputs remain unchanged.

## Grouping and brackets

In **Setup → Scores** you can select sibling staves or groups and **Create Group** to
wrap them in a bracket. Selecting every member of adjacent groups rolls them up
into one parent bracket while preserving the existing groups as nested
sub‑brackets — the standard way to bracket a whole brass section while keeping
the horn and trumpet sub‑groups intact.

:::score src="fixtures/notation/nested-group-labels.mnx" score="Winds with Flutes and individual players"
Flute 1 and Flute 2 share a thin square bracket labeled "Flutes", nested inside
the "Winds" bracket that also holds the oboe.
:::

Drag staves and groups to reorder them; drag a row near the top or bottom edge
and the list auto‑scrolls.

## Transposing instruments

<a id="transposition-belongs-to-the-source-part"></a>

### Set an instrument's transposition

In **Setup → Performers**, open the player and then the instrument. Its
**Transposition and tuning** row summarizes how it sounds (for example,
"Sounds an octave higher"); choose **Edit** to change it:

- **Chromatic** is the sounding-to-written distance in semitones.
- **Staff distance** is the same interval measured in diatonic staff steps. It
  controls the written note name and spelling.
- **Key flip at** is the advanced enharmonic threshold used to avoid impractical
  written key signatures with too many sharps or flats.

The interval convention is:

> sounding pitch + transposition interval = written pitch

For example, a B-flat clarinet uses `+2` chromatic semitones and `+1` staff
step: sounding B-flat is displayed as written C. Editing the transposition
changes how that instrument is notated wherever written pitch is used; its
sounding pitch stays the same.

### Show the key in an instrument's name

Instrument names state the key automatically where players expect it.
Clarinets, trumpets, horns, cornets, Wagner tubas, and basset horns always name
their key, even in C, because each is made in several keys: a part labeled just
"Trumpet" is read as B-flat trumpet. Saxophones, English horn, alto flute,
flugelhorn, bass clarinet, and euphonium leave out their usual key, but show
any different key. For example, a standard B-flat bass clarinet is labeled
"Bass Clarinet", while one in A is labeled "Bass Clarinet in A". Alto flute
omits G, English horn omits F, and each saxophone size omits its own usual key.
Euphonium uses concert-pitch notation by default; a B-flat-transposing
euphonium is labeled "Euphonium in B-flat". Octave differences alone do not
change the key. Other instruments name their key only when they transpose.

To override this for one instrument, expand its settings in **Setup → Performers**
and set **Key in name** to **Show** or **Hide**. **Automatic** restores the
convention. This setting changes only the displayed name, not the
transposition.

<a id="concert-or-written-pitch-belongs-to-the-output"></a>

### Choose concert or written pitch

In the normal editing activities, the **Concert / Written** control in the
status bar updates only the score or instrumental part currently selected in
the header. The choice is saved with that score or part.

- **Concert** displays sounding pitches, except for instruments set to prefer
  written pitches, described below.
- **Written** applies each instrument's transposition to notes and key
  signatures.

:::score src="fixtures/notation/part-transposition.mnx"
A score at written pitch. The music sounds in C major, so the B-flat clarinet
reads in D major and the horn in F reads in G major. From bar 3 the music sounds
in E-flat major, and they read in F and B-flat major. Both names include their
key automatically.
:::

Each score or part chooses independently. A full score can remain at concert pitch
while the clarinet part uses written pitch. Switching the control changes
display without rewriting the music.

New documents default the full score to concert pitch. An automatically created
instrumental part for a transposing instrument defaults to written pitch.

Review has its own presentation-only Concert / Written control so both compared
revisions use the same pitch view. That Review control does not change either
revision or the open document.

### Prefers written pitches is an instrument exception

The instrument option is **Prefers written pitches**, not “prefers concert
pitch.” It means the instrument stays at written pitch even when the selected
score or part is set to Concert.

Viritura enables this convention for pure-octave transposers such as piccolo,
glockenspiel, xylophone, guitar, contrabassoon, and double bass. Showing their
sounding octave would add unnecessary ledger lines without helping a conductor
compare pitch classes.

The effective display rule is:

| Score or part | Prefers written pitches | Display |
| ------------- | ----------------------- | ------- |
| Concert       | Off                     | Concert |
| Written       | Off                     | Written |
| Concert       | On                      | Written |
| Written       | On                      | Written |

Use this exception only when the instrument is conventionally octave-displaced.
For ordinary transposing instruments such as B-flat clarinet or horn in F,
leave it off and let each score or part's Concert / Written setting decide.

<a id="output-specific-page-setup"></a>

## Page setup for scores and parts

Each score and part has its own page setup, so the same music can appear with
different paper, staff, margin, and page-turn settings. Configure them in
[Engraving & Layout](/docs/engraving-and-layout#page-setup).

<a id="why-it-s-modeled-this-way"></a>

For score-wide typography, page setup, systems, and condensing, see
[Engraving &amp; Layout](/docs/engraving-and-layout).
