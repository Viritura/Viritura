# Viewing &amp; Review

This guide covers score display, canvas navigation, and revision comparison.

## View modes

Switch how the score flows with the **View mode** menu in the status bar.
The status bar is visible at the bottom by default. See
[Status bar, transport, and view options](/docs#status-bar-transport-and-view-options)
to move it or reveal it only when needed.

- **Page** — paginated pages exactly as they'll print. Best for final
  proofreading and publishing.
- **Spread** — facing pages stacked vertically, for checking page turns.
- **Spread (H)** — facing pages laid out side by side in a horizontal row.
- **Horizon** — one continuous galley that scrolls horizontally. Best for fast
  note entry and reading long passages without page breaks getting in the way.
  As you scroll, the clef and current key signature stay visible at the left
  of each staff. Available in Setup, Write, and Click.
- **Responsive** in Write and Click fits the music to your reading surface
  rather than the printed page. Open **Reader** in the status bar to choose
  **Columns** (one or two), **Navigation** (screen turns or vertical scroll;
  two columns always use screen turns), **Half-page preview**, and, when
  offered, **Cover page**. **Staff size** (3 to 12 mm) follows the score until
  you change it; **Minimum system spacing** (2 to 20 staff spaces, default 7)
  sets the gap between systems; and **Note spacing** (2 to 7 staff spaces per
  quarter note, default 3.5) sets how widely music spreads. Those preferences stay on this device and never change the
  printed or shared score. **Reset to score** clears staff-size and spacing
  overrides without leaving Responsive. Choose **Page** to check how the score
  will print.

The same score can look subtly different between view modes because each uses a
layout strategy tuned to its job; page mode is the source of truth for print.

## Fullscreen

> [!NOTE]
> **Availability: Browsers and hosts that support fullscreen**
>
> If the fullscreen button is unavailable, you can still change how the score
> fits the window with **View mode**.

In Click's top navigation, **Enter fullscreen** expands the workspace without
changing the score's view mode. **Responsive** is a separate choice in **View mode**.

**Settings > Appearance > Focus in fullscreen** is on by default. It hides the
menus, toolbars, and panels in fullscreen. Point near or tap the edge where the
status bar is docked to show its score controls. Press Escape to leave fullscreen.
Turn the setting off to keep the normal workspace controls and status bar
behavior, including **Exit fullscreen** in Click's top navigation.

## Navigating the canvas

| Input                  | Action                  |
| ---------------------- | ----------------------- |
| Mouse wheel / trackpad | Scroll vertically       |
| `Shift` + wheel        | Scroll horizontally     |
| `Mod` + wheel          | Zoom toward the pointer |
| Middle‑drag            | Pan the viewport        |
| Pinch                  | Zoom (trackpad / touch) |

Keyboard zoom: `Mod+=` in, `Mod+-` out, `Mod+0` to reset the viewport. `Mod+\`
toggles the side panels for a distraction‑free view.

## Share a read-only preview

> [!NOTE]
> **Availability: GitHub Gist**
>
> Creating a Gist requires a connected GitHub account with Gist permission.
> Recipients do not need an account.

To share scores without starting a live editing session, choose **File → Share**.
Create a secret Gist from the open score or project folder, or make a link from
an existing Gist. Optionally pin the current revision, then copy the link.
Recipients open the scores in Click as a read-only setlist. They can save a
local copy to edit.

Existing single-score preview links continue to open the separate read-only
viewer. New links created with **File → Share** open a Click setlist instead.

A secret Gist is unlisted, not private. Anyone with the link can open or
forward it, and the Gist exposes its GitHub author and revision history. Use
live collaboration for an editing session; do not use a Gist preview for
material that requires identity-based access control.
For limits, track switching, and click controls, see
[Click Sessions](/docs/click#open-and-share-a-setlist).

## Review version history

> [!NOTE]
> **Availability: Project folders only**
>
> Review reads Git history from a versioned project folder. A standalone file
> can choose **Set up version history** and move into a project folder before
> revisions become available.

Review opens with a **Before** and **After** score. The **Changes** tab
summarizes added, removed, and modified musical items and provides a semantic
diff tree. Select a node in that tree to focus the affected measure in both
scores.

Use the **Versions** tab to choose the comparison:

- selecting a saved version compares it with its parent;
- **Working tree** compares unsaved changes;
- **Change** on either endpoint lets you choose an explicit Before or After
  revision;
- versions are grouped into dated editing sessions, with older history loaded
  in batches.

A few things to know:

- The two score panes share a synchronized viewport — scroll or zoom one and the
  other follows.
- A concert/written‑pitch toggle re‑renders both panes without touching the
  document.
- Click a changed measure to focus it in both panes.
- **Scores only** keeps the visual comparison full-height. **Scores and MNX
  source** adds either changed snippets or the full file; full-file source can
  render side by side or inline.
- When a GitHub remote is connected, the history footer names the repository
  (select it to open GitHub) and shows one sync action that follows its
  status: **Pull N** downloads newer GitHub versions into the score (save local
  edits first), **Push N** uploads saved versions, and **Fetch** checks GitHub
  without changing the score. When local and GitHub versions have both moved
  on, sync is disabled; resolve the diverged versions with Git outside
  Viritura. Choose **Disconnect GitHub** from the card's overflow menu to unlink the project
  without changing the GitHub repository. Projects without a remote can create
  and connect one there after GitHub sign-in.

The semantic diff identifies musical changes such as a revised slur or dynamic.

For selection and notation navigation, see
[Notation & Editing](/docs/notation-and-editing#select-musical-material). See
[Keyboard & Mouse](/docs/keyboard-shortcuts) for the complete reference.

For real-time sessions, see [Collaboration](/docs/collaboration). For proposed
document changes from external clients, see [MCP](/docs/mcp).
