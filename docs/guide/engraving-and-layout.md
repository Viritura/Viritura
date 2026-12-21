# Engraving & Layout

The **Engrave** activity controls how a score or instrumental part is presented without
changing its musical meaning. Keep composition and note editing in **Write**;
use Engrave for house style, page geometry, system flow, condensing, and
fine placement.

## House style

The **House Style** tab contains document-wide engraving controls. Its search box
filters categories by name and related terms. To return a category to Viritura's
defaults, open the category's **⋯** menu and choose **Reset to defaults**.
**Page Layout** and **Page Turns** resets affect only the profile you are
editing; layouts keep their own custom settings.

### Time signatures

Choose an appearance preset for conventional, oversized, or film-score time
signatures. Depending on the preset, you can adjust distribution across staves,
vertical position, scale, and numeral design.

Changes are previewed on the live score. Check several systems and any
single-line percussion staves before settling on a score-wide treatment.

### Bar numbers

Open **Bar Numbers** in House Style for settings shared by all layouts. For an
exception, open **Bar numbers** on the Layout tab. Start with **Classical**
or **Film**, then choose whether numbers appear at system starts, every
bar, or not at all. You can also adjust placement, alignment, enclosure, font,
and reserved space. Bar-number ranges for multi-measure rests remain centered on
the rest. For an individual bar's numbering, use the measure number override in
Write.

:::score src="fixtures/notation/multimeasure-rests.mnx" score="Part A"
A part with two empty bars combined into one multi-measure rest. The 2 above
it gives its length, and the range 3–4 below is centered on it.
:::

### Chord symbols

Choose a chord-symbol preset for conventional notation, jazz symbols, plain
text, or lowercase minor roots. The live preview applies the choice across the
document without changing the semantic chord data.

Open **Advanced** to control root-letter case, major-seventh, minor,
diminished, half-diminished, and augmented spellings, plus superscript or
baseline extensions. Per-symbol display text remains available in
**Properties** for an exception that should not change the document-wide house
style. To remain playable, the override must describe the same harmony;
unsupported or contradictory text is retained with an editor-only warning.

Chord visibility belongs to the instrument, not the layout: **Automatic**
shows the shared progression for recognized piano, bass, and guitar
instruments; **Show** places it above any instrument's first displayed staff,
and **Hide** suppresses it for that instrument wherever it appears. Adding or
pasting a chord sets the affected instrument to **Show** for the entire
progression, even after **Hide**.
See [Chord Symbols](/docs/chord-symbols) for entry, progression navigation,
editing, and playback.

### Text styles

Text styles keep repeated roles consistent across the document. Edit the style
for titles, subtitles, composer and lyricist credits, copyright, tempo,
dynamics, staff text, and other named roles rather than formatting every item
individually.

Style controls include the font family, size, weight, italic treatment, color,
and alignment where applicable.

### Instrument changes

**Show label at change** and **Show advance reminder** control whether
instrument-change labels and the reminder before a change are printed. Each
player can override these in **Setup → Performers**, and each instrument can set
its own label and reminder text; see
[Notation & Editing](/docs/notation-and-editing#instrument-changes).

## Page setup

Open the **Layout** tab to edit the score or instrumental part selected in the
header. Choose **Layout profile** to use Score, Part, or a named profile. This
also determines whether the layout is treated as a score or part, and keeps its
custom settings when you switch profiles. Open **Page layout** for:

- paper size and orientation;
- page margins;
- staff size;
- page and system spacing.

Each score and instrumental part can carry its own page setup. A full score can
therefore use larger paper and a smaller staff while part extracts use a
page-turn-friendly format.

For a part, open **Layout > Page turns > Page sequence > Title page** to let
the planner decide whether to use a title page, or choose **Always** or
**Never**. This affects the selected layout when page-turn optimization is on
and no system or page breaks are manually set.

### Hide a staff on one system

In Engrave, scores with more than one instrument show a visibility control in
the left margin beside each staff. Click it to hide that instrument on that
system only, such as a resting instrument on a crowded page. The hidden staff
leaves a rail in the margin; click the rail to bring it back. The choice
applies only to the current score or part. You can't yet hide or add a staff
partway through a system.

### Hide empty staves

In **Layout**, use **Auto-hide empty staves** to select instruments whose
rest-only systems should be hidden in the current score or part. Music or
markings on any staff keep the whole instrument visible, and at least one
instrument remains visible. Shared staves hide only when all their instruments
are selected and empty.

Choose **Show all staves on the first system** to keep the opening complete.
Click a hidden staff's rail to keep it visible on that system. These choices
apply only to the current score or instrumental part. Automatic hiding applies
in page views; manual staff hiding takes precedence.

:::score src="fixtures/notation/auto-hide-empty-staves.mnx"
The oboe and piano are set to auto-hide. The oboe only rests on the first and
last systems, so it appears only in bars 5–8. The piano stays on every system
because its left hand plays, although its right hand only rests.
:::

## Systems and page flow

To force a break, select a barline and choose **System break** or **Page
break** in the Engrave toolbar. Alternatively, `Ctrl/Cmd`-click a barline for
a system break or `Shift`-click it for a page break (see
[Keyboard & Mouse](/docs/keyboard-shortcuts#engrave)). The music after that
barline then starts a new system or page. The **Forced breaks** panel lists the
breaks in the current layout; remove a selected break there, or clear all of
them at once.

Forced breaks are durable layout decisions. Use them sparingly: make the
automatic layout do most of the work, then intervene for musical phrasing,
rehearsal structure, or page turns.

## Slurs and other curves

Select a slur to expose its engraving properties. In Engrave, they appear in
the **Selection** tab of the side panel, alongside the properties of rests,
text, and frames. You can adjust direction and fine geometry while the engine
continues to avoid notes, stems, articulations, and other obstacles.

Prefer the automatic shape first. Manual control points are best reserved for
musically important exceptions that cannot be expressed through direction or
placement alone.

## Condensing

Press `Alt+C` to open condensing controls for eligible multi-player material.
Condensing changes the displayed score, not the underlying music. Each
instrument's music remains separate and is used in its own instrumental part.

Always review condensed passages at entrances, divisi changes, unisons, and
rhythmically independent writing.

:::score src="fixtures/notation/condensing-test.mnx" score="Full Score"
Flute 1 and Flute 2 on separate staves.
:::

:::score src="fixtures/notation/condensing-test.mnx" score="Condensed (auto)"
The same bars condensed onto one "Fl. 1, 2" staff. "a 2" marks the shared
opening, independent lines take opposite stems, matching rhythms share stems as
chords, and the final rest is shared.
:::

The two staves of a piano or other multi-staff instrument are never merged with
each other. When a player doubles on another instrument, condensing splits and
rejoins their shared staff at system boundaries around the change.

For managing instruments, scores, and instrumental parts, see
[Scores, Parts, & Layouts](/docs/instruments-and-scores). For final PDF output, see
[Publishing & Export](/docs/publishing-and-export).
