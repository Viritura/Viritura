use crate::layout::types::MeasureLayout;
use crate::model::TextExpression;

pub(in crate::layout::render_annotations) fn expression_anchor(
    ml: &MeasureLayout,
    expr: &TextExpression,
    sp: f64,
) -> (f64, bool) {
    let beat = expr.position.beats();
    let total_beats = ml.resolved.active_time.measure_beats();
    let content_width = crate::layout::render_barlines::rhythmic_content_width(ml, sp);
    let x_origin = ml.x + ml.prefix_width;
    // A centered bar rest's visual position is not a rhythmic anchor.
    let event_x = ml.rhythmic_voice_layouts().find_map(|vl| {
        (0..vl.events.len())
            .find(|&i| {
                (vl.events.beat_position(i) - beat).abs() < 0.01
                    && (!expr.instrument_reminder || !vl.events.event(i).is_rest())
            })
            .map(|i| vl.events.x(i))
    });
    // Barline-anchored instructions are right-aligned rather than spilling
    // into the following measure.
    let right_aligned = event_x.is_none() && beat >= total_beats - 1e-6;
    let note_x = match event_x {
        Some(ex) if expr.instrument_reminder => ex + 1.18 * sp + 0.5 * sp,
        Some(ex) => ex,
        None if right_aligned => x_origin + content_width,
        None => x_origin + beat / total_beats * content_width,
    };
    (note_x, right_aligned)
}
