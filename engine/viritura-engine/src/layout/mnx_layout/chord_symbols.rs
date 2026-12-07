//! Harmony-lane filtering for layout staffs.

use super::super::config::LayoutConfig;
use super::super::full_score::FlatStaff;
use super::super::types::MeasureLayout;
use crate::model::{ChordSymbol, Score};
use crate::render::ElementKind;

pub(crate) fn above_staff_protrusion(
    layout: &MeasureLayout,
    sp: f64,
    config: &LayoutConfig,
) -> f64 {
    let Some(chords) = layout.resolved.chord_symbols.as_ref() else {
        return 0.0;
    };
    if chords.is_empty() {
        return 0.0;
    }
    let metrics = config.placement.resolve(ElementKind::ChordSymbol);
    let total_beats = layout.resolved.active_time.measure_beats();
    let content_width = super::super::render_barlines::rhythmic_content_width(layout, sp);
    let x_origin = layout.x + layout.prefix_width;
    chords
        .iter()
        .map(|chord| {
            let x = x_origin + (chord.position.beats() / total_beats) * content_width;
            let (width, height) = super::super::render_annotations::chord_symbol_dimensions(
                chord,
                config.chord_symbol_style,
                sp,
            );
            let note_clear_bottom = metrics.attach_gap * sp
                + super::super::render_annotations::chord_symbol_vertical_lift(
                    layout, chord, x, 0.0, sp, config,
                );
            // The above-staff flow also lifts chord symbols over note-attached
            // markings in their span; reserve that final height.
            let marking_top = super::super::render_geometry::above_marking_top_in_range(
                layout,
                0.0,
                sp,
                config,
                x,
                x + width,
            );
            let marking_clear_bottom = if marking_top < 0.0 {
                -marking_top + metrics.padding.vertical * sp
            } else {
                0.0
            };
            note_clear_bottom.max(marking_clear_bottom) + height
        })
        .fold(0.0_f64, f64::max)
}

pub(super) fn display_transposition(
    score: &Score,
    staff: &FlatStaff,
    use_written: bool,
) -> Option<(i32, i32)> {
    display_transposition_at(score, staff, use_written, 0)
}

pub(super) fn display_transposition_at(
    score: &Score,
    staff: &FlatStaff,
    use_written: bool,
    measure_index: usize,
) -> Option<(i32, i32)> {
    if !use_written {
        return None;
    }
    let source = score.parts.get(staff.chord_symbol_source?)?;
    crate::model::ActiveInstrument::at(source, measure_index, (0, 1))
        .transposition
        .map(|transposition| {
            (
                transposition.interval.staff_distance,
                transposition.interval.half_steps,
            )
        })
}

pub(super) fn visible_global_chord_symbols(
    score: &Score,
    measure_index: usize,
    staff: &FlatStaff,
) -> Option<Vec<ChordSymbol>> {
    let source = staff.chord_symbol_source?;
    let chords = score.global.measures.get(measure_index)?.chord_symbols()?;
    Some(
        chords
            .iter()
            .enumerate()
            .filter(|(_, chord)| !chord.is_hidden())
            .map(|(index, chord)| {
                chord_for_source(
                    score,
                    chord,
                    index,
                    source,
                    staff.chord_symbol_transposition,
                )
            })
            .collect(),
    )
}

pub(super) fn routed_global_chord_symbols(
    score: &Score,
    measure: usize,
    staff_index: usize,
    staves: &[FlatStaff],
    use_written: bool,
) -> Option<Vec<ChordSymbol>> {
    let chords = score.global.measures.get(measure)?.chord_symbols()?;
    Some(
        chords
            .iter()
            .enumerate()
            .filter(|(_, chord)| !chord.is_hidden())
            .filter_map(|(index, chord)| {
                let mut seen = std::collections::HashSet::new();
                let mut owner = None;
                for staff in staves.iter().take(staff_index + 1) {
                    owner = None;
                    for source in super::staff_changes::sources_at(staff, chord.position.fraction) {
                        if seen.insert(source.part_index)
                            && score.parts[source.part_index].shows_chord_symbols()
                        {
                            owner.get_or_insert(source.part_index);
                        }
                    }
                }
                let owner = owner?;
                let transposition = use_written
                    .then(|| {
                        crate::model::ActiveInstrument::at(
                            &score.parts[owner],
                            measure,
                            chord.position.fraction,
                        )
                        .display_transposition(true)
                        .0
                    })
                    .flatten();
                Some(chord_for_source(score, chord, index, owner, transposition))
            })
            .collect(),
    )
}

fn chord_for_source(
    score: &Score,
    chord: &ChordSymbol,
    index: usize,
    source: usize,
    transposition: Option<(i32, i32)>,
) -> ChordSymbol {
    let mut chord =
        super::super::render_annotations::chord_symbol_for_display(chord, transposition);
    chord.source_index = Some(index);
    chord.source_part_index = Some(source);
    let part_id = score.parts.get(source).and_then(|part| part.id.as_deref());
    chord
        .fretboards
        .retain(|frame| Some(frame.part_id.as_str()) == part_id);
    chord
}
