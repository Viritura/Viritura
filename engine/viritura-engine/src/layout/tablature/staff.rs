use super::geometry::{system_geometry, FRET_SIZE, STRING_SPACING};
use super::placement::{event_placements, FretPlacement};
use super::tuning::{
    config_at_beat, config_at_position, config_changes, has_string_configs, StringConfigChange,
};
use crate::layout::config::LayoutConfig;
use crate::layout::element_id;
use crate::layout::text_styles::{text_width, FontFamily};
use crate::layout::types::{GraceNoteLayout, MeasureLayout, VoiceLayout};
use crate::model::{Event, Score, StringConfig};
use crate::render::smufl::smufl;
use crate::render::{
    BoundingBox, DisplayList, ElementBBox, ElementKind, RenderCommand, TextAlign, TextBaseline,
};

pub(in crate::layout) fn staff_below_extents(
    resolved: &[Vec<crate::model::ResolvedMeasure>],
    ottavas: &[Vec<crate::layout::types::ResolvedOttavaRange>],
    shortest_beats: f64,
    config: &LayoutConfig,
    score: &Score,
) -> Vec<f64> {
    resolved
        .iter()
        .zip(ottavas)
        .map(|(measures, ranges)| {
            if !measures
                .iter()
                .any(|measure| measure.staff_has_tablature && has_string_configs(&measure.part))
            {
                return 0.0;
            }
            let mut x = 0.0;
            let layouts: Vec<_> = measures
                .iter()
                .map(|measure| {
                    let layout = crate::layout::layout_measure(
                        measure,
                        config.sp,
                        x,
                        config,
                        None,
                        ranges,
                        shortest_beats,
                    );
                    x += layout.width;
                    layout
                })
                .collect();
            system_geometry(&layouts, 0.0, config, score)
                .map_or(0.0, |geometry| (geometry.bottom - 4.0 * config.sp).max(0.0))
        })
        .collect()
}

pub(in crate::layout) fn render_companion(
    dl: &mut DisplayList,
    layouts: &[MeasureLayout],
    staff_y: f64,
    config: &LayoutConfig,
    suppress_final_barline: bool,
    score: &Score,
) {
    let Some(geometry) = system_geometry(layouts, staff_y, config, score) else {
        return;
    };
    let sp = config.sp;
    let tab_top = geometry.top;
    // A TAB staff that replaces notation owns its barlines for selection.
    let barline_id = |dl: &mut DisplayList, start: usize, index: usize| {
        if layouts[0].resolved.staff_tablature_only {
            for command in start..dl.commands.len() {
                dl.tag_command(command, element_id::barline(index));
            }
        }
    };
    // Standard engraving practice: a paired TAB staff shares onset columns
    // with notation, uses wider string spacing, and leaves rhythm on notation.
    for (index, layout) in layouts.iter().enumerate() {
        render_strings(dl, layout, tab_top, config);
        render_frets(dl, layout, tab_top, config);
        if let Some(tuning) = config_at_beat(&layout.resolved.part, 0.0) {
            if index == 0 {
                let height = tuning.strings.len().saturating_sub(1) as f64 * STRING_SPACING * sp;
                let (_, glyph_top, _, glyph_height) = smufl::glyph_bbox(smufl::TAB_CLEF_6STR);
                let scale = (height / glyph_height).min(sp);
                dl.glyph(
                    layout.x + 0.5 * sp,
                    tab_top + height * 0.5 - (glyph_top + glyph_height * 0.5) * scale,
                    smufl::TAB_CLEF_6STR,
                    "Bravura",
                    scale * 4.0,
                    "#000000",
                );
            }
            let height = tuning.strings.len().saturating_sub(1) as f64 * STRING_SPACING * sp;
            let start = dl.commands.len();
            crate::layout::render_barlines::render_barline(
                dl,
                layout.x,
                tab_top,
                height,
                sp,
                config,
                &crate::layout::render_barlines::leading_barline_kind(&layout.resolved),
            );
            barline_id(dl, start, layout.resolved.index);
        }
        if index + 1 == layouts.len() && !suppress_final_barline {
            let end_beat = layout.resolved.active_time.measure_beats();
            if let Some(tuning) = config_at_beat(&layout.resolved.part, end_beat) {
                let height = tuning.strings.len().saturating_sub(1) as f64 * STRING_SPACING * sp;
                let start = dl.commands.len();
                crate::layout::render_barlines::render_barline(
                    dl,
                    layout.x + layout.width,
                    tab_top,
                    height,
                    sp,
                    config,
                    &layout.resolved.trailing_barline_kind,
                );
                let index = crate::layout::render_barlines::trailing_barline_index(layout);
                barline_id(dl, start, index);
            }
        }
    }
}

fn render_strings(
    dl: &mut DisplayList,
    layout: &MeasureLayout,
    tab_top: f64,
    config: &LayoutConfig,
) {
    let settings = config_changes(&layout.resolved.part);
    for (index, setting) in settings.iter().enumerate() {
        let Some(tuning) = setting.config else {
            continue;
        };
        let start = config_position_x(layout, *setting, config.sp);
        let end = settings.get(index + 1).map_or_else(
            || layout.x + layout.width,
            |next| config_position_x(layout, *next, config.sp),
        );
        if end <= start {
            continue;
        }
        for string in 0..tuning.strings.len() {
            dl.staff_line(
                start,
                end,
                tab_top + string as f64 * STRING_SPACING * config.sp,
                config.staff_line_width * config.sp,
            );
        }
    }
}

fn indexed_graces(
    graces: &[GraceNoteLayout],
) -> impl Iterator<Item = (&GraceNoteLayout, u64)> + '_ {
    let mut before = graces.iter().filter(|grace| !grace.after_main).count();
    let mut after = graces.len() - before;
    graces.iter().map(move |grace| {
        let remaining = if grace.after_main {
            let remaining = after;
            after -= 1;
            remaining
        } else {
            let remaining = before;
            before -= 1;
            remaining
        };
        let index = grace
            .source_grace_index
            .unwrap_or_else(|| u64::try_from(remaining).expect("a grace group length fits in u64"));
        (grace, index)
    })
}

fn trailing_grace_beat(layout: &MeasureLayout, voice: &VoiceLayout) -> Option<f64> {
    if !(0..voice.events.len()).any(|index| {
        voice
            .events
            .grace_notes(index)
            .iter()
            .any(|grace| grace.after_main)
    }) {
        return None;
    }
    let sequence = layout
        .resolved
        .part
        .sequences
        .get(voice.voice_index)
        .expect("grace layouts require their source sequence");
    let ratio = layout
        .resolved
        .effective_staff_meter
        .as_ref()
        .map_or(1.0, |meter| meter.ratio_to_global.as_f64());
    let timeline = crate::layout::spacing::sequence_timeline(
        sequence,
        voice.voice_index,
        layout.voice_layouts.len(),
        ratio,
    );
    timeline.events.last().map(|event| event.end_beat)
}

fn config_position_x(layout: &MeasureLayout, setting: StringConfigChange<'_>, sp: f64) -> f64 {
    if setting.beat <= 0.0 && setting.grace_index.is_none() {
        return layout.x;
    }
    let mut grace_x: Option<f64> = None;
    for voice in &layout.voice_layouts {
        let trailing_beat = trailing_grace_beat(layout, voice);
        for event_index in 0..voice.events.len() {
            let event_beat = voice.events.beat_position(event_index);
            for (grace, index) in indexed_graces(voice.events.grace_notes(event_index)) {
                let beat = if grace.after_main {
                    trailing_beat.expect("trailing graces require a timed final event")
                } else {
                    event_beat
                };
                if (beat - setting.beat).abs() <= 1e-9
                    && setting
                        .grace_index
                        .is_none_or(|target| i128::from(index) <= target)
                {
                    grace_x = Some(grace_x.map_or(grace.x, |x| x.min(grace.x)));
                }
            }
        }
    }
    grace_x
        .unwrap_or_else(|| {
            crate::layout::staff_lines::rhythmic_position_x(layout, setting.beat, sp)
        })
        .clamp(layout.x, layout.x + layout.width)
}

/// The notation event ID whose notehead IDs a TAB column reuses.
pub(super) fn event_element_id(
    layout: &MeasureLayout,
    voice: &VoiceLayout,
    event_index: usize,
) -> String {
    let suffix = element_id::event_suffix(voice.events.id(event_index), event_index);
    element_id::event(
        voice.part_index_override.unwrap_or(layout.part_index),
        layout.resolved.index,
        voice.seq_index_override.unwrap_or(voice.voice_index),
        &suffix,
    )
}

/// Center of an event's fret column, aligned with its notation notehead.
pub(super) fn fret_column_x(event: &Event, x: f64, sp: f64, scale: f64) -> f64 {
    x + smufl::notehead_width(smufl::notehead_glyph(&event.duration.base)) * sp * scale * 0.5
}

fn render_frets(dl: &mut DisplayList, layout: &MeasureLayout, tab_top: f64, config: &LayoutConfig) {
    for voice in &layout.voice_layouts {
        let events = &voice.events;
        let trailing_beat = trailing_grace_beat(layout, voice);
        for event_index in 0..voice.events.len() {
            let event = events.event(event_index);
            let beat = events.beat_position(event_index);
            let suffix = element_id::event_suffix(events.id(event_index), event_index);
            let part_index = voice.part_index_override.unwrap_or(layout.part_index);
            let sequence_index = voice.seq_index_override.unwrap_or(voice.voice_index);
            let event_id = event_element_id(layout, voice, event_index);
            if let Some(tuning) = config_at_position(&layout.resolved.part, beat, Some(0)) {
                render_event_frets(
                    dl,
                    event,
                    &event_id,
                    events.x(event_index),
                    tab_top,
                    tuning,
                    config.sp,
                    1.0,
                );
            }
            let graces = events.grace_notes(event_index);
            for (grace_index, (grace, position_index)) in indexed_graces(graces).enumerate() {
                let beat = if grace.after_main {
                    trailing_beat.expect("trailing graces require a timed final event")
                } else {
                    beat
                };
                let Some(tuning) =
                    config_at_position(&layout.resolved.part, beat, Some(position_index))
                else {
                    continue;
                };
                let grace_suffix = element_id::event_suffix(grace.id.as_deref(), grace_index);
                let grace_id = element_id::grace(
                    part_index,
                    layout.resolved.index,
                    sequence_index,
                    &suffix,
                    &grace_suffix,
                );
                render_event_frets(
                    dl,
                    &grace.event,
                    &grace_id,
                    grace.x,
                    tab_top,
                    tuning,
                    config.sp,
                    crate::layout::grace::GRACE_SCALE,
                );
            }
        }
    }
}

#[allow(clippy::too_many_arguments)] // source event, tuning and paired-staff geometry
fn render_event_frets(
    dl: &mut DisplayList,
    event: &Event,
    event_id: &str,
    x: f64,
    tab_top: f64,
    tuning: &StringConfig,
    sp: f64,
    scale: f64,
) {
    let center_x = fret_column_x(event, x, sp, scale);
    let notes = event.notes.as_deref().unwrap_or_default();
    for (note_index, (note, placement)) in notes
        .iter()
        .zip(event_placements(notes, tuning))
        .enumerate()
    {
        let Some(FretPlacement { string, fret }) = placement else {
            continue;
        };
        let y = tab_top + (string - 1) as f64 * STRING_SPACING * sp;
        let text = fret.to_string();
        let size = FRET_SIZE * sp * scale;
        let width = text_width(&text, size, FontFamily::SansSerif, false);
        let id = element_id::source_notehead(event_id, Some(note), note_index);
        let start = dl.commands.len();
        dl.push(RenderCommand::EraseRect {
            x: center_x - width * 0.5 - 0.15 * sp * scale,
            y: y - 0.5 * sp * scale,
            w: width + 0.3 * sp * scale,
            h: sp * scale,
        });
        dl.push(RenderCommand::DrawText {
            x: center_x,
            y,
            text,
            font: "Arial".into(),
            size,
            color: "#000000".into(),
            align: TextAlign::Center,
            baseline: TextBaseline::Middle,
        });
        for command in start..dl.commands.len() {
            dl.tag_command(command, id.clone());
        }
        let bbox = BoundingBox::new(center_x - width * 0.5, y - size * 0.5, width, size);
        dl.push_shape_rect(bbox.clone(), id.clone(), ElementKind::Notehead, None, None);
        dl.element_bboxes.push(ElementBBox {
            element_id: id,
            bbox,
        });
    }
}
