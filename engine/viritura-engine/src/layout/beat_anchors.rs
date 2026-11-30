use super::measure::layout_total_beats;
use super::types::MeasureLayout;

pub(super) fn named_voice_index(ml: &MeasureLayout, voice: Option<&str>) -> Option<usize> {
    let voice = voice?;
    ml.resolved
        .part
        .sequences
        .iter()
        .position(|sequence| sequence.voice.as_deref() == Some(voice))
}

/// Snap to a nearby performed onset, otherwise retain proportional placement.
pub(super) fn event_x_at_beat(
    ml: &MeasureLayout,
    sp: f64,
    target_beat: f64,
    voice_index: Option<usize>,
) -> f64 {
    let total_beats = ml.resolved.active_time.measure_beats();
    let content_width = super::render_barlines::rhythmic_content_width(ml, sp);
    let proportional_x = ml.beat_one_x() + (target_beat / total_beats) * content_width;
    let mut best_x = proportional_x;
    let mut best_dist = 0.1;
    for voice in &ml.voice_layouts {
        if voice_index.is_some_and(|index| voice.voice_index != index)
            || voice.is_centered_bar_rest(total_beats)
        {
            continue;
        }
        for index in 0..voice.events.len() {
            let dist = (voice.events.beat_position(index) - target_beat).abs();
            if dist < best_dist {
                best_dist = dist;
                best_x = voice.events.x(index);
            }
        }
    }
    best_x
}

/// Build beat-to-X anchors from the first voice's actual event positions.
pub(crate) fn build_beat_anchors(ml: &MeasureLayout) -> (f64, Vec<(f64, f64)>) {
    let total_beats = layout_total_beats(&ml.resolved);
    let content_left = ml.x + ml.prefix_width;
    let content_right = ml.x + ml.width;

    if let Some(voice) = ml.voice_layouts.first() {
        let event_count = voice.events.len();
        let all_rests = (0..event_count).all(|index| voice.events.event(index).is_rest());
        if all_rests || event_count == 0 {
            return (
                total_beats,
                vec![(0.0, content_left), (total_beats, content_right)],
            );
        }

        let mut anchors: Vec<(f64, f64)> = (0..event_count)
            .map(|index| (voice.events.beat_position(index), voice.events.x(index)))
            .collect();
        anchors.push((total_beats, content_right));
        (total_beats, anchors)
    } else {
        (
            total_beats,
            vec![(0.0, content_left), (total_beats, content_right)],
        )
    }
}
