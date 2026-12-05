# Local MNX fixture notes

## Tablature

[`tablature.mnx`](./tablature.mnx) reproduces
[`doctools/media/examples/json/tablature.json` at w3c-cg/mnx commit 1a5e403](https://github.com/w3c-cg/mnx/blob/1a5e403/doctools/media/examples/json/tablature.json).
The user-approved local correction lowers all eight note pitches by one octave
to concert pitch and sets the treble clef to `octave: -1` for written guitar notation.
String tunings, string numbers, and frets are unchanged.

MNX defines both `note.pitch` and `string-info.pitch` as sounded pitches.
In the upstream example, A2 plus fret 3 sounds C3, but the note is C4.
Changing only a clef octave cannot reconcile those values.
See [w3c-cg/mnx#580](https://github.com/w3c-cg/mnx/issues/580).
Imports preserve their authored pitches and tuning; no automatic correction is applied.
The clef displays sounded C3 at written C4 without changing the sounded pitch
or adding a playback transposition. Its octave indicator is shown normally.

## Retired layout examples

`multiple-layouts.mnx` and `organ-layout.mnx` retain legacy `layoutChanges`.
MNX v64 rejects them rather than migrating them. They remain rejection fixtures,
outside the current-schema success corpus, pending consolidation with the
separate `staffChanges` implementation.
