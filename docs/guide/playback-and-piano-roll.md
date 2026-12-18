# Playback, Mixer, & Piano Roll

Playback is available throughout the editor. The **Play** activity adds the
mixer, sound assignment, and spatial stage; **Roll** provides a performance
visualization of the same playback timeline.

## Transport

Press `Space` to play or pause and `Esc` to stop. Playback begins at the current
selection when one is available, otherwise at the start of the score. Use the
transport bar to return to the start, toggle the metronome, seek, control
following, and monitor the playhead. Click the time display to switch between
elapsed/total time and measure:beat.

When a selection covers only some staves, playback is limited to those staves
and the transport shows a badge such as "2 selected staves". Clear the
selection to hear the full ensemble again.

**Settings → Playback & Output** controls which transport controls are shown (the time
display, the follow-playback-head control, and the metronome) and whether
the view follows the playhead. Choose **Metronome sound** to use a synthesized
oscillator, tick, or woodblock for both the metronome and the Click activity.
Oscillator is the default, and the choice is saved on this device.

Playback follows tempo, dynamics, articulations, repeats, and the document's
sound assignments. Unpitched percussion uses its instrument's percussion map.

Some markings also change the performance:

- Tempo ramps (rit., accel., and similar) change speed gradually along their
  chosen curve, and swing instructions apply to the chosen subdivision. See
  [Notation & Editing](/docs/notation-and-editing#staff-and-system-text).
- Glissandos and portamentos play chromatically, diatonically, as a pitch
  bend, or using harp pedals, as set in Properties.
- D.C., D.S., Coda, and Fine markings are followed.
- _pizz._ and _arco_ switch string instruments between plucked and bowed
  sounds.
- On pitched staves, X, circled-X, and slash noteheads are silent; diamond and
  triangle noteheads still sound.

## Mixer

The mixer has one channel for each instrument, plus a derived **Chords**
channel when the document contains chord symbols. Use instrument channels to
adjust:

- output level;
- mute and solo state;
- stereo position;
- reverb send;
- the sound source assigned to the instrument.

Mute and solo remain active when you switch away from Play because they belong
to the playback engine, not just the visible mixer.

Mixer settings, including levels, mute and solo, groups, the Chords channel,
and master volume, are saved with the document and restored when it reopens.

Use the **Metronome** fader to adjust click volume without changing instrument
levels. Turn the clicks on or off in the transport bar.
The click volume applies throughout the current editor session and is not saved
with the document.

### Chords channel

**Chords** starts unmuted and plays the document-wide progression through a
SoundFont piano (General MIDI program 0) in both browser and desktop playback.
It is a playback channel, not an added instrument or a notated piano part, and
does not use an instrument-profile sound assignment.

Its fixed voicing places one root or slash bass in MIDI notes 36–47 and all
chord tones, including the root, in MIDI notes 60–71, sorted from low to high
without duplicates. A slash bass that is not a chord tone sounds only in the
low register. Unsupported symbols and no-chord changes produce no notes but
end the preceding harmony. Each chord ends at the next symbol or the end of its
bar, whichever comes first; empty bars do not sustain the previous chord.

Clicking a supported chord symbol or committing a chord edit auditions the
same voicing for 400 ms while transport is stopped, respecting effective mute,
solo, and level settings.

Full-score playback and instrumental-part views include chords even when the
symbols are visually hidden. An explicit selection includes chords only if it
covers every instrument visible in the current view; partial selections exclude
them and an explicitly empty selection plays nothing. This temporary playback
filter does not change saved mixer controls. See
[Chord Symbols](/docs/chord-symbols) for entry and visibility.

## Sound assignments

Open a channel's sound picker to choose the playback source for that instrument.
Browser playback uses the available sampler and SoundFont sources. Instrument
profiles keep sound assignments associated with the document.

> [!NOTE]
> **Availability: Desktop app only**
>
> VST3 instruments, native audio output, and effect chains require the desktop
> audio host. Browser playback uses web audio and sampler-based sound sources.

## Spatial stage

The center of Play shows the ensemble on a stage. Drag instruments to change
their stereo and depth placement. Viritura seeds conventional orchestral
positions, but the arrangement can be customized and is stored with the
document.

Repeated or layered instruments may appear as grouped or child sources so the
spatial view matches what the audio engine is actually rendering.

## Piano Roll

The **Roll** activity is a read-only falling-note visualization: notes approach
a full piano keyboard while sounding keys light in their instrument-family
colors.

Muted channels are hidden from both the falling notes and keyboard highlights.
Roll follows channel, group, and master mute, as well as solo exclusions,
including the Chords channel. Unmuting restores their notes.

Roll uses the same transport and playback timeline as the notation view. It is
useful for checking register, density, entrances, and harmonic motion, but note
editing is not currently wired from the piano roll. Make changes in **Write**.

For score navigation and playback following, see
[Viewing & Review](/docs/viewing-and-review). For percussion sound assignments,
see [Scores, Parts, & Layouts](/docs/instruments-and-scores#percussion-maps).
For a click-only practice or recording session, see [Click Sessions](/docs/click).
