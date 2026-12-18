# Settings & Import

Open **Settings** from the Activity Bar or through the jump bar. **Search
settings** filters the category list by name and related terms. Select a match
to open its controls, or press `Esc` to clear the search.

## Account

Account settings cover identity, connected sign-in providers, password and
email management, two-factor authentication, recovery codes, and account
management. Local files remain usable without signing in.

## Appearance

Choose the editor theme and contrast treatment. Appearance settings affect the
application chrome; score paper, notation, and publication styling are
controlled separately in Engrave.

Use **Keep status bar visible** to choose whether the bar stays visible or
appears when you approach its edge. **Focus in fullscreen** hides workspace
controls while reading. **Display calibration** adjusts the screen scale.

## Activity Bar and chord track

Use **Activity Bar** to reorder and pin activities. **Restore defaults** restores
which activities are pinned and their order; it does not move panels or bars.
For positioning those controls, see
[Arrange panels and windows](/docs#arrange-panels-and-windows).

Use **Chord track** for the track's placement, entry grid, and audition
preferences. See [Chord track](/docs/chord-symbols#chord-track).

## Instrument profiles and audio

Instrument Profiles choose the sound sources available for document playback.

> [!NOTE]
> **Availability: Desktop app only**
>
> Audio Output, VST3 profile management, and Default Reverb settings appear only
> when the native audio host is available.

## Playback

**Playback** chooses which controls appear in the transport bar (the time
display, the follow-playback-head control, and the metronome) and whether the
view follows the playhead during playback. **Metronome sound** selects the
oscillator, tick, or woodblock used by both the metronome and the Click activity.
Oscillator is the default.
**Click player flash** controls beat feedback in Click. See
[Click Sessions](/docs/click).

## MIDI input

Open **Audio → MIDI Input** to connect a MIDI keyboard or control surface.

> [!NOTE]
> **Availability: Web MIDI hosts only**
>
> MIDI input requires a browser or desktop webview that exposes Web MIDI, plus
> permission to access connected devices. Current Chromium and Firefox releases
> can provide Web MIDI; Safari and desktop hosts without the API cannot.

Select inputs separately by role:

- **Performance input** sends profiled keyboard notes for audition and note
  entry.
- **Control input** sends transport and editor commands from a recognized
  controller profile.

Choose **Enable** the first time to grant access. Later visits reconnect to
previously selected inputs when the browser retains permission. The current
built-in profile covers the Akai MPK Mini IV. Unprofiled ports remain visible
in the input picker and diagnostics, but do not yet drive audition, note entry,
or mapped commands. A recognized profile shows its port roles and fixed
mappings; custom profile editing is not yet available.

Outside note input, a performance input auditions the preview sound defined by
its controller profile. During note input, it previews the current instrumental
part while capturing notes or chords.

Use **MIDI diagnostics** to inspect incoming bytes, channels, note messages,
control changes, pressure, program changes, and pitch bend. This is useful when
a device appears but a key, pad, knob, or pedal does not perform the expected
action.

## Import

Choose **File → Import**, the Start Center's **Import** tile, or drag a supported
file into the editor. Viritura accepts MusicXML (`.musicxml` or `.xml`),
compressed MusicXML (`.mxl`), and Finale (`.musx`) files and opens the converted
result as a standalone `.mnx` document.

Finale MUSX files are limited to 64 MiB. Viritura checks the converted document
before opening it and reports warnings when Finale-specific details cannot be
carried across.

Some older MNX documents use draft notation structures that the current editor
cannot open directly. Keep the original file; if you have a MusicXML export,
you can import that as a new document and check the result.

Import settings control whether to retain Viritura-specific notation details
and how to handle stem directions and metronome marks in MusicXML files. Finale
import currently uses the converter's standard settings, including Tempo Tool
data.

MusicXML tablature imports with its string tuning and each note's string and
fret. When a part has both notation and a TAB staff, Viritura pairs each TAB
note with the matching notation note and shows them as notation with TAB below
it; TAB notes with no matching notation note are dropped with a warning. A part
with only a TAB staff gets treble-clef notation paired with its TAB. A part
with more than one TAB staff imports as ordinary notation, with a warning. See
[Tablature and string tuning](/docs/instruments-and-scores#tablature-and-string-tuning).
MusicXML export does not yet write TAB staves or tunings.

MusicXML import may request review when percussion sounds cannot be identified
reliably. See
[Percussion Maps — Review an imported map](/docs/percussion-maps#review-an-imported-map).

### Import errors

If one voice in one measure contains notation that Viritura cannot read, for
example a tuplet whose notes do not fill its stated ratio, only that voice in
that measure is left empty. The rest of the document opens normally. This
applies to imported files and to `.mnx` files opened directly.

An **Imported with errors** dialog lists each emptied voice with an identifier
such as `E1`. The same identifier appears as a text item (“Import error E1”) at
the start of the affected measure, so you can find it and re-enter the music.
The original file is not changed, and **Save** asks for a new location.

Use **Download log** to save the full error log, and **Report issue on GitHub**
to open a pre-filled bug report. Attach the log and, if you can share it, the
source file. If every voice fails, or the problem is outside individual voices,
the file does not open, and the same dialog explains why.

## Rendering and layout diagnostics

**Rendering**, **Layout Debug**, and **Page & System Debug** expose diagnostic
overlays for the canvas, spacing, placement, and page flow. Page & System Debug
helps investigate page turns, rest windows, and system density.

These settings can make the score canvas visually noisy and may affect performance.
Leave them off for ordinary writing, playback, and publication work.

If the editor becomes slow or runs low on memory, open **Rendering → Memory
diagnostics** and choose **Download diagnostics**. When unusually high memory
use is detected, Viritura saves a report automatically and shows a notice;
after a reload, **Download saved report** (in the same category or in the
notice) retrieves it. Reports stay on your device until you choose to share
them and contain no score content, so they are safe to attach to a bug report.

For opening projects and standalone files, see
[Getting Started](/docs#open-or-create-work).
