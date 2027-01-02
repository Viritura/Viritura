//! Tempo marking measurement, placement, and rendering.

use super::super::config::LayoutConfig;
use super::super::element_id;
use super::super::text_styles::{self, TextRole};
use super::super::types::*;
use super::rehearsal_marks::{
    rehearsal_mark_baseline_y, rehearsal_mark_reserved_width, rehearsal_mark_x_extent,
};
use super::substrate_obstacles::{above_glyph_top_in_range, highest_point_in_range, AboveGlyphBox};
use crate::model::{
    GlobalMeasure, RehearsalMark, ResolvedMeasure, Tempo, TextContent, TextContentChunk, TextRun,
};
use crate::render::smufl::smufl;
use crate::render::*;

const MAX_TEMPO_SHIFT_FRACTION: f64 = 2.0 / 3.0;

/// One positioned piece of a metronome-style tempo marking, laid out left to
/// right from the marking's origin (`dx = 0`).
pub(crate) enum TempoRun {
    Text { dx: f64, text: String },
    Content { dx: f64, content: TextContent },
    Glyph { dx: f64, codepoint: u32, size: f64 },
}

fn format_bpm(bpm: f64) -> String {
    format!("{bpm:.2}")
        .trim_end_matches('0')
        .trim_end_matches('.')
        .to_owned()
}

fn tempo_runs_ink_right(runs: &[TempoRun], text_size: f64, font: &str) -> f64 {
    runs.iter()
        .map(|run| {
            let (dx, ink) = match run {
                TempoRun::Text { dx, text } => (
                    *dx,
                    super::text_content::content_ink_bounds(
                        &TextContent::from(text.as_str()),
                        text_size,
                        font,
                        TextAlign::Left,
                    ),
                ),
                TempoRun::Content { dx, content } => (
                    *dx,
                    super::text_content::content_ink_bounds(
                        content,
                        text_size,
                        font,
                        TextAlign::Left,
                    ),
                ),
                TempoRun::Glyph {
                    dx,
                    codepoint,
                    size,
                } => {
                    let (x, _, width, _) = smufl::glyph_bbox(*codepoint);
                    return dx + (x + width) * size / 4.0;
                }
            };
            dx + ink.x + ink.width
        })
        .fold(0.0_f64, f64::max)
}

/// Lay out a metronome-style tempo marking as a sequence of positioned runs.
pub(crate) fn tempo_metronome_runs(
    tempo: &Tempo,
    show_text: bool,
    text_size: f64,
    sp: f64,
    font: &str,
) -> (Vec<TempoRun>, f64) {
    let (family, bold, _) = super::text_content::font_parts(font);
    let glyph_size = 3.0 * sp;
    let glyph_scale = glyph_size / 4.0;
    let (Some(bpm), Some(value)) = (tempo.bpm, tempo.value.as_ref()) else {
        return (Vec::new(), 0.0);
    };
    let bpm = format_bpm(bpm);

    let note_cp = smufl::metronome_note_glyph(&value.base);
    let mut runs: Vec<TempoRun> = Vec::new();
    let mut dx = 0.0;
    if show_text {
        let content = append_plain_text(tempo.text.clone().unwrap_or_default(), " (");
        let advance = super::text_content::content_width(&content, text_size, family, bold);
        let ink =
            super::text_content::content_ink_bounds(&content, text_size, font, TextAlign::Left);
        let note_left = smufl::glyph_bbox(note_cp).0 * glyph_scale;
        dx = advance.max(ink.x + ink.width + 0.2 * sp - note_left);
        runs.push(TempoRun::Content { dx: 0.0, content });
    }

    runs.push(TempoRun::Glyph {
        dx,
        codepoint: note_cp,
        size: glyph_size,
    });
    dx += smufl::metronome_glyph_advance(note_cp) * glyph_scale;

    for _ in 0..value.dots.unwrap_or(0) {
        dx += 0.2 * sp;
        runs.push(TempoRun::Glyph {
            dx,
            codepoint: smufl::MET_AUGMENTATION_DOT,
            size: glyph_size,
        });
        dx += smufl::metronome_glyph_advance(smufl::MET_AUGMENTATION_DOT) * glyph_scale;
    }

    let trail = if show_text {
        format!(" = {bpm})")
    } else {
        format!(" = {bpm}")
    };
    runs.push(TempoRun::Text {
        dx,
        text: trail.clone(),
    });
    dx += text_styles::text_width(&trail, text_size, family, bold);
    (runs, dx)
}

pub(crate) fn tempo_marking_width(tempo: &Tempo, config: &LayoutConfig, sp: f64) -> f64 {
    let tempo_style = config.text_styles.resolve(TextRole::Tempo);
    let text_size = tempo_style.size_px(sp);
    let display_text = tempo.display_text();
    let has_text = display_text.as_ref().is_some_and(|t| !t.is_empty());
    let show_metronome = tempo.bpm.is_some() && tempo.show_metronome_mark.unwrap_or(true);
    let show_text = has_text && tempo.show_text.unwrap_or(true);
    if show_metronome {
        let (_runs, w) =
            tempo_metronome_runs(tempo, show_text, text_size, sp, &tempo_style.font_string());
        w
    } else if show_text {
        display_text
            .as_ref()
            .map(|text| {
                super::text_content::content_width(
                    text,
                    text_size,
                    tempo_style.family,
                    tempo_style.bold,
                )
            })
            .unwrap_or_default()
    } else {
        0.0
    }
}

fn rehearsal_mark_flow_clearance(
    mark: Option<&RehearsalMark>,
    sp: f64,
    config: &LayoutConfig,
) -> f64 {
    match mark {
        Some(m) => rehearsal_mark_reserved_width(m, sp, config) + 0.5 * sp,
        None => 0.0,
    }
}

pub(crate) fn measure_tempo_width(rm: &ResolvedMeasure, config: &LayoutConfig, sp: f64) -> f64 {
    let tempo_w = rm
        .global
        .tempos
        .as_ref()
        .map(|ts| {
            ts.iter()
                .map(|t| tempo_marking_width(t, config, sp))
                .fold(0.0f64, f64::max)
        })
        .unwrap_or(0.0);
    if tempo_w <= 0.0 {
        return 0.0;
    }
    tempo_w + rehearsal_mark_flow_clearance(rm.global.rehearsal_mark(), sp, config)
}

pub(crate) fn mmr_start_annotation_width(
    rm: &ResolvedMeasure,
    config: &LayoutConfig,
    sp: f64,
) -> f64 {
    let tempo_width = rm
        .global
        .tempos
        .as_deref()
        .unwrap_or_default()
        .iter()
        .filter(|tempo| {
            tempo
                .location
                .as_ref()
                .is_none_or(|position| position.beats().abs() < 1e-9)
                && tempo.avoid_collisions.unwrap_or(true)
                && tempo.manual_offset.is_none()
        })
        .map(|tempo| {
            let style = config.text_styles.resolve(TextRole::Tempo);
            let size = style.size_px(sp);
            let width = tempo_marking_width(tempo, config, sp);
            if tempo.bpm.is_some() && tempo.show_metronome_mark.unwrap_or(true) {
                let show_text = tempo.display_text().is_some_and(|text| !text.is_empty())
                    && tempo.show_text.unwrap_or(true);
                let (runs, _) =
                    tempo_metronome_runs(tempo, show_text, size, sp, &style.font_string());
                width.max(tempo_runs_ink_right(&runs, size, &style.font_string()))
            } else if tempo.show_text.unwrap_or(true) {
                let ink = super::text_content::content_ink_bounds(
                    &tempo.display_text().unwrap_or_default(),
                    size,
                    &style.font_string(),
                    TextAlign::Left,
                );
                width.max(ink.x + ink.width)
            } else {
                width
            }
        })
        .fold(0.0_f64, f64::max);
    tempo_width.max(super::expressions::system_text_start_width(rm, config, sp))
}

pub(crate) fn resolved_tempo_widths(
    measures: &[&ResolvedMeasure],
    config: &LayoutConfig,
    sp: f64,
) -> Vec<f64> {
    measures
        .iter()
        .map(|rm| measure_tempo_width(rm, config, sp))
        .collect()
}

pub(crate) fn measure_tempo_fit_width(
    rm: &ResolvedMeasure,
    measure_width: f64,
    config: &LayoutConfig,
    sp: f64,
) -> f64 {
    rm.global.tempos.as_ref().map_or(0.0, |tempos| {
        tempos
            .iter()
            .map(|tempo| {
                let width = tempo_marking_width(tempo, config, sp);
                if width <= 0.0 {
                    return 0.0;
                }
                let fraction = tempo.location.as_ref().map_or(0.0, |loc| loc.beats())
                    / rm.active_time.measure_beats();
                width
                    + (fraction - MAX_TEMPO_SHIFT_FRACTION).max(0.0) * measure_width
                    + rehearsal_mark_flow_clearance(rm.global.rehearsal_mark(), sp, config)
            })
            .fold(0.0, f64::max)
    })
}

fn tempo_anchor_x(ml: &MeasureLayout, tempo: &Tempo, sp: f64) -> f64 {
    let beat = tempo.location.as_ref().map_or(0.0, |loc| loc.beats());
    beat_anchor_x(ml, beat, sp)
}

fn beat_anchor_x(ml: &MeasureLayout, beat: f64, sp: f64) -> f64 {
    let x_origin = ml.beat_one_x();
    if beat == 0.0 {
        return x_origin;
    }
    ml.voice_layouts
        .iter()
        .find_map(|vl| {
            (0..vl.events.len())
                .find(|&i| (vl.events.beat_position(i) - beat).abs() < 0.01)
                .map(|i| vl.events.x(i))
        })
        .unwrap_or_else(|| {
            x_origin
                + beat / ml.resolved.active_time.measure_beats()
                    * super::super::render_barlines::rhythmic_content_width(ml, sp)
                + 1.18 * sp * 0.5
        })
}

fn tempo_x_envelope(ml: &MeasureLayout, anchor: f64) -> (f64, f64) {
    let shift = ml.width * MAX_TEMPO_SHIFT_FRACTION;
    let right = ml.x + ml.width;
    (
        (anchor - shift).clamp(ml.x, right),
        (anchor + shift).clamp(ml.x, right),
    )
}

/// The bar and beat a tempo marking or system instruction is attached to.
pub(super) fn tempo_marking_position(
    measures: &[MeasureLayout],
    eid: &str,
) -> Option<(usize, f64)> {
    if let Some(text) = super::system_instruction::source_text(measures, eid) {
        let (measure, _) = eid.split_once("/systemText/")?;
        return Some((
            measure.strip_prefix('m')?.parse().ok()?,
            text.position.beats(),
        ));
    }
    let (measure, index) = eid.rsplit_once("/tempo")?;
    let measure: usize = measure.strip_prefix('m')?.parse().ok()?;
    let ml = measures.iter().find(|ml| ml.resolved.index == measure)?;
    let tempo = ml
        .resolved
        .global
        .tempos
        .as_ref()?
        .get(index.parse::<usize>().ok()?)?;
    Some((
        measure,
        tempo.location.as_ref().map_or(0.0, |loc| loc.beats()),
    ))
}

pub(super) fn tempo_marking_envelope(
    measures: &[MeasureLayout],
    eid: &str,
    left: f64,
    right: f64,
    sp: f64,
) -> Option<(f64, f64)> {
    if let Some(text) = super::system_instruction::source_text(measures, eid) {
        let (measure, _) = eid.split_once("/systemText/")?;
        let measure: usize = measure.strip_prefix('m')?.parse().ok()?;
        let ml = measures.iter().find(|ml| ml.resolved.index == measure)?;
        if text.manual_offset.is_some() || !text.avoid_collisions.unwrap_or(true) {
            return Some((left, left));
        }
        let anchor = beat_anchor_x(ml, text.position.beats(), sp);
        let (min, max) = tempo_x_envelope(ml, anchor);
        return Some((min, max.min((ml.x + ml.width - (right - left)).max(left))));
    }
    let (measure, index) = eid.rsplit_once("/tempo")?;
    let index: usize = index.parse().ok()?;
    let measure: usize = measure.strip_prefix('m')?.parse().ok()?;
    let ml = measures.iter().find(|ml| ml.resolved.index == measure)?;
    let tempo = ml.resolved.global.tempos.as_ref()?.get(index)?;
    if tempo.manual_offset.is_some() || !tempo.avoid_collisions.unwrap_or(true) {
        return Some((left, left));
    }
    let (min, max) = tempo_x_envelope(ml, tempo_anchor_x(ml, tempo, sp));
    Some((min, max.min((ml.x + ml.width - (right - left)).max(left))))
}

pub(crate) fn global_tempo_widths(
    measures: &[GlobalMeasure],
    count: usize,
    config: &LayoutConfig,
    sp: f64,
) -> Vec<f64> {
    (0..count)
        .map(|mi| {
            measures
                .get(mi)
                .map(|gm| {
                    let tempo_w = gm
                        .tempos
                        .as_ref()
                        .map(|ts| {
                            ts.iter()
                                .map(|t| tempo_marking_width(t, config, sp))
                                .fold(0.0f64, f64::max)
                        })
                        .unwrap_or(0.0);
                    if tempo_w <= 0.0 {
                        0.0
                    } else {
                        tempo_w + rehearsal_mark_flow_clearance(gm.rehearsal_mark(), sp, config)
                    }
                })
                .unwrap_or(0.0)
        })
        .collect()
}

#[allow(clippy::too_many_arguments)]
fn resolve_tempo_placement(
    ml: &MeasureLayout,
    staff_y: f64,
    sp: f64,
    config: &LayoutConfig,
    above_glyph_boxes: &[AboveGlyphBox],
    mmr_number_extents: &[AboveGlyphBox],
    tempo_x: f64,
    width: f64,
    beat: f64,
    baseline_offset: f64,
    clearance: f64,
    leading_clef_gap: f64,
) -> (f64, f64) {
    let tempo_attach_gap = config.placement.resolve(ElementKind::Tempo).attach_gap;
    let mut min_tempo_y = staff_y - tempo_attach_gap * sp - baseline_offset;
    if ml.resolved.global.rehearsal_mark().is_some() {
        let obstacles = [above_glyph_boxes, mmr_number_extents].concat();
        if let Some(mark_baseline) =
            rehearsal_mark_baseline_y(ml, staff_y, sp, config, &obstacles, leading_clef_gap)
        {
            min_tempo_y = min_tempo_y.min(mark_baseline - baseline_offset);
        }
    }

    let (min_x, max_x) = tempo_x_envelope(ml, tempo_x);
    let right_limit = config
        .page_width
        .map(|pw| pw - config.page_margin_right * sp);
    let left_floor = {
        let page_floor = config
            .page_width
            .map(|_| config.page_margin_left * sp)
            .unwrap_or(0.0);
        page_floor.max(min_x).min(max_x)
    };
    let tempo_x = match rehearsal_mark_x_extent(ml, sp, config) {
        Some((_, mark_right)) => tempo_x.max(mark_right + 0.5 * sp),
        None => tempo_x,
    };
    let tempo_x = match right_limit {
        Some(limit) if tempo_x + width > limit => (limit - width).max(left_floor),
        _ => tempo_x,
    }
    .clamp(min_x, max_x);

    let scan_pad = 0.5 * sp;
    let lift_threshold = min_tempo_y + clearance + baseline_offset;
    let note_ink_top = |left: f64, right: f64| {
        highest_point_in_range(ml, staff_y, sp, config.stem_length, left, right)
    };
    let note_top = |left: f64, right: f64| -> f64 {
        let mut highest = note_ink_top(left, right);
        if let Some(gtop) = above_glyph_top_in_range(above_glyph_boxes, left, right) {
            highest = highest.min(gtop);
        }
        highest
    };
    let local_count =
        crate::layout::render_measure::multimeasure_rest_number_extent(ml, staff_y, sp, config);
    let count_top = |left: f64, right: f64| {
        above_glyph_top_in_range(mmr_number_extents, left, right)
            .into_iter()
            .chain(above_glyph_top_in_range(
                local_count.as_slice(),
                left,
                right,
            ))
            .fold(staff_y, f64::min)
    };

    let mut place_x = tempo_x;
    let left = place_x - scan_pad;
    let right = place_x + width + scan_pad;
    let notes = note_top(left, right);
    let note_heads_and_stems = note_ink_top(left, right);
    let count = count_top(left, right);
    let mut highest = notes.min(count);
    // At a downbeat, only notehead/stem ink or a rest count can justify using
    // an empty prefix to avoid a lift of at least one staff space. Attached
    // articulations remain vertical obstacles and should not pull the tempo
    // off its beat.
    if ml.is_first_on_system
        && beat == 0.0
        && (note_heads_and_stems < lift_threshold - sp || count < lift_threshold - sp)
    {
        let dodge_floor = match rehearsal_mark_x_extent(ml, sp, config) {
            Some((_, mark_right)) => (mark_right + 0.5 * sp).max(ml.x),
            None => ml.x,
        }
        .clamp(min_x, max_x);
        let shifted_x = dodge_floor;
        let new_left = shifted_x - scan_pad;
        let new_right = shifted_x + width + scan_pad;
        let new_highest = note_top(new_left, new_right).min(count_top(new_left, new_right));
        if new_highest > highest + 0.01 {
            place_x = shifted_x;
            highest = new_highest;
        }
    }

    let line_y = min_tempo_y.min(highest - clearance - baseline_offset);
    (place_x, line_y)
}

#[allow(clippy::too_many_arguments)]
fn resolve_tempo_with_manual(
    tempo: &Tempo,
    ml: &MeasureLayout,
    staff_y: f64,
    sp: f64,
    config: &LayoutConfig,
    above_glyph_boxes: &[AboveGlyphBox],
    mmr_number_extents: &[AboveGlyphBox],
    tempo_x: f64,
    width: f64,
    beat: f64,
    baseline_offset: f64,
    clearance: f64,
    leading_clef_gap: f64,
) -> (f64, f64) {
    let avoid = tempo.avoid_collisions.unwrap_or(true);
    let [off_x_sp, off_y_sp] = tempo.manual_offset.unwrap_or([0.0, 0.0]);
    let (place_x, line_y) = if avoid {
        resolve_tempo_placement(
            ml,
            staff_y,
            sp,
            config,
            above_glyph_boxes,
            mmr_number_extents,
            tempo_x,
            width,
            beat,
            baseline_offset,
            clearance,
            leading_clef_gap,
        )
    } else {
        let attach_gap = config.placement.resolve(ElementKind::Tempo).attach_gap;
        (tempo_x, staff_y - attach_gap * sp - baseline_offset)
    };
    (place_x + off_x_sp * sp, line_y - off_y_sp * sp)
}

pub(crate) fn render_tempo_markings(
    dl: &mut DisplayList,
    ml: &MeasureLayout,
    staff_y: f64,
    sp: f64,
    config: &LayoutConfig,
    above_glyph_boxes: &[AboveGlyphBox],
    mmr_number_extents: &[AboveGlyphBox],
    leading_clef_gap: f64,
) {
    let tempos = match &ml.resolved.global.tempos {
        Some(t) if !t.is_empty() => t,
        _ => return,
    };

    let tempo_style = config.text_styles.resolve(TextRole::Tempo);
    let text_size = tempo_style.size_px(sp);
    let tempo_font = tempo_style.font_string();
    let tempo_color = tempo_style.color.clone();
    let tempo_family = tempo_style.family;
    let tempo_bold = tempo_style.bold;
    let baseline_offset = text_styles::baseline_offset_from_middle(tempo_family, text_size);
    let clearance = config
        .placement
        .resolve(ElementKind::Tempo)
        .padding
        .vertical
        * sp;

    let mi = ml.resolved.index;

    for (i, tempo) in tempos.iter().enumerate() {
        let cmd_idx = dl.commands.len();
        let show_metronome = tempo.bpm.is_some() && tempo.show_metronome_mark.unwrap_or(true);
        let display_text = tempo.display_text();
        let has_text = display_text.as_ref().is_some_and(|t| !t.is_empty());
        let show_text = has_text && tempo.show_text.unwrap_or(true);
        let beat = tempo.location.as_ref().map_or(0.0, |loc| loc.beats());
        let tempo_x = tempo_anchor_x(ml, tempo, sp);

        if show_metronome {
            let (runs, total_w) =
                tempo_metronome_runs(tempo, show_text, text_size, sp, &tempo_font);
            let (place_x, line_y) = resolve_tempo_with_manual(
                tempo,
                ml,
                staff_y,
                sp,
                config,
                above_glyph_boxes,
                mmr_number_extents,
                tempo_x,
                total_w,
                beat,
                baseline_offset,
                clearance,
                leading_clef_gap,
            );
            let baseline_y = line_y + baseline_offset;
            for run in runs {
                match run {
                    TempoRun::Text { dx, text } => {
                        dl.push(RenderCommand::DrawText {
                            x: place_x + dx,
                            y: baseline_y,
                            text,
                            font: tempo_font.clone(),
                            size: text_size,
                            color: tempo_color.clone(),
                            align: TextAlign::Left,
                            baseline: TextBaseline::Alphabetic,
                        });
                    }
                    TempoRun::Content { dx, content } => {
                        super::text_content::emit_content(
                            dl,
                            &content,
                            place_x + dx,
                            baseline_y,
                            text_size,
                            &tempo_font,
                            &tempo_color,
                            TextAlign::Left,
                            TextBaseline::Alphabetic,
                        );
                    }
                    TempoRun::Glyph {
                        dx,
                        codepoint,
                        size,
                    } => {
                        dl.push(RenderCommand::DrawGlyph {
                            x: place_x + dx,
                            y: baseline_y,
                            codepoint,
                            font: "Bravura".into(),
                            size,
                            color: tempo_color.clone(),
                            rotation: 0.0,
                        });
                    }
                }
            }
        } else if show_text {
            let Some(text) = display_text.as_deref() else {
                continue;
            };
            let est_width =
                super::text_content::content_width(text, text_size, tempo_family, tempo_bold);
            let (place_x, line_y) = resolve_tempo_with_manual(
                tempo,
                ml,
                staff_y,
                sp,
                config,
                above_glyph_boxes,
                mmr_number_extents,
                tempo_x,
                est_width,
                beat,
                baseline_offset,
                clearance,
                leading_clef_gap,
            );
            let baseline_y = line_y + baseline_offset;
            super::text_content::emit_content(
                dl,
                text,
                place_x,
                baseline_y,
                text_size,
                &tempo_font,
                &tempo_color,
                TextAlign::Left,
                TextBaseline::Alphabetic,
            );
        } else {
            continue;
        }

        let eid = element_id::tempo(mi, i);
        let cmd_end = dl.commands.len();
        for ci in cmd_idx..cmd_end {
            dl.tag_command(ci, eid.clone());
        }
        super::publish_marking_geometry(dl, cmd_idx, &eid, ElementKind::Tempo);
    }
}

fn append_plain_text(mut content: TextContent, suffix: &str) -> TextContent {
    match content.0.last_mut() {
        // Shape the separating space with the word, not at an approximate text advance.
        Some(TextContentChunk::Text(run)) if run.style.is_none() => run.text.push_str(suffix),
        _ => content.0.push(TextContentChunk::Text(TextRun {
            text: suffix.to_owned(),
            style: None,
        })),
    }
    content
}

#[cfg(test)]
mod tests {
    use super::{format_bpm, tempo_metronome_runs, TempoRun};
    use crate::model::{
        NoteValueBase, Tempo, TempoNoteValue, TextContent, TextContentChunk, TextRun, TextRunStyle,
    };
    use crate::render::{DisplayList, RenderCommand, TextAlign, TextBaseline};

    #[test]
    fn formats_integer_and_fractional_bpm() {
        assert_eq!(format_bpm(120.0), "120");
        assert_eq!(format_bpm(116.5), "116.5");
        assert_eq!(format_bpm(116.567), "116.57");
    }

    #[test]
    fn keeps_the_space_before_the_metronome_parenthesis_in_the_plain_text_run() {
        let tempo = quarter_tempo(TextContent(vec![TextContentChunk::Text(TextRun {
            text: "Blue".into(),
            style: None,
        })]));
        let (runs, _) = tempo_metronome_runs(&tempo, true, 20.0, 10.0, "serif bold");
        let mut dl = DisplayList::new(400.0, 100.0);
        for run in runs {
            if let TempoRun::Content { dx, content } = run {
                super::super::text_content::emit_content(
                    &mut dl,
                    &content,
                    dx,
                    0.0,
                    20.0,
                    "serif bold",
                    "#000000",
                    TextAlign::Left,
                    TextBaseline::Alphabetic,
                );
            }
        }
        assert!(
            matches!(dl.commands.as_slice(), [RenderCommand::DrawText { text, .. }] if text == "Blue ("),
            "The word and separating space must be shaped together: {:?}",
            dl.commands,
        );
    }

    fn quarter_tempo(text: TextContent) -> Tempo {
        Tempo {
            bpm: Some(120.0),
            value: Some(TempoNoteValue {
                base: NoteValueBase::Quarter,
                dots: None,
            }),
            swing: None,
            click_subdivision: None,
            click_grouping: None,
            location: None,
            text: Some(text),
            show_metronome_mark: None,
            show_text: None,
            manual_offset: None,
            avoid_collisions: None,
        }
    }

    #[test]
    fn measures_rich_tempo_text_before_the_metronome_glyph() {
        let tempo = quarter_tempo(TextContent(vec![TextContentChunk::Text(TextRun {
            text: "Allegro".into(),
            style: Some(TextRunStyle {
                font_style: Some(crate::model::TextFontStyle::Italic),
                ..TextRunStyle::default()
            }),
        })]));

        let (runs, width) = tempo_metronome_runs(&tempo, true, 20.0, 10.0, "serif");

        assert!(width > 0.0);
        assert!(matches!(
            runs.first(),
            Some(TempoRun::Content {
                content: TextContent(chunks),
                ..
            }) if chunks.len() == 2
        ));
    }

    #[test]
    fn metronome_note_clears_the_actual_parenthesis_ink() {
        for font in ["serif", "serif bold", "serif italic", "serif bold italic"] {
            for style in [
                None,
                Some(TextRunStyle {
                    size: Some(1.4),
                    font_style: Some(crate::model::TextFontStyle::Italic),
                    ..TextRunStyle::default()
                }),
            ] {
                let tempo = quarter_tempo(TextContent(vec![TextContentChunk::Text(TextRun {
                    text: "Monster".into(),
                    style,
                })]));
                let (runs, _) = tempo_metronome_runs(&tempo, true, 20.0, 10.0, font);
                let mut prefix = DisplayList::new(0.0, 0.0);
                let mut note_x = None;
                for run in runs {
                    match run {
                        TempoRun::Content { dx, content } => {
                            super::super::text_content::emit_content(
                                &mut prefix,
                                &content,
                                dx,
                                0.0,
                                20.0,
                                font,
                                "#000000",
                                TextAlign::Left,
                                TextBaseline::Alphabetic,
                            );
                        }
                        TempoRun::Glyph { dx, .. } if note_x.is_none() => note_x = Some(dx),
                        _ => {}
                    }
                }
                let ink_right = prefix
                    .commands
                    .iter()
                    .filter_map(|command| {
                        let RenderCommand::DrawText {
                            x,
                            text,
                            font,
                            size,
                            ..
                        } = command
                        else {
                            return None;
                        };
                        let data: &[u8] = match (font.contains("bold"), font.contains("italic")) {
                            (true, true) => include_bytes!(
                                "../../../../../assets/fonts/LibertinusSerif-BoldItalic.otf"
                            ),
                            (true, false) => include_bytes!(
                                "../../../../../assets/fonts/LibertinusSerif-Bold.otf"
                            ),
                            (false, true) => include_bytes!(
                                "../../../../../assets/fonts/LibertinusSerif-Italic.otf"
                            ),
                            (false, false) => include_bytes!(
                                "../../../../../assets/fonts/LibertinusSerif-Regular.otf"
                            ),
                        };
                        let face = ttf_parser::Face::parse(data, 0).unwrap();
                        let scale = size / f64::from(face.units_per_em());
                        let mut cursor = *x;
                        let mut right = *x;
                        for ch in text.chars() {
                            let glyph = face.glyph_index(ch).unwrap();
                            if let Some(bounds) = face.glyph_bounding_box(glyph) {
                                right = right.max(cursor + f64::from(bounds.x_max) * scale);
                            }
                            cursor += f64::from(face.glyph_hor_advance(glyph).unwrap()) * scale;
                        }
                        Some(right)
                    })
                    .reduce(f64::max)
                    .unwrap();
                let gap = note_x.unwrap() - ink_right;
                assert!(
                    gap >= 2.0 - 1e-6,
                    "font={font}: parenthesis-to-note gap {gap}"
                );
            }
        }
    }
}
