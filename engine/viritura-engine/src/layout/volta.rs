//! Volta brackets and ottava line rendering.

use super::config::LayoutConfig;
use super::element_id;
use super::types::*;
use crate::model::{Ending, Score};
use crate::render::smufl::smufl;
use crate::render::*;
use std::borrow::Borrow;
use std::collections::hash_map::DefaultHasher;
use std::collections::HashMap;
use std::hash::{Hash, Hasher};
use std::ops::Range;

mod paged_ottavas;
pub(crate) use paged_ottavas::{
    paged_ottava_dependency_hash, render_ottavas_for_view, render_source_ottavas,
};

// ═══════════════════════════════════════════
// Volta brackets (alternate endings)
// ═══════════════════════════════════════════

fn is_volta_obstacle(kind: ElementKind) -> bool {
    matches!(
        kind,
        ElementKind::Articulation
            | ElementKind::Fermata
            | ElementKind::Ornament
            | ElementKind::Tremolo
    )
}

fn ending_label(ending: &Ending) -> String {
    format!(
        "{}.",
        ending
            .numbers
            .iter()
            .map(|number| number.to_string())
            .collect::<Vec<_>>()
            .join(", ")
    )
}

fn following_rehearsal_measure(last: &MeasureLayout, score: &Score) -> Option<usize> {
    let index = last.resolved.index + last.multimeasure_rest_count.unwrap_or(1) as usize;
    score
        .global
        .measures
        .get(index)?
        .rehearsal_mark()
        .map(|_| index)
}

/// Collision geometry from both fresh and retained chunks for one staff.
#[derive(Default)]
pub(crate) struct VoltaSkyline {
    shapes: Vec<ElementShape>,
    rest_counts: Vec<ElementShape>,
    rehearsal_marks: Vec<ElementShape>,
}

impl VoltaSkyline {
    pub(crate) fn capture(
        &mut self,
        display: &DisplayList,
        shape_range: Range<usize>,
        staff_y: f64,
        dx: f64,
        dy: f64,
    ) {
        for shape in &display.element_shapes[shape_range] {
            let is_rest_count = shape.element_id.ends_with("/mmrcount");
            let is_rehearsal = shape.kind == ElementKind::RehearsalMark;
            if !is_volta_obstacle(shape.kind) && !is_rest_count && !is_rehearsal {
                continue;
            }
            let mut shape = shape.clone();
            match &mut shape.geom {
                ShapeGeom::Cmd { cmd_idx } => {
                    let Some(mut command) = display.commands.get(*cmd_idx as usize).cloned() else {
                        continue;
                    };
                    if dx != 0.0 || dy != 0.0 {
                        command.translate_in_place(dx, dy);
                    }
                    let Some(bbox) = command.bbox() else {
                        continue;
                    };
                    shape.geom = ShapeGeom::Rect { bbox };
                }
                ShapeGeom::Rect { bbox } => {
                    bbox.x += dx;
                    bbox.y += dy;
                }
                ShapeGeom::Band { samples } => {
                    for (x, top, bottom) in samples {
                        *x += dx;
                        *top += dy;
                        *bottom += dy;
                    }
                }
            }
            if shape.bbox(&[]).is_some_and(|bbox| bbox.y < staff_y) {
                if is_rehearsal {
                    self.rehearsal_marks.push(shape);
                } else if is_rest_count {
                    self.rest_counts.push(shape);
                } else {
                    self.shapes.push(shape);
                }
            }
        }
    }

    fn top(&self, x_min: f64, x_max: f64, staff_y: f64) -> (Option<f64>, Option<f64>) {
        (
            DisplayList::skyline_top_in(
                &self.shapes,
                &[],
                x_min,
                x_max,
                staff_y,
                is_volta_obstacle,
            ),
            DisplayList::skyline_top_in(&self.rest_counts, &[], x_min, x_max, staff_y, |_| true),
        )
    }

    fn ending_right_before_rehearsal(
        &self,
        measure: usize,
        x_left: f64,
        x_right: f64,
        tip_y: Range<f64>,
        clearance: f64,
    ) -> f64 {
        let rehearsal_id = element_id::rehearsal(measure);
        let mut right = x_right;
        for shape in &self.rehearsal_marks {
            if shape.element_id != rehearsal_id {
                continue;
            }
            if let Some(bbox) = shape.bbox(&[]) {
                if bbox.y < tip_y.end && bbox.y + bbox.height > tip_y.start {
                    // Clear the actual frame, including manual placement.
                    right = right.min(bbox.x - clearance);
                }
            }
        }
        right.max(x_left)
    }
}

/// Render volta brackets above the staff for measures with `ending` fields.
/// Each ending defines a bracket spanning `duration` measures, with number labels
/// like "1.", "2.", or "1, 2.". Open endings have no right hook; closed ones do.
pub(crate) fn render_volta_brackets(
    dl: &mut DisplayList,
    measure_layouts: &[MeasureLayout],
    staff_y: f64,
    config: &LayoutConfig,
    score: &Score,
    obstacle_shapes: Range<usize>,
) {
    let chunked =
        config.page_width.is_none() && config.horizon_chunk_width.is_some_and(|width| width > 0.0);
    let mut skyline = VoltaSkyline::default();
    skyline.capture(dl, obstacle_shapes, staff_y, 0.0, 0.0);
    render_volta_brackets_filtered(
        dl,
        measure_layouts,
        staff_y,
        config.sp,
        score,
        |_, end, starts_here, ends_here| {
            !chunked
                || (starts_here
                    && ends_here
                    && (end + 1 < measure_layouts.len()
                        || following_rehearsal_measure(&measure_layouts[end], score).is_none()))
        },
        &skyline,
    );
}

pub(crate) fn render_volta_brackets_across_chunks(
    dl: &mut DisplayList,
    chunked_measures: &[(usize, &MeasureLayout)],
    staff_y: f64,
    sp: f64,
    score: &Score,
    skyline: &VoltaSkyline,
) {
    let measures: Vec<_> = chunked_measures
        .iter()
        .map(|(_, measure)| *measure)
        .collect();
    render_volta_brackets_filtered(
        dl,
        &measures,
        staff_y,
        sp,
        score,
        |start, end, _, ends_here| {
            chunked_measures[start].0 != chunked_measures[end].0
                || (ends_here
                    && following_rehearsal_measure(chunked_measures[end].1, score).is_some()
                    && chunked_measures
                        .get(end + 1)
                        .is_some_and(|next| next.0 != chunked_measures[end].0))
        },
        skyline,
    );
}

pub(crate) fn ending_dependency_hash(score: &Score, context_hash: u64) -> u64 {
    let mut hasher = DefaultHasher::new();
    context_hash.hash(&mut hasher);
    score.global.measures.len().hash(&mut hasher);
    for (index, measure) in score.global.measures.iter().enumerate() {
        if let Some(ending) = &measure.ending {
            index.hash(&mut hasher);
            ending.duration.hash(&mut hasher);
            ending.numbers.hash(&mut hasher);
            ending.open.hash(&mut hasher);
            ending.color.hash(&mut hasher);
        }
        if measure.repeat_end.is_some() {
            index.hash(&mut hasher);
        }
        if let Some(mark) = measure.rehearsal_mark() {
            index.hash(&mut hasher);
            serde_json::to_string(mark)
                .expect("rehearsal mark serializes")
                .hash(&mut hasher);
        }
    }
    hasher.finish()
}

struct VoltaSpan {
    x_left: f64,
    x_right: f64,
    is_open: bool,
    color: String,
    label: String,
    starts_here: bool,
    local_bracket_y: f64,
    measure_index: usize,
    following_measure: Option<usize>,
}

impl VoltaSpan {
    fn right(
        &self,
        skyline: &VoltaSkyline,
        bracket_y: f64,
        hook_length: f64,
        line_width: f64,
        sp: f64,
    ) -> f64 {
        self.following_measure.map_or(self.x_right, |measure| {
            skyline.ending_right_before_rehearsal(
                measure,
                self.x_left,
                self.x_right,
                bracket_y - line_width * 0.5
                    ..bracket_y + if self.is_open { 0.0 } else { hook_length } + line_width * 0.5,
                0.5 * sp + line_width,
            )
        })
    }
}

fn render_volta_brackets_filtered<M: Borrow<MeasureLayout>>(
    dl: &mut DisplayList,
    measure_layouts: &[M],
    staff_y: f64,
    sp: f64,
    score: &Score,
    should_render: impl Fn(usize, usize, bool, bool) -> bool,
    skyline: &VoltaSkyline,
) {
    // Alternate-ending brackets are system furniture: draw once on the same
    // top-level staff that owns tempo and rehearsal marks.
    if !measure_layouts
        .first()
        .is_some_and(|ml| ml.borrow().show_system_objects)
    {
        return;
    }
    let hook_length = 1.2 * sp; // vertical hook height
    let line_width = 0.16 * sp; // Bravura engravingDefaults.repeatEndingLineThickness
    let text_size = 2.0 * sp;
    let text_x_offset = 0.5 * sp; // text inset from left edge
    let text_y_offset = 0.3 * sp; // text below bracket line
    let default_bracket_y = staff_y - text_y_offset - text_size;
    let stem_length = 3.5 * sp;
    let min_clearance = 1.0 * sp;
    // Closed endings without a repeat barline retain a full-space setback.
    let closed_end_gap = 1.0 * sp;

    let mut spans: Vec<VoltaSpan> = Vec::new();

    for (measure_index, global) in score.global.measures.iter().enumerate() {
        if let Some(ref ending) = global.ending {
            let end_measure = measure_index
                .saturating_add(ending.duration as usize)
                .min(score.global.measures.len());
            let overlaps = |layout: &M| {
                let layout = layout.borrow();
                layout.resolved.index < end_measure
                    && layout.resolved.index + layout.multimeasure_rest_count.unwrap_or(1) as usize
                        > measure_index
            };
            let Some(i) = measure_layouts.iter().position(&overlaps) else {
                continue;
            };
            let end_i = measure_layouts.iter().rposition(overlaps).unwrap();
            let (ml, last_ml) = (measure_layouts[i].borrow(), measure_layouts[end_i].borrow());
            let starts_here = ml.resolved.index == measure_index;
            let ends_here = last_ml.resolved.index
                + last_ml.multimeasure_rest_count.unwrap_or(1) as usize
                >= end_measure;
            if !should_render(i, end_i, starts_here, ends_here) {
                continue;
            }
            let x_left = if ml.is_first_on_system {
                ml.beat_one_x()
            } else {
                ml.x
            };
            let span_end = end_i + 1;
            let is_open = ending.open.unwrap_or(false) || !ends_here;
            let closes_at_repeat = score.global.measures[end_measure - 1].repeat_end.is_some();
            let natural_x_right = last_ml.x + last_ml.width;
            let adjoining_ending = score
                .global
                .measures
                .get(end_measure)
                .is_some_and(|measure| measure.ending.is_some());
            // Separate adjoining endings without breaking system continuations.
            let x_right = if !is_open && closes_at_repeat && adjoining_ending {
                (natural_x_right - 0.5 * sp).max(x_left)
            } else if is_open || closes_at_repeat {
                natural_x_right
            } else {
                (natural_x_right - closed_end_gap).max(x_left + closed_end_gap)
            };
            let color: &str = ending.color.as_deref().unwrap_or("#000000");

            // Skyline-like vertical placement: keep bracket above the highest
            // note/stem tip in the spanned measures with minimum clearance.
            let mut highest_y = f64::INFINITY;
            for span_ml in measure_layouts.iter().take(span_end).skip(i) {
                let span_ml = span_ml.borrow();
                for vl in &span_ml.voice_layouts {
                    for ev in 0..vl.events.len() {
                        if vl.events.event(ev).is_rest() {
                            continue;
                        }
                        for &pos in vl.events.note_positions(ev) {
                            let note_y = staff_y + pos * sp * 0.5;
                            if note_y < highest_y {
                                highest_y = note_y;
                            }

                            if vl.events.stem_up(ev) {
                                let stem_tip_y = note_y - stem_length;
                                if stem_tip_y < highest_y {
                                    highest_y = stem_tip_y;
                                }
                            }
                        }
                    }
                }
            }

            // Also clear articulations/fermatas/ornaments/tremolos already
            // registered on this staff (e.g. a staccato dot above a note)
            // — the manual note/stem scan above doesn't know their glyph extent.
            let (sky_top, count_top) = skyline.top(x_left, natural_x_right, staff_y);
            if let Some(sky_top) = sky_top {
                highest_y = highest_y.min(sky_top);
            }

            let label_depth = text_y_offset + text_size;
            let mut local_bracket_y = if highest_y.is_finite() {
                default_bracket_y.min(highest_y - min_clearance - label_depth)
            } else {
                default_bracket_y
            };

            let label = ending_label(ending);
            if let Some(count_top) = count_top {
                // Leave room above the count for the larger ending label.
                local_bracket_y = local_bracket_y.min(count_top - 1.5 * sp - line_width * 0.5);
                if starts_here {
                    let label_left = x_left + text_x_offset;
                    let label_width = super::text_styles::text_width(
                        &label,
                        text_size,
                        super::text_styles::FontFamily::Serif,
                        true,
                    );
                    if let (_, Some(top)) =
                        skyline.top(label_left, label_left + label_width, staff_y)
                    {
                        local_bracket_y = local_bracket_y.min(top - min_clearance - label_depth);
                    }
                }
            }

            spans.push(VoltaSpan {
                x_left,
                x_right,
                is_open,
                color: color.to_string(),
                label,
                starts_here,
                local_bracket_y,
                measure_index,
                following_measure: ends_here
                    .then(|| following_rehearsal_measure(last_ml, score))
                    .flatten(),
            });
        }
    }

    // Treat all alternate-ending brackets as a single skyline item so they align
    // to the same Y elevation within the system.
    let shared_bracket_y = spans
        .iter()
        .map(|s| s.local_bracket_y)
        .fold(default_bracket_y, f64::min);

    for span in &spans {
        let bracket_y = shared_bracket_y;
        let color = span.color.as_str();
        let cmd_start = dl.commands.len();
        let x_right = span.right(skyline, bracket_y, hook_length, line_width, sp);

        if span.starts_here {
            dl.push(RenderCommand::DrawLine {
                x1: span.x_left,
                y1: bracket_y,
                x2: span.x_left,
                y2: bracket_y + hook_length,
                width: line_width,
                color: color.into(),
            });
        }

        // Horizontal line across top
        dl.push(RenderCommand::DrawLine {
            // Overlap each hook by half a stroke so antialiasing cannot leave
            // a pinhole where two centerline-terminated strokes meet.
            x1: span.x_left - line_width * 0.5,
            y1: bracket_y,
            x2: x_right + line_width * 0.5,
            y2: bracket_y,
            width: line_width,
            color: color.into(),
        });

        // Right vertical hook (only for closed endings)
        if !span.is_open {
            dl.push(RenderCommand::DrawLine {
                x1: x_right,
                y1: bracket_y,
                x2: x_right,
                y2: bracket_y + hook_length,
                width: line_width,
                color: color.into(),
            });
        }

        if span.starts_here {
            dl.push(RenderCommand::DrawText {
                x: span.x_left + text_x_offset,
                y: bracket_y + text_y_offset,
                text: span.label.clone(),
                font: "serif bold".into(),
                size: text_size,
                color: color.into(),
                align: TextAlign::Left,
                baseline: TextBaseline::Top,
            });
        }

        // Tag all commands for this volta bracket with a structured element ID
        let eid = element_id::volta(span.measure_index);
        let cmd_end = dl.commands.len();
        for ci in cmd_start..cmd_end {
            dl.tag_command(ci, eid.clone());
        }

        // Bounding box for the volta bracket
        let bbox_w = x_right - span.x_left;
        let bbox_top = bracket_y - line_width * 0.5;
        let bbox_h = hook_length.max(text_y_offset + text_size) + line_width;
        dl.push_element_bbox_with_shape(ElementBBox {
            element_id: element_id::volta(span.measure_index),
            bbox: BoundingBox::new(
                span.x_left - line_width * 0.5,
                bbox_top,
                bbox_w + line_width,
                bbox_h,
            ),
        });
    }
}

/// Render ottava lines (8va, 15ma, 8vb, etc.) above or below the staff.
///
/// Ottavas span from a rhythmic position in one measure to a rhythmic position
/// in another (or the same) measure. Renders: SMuFL glyph label at the start,
/// a dashed horizontal line, and a short vertical hook at the end.
/// The Y position is adjusted to avoid colliding with notes under the ottava.
pub(crate) fn render_ottavas(
    dl: &mut DisplayList,
    measure_layouts: &[MeasureLayout],
    staff_y: f64,
    sp: f64,
    part_index: usize,
) {
    render_ottavas_filtered(dl, measure_layouts, staff_y, sp, part_index, |_, _| true);
}

pub(crate) fn render_ottavas_across_chunks(
    dl: &mut DisplayList,
    chunked_measures: &[(usize, &MeasureLayout)],
    staff_y: f64,
    sp: f64,
    part_index: usize,
) {
    let measures: Vec<_> = chunked_measures
        .iter()
        .map(|(_, measure)| *measure)
        .collect();
    render_ottavas_filtered(dl, &measures, staff_y, sp, part_index, |start, end| {
        chunked_measures[start].0 != chunked_measures[end].0
    });
}

fn render_ottavas_filtered<M: Borrow<MeasureLayout>>(
    dl: &mut DisplayList,
    measure_layouts: &[M],
    staff_y: f64,
    sp: f64,
    part_index: usize,
    should_render: impl Fn(usize, usize) -> bool,
) {
    let measure_id_map: HashMap<_, _> = measure_layouts
        .iter()
        .enumerate()
        .filter_map(|(index, measure)| {
            measure
                .borrow()
                .resolved
                .global
                .id
                .as_deref()
                .map(|id| (id, index))
        })
        .collect();
    for (start_mi, measure) in measure_layouts.iter().enumerate() {
        let measure = measure.borrow();
        for (index, ottava) in measure.resolved.part.ottavas.iter().flatten().enumerate() {
            let Some(&end_mi) = measure_id_map.get(ottava.end.measure.as_str()) else {
                continue;
            };
            if should_render(start_mi, end_mi) {
                render_ottava_segment(
                    dl,
                    measure_layouts,
                    staff_y,
                    sp,
                    &OttavaSegment {
                        ottava,
                        start_mi,
                        end_mi,
                        start_beat: ottava.position.beats(),
                        end_beat: ottava.end.position.beats(),
                        element_id: element_id::ottava(
                            measure.part_index,
                            measure.resolved.index,
                            index,
                        ),
                        bbox_element_id: element_id::ottava(
                            part_index,
                            measure.resolved.index,
                            index,
                        ),
                        show_label: true,
                        show_hook: true,
                    },
                );
            }
        }
    }
}

struct OttavaSegment<'a> {
    ottava: &'a crate::model::Ottava,
    start_mi: usize,
    end_mi: usize,
    start_beat: f64,
    end_beat: f64,
    element_id: String,
    bbox_element_id: String,
    show_label: bool,
    show_hook: bool,
}

fn render_ottava_segment<M: Borrow<MeasureLayout>>(
    dl: &mut DisplayList,
    measure_layouts: &[M],
    staff_y: f64,
    sp: f64,
    segment: &OttavaSegment<'_>,
) {
    let start_mi = segment.start_mi;
    let end_mi = segment.end_mi;
    let ml = measure_layouts[start_mi].borrow();
    let ott = segment.ottava;
    let line_width = 0.16 * sp; // Bravura engravingDefaults.octaveLineThickness
    let hook_length = 1.0 * sp;
    let dash_length = 0.8 * sp;
    let gap_length = 0.5 * sp;
    let glyph_size = 3.0 * sp; // large enough to match reference proportions
                               // Scale factor: glyph rendered at glyph_size, but smufl widths assume 4sp (1em)
    let glyph_scale = glyph_size / (4.0 * sp);
    // Glyph ascent: top of glyph above the baseline (from Bravura metadata)
    let glyph_ascent = 1.852 * glyph_scale * sp;
    // Minimum clearance between ottava glyph bottom and note extremes
    let min_clearance = 1.0 * sp;
    // Default positions when no notes need avoidance
    let default_above_y = staff_y - 1.5 * sp - glyph_ascent;
    let default_below_y = staff_y + 4.0 * sp + 2.0 * sp;
    // Stem length in half-spaces (3.5sp = 7 half-spaces)
    let stem_half_spaces: f64 = 7.0;

    let total_beats = ml.resolved.active_time.measure_beats();
    let content_width = super::render_barlines::rhythmic_content_width(ml, sp);
    let x_origin = ml.beat_one_x();
    let above = match ott.placement {
        Some(crate::model::Placement::Above) => true,
        Some(crate::model::Placement::Below) => false,
        _ => ott.value > 0,
    };

    // Get SMuFL glyph and its width (scaled to actual render size)
    let (codepoint, glyph_width_sp) = smufl::ottava_glyph(ott.value);
    let glyph_width = glyph_width_sp * sp * glyph_scale;

    // Compute start x: try to align with the actual note at this beat position
    let start_beat = segment.start_beat;
    // Look up the nearest event's X position for alignment
    let start_x = if segment.show_label {
        let proportional_x = x_origin + (start_beat / total_beats) * content_width;
        // Only snap to an event if it's within a small beat tolerance
        let snap_tolerance = 0.1;
        let mut best_x = proportional_x;
        let mut best_dist = snap_tolerance;
        for vl in &ml.voice_layouts {
            if vl.is_centered_bar_rest(total_beats) {
                continue;
            }
            let mut beat_cursor = 0.0_f64;
            for el in 0..vl.events.len() {
                let dist = (beat_cursor - start_beat).abs();
                if dist < best_dist {
                    best_dist = dist;
                    best_x = vl.events.x(el);
                }
                beat_cursor += vl.events.event(el).duration.total_beats();
            }
        }
        best_x
    } else {
        x_origin
    };

    // Compute end x from measure-rhythmic-position
    let end_ml = measure_layouts[end_mi].borrow();
    let end_total_beats = end_ml.resolved.active_time.measure_beats();
    let end_content_width = super::render_barlines::rhythmic_content_width(end_ml, sp);
    let end_x_origin = end_ml.x + end_ml.prefix_width;
    let end_beat = segment.end_beat;
    let end_x = if segment.show_hook {
        end_x_origin + (end_beat / end_total_beats) * end_content_width
    } else {
        end_ml.x + end_ml.width
    };

    // Collision avoidance: scan note positions in spanned measures
    let mut ottava_y = compute_ottava_y(
        measure_layouts,
        start_mi,
        end_mi,
        start_x,
        end_x,
        staff_y,
        sp,
        above,
        stem_half_spaces,
        min_clearance,
        default_above_y,
        default_below_y,
        glyph_ascent,
    );
    if above {
        ottava_y = ottava_y.max(glyph_ascent);
    }

    // Element ID for hit-testing / selection
    let eid = &segment.element_id;

    // Draw SMuFL glyph — left-aligned with the note's X position
    let cmd_idx = dl.commands.len();
    if segment.show_label {
        dl.push(RenderCommand::DrawGlyph {
            x: start_x,
            y: ottava_y, // baseline of glyph
            codepoint,
            font: "Bravura".into(),
            size: glyph_size,
            color: "#000000".into(),
            rotation: 0.0,
        });
    }

    // Dashed line position:
    // - Above staff: line at the TOP of the glyph (above baseline)
    // - Below staff: line at the BOTTOM, below the baseline
    let line_y = if above {
        ottava_y - glyph_ascent
    } else {
        ottava_y + 0.3 * sp // small gap below baseline for below-staff line
    };
    let dash_start_x = if segment.show_label {
        start_x + glyph_width + 0.3 * sp
    } else {
        start_x
    };

    // Draw dashed horizontal line from after glyph to end
    if end_x > dash_start_x {
        let mut cx = dash_start_x;
        while cx < end_x {
            let seg_end = (cx + dash_length).min(end_x);
            dl.push(RenderCommand::DrawLine {
                x1: cx,
                y1: line_y,
                x2: seg_end,
                y2: line_y,
                width: line_width,
                color: "#000000".into(),
            });
            cx += dash_length + gap_length;
        }
    }

    // Draw vertical hook at the end
    let hook_dir = if above { 1.0 } else { -1.0 };
    if segment.show_hook {
        dl.push(RenderCommand::DrawLine {
            x1: end_x,
            y1: line_y,
            x2: end_x,
            y2: line_y + hook_length * hook_dir,
            width: line_width,
            color: "#000000".into(),
        });
    }
    for ci in cmd_idx..dl.commands.len() {
        dl.tag_command(ci, eid.clone());
    }

    // Bounding box for the ottava spanner
    let bbox_x = start_x.min(end_x);
    let bbox_w = (end_x - start_x).abs();
    let bbox_top = if above {
        line_y
    } else {
        ottava_y - glyph_ascent
    };
    let bbox_bottom = if above {
        ottava_y
    } else {
        line_y + hook_length
    };
    let bbox_h = (bbox_bottom - bbox_top).abs().max(glyph_ascent);
    dl.push_element_bbox_with_shape(ElementBBox {
        element_id: segment.bbox_element_id.clone(),
        bbox: BoundingBox::new(bbox_x, bbox_top, bbox_w, bbox_h),
    });
}

/// Compute the Y position for an ottava line, avoiding collisions with notes.
///
/// Scans all note positions in the spanned measures and adjusts the Y coordinate
/// so the ottava line clears the most extreme notes (including stems).
fn compute_ottava_y<M: Borrow<MeasureLayout>>(
    measure_layouts: &[M],
    start_mi: usize,
    end_mi: usize,
    start_x: f64,
    end_x: f64,
    staff_y: f64,
    sp: f64,
    above: bool,
    stem_half_spaces: f64,
    min_clearance: f64,
    default_above_y: f64,
    default_below_y: f64,
    glyph_ascent: f64,
) -> f64 {
    // Scan note positions in all measures spanned by this ottava
    let mi_lo = start_mi.min(end_mi);
    let mi_hi = start_mi.max(end_mi);

    if above {
        // Find the highest point (smallest Y) of notes+stems in the range
        let mut min_y = default_above_y + min_clearance; // sentinel
        let hi = mi_hi.min(measure_layouts.len() - 1);
        for ml in &measure_layouts[mi_lo..=hi] {
            let ml = ml.borrow();
            for vl in &ml.voice_layouts {
                for i in 0..vl.events.len() {
                    // Only consider events within the ottava's x range
                    let ex = vl.events.x(i);
                    if ex < start_x - sp || ex > end_x + sp {
                        continue;
                    }
                    let stem_up = vl.events.stem_up(i);
                    for &pos in vl.events.note_positions(i) {
                        let note_y = staff_y + pos * sp * 0.5;
                        // Account for stem tip if stem goes up
                        let extreme_y = if stem_up {
                            note_y - stem_half_spaces * sp * 0.5
                        } else {
                            note_y
                        };
                        if extreme_y < min_y {
                            min_y = extreme_y;
                        }
                    }
                }
            }
        }
        // Place ottava above the highest point with clearance
        let candidate = min_y - min_clearance;
        candidate.min(default_above_y)
    } else {
        // Find the lowest point (largest Y) of notes+stems in the range
        let mut max_y = default_below_y - min_clearance; // sentinel
        let hi = mi_hi.min(measure_layouts.len() - 1);
        for ml in &measure_layouts[mi_lo..=hi] {
            let ml = ml.borrow();
            for vl in &ml.voice_layouts {
                for i in 0..vl.events.len() {
                    let ex = vl.events.x(i);
                    if ex < start_x - sp || ex > end_x + sp {
                        continue;
                    }
                    let stem_up = vl.events.stem_up(i);
                    for &pos in vl.events.note_positions(i) {
                        let note_y = staff_y + pos * sp * 0.5;
                        // Account for stem tip if stem goes down
                        let extreme_y = if !stem_up {
                            note_y + stem_half_spaces * sp * 0.5
                        } else {
                            note_y
                        };
                        if extreme_y > max_y {
                            max_y = extreme_y;
                        }
                    }
                }
            }
        }
        // Place ottava below the lowest point with clearance.
        // The glyph ascent extends above the baseline, so we need to account for it:
        // baseline must be far enough below that the top of the glyph clears the notes.
        let candidate = max_y + min_clearance + glyph_ascent;
        candidate.max(default_below_y)
    }
}
