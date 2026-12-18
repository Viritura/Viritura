# Settings & Import

Open **Settings** from the Activity Bar or the jump bar. Type in **Search
settings** to filter the categories, then select one. `Esc` clears the search.

## Account

Account settings cover identity, connected sign-in providers, password and
email management, two-factor authentication, recovery codes, and account
management. Local files remain usable without signing in.

## Appearance

Choose the editor theme and contrast treatment. Appearance settings affect the
application chrome; score paper, notation, and publication styling are
controlled separately in Engrave.

Turn off **Keep status bar visible** to show the status bar only when you point
near its edge. **Focus in fullscreen** hides workspace controls in fullscreen.
**Display calibration** sets the screen scale so 100% matches print size.

## Activity Bar and chord track

**Activity Bar** reorders and pins activities. **Restore defaults** resets pins
and order but doesn't move panels or bars; to move those, see
[Arrange panels and windows](/docs#arrange-panels-and-windows).

**Chord track** sets the track's placement, entry grid, and audition. See
[Chord track](/docs/chord-symbols#chord-track).

## Playback & Output

Under **Transport and metronome**, choose which controls appear in the transport bar (the time
display, the follow-playback-head control, and the metronome) and whether the
view follows the playhead during playback. **Metronome sound** selects the
oscillator, tick, or woodblock used by both the metronome and the Click activity.
Oscillator is the default.
**Click player flash** controls beat feedback in Click. See
[Click Sessions](/docs/click).

Under **Audio output** in the browser, manage sounds downloaded for offline
playback.

> [!NOTE]
> **Availability: Desktop app only**
>
> Under **Audio output** in the desktop app, choose the **Playback engine**
> (Web or Native) and set the **Default reverb** for an empty mixer reverb chain.

## Instrument Profiles

Open **Audio → Instrument Profiles** to choose which sound sources are available
for document playback. The browser uses the built-in VirituraSounds instruments.

> [!NOTE]
> **Availability: Desktop app only**
>
> Creating, editing, and playing VST3 instrument profiles requires the desktop
> app.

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

Viritura imports Finale `.musx` scores directly using the open-source
[Denigma project](https://github.com/openmusx/denigma), with no MusicXML export
needed. Finale `.musx` files are limited to 64 MiB. Viritura checks the converted
document before opening it and reports warnings when Finale-specific details
cannot be carried across. To preview a Finale score and download it as MNX
without opening the editor, use the [online converter](/mnx/converter).
For an older `.mus` file, use
[Denigma Online](https://denigma.robertgpatterson.com/) to convert it to MusicXML
before importing it.

Some older MNX documents use draft notation structures that the current editor
cannot open directly. Keep the original file; if you have a MusicXML export,
you can import that as a new document and check the result.

Import settings control whether to retain Viritura-specific notation details
and how to handle stem directions and metronome marks in MusicXML files. Finale
import currently uses the converter's standard settings, including Tempo Tool
data.

MusicXML tablature keeps its string tuning and each note's string and fret.
If a part has notation and a TAB staff, each TAB note attaches to the notation
note at the same time and pitch, and the part shows notation with TAB below.
Unmatched TAB notes are dropped with a warning. A TAB-only part gets
treble-clef notation above its TAB. A part with more than one TAB staff
imports as plain notation, with a warning. See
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
shows page turns, rest windows, and system density.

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
