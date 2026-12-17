use crate::layout::beat_anchors::build_beat_anchors;
use crate::layout::render_measure;
use crate::layout::types::MeasureLayout;
use crate::render::MeasureBounds;
use std::collections::HashSet;

#[allow(clippy::too_many_arguments)]
pub(super) fn build_measure_bounds(
    ml: &MeasureLayout,
    staff_y: f64,
    sp: f64,
    part_index: usize,
    part_id: String,
    staff_index: usize,
    system_index: usize,
    is_expansion: bool,
    clef_change_measures: &HashSet<usize>,
) -> MeasureBounds {
    let (total_beats, beat_anchors) = build_beat_anchors(ml);
    let leading_clef_gap = render_measure::measure_leading_clef_gap(ml, sp, clef_change_measures);
    let (x, width, prefix_width) = render_measure::measure_bounds_geometry(ml, leading_clef_gap);
    let (clef_sign, clef_staff_position, clef_changes) =
        render_measure::measure_clef_context(ml, sp);
    MeasureBounds {
        index: ml.resolved.index,
        multimeasure_rest_count: ml.multimeasure_rest_count,
        measure_id: ml.resolved.global.id.clone(),
        part_index,
        part_id,
        source_part_indices: Vec::new(),
        staff_index,
        system_index,
        x,
        width,
        y: staff_y,
        height: 4.0 * sp,
        prefix_width,
        total_beats,
        beat_anchors,
        clef_sign: Some(clef_sign),
        clef_staff_position: Some(clef_staff_position),
        clef_changes,
        ghost_staff: false,
        is_hidden: false,
        has_music_hidden: false,
        is_expansion,
    }
}
