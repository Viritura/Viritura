use super::tuning::{config_at_beat, config_beat, fret_for_note};
use crate::layout::config::LayoutConfig;
use crate::layout::element_id;
use crate::layout::render_annotations::lowest_point_in_measure;
use crate::layout::text_styles::{text_width, FontFamily};
use crate::layout::types::MeasureLayout;
use crate::render::smufl::smufl;
use crate::render::{
    BoundingBox, DisplayList, ElementBBox, ElementKind, RenderCommand, TextAlign, TextBaseline,
};

const STRING_SPACING: f64 = 1.5;
const MIN_TAB_TOP: f64 = 10.0;
const CLEARANCE: f64 = 2.0;
const FRET_SIZE: f64 = 1.3;

pub(in crate::layout) fn staff_below_extents(
    resolved: &[Vec<crate::model::ResolvedMeasure>],
    ottavas: &[Vec<crate::layout::types::ResolvedOttavaRange>],
    shortest_beats: f64,
    config: &LayoutConfig,
) -> Vec<f64> {
    resolved
        .iter()
        .zip(ottavas)
        .map(|(measures, ranges)| {
            let layouts: Vec<_> = measures
                .iter()
                .filter(|measure| measure.part.string_configs.is_some())
                .map(|measure| {
                    crate::layout::layout_measure(
                        measure,
                        config.sp,
                        0.0,
                        config,
                        None,
                        ranges,
                        shortest_beats,
                    )
                })
                .collect();
            let top = layouts
                .iter()
                .map(|layout| top_in_measure(layout, 0.0, config.sp, config.stem_length))
                .fold(0.0, f64::max);
            let height = layouts
                .iter()
                .flat_map(|layout| layout.resolved.part.string_configs.iter().flatten())
                .map(|setting| {
                    setting.config.strings.len().saturating_sub(1) as f64
                        * STRING_SPACING
                        * config.sp
                })
                .fold(0.0, f64::max);
            if layouts.is_empty() {
                0.0
            } else {
                (top + height + FRET_SIZE * config.sp * 0.5 - 4.0 * config.sp).max(0.0)
            }
        })
        .collect()
}

fn top_in_measure(layout: &MeasureLayout, staff_y: f64, sp: f64, stem_length: f64) -> f64 {
    (staff_y + MIN_TAB_TOP * sp)
        .max(lowest_point_in_measure(layout, staff_y, sp, stem_length) + CLEARANCE * sp)
}

pub(in crate::layout) fn bottom_in_measure(
    layout: &MeasureLayout,
    staff_y: f64,
    sp: f64,
    stem_length: f64,
) -> Option<f64> {
    let lines = layout
        .resolved
        .part
        .string_configs
        .as_ref()?
        .iter()
        .map(|setting| setting.config.strings.len())
        .max()?;
    Some(
        top_in_measure(layout, staff_y, sp, stem_length)
            + (lines.saturating_sub(1) as f64 * STRING_SPACING + FRET_SIZE * 0.5) * sp,
    )
}

pub(in crate::layout) fn render_companion(
    dl: &mut DisplayList,
    layouts: &[MeasureLayout],
    staff_y: f64,
    config: &LayoutConfig,
    suppress_final_barline: bool,
) {
    if !layouts
        .iter()
        .any(|layout| layout.resolved.part.string_configs.is_some())
    {
        return;
    }
    let sp = config.sp;
    let tab_top = layouts
        .iter()
        .map(|layout| top_in_measure(layout, staff_y, sp, config.stem_length))
        .fold(staff_y + MIN_TAB_TOP * sp, f64::max);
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
    let sp = config.sp;
    for voice in &layout.voice_layouts {
        for event_index in 0..voice.events.len() {
            let events = &voice.events;
            let event = events.event(event_index);
            let Some(tuning) =
                config_at_beat(&layout.resolved.part, events.beat_position(event_index))
            else {
                continue;
            };
            let suffix = element_id::event_suffix(events.id(event_index), event_index);
            let event_id = element_id::event(
                voice.part_index_override.unwrap_or(layout.part_index),
                layout.resolved.index,
                voice.seq_index_override.unwrap_or(voice.voice_index),
                &suffix,
            );
            let center_x = events.x(event_index)
                + smufl::notehead_width(smufl::notehead_glyph(&event.duration.base)) * sp * 0.5;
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
                let size = FRET_SIZE * sp;
                let width = text_width(&text, size, FontFamily::SansSerif, false);
                let id = element_id::source_notehead(&event_id, Some(note), note_index);
                let start = dl.commands.len();
                dl.push(RenderCommand::EraseRect {
                    x: center_x - width * 0.5 - 0.15 * sp,
                    y: y - 0.5 * sp,
                    w: width + 0.3 * sp,
                    h: sp,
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
    }
}
