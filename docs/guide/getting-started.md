# Getting Started

Viritura is a web‑native music notation editor for composing, arranging,
engraving, and sharing scores.

Viritura runs in your browser; no installation is required. This guide gets you
from the Start Center to an edited, saved document.

## Open or create work

Open [app.viritura.com](https://app.viritura.com) in your browser. The Start
Center offers four paths:

- **New Project** creates a versioned project in a folder you choose.
- **Open Project Folder** is the recommended option for ongoing work. It keeps
  the document, Git history, source files, and exports together in one project
  folder.
- **Import** opens music from a MusicXML, compressed MXL, or Finale MUSX file
  as a new document.
- **Open MNX file** opens a standalone Viritura document (`.mnx`) for quick
  edits or viewing, without the project folder, source files, exports, or Git
  history.

> [!NOTE]
> **Availability: Chromium web / desktop app**
>
> Creating or opening a project folder requires directory access. Firefox and
> Safari can open standalone `.mnx` files and import MusicXML, but cannot use
> folder-backed projects in the web editor.

You can also start with a bundled example document. Local files work without an
account.

When you create a project, Viritura creates a document named after its
folder and opens **Setup** with an empty ensemble. Setup is Viritura's
score-creation workspace beside the live score, and its settings remain
available throughout the project.

## Use Viritura offline

> [!NOTE]
> **Availability: Web browsers with service workers and site storage**
>
> Open the editor online first and wait for the offline editing confirmation.
> Installing the app alone does not finish this download. Private browsing,
> storage restrictions, or clearing site data can remove offline availability.

After that download, the editor can launch without an internet connection,
in a browser tab or as an installed app. You can open, edit, and save local
documents without signing in. Folder access still depends on the browser
support described above.

For offline playback, Viritura automatically saves the sound library while
online. In **Settings > Playback**, wait until it reports that sounds are
downloaded. The library uses about 119 MiB of browser storage. If saving fails,
choose **Download sounds** to retry. **Remove downloaded sounds** frees the
library's space and turns off automatic saving until you download it again,
without removing documents or the cached editor. Reverb recordings are already
included with the offline editor.
Keep documents saved as local files or project folders, not solely in browser
storage.

Signing in, opening remote shares, live collaboration, and GitHub
synchronization still need an internet connection. Downloaded editor updates
wait until you reload or close Viritura, rather than interrupting an open
editing session.

## Setup mode

Setup stays beside the live score. **Project** holds the project details,
**Instruments** holds the instrument roster, and **Scores** defines the staves
in each score and part layout. Return whenever the document's structure
changes.

See [Scores, Parts, & Layouts](/docs/instruments-and-scores) for the complete
Setup workflow. Unpitched instruments are covered in
[Percussion Maps](/docs/percussion-maps).

## Find your way around

The Activity Bar starts on the left and organizes the workspace by task:

| Icon                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | Activity    | Use it for                                                    |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------- | ------------------------------------------------------------- |
| <svg class="docs-activity-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 5v16"/><path d="M16 13h2"/><path d="M16 9h2"/><path d="M20.001 19A2 2 0 0022 17V5a2 2 0 00-1.999-2L16 3.002A5 5 0 0012 5a5 5 0 00-4-2H4a2 2 0 00-2 2v12a2 2 0 002 2H8a5 5 0 014 2 5 5 0 014-2z"/><path d="M6 13h2"/><path d="M6 9h2"/></svg>                                                                                                                                                                                  | **Setup**   | Metadata, instruments, scores, and instrumental parts         |
| <svg class="docs-activity-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M21.174 6.812a1 1 0 00-3.986-3.987L3.842 16.174a2 2 0 00-.5.83l-1.321 4.352a.5.5 0 00.623.622l4.353-1.32a2 2 0 00.83-.497z"/><path d="m15 5 4 4"/></svg>                                                                                                                                                                                                                                                                          | **Write**   | Note entry, selection-based editing, palettes, and inspector  |
| <svg class="docs-activity-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M21.3 15.3a2.4 2.4 0 010 3.4l-2.6 2.6a2.4 2.4 0 01-3.4 0L2.7 8.7a2.41 2.41 0 010-3.4l2.6-2.6a2.41 2.41 0 013.4 0Z"/><path d="m14.5 12.5 2-2"/><path d="m11.5 9.5 2-2"/><path d="m8.5 6.5 2-2"/><path d="m17.5 15.5 2-2"/></svg>                                                                                                                                                                                                   | **Engrave** | House style, page setup, systems, condensing, and fine layout |
| <svg class="docs-activity-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M5 5a2 2 0 013.008-1.728l11.997 6.998a2 2 0 01.003 3.458l-12 7A2 2 0 015 19z"/></svg>                                                                                                                                                                                                                                                                                                                                             | **Play**    | Transport, mixer, sound assignments, and spatial placement    |
| <svg class="docs-activity-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 11.4V9.1"/><path d="m12 17 6.59-6.59"/><path d="m15.05 5.7-.218-.691a3 3 0 0 0-5.663 0L4.418 19.695A1 1 0 0 0 5.37 21h13.253a1 1 0 0 0 .951-1.31L18.45 16.2"/><circle cx="20" cy="9" r="2"/></svg>                                                                                                                                                                                                                            | **Click**   | Score-following click track for practice and recording        |
| <svg class="docs-activity-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M18.5 8c-1.4 0-2.6-.8-3.2-2A6.87 6.87 0 002 9v11a2 2 0 002 2h16a2 2 0 002-2v-8.5C22 9.6 20.4 8 18.5 8"/><path d="M2 14h20"/><path d="M6 14v4"/><path d="M10 14v4"/><path d="M14 14v4"/><path d="M18 14v4"/></svg>                                                                                                                                                                                                                 | **Roll**    | Read-only piano-roll playback visualization                   |
| <svg class="docs-activity-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="m12.296 3.464 3.02 3.956"/><path d="M20.2 6 3 11l-.9-2.4c-.3-1.1.3-2.2 1.3-2.5l13.5-4c1.1-.3 2.2.3 2.5 1.3z"/><path d="M3 11h18v8a2 2 0 01-2 2H5a2 2 0 01-2-2z"/><path d="m6.18 5.276 3.1 3.899"/></svg>                                                                                                                                                                                                                          | **Picture** | Video reference, timecode, spotting, and tempo solving        |
| <svg class="docs-activity-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M6 22a2 2 0 01-2-2V4a2 2 0 012-2h8a2.4 2.4 0 011.704.706l3.588 3.588A2.4 2.4 0 0120 8v12a2 2 0 01-2 2z"/><path d="M9 10h6"/><path d="M12 13V7"/><path d="M9 17h6"/></svg>                                                                                                                                                                                                                                                         | **Review**  | Git history and semantic visual score comparison              |
| <svg class="docs-activity-icon" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 15v5s3.03-.55 4-2c1.08-1.62 0-5 0-5"/><path d="M4.5 16.5c-1.5 1.26-2 5-2 5s3.74-.5 5-2c.71-.84.7-2.13-.09-2.91a2.18 2.18 0 00-2.91-.09"/><path d="M9 12a22 22 0 012-3.95A12.88 12.88 0 0022 2c0 2.72-.78 7.5-6 11a22.4 22.4 0 01-4 2z"/><path d="M9 12H4s.55-3.03 2-4c1.62-1.08 5 .05 5 .05"/></svg> | **Publish** | Page checks and PDF, MusicXML, MIDI, and audio export         |

The account, Live collaboration, MCP client, and Settings buttons sit below the
activity list.

Within **Write**, two interaction states control how keystrokes behave:

- **Normal mode** edits the current selection.
- **Note input mode** enters new music and advances the cursor.

The status of note input is always visible in the toolbar; press `N` or `Esc`
to leave it.

For shortcuts and task guides, press `F1` or choose **Help > Keyboard
Shortcuts**. **Help > Documentation** opens the full guide. For commands,
activities, and settings you don't see on screen, use the
[Jump Bar](/docs/notation-and-editing#jump-bar).

To move panels, the status bar, the playback controls, or the activity bar,
see [Arrange panels and windows](#arrange-panels-and-windows).

### Status bar, transport, and view options

The status bar is visible at the bottom by default. To reveal it only when you
point near or tap its edge, turn off **Keep status bar visible** in
**Settings > Appearance**. Both the status bar and the playback controls follow
the selected appearance theme. To move either one, see
[Move the status bar and playback controls](#move-the-status-bar-and-playback-controls).

When docked on the left or right, the status bar stacks its controls and zooming
in moves the slider up. When space is tight in either orientation, the
**Concert**/**Written** pill becomes one button showing the current pitch display;
click it to switch. It expands again when there is room.
In Click, the fullscreen button is in the top navigation and moves to the status
bar while a take plays.
The **View mode** menu shows each layout's icon next to
its full name. Choose **Concert** or **Written** to change how pitches are displayed.
The zoom percentage opens actions to reset to 100% or fit the score. Set display
calibration in **Settings > Appearance**.

### Score display controls

| Control                    | What it does                                                           | Shown in                                      |
| -------------------------- | ---------------------------------------------------------------------- | --------------------------------------------- |
| **Concert / Written**      | Shows sounding or transposed pitch for the current score or part       | Setup, Write, Engrave, Click, Review          |
| **View mode**              | Switches between **Page**, **Spread**, **Spread (H)**, and **Horizon** | Setup, Write, Engrave, Click, Publish         |
| Zoom slider and percentage | Drag to zoom; click the percentage to return to 100%                   | Setup, Write, Engrave, Click, Publish, Review |
| Ruler button               | Calibrates the display so 100% matches the printed size                | Setup, Write, Engrave, Publish                |

**Horizon** is available in Setup, Write, and Click.

You can also zoom with `Mod+=`, `Mod+-`, and `Mod+0` (reset), or with
`Mod`+wheel. See [Viewing & Review](/docs/viewing-and-review) for view modes,
canvas navigation, and read-only previews.
For practice and recording with a click, see [Click Sessions](/docs/click).

## Arrange panels and windows

![Diagram of the editor workspace. The top navigation has a slot at its right end. The activity bar runs down the left edge, with a gap between its button groups. Left, right, and bottom docks surround the score, and each panel has a grip. The status bar and transport run along the bottom. A panel can open in a separate window with a Return to editor button. The activity bar can sit on the left, right, or bottom edge.](images/workspace-layout.svg)

You can move each activity's panel, the status bar, the playback controls, and
the activity bar. Every movable item has a short grip. Point at it to see
**Drag to move**; drag it to the left, right, or bottom edge. Faint guides show
the docks while you drag, and the destination brightens before you drop.

To move without dragging, right-click or long-press the grip, or focus it and
press `Enter`. The menu shows the item's name with **Dock left**, **Dock
right**, and **Dock bottom**, plus commands to reorder it within its dock. On
right-click or long-press, the menu opens where you pointed.

### Move and reorder panels

Each activity has its own panel, such as the **Write panel**, **Setup panel**,
or **Play panel**. In Write, **Palettes**, **History**, and **Properties** are
tabs in one panel and move together. For example, dock the Write panel at the
bottom to keep the score clear while you work.

To reorder items that share a dock, drag until the insertion marker shows the
new position, or choose a move command from the grip's menu. At the bottom,
panel tabs run down the left, and Write palettes use two columns when there is
room.

### Resize, collapse, and reopen panels

Drag the edge nearest the score: the inner edge of a left or right panel, or
the top edge of a bottom panel. Drag past the minimum size until the panel
fades, then release to collapse it, or drag back to keep it open. To reopen a
collapsed panel, select **Show panels** or the **Show** button for that panel
on the same edge. `Mod+\` hides or shows the activity's panels.

### Open a panel in a separate window

> [!NOTE]
> **Availability: Web app with pop-ups allowed**
>
> In the desktop app, or when pop-ups are blocked, move panels between the
> three docks instead.

Open the grip's menu and choose **Open in separate window**. Move or resize the
new window with your system's window controls; the panel keeps working with
the same score. Select **Return to editor**, or close the window, to put the
panel back in its previous dock. If the browser blocks the window, Viritura asks
you to allow pop-ups.

### Move the status bar and playback controls

The status bar and playback controls use the same grips and menus as panels.
They can share an edge: side by side at the bottom, or stacked in a narrow
column on the left or right. At the bottom, they can go above or below the
panel row.

Both bars can also sit in the open space between the activity bar's button
groups. Drag a grip onto that gap until it highlights, or choose **Dock in activity bar** from its menu. The bars
stay visible there and follow the activity bar's orientation. If they don't
fit, scroll the gap.

The right end of the top navigation holds one bar, usually the playback
controls. Drop the other bar there or choose **Dock in top navigation** to
swap their positions. When full-screen focus hides the navigation, the status
bar falls back to its saved workspace edge. In Click, **Start click** and
**Stop click** are on the movable transport. **Click controls** opens the
detailed player, including the bar and rehearsal dials.

### Move and customize the activity bar

Move the activity bar by dragging the open space between its button groups to
the left, right, or bottom edge. A faint grip appears there when you hover or
focus it. Right-click or long-press the open space, or focus it and press Enter,
to open the **Move activity bar** menu. Its position is saved for your next visit; at the
bottom, its activity buttons line up horizontally.

Choose which activities appear on the bar. Right-click an activity and choose
**Unpin from activity bar** to remove it, or drag an activity along the bar to
reorder it. Open the **More activities** three-dot menu to switch to an
unpinned activity, or use the pin button next to it to put it back.
In **Settings > Activity Bar**, drag the handles to reorder pinned activities.
Unpinned activities are listed at the bottom.
Unpinned activities stay available from the jump bar, and an unpinned activity
appears on the bar while it is open. **Restore defaults** pins every activity in
its original order.

To reorder with the keyboard, focus a pinned activity and press Shift+Space.
Use the arrow keys to move it, then press Space to drop it or Escape to cancel.

### What Viritura remembers

On this device, Viritura remembers where each panel, the status bar, the
playback controls, and the activity bar are docked, their order, left and
right panel widths, and whether a panel is collapsed. These preferences are not saved in the score. Bottom panel
heights and separate windows return to their defaults when you reload.
**Restore defaults** in **Settings > Activity Bar** resets activity pins and
order only, not dock positions.

## Enter your first notes

1. Press `N` to enter **note input mode**.
2. Pick a duration — click the toolbar or press `1`–`8` (`1` = 32nd … `4` =
   quarter … `6` = whole).
3. Either **click the staff** where you want the note, or type a pitch letter
   `A`–`G`. The note lands at the nearest octave and the cursor advances.
4. Press `N` or `Esc` to leave note input.

See [Note Entry](/docs/note-entry) for chords, tuplets, accidentals, voices, and
the full input workflow.

## Select and edit

Press `N` or `Esc` to return to normal mode, then click notation to select and
edit it. See [Notation & Editing](/docs/notation-and-editing) for selection,
transposition, palettes, radial menus, the inspector, clipboard history, and
the Jump Bar.

## Save and share

- `Mod+S` saves the current project document or standalone `.mnx` file.
- Unsaved edits request a browser confirmation before closing, reloading, or
  navigating away from the editor. Saving clears the warning for those edits.
- `Mod+P` opens **Publish** for print‑ready page output.
- Project folders keep Git history. Use **Review** to compare revisions and
  inspect musical changes.
- The Live button creates a temporary collaboration link when you want to edit
  with someone else.

> [!NOTE]
> **Availability: Browser-dependent**
>
> The browser controls the confirmation wording and may suppress it without
> prior interaction or when closing a mobile browser. Save before leaving;
> the warning is not a substitute for saving.

## Install Viritura as an app

Installation is optional. For a separate window, open
[app.viritura.com](https://app.viritura.com) and choose **Install Viritura**
when offered, or use your browser's **Install app** command. The installed web
app uses the same editor as the browser.

> [!NOTE]
> **Availability: Windows / Chrome or Edge**
>
> Opening documents by double-clicking requires installing the web app in Chrome
> or Edge and approving its file-handling permission. Other browsers can still
> open documents through **Open MNX file** or drag and drop.

To open a document from Windows File Explorer, right-click an `.mnx` file,
choose **Open with**, and select Viritura. Choose it as the default app for
`.mnx` files to open them by double-clicking. Each document opens in a separate
window. The extension is `.mnx`, not `.mxn`.

After the editor reports that it is ready for offline editing, you can reopen
it without a connection and work with local documents. Sounds are saved
separately for offline playback, as described above. Some browsers keep an
installed app's storage separate from the browser tab, so open the installed
app online and wait for both downloads before disconnecting.

Browser storage must remain available; clearing site data removes the offline
cache. Account features, collaboration, remote repositories, and MUSX imports
that need the converter download still require a connection. The installed web
app does not provide the native desktop app's VST hosting.

Updates download in the background without reloading an open document. When an
update is ready, save your work and reload the page. If Viritura is open in
other windows or browser tabs, close them first. If you opened the document by
double-clicking its file, or the update notification asks you to close all
windows, save your work and close every Viritura window before reopening it.

## Where to next

- [Note Entry](/docs/note-entry) — the complete input workflow.
- [Notation &amp; Editing](/docs/notation-and-editing) — selection, palettes,
  inspector, and the jump bar.
- [Scores, Parts, &amp; Layouts](/docs/instruments-and-scores) — manage
  instruments, scores, and parts.
- [Percussion Maps](/docs/percussion-maps) — connect unpitched sounds to staff
  positions, noteheads, and playback.
- [Engraving &amp; Layout](/docs/engraving-and-layout) — house style and page
  preparation.
- [Click Sessions](/docs/click) for practice and recording with a score-following click.
- [Arrange panels and windows](#arrange-panels-and-windows) for docking,
  resizing, and separate panel windows.
- [Keyboard &amp; Mouse](/docs/keyboard-shortcuts) — the full shortcut reference.
