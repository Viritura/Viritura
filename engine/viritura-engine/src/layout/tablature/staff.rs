use super::geometry::{system_geometry, FRET_SIZE, STRING_SPACING};
use super::tuning::{config_at_beat, config_at_position, config_beat, fret_for_note};
use crate::layout::config::LayoutConfig;
use crate::layout::element_id;
use crate::layout::text_styles::{text_width, FontFamily};
use crate::layout::types::MeasureLayout;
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
                .any(|measure| measure.staff_has_tablature && measure.part.string_configs.is_some())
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
            crate::layout::render_barlines::render_barline(
                dl,
                layout.x,
                tab_top,
                height,
                sp,
                config,
                &crate::layout::render_barlines::leading_barline_kind(&layout.resolved),
            );
        }
        if index + 1 == layouts.len() && !suppress_final_barline {
            let end_beat = layout.resolved.active_time.measure_beats();
            if let Some(tuning) = config_at_beat(&layout.resolved.part, end_beat) {
                let height = tuning.strings.len().saturating_sub(1) as f64 * STRING_SPACING * sp;
                crate::layout::render_barlines::render_barline(
                    dl,
                    layout.x + layout.width,
                    tab_top,
                    height,
                    sp,
                    config,
                    &layout.resolved.trailing_barline_kind,
                );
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
    let Some(settings) = layout.resolved.part.string_configs.as_ref() else {
        return;
    };
    for (index, setting) in settings.iter().enumerate() {
        let beat = config_beat(setting);
        let start = if beat <= 0.0 {
            layout.x
        } else {
            crate::layout::staff_lines::rhythmic_position_x(layout, beat, config.sp)
        };
        let end = settings.get(index + 1).map_or_else(
            || layout.x + layout.width,
            |next| {
                crate::layout::staff_lines::rhythmic_position_x(
                    layout,
                    config_beat(next),
                    config.sp,
                )
            },
        );
        for string in 0..setting.config.strings.len() {
            dl.staff_line(
                start,
                end,
                tab_top + string as f64 * STRING_SPACING * config.sp,
                config.staff_line_width * config.sp,
            );
        }
    }
}

fn render_frets(dl: &mut DisplayList, layout: &MeasureLayout, tab_top: f64, config: &LayoutConfig) {
    for voice in &layout.voice_layouts {
        let events = &voice.events;
        let trailing_beat = if (0..events.len()).any(|index| {
            events
                .grace_notes(index)
                .iter()
                .any(|grace| grace.after_main)
        }) {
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
        } else {
            None
        };
        for event_index in 0..voice.events.len() {
            let event = events.event(event_index);
            let beat = events.beat_position(event_index);
            let suffix = element_id::event_suffix(events.id(event_index), event_index);
            let part_index = voice.part_index_override.unwrap_or(layout.part_index);
            let sequence_index = voice.seq_index_override.unwrap_or(voice.voice_index);
            let event_id =
                element_id::event(part_index, layout.resolved.index, sequence_index, &suffix);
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
            let mut before_index = graces.iter().filter(|grace| !grace.after_main).count();
            let mut after_index = graces.len() - before_index;
            for (grace_index, grace) in graces.iter().enumerate() {
                let (beat, position_index) = if grace.after_main {
                    let index = after_index;
                    after_index -= 1;
                    (
                        trailing_beat.expect("trailing graces require a timed final event"),
                        index,
                    )
                } else {
                    let index = before_index;
                    before_index -= 1;
                    (beat, index)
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
    let center_x =
        x + smufl::notehead_width(smufl::notehead_glyph(&event.duration.base)) * sp * scale * 0.5;
    for (note_index, note) in event.notes.iter().flatten().enumerate() {
        let Some(fret) = fret_for_note(note, tuning) else {
            continue;
        };
        let tab = note
            .tab
            .as_ref()
            .expect("fret calculation requires note.tab");
        let y = tab_top + (tab.string - 1) as f64 * STRING_SPACING * sp;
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
