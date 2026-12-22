# Percussion Maps

A **percussion map** gives each sound a staff position and a notehead.

## Open the percussion map

In **Setup → Performers**, open the player, then right-click an unpitched
percussion instrument or open its actions menu and choose **Edit percussion
map**. The instrument's expanded settings also offer **Edit percussion map** under
**Transposition and tuning**.

Viritura may also open the map automatically:

- after adding a multi-piece percussion instrument;
- during MusicXML import when the source file does not identify every
  percussion sound with enough confidence.

The map belongs to the instrument. Editing it does not change which scores
include the instrument, add another instrument, or duplicate its music.

## Understand the workbench

Click a notehead on the staff or a pad to hear its sound. Use the inspector to
change its name, playback sound, notehead, or staff position.

Try it below. Changes to the example aren't saved.

:::interactive id="editor.percussion-palette"
:::

## Start from a preset

Choose a preset to replace the current map:

- **Full Drum Kit**: kick, snare, hi-hats, toms, and crash.
- **Orchestral Percussion**: snare, bass drum, crash cymbals, tambourine, and triangle.
- **Minimal (Snare + Bass)**: snare and bass drum.

Click **Undo** to restore the previous map.

## Select and audition a sound

Each pad shows the sound's name, staff position, and notehead. Selecting a
sound highlights its pad, opens it in the inspector, and plays it through the
current kit.

## Choose the playback sound

Open **Sound** in the inspector and search by a familiar name such as `snare`,
`gong`, or `crash`. You can also filter the catalog by kick, snare, hi-hat, tom,
cymbal, percussion, or world percussion.

Choosing an entry auditions and assigns it. Viritura handles the underlying
General MIDI key and any required GS drum-kit override; you do not need to enter
MIDI numbers manually.

## Set the notehead

Choose a shape from the inspector's **Notehead** palette. Use different shapes
for sounds at or near the same staff position, such as closed and open hi-hat.

The engraved staff uses the same rendering engine as the score canvas, so the
preview is the notation that will appear in the score and instrumental part.

## Set the staff position

Select the sound's pad or notehead, then adjust its position in the inspector:

- enter a **Staff position** number;
- use the up and down stepper buttons.

The staff preview stays sorted from highest to lowest position. Noteheads are
not draggable.

Staff position `0` is the middle line. Even numbers are staff lines, odd
numbers are spaces, positive values move upward, and negative values move
downward.

Check ledger lines and collisions after moving a sound. A technically valid
position is not necessarily the clearest convention for performers.

## Add, rename, or remove a sound

- Click empty space on the engraved staff to add a sound at that position.
- Use the **+** pad to add a sound at a default position, then refine it in the
  inspector.
- Edit the name at the top of the inspector.
- Use the remove button in the inspector, or right-click a pad and choose
  **Delete**.
- Right-click a pad for a quick notehead change without opening the inspector
  palette.

A map must contain at least one sound before **Apply** is available.

## Review an imported map

MusicXML often identifies unpitched percussion by notation position without a
reliable sound identity. When Viritura asks for review:

1. Select and audition every uncertain entry.
2. Correct the playback sound first.
3. Confirm the performer-facing name.
4. Check the staff position and notehead against the source notation and your
   house practice.
5. Choose **Apply** only after the mapping sounds and reads correctly.

Recognized MusicXML instrument-sound mappings do not require manual review.

## Apply or cancel

Choose **Apply** to save the mapping into the document. Choose **Cancel** or
close the dialog to leave the existing mapping unchanged.

The percussion map follows the instrument wherever it appears. Updating it
therefore changes notation and playback consistently in the full score, section
scores, and the instrument's part.

For managing instruments in scores and parts, see
[Scores, Parts, & Layouts](/docs/instruments-and-scores). For
playback-channel controls, see
[Playback, Mixer, & Piano Roll](/docs/playback-and-piano-roll).
