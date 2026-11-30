use super::marking_geometry::marking_extent;
use super::{shift_marking_x, DisplayList, MeasureLayout};
use crate::layout::element_id;
use crate::render::smufl::smufl;

/// Reserve the caesura's fixed extent above the top staff line.
pub(crate) fn global_caesura_top(ml: &MeasureLayout, sp: f64) -> f64 {
    let Some(caesura) = &ml.resolved.global.caesura else {
        return 0.0;
    };
    let glyph = smufl::caesura_glyph(&caesura.marking.style, caesura.marking.marks);
    let (_, _, _, height) = smufl::glyph_bbox(glyph);
    -height * 0.5 * sp
}

/// A change clef may precede the incoming barline. Use its exported visible
/// coordinate rather than the preceding rhythmic measure's frozen right edge.
pub(super) fn align_barline_caesuras(
    dl: &mut DisplayList,
    staff_cmd_start: usize,
    measures: &[MeasureLayout],
    staff_y: f64,
    sp: f64,
) {
    for pair in measures.windows(2) {
        let (outgoing, incoming) = (&pair[0], &pair[1]);
        if outgoing.resolved.global.caesura.is_none() || incoming.is_first_on_system {
            continue;
        }
        let Some(bound) = dl.measure_bounds.iter().find(|bound| {
            bound.index == incoming.resolved.index && (bound.y - staff_y).abs() < 1e-6
        }) else {
            continue;
        };
        let caesura_id = format!("m{}/caesura", outgoing.resolved.index);
        let dx = bound.x - (outgoing.x + outgoing.width);
        shift_marking_x(dl, staff_cmd_start, &caesura_id, dx);
        clear_change_clef(dl, staff_cmd_start, incoming, &caesura_id, sp);
    }
}

/// Standard engraving practice keeps the caesura against the barline, so a
/// change clef engraved before that barline steps left of the caesura. The
/// outgoing bar already reserves the caesura's room, which the clef reuses.
fn clear_change_clef(
    dl: &mut DisplayList,
    staff_cmd_start: usize,
    incoming: &MeasureLayout,
    caesura_id: &str,
    sp: f64,
) {
    const CLEF_TO_CAESURA_PAD_SP: f64 = 0.4;
    let clef_id = element_id::clef(incoming.part_index, incoming.resolved.index);
    let (Some(caesura), Some(clef)) = (
        marking_extent(dl, staff_cmd_start, caesura_id),
        marking_extent(dl, staff_cmd_start, &clef_id),
    ) else {
        return;
    };
    let overlap = clef.1 + CLEF_TO_CAESURA_PAD_SP * sp - caesura.0;
    if overlap > 0.0 && clef.0 < caesura.1 {
        shift_marking_x(dl, staff_cmd_start, &clef_id, -overlap);
    }
}
