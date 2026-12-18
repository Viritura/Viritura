# Click Sessions

The **Click** activity follows your score with a click track for practice or
recording in another application. It plays only the click, not the instruments,
and does not record audio. Use your recording application to capture a take.

## Start a session

1. Open a score and select **Click** in the Activity Bar.
2. Choose the score or instrumental part you want to read. Select **Click
   controls** in the top toolbar to show the floating controller. Tap a bar,
   or use the bar dial to choose where to start. The upper dial navigates
   rehearsal marks and named tempo changes; repeated bars appear for each visit.
3. Set **Session tempo %** to slow the whole performance without changing the
   written tempo. The preview by the bar dial reflects that percentage and
   keeps the written beat unit, such as a dotted quarter note. The range is
   0 to 100%; Start is disabled at 0%.
4. Choose a one- or two-bar countoff, then select **Start** or press `Space`.
   Select **Stop** or press `Space` again to stop.

The countoff uses the starting bar's meter and tempo. During playback, the
controller shows the countoff followed by the current bar and beat. The score
follows repeats and navigation markings. Stopping selects the current bar for
the next start. To retry the same passage instead, select **Previous** in
**Click controls** while stopped. It returns to the last take's starting bar,
including the same pass through a repeat, without starting playback. Select
**Start** for a fresh countoff. The remembered start clears when you open a
different document and is not saved in the score.

The tempo percentage and countoff are also session settings. Use the status
bar to change view, pitch display, zoom, and fit. **Click
controls**, beside **Session tempo %** on the right of the toolbar, toggles the
floating controller, which is hidden by default. It can
be dragged or moved with the arrow keys when focused. Starting with `Space`
shows the compact Stop control even when the controller is hidden. In
**Settings → Playback**, choose the metronome sound and whether the controller
flashes on every beat, only on downbeats, or not at all. Reduced-motion
settings disable the flash.

## Read responsively

Choose **Responsive** from **View mode** in the status bar, then open
**Reader**. The reading surface uses the available canvas instead of the
printed page size. Choose one or two columns. Two columns turn together and
have a center seam. The first screen starts in the left column instead of
reserving a blank opening column.

With one column, choose **Screen turns** or **Vertical scroll**. Screen turns
can show the top half of the next screen while you play the current screen's
last system. Swipe horizontally, or tap near the left or right edge, to turn
back or forward. Center taps still select a starting bar. Vertical scroll is
a seamless sequence of systems, without page breaks or gaps between sheets;
drag or scroll by whatever amount you prefer.

Responsive fixes viewport zoom at calibrated **100%** and replaces the normal
zoom and fit controls with Reader settings. Choose another **View mode** to
leave Responsive. Use **Staff size**, **System spacing**, and **Note spacing**
to change reading density. These preferences stay on this device and do not
change the printed layout or shared score. The reading surface expands when
playback hides the editor chrome.

> [!NOTE]
> **Availability: Supported picture-in-picture hosts**
>
> When the host supports Document Picture-in-Picture, **Keep above other apps**
> moves the controller into a separate window. Otherwise the controller stays
> in the editor. If a video already uses the picture window, Viritura offers
> to replace it.

For recording, use a wired audio interface, prevent the device from sleeping,
and avoid changing audio devices during a take. The click is not synchronized
to the recording application's transport or locked to its audio clock.
Background tabs and a recording application in the foreground have not been
qualified for timing, so check your own setup before recording.

## Shape the click

For practice or recording, use **Clicks per beat** in the Click toolbar while
stopped. **Follow score** uses the written pattern. Choose one to five evenly
spaced clicks per beat to override it for the take and countoff, or choose
**No clicks (free time)** to silence the click and skip the countoff without
changing score timing. The choice carries over when switching setlist scores
and does not edit them. Return to **Follow score** to hear written patterns
again.

Click timing follows the score's meter, beat grouping, tempo changes, ramps,
repeats, and holds. To write subdivisions into the score, select a system
instruction or tempo marking in **Write**, then use **Clicks per beat** in
**Properties**. Choose
one to five clicks per beat, or **No clicks (free time)** to silence the click
without changing the score's timing. A new tempo marking resets the click to
one per beat unless it specifies another setting.

For an uneven pattern, enter **Click grouping** and choose a **Click grid
division**. The division splits each denominator note; the group lengths must
add up to the meter's numerator multiplied by the division. For example, in
6/8, division 2 and grouping `3+3+2+2+2` produce five clicks on a
sixteenth-note grid. Select **Apply click grouping** to save it. A click-only
system instruction can change the pattern without adding a tempo; add another
instruction to restore the previous pattern after an exceptional bar.

Global fermatas can silence or continue the click during a hold. See
[Notation & Editing](/docs/notation-and-editing#fermatas).

## Open and share a setlist

When a project folder contains multiple `.mnx` files, the file picker lists its
immediate score files in filename order. Rename files, for example with numeric
prefixes, to change their order. Switching scores checks for unsaved changes;
the next score does not start automatically.

To share a setlist, choose **File → Share**. Connect GitHub and select
**Create secret Gist and link**, or paste an existing Gist URL and choose
**Create link from existing Gist**. You can pin the link to the current
revision. A new share includes the open score's unsaved edits and, for a
project folder, its MNX files, including files in subfolders.

> [!NOTE]
> **Availability: GitHub Gist**
>
> Creating a Gist requires a connected GitHub account and Gist permission.
> Recipients can open the link without an account. Secret Gists are unlisted,
> not private: anyone with the link can forward it, and the owner's username
> and revision history are visible.

The link opens the first score in Click. Shared setlists are read-only; save a
local copy to edit it. A setlist is limited to 50 files, 512 MiB of MNX, and
64 MiB of stored data. Viritura cannot update an existing Gist or open a
setlist link from inside the app; open the link in a browser instead.
