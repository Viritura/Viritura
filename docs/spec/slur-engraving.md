# Slur Engraving

> **Status:** Shipped. This document records the implemented slur geometry and collision contract. Manual authoring behavior is documented separately in [engrave-mode.md](engrave-mode.md).

## Geometry pipeline

Slurs are connectors in the layout collision model. Noteheads, stems, beams, accidentals, augmentation dots, ledger lines, ties, articulations, and fermatas form the substrate against which slur geometry is resolved. Once shaped, every slur publishes an editable spine and a sampled connector band before dependent annotations are placed.

In-system automatic slurs enclosing ties check the final rendered curve against
tie ink, including on steep, short spans. They adjust the curve's shoulders
while retaining the notehead attachments. Explicitly edited slur shapes remain
under the author's control. Clearance is best-effort when tightly constrained
endpoints do not leave enough room for full separation.

For an automatic same-system slur, candidate scoring uses the curve after its
departure-angle limits. If that rendered outline still intersects interior
noteheads, both unpinned endpoints move outward enough to clear them. Grace,
note-targeted, manually shaped, and tie- or articulation-pinned endpoints
retain their attachment rules.

Grace slurs respect the chosen side at their tips, even when the grace note
is lower than the principal. A notehead attachment uses the endpoint's own
scale and the outer note on that side of a chord unless a specific note is
authored. Intervening grace noteheads contribute clearance without changing
the automatic side of a principal-note phrase.

For mixed stem directions, the stem-side tip moves from the stem end toward its
notehead so the slur does not tilt against the pitch contour (Gould, _Behind
Bars_ p.111). It starts just clear of the notehead and floats outward along the
stem by half the pitch difference between the endpoint notes. It stays at the
stem end when that float would pass the stem tip, when a beam continues inside
the slur from that stem, or when a source note's flag occupies the inside of
its stem. Contour correction never pulls a tip through a stem, flag, or beam.
Automatic slurs with
opposing endpoint stems keep the standard above-slur default; mountain/valley
side flips apply only when the endpoint stems agree. Explicit sides still win.

The implementation lives in [`engine/viritura-engine/src/layout/slurs/`](../../engine/viritura-engine/src/layout/slurs). Local and cross-system layout use the same endpoint snapshot semantics:

- Main and grace events can be endpoints.
- Exact event-owned element shapes are preferred over analytic estimates, with explicit fallbacks where no shape has been published.
- Endpoint identity comes from the authored events and any `startNote` or `endNote` specified within a chord.
- Explicit side and manual shape handles are hard author constraints.
- Geometry is finite, deterministic, and scoped by system, staff, and event identity.

## Shape selection

Ordinary and stitched-horizon slurs use the same bounded deterministic candidate family. Candidates vary shoulder height, apex bias, and legal endpoint tuck around the baseline heuristic.

Candidates that violate authored direction, endpoint order, obstacle clearance, finite geometry, or manual handles are rejected. Remaining candidates are scored for:

- obstacle-clearance deficit;
- excess height and length;
- undesirable asymmetry;
- endpoint tangent quality;
- staff-line grazing;
- curvature smoothness.

Deterministic tie-breaking prefers the baseline heuristic when scores are equal.

## Cross-system behavior

A real system or page break produces continuation segments. Each segment publishes the same spine and sampled connector-band geometry as a same-system slur, so dependent markings clear it consistently.

Automatic note-bound halves use a horizontal tangent at the free continuation
end, at least 0.5 staff spaces outside the staff. They do not curl back toward
the staff like independent complete arches. The outgoing half ends inside the
system's right edge even when its final note leaves only a short approach.
Across a single break, both free ends use the same staff-relative height.
The projected phrase contour sets the preferred height, and either half can
move the pair outward to clear intervening notes, accidentals, or ties.
Authored handle offsets are preserved and bypass automatic free-end reshaping.

When a tie or slur arrives on the first onset of a new system, the aligned
prefix reserves horizontal approach space before that onset. Incoming ties
retain their 2.5-staff-space continuation length; slurs have at least that much
room for a readable continuation. The free end stays at least 0.5 staff spaces
past the repeated signature furniture. This is fixed prefix space, not a
stretchable rhythmic gap, and only systems with an arriving curve need it.
Changing a curve in the preceding system invalidates the receiving system's
spacing cache.

References: [ties across breaks and minimum system-start length](https://www.steinberg.help/r/dorico-pro/6.2/en/dorico/topics/notation_reference/notation_reference_ties/notation_reference_ties_non_standard_types_c.html)
and [slur continuation ends and phrase contour](https://www.steinberg.help/r/dorico-se/6.2/en/dorico/topics/notation_reference/notation_reference_slurs/notation_reference_slurs_system_frame_breaks_c.html).
The numerical approach length is Viritura's engraving policy, not a universal
minimum stated by those references.

A retained Horizon chunk boundary is not a musical break. A slur crossing such a boundary remains one continuous command and one continuous band, using bounded event and obstacle slices from both retained chunks. Cached and freshly computed overlays preserve stable element identity.

## Tie-chain endpoints

Ties affect slur clearance, not the span. A slur may start or end on any
event in a tie chain. To span the full chain, encode its first or last event
as the corresponding slur endpoint. A tie crossing a system break alone does
not split a slur.

## Filled outline and taper

Slurs render as filled Bezier outlines with distinct inner and outer endpoints. `LayoutConfig::slur_endpoint_thickness` controls endpoint taper while the existing midpoint thickness controls the shoulder. The same outline semantics are preserved by Rust transforms and bounding boxes, the binary display-list codec, SVG output, WASM decoding, Canvas rendering, and sampled collision bands.

Ties retain their separate taper policy.

## Invariants

1. Slurs consume the frozen substrate, then rejoin the collision field before dependents resolve.
2. Same-system, real-break, and retained-boundary paths use equivalent endpoint and obstacle semantics.
3. Every emitted slur segment has matching editable and collision geometry.
4. Stitched retained boundaries never create left/right continuation fragments.
5. Manual handles and explicit side always override automatic candidate selection.
6. Renderer output and collision geometry describe the same filled outline.

## Validation

The Rust layout suite covers main, grace, and note-specific chord endpoints, ties, exact obstacle clearance, real and retained boundaries, continuation-band publication, deterministic candidate scoring, manual handles, and taper. Binary, SVG, WASM, and Canvas tests cover the filled-outline protocol.

Related references:

- [page-layout.md](page-layout.md) for system, page, and retained-layout behavior.
- [data-model-pipeline.md](data-model-pipeline.md) for model-to-display-list flow.
- [viritura-extensions.md](viritura-extensions.md) for persisted Viritura-specific fields.
