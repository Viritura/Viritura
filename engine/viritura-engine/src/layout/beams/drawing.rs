use super::super::config::LayoutConfig;
use super::super::element_id;
use super::super::types::{EventLayout, MeasureLayout};
use super::cross_barline::*;
use crate::render::smufl::smufl;
use crate::render::{DisplayList, ElementKind, RenderCommand};
use std::collections::HashSet;

pub(super) fn tag_beam_commands(dl: &mut DisplayList, start: usize, id: &str, preserve_tags: bool) {
    for index in start..dl.commands.len() {
        if !preserve_tags || !dl.is_tagged(index) {
            dl.tag_command(index, id.to_owned());
        }
        if matches!(dl.commands[index], RenderCommand::DrawPolygon { .. }) {
            dl.push_shape_cmd(index, id.to_owned(), ElementKind::Beam, None, None);
        }
    }
}

/// Tag a finished beam group's commands and register its selection group.
pub(super) fn tag_beam_group(
    dl: &mut DisplayList,
    start: usize,
    id: String,
    members: impl FnOnce() -> Vec<String>,
) {
    if dl.commands.len() > start {
        tag_beam_commands(dl, start, &id, false);
        dl.push_selection_group(id, members());
    }
}

pub(super) fn beam_stem_anchors(
    events: &[&EventLayout],
    stem_up: bool,
    ml: &MeasureLayout,
) -> Vec<smufl::StemAnchors> {
    events
        .iter()
        .map(|event| {
            super::super::render_events::event_stem_anchors(
                event,
                stem_up,
                ml.resolved.kit.as_ref(),
            )
        })
        .collect()
}

pub(super) struct BeamSegmentGeometry {
    pub(super) first: (f64, f64),
    pub(super) slope: f64,
    pub(super) stem_up: bool,
    pub(super) thickness: f64,
    pub(super) gap: f64,
    pub(super) stem_half_width: f64,
    pub(super) hook_length: f64,
}

impl BeamSegmentGeometry {
    /// Draw one segment at `level`, letting an authored hook direction on the
    /// hooked event override the inferred one.
    pub(super) fn draw_level_segment<'a>(
        &self,
        dl: &mut DisplayList,
        level: u32,
        segment: BeamSegment,
        stem_tips: &[(f64, f64)],
        explicit_hooks: &ExplicitHookDirections,
        event_id: impl Fn(usize) -> Option<&'a str>,
    ) {
        let hook_direction = match &segment {
            BeamSegment::Hook { index, .. } => {
                explicit_hook_direction(explicit_hooks, event_id(*index).unwrap_or(""), level + 1)
            }
            BeamSegment::Full { .. } => None,
        };
        self.draw(dl, level, segment, stem_tips, hook_direction);
    }

    fn draw(
        &self,
        dl: &mut DisplayList,
        level: u32,
        segment: BeamSegment,
        stem_tips: &[(f64, f64)],
        hook_direction: Option<bool>,
    ) {
        let direction = if self.stem_up { 1.0 } else { -1.0 };
        let level_offset = direction * f64::from(level) * (self.thickness + self.gap);
        let draw_offset = if self.stem_up { 0.0 } else { -self.thickness };
        let (x1, x2) = match segment {
            BeamSegment::Full { start, end } => (
                stem_tips[start].0 - self.stem_half_width,
                stem_tips[end].0 + self.stem_half_width,
            ),
            BeamSegment::Hook { index, right } => {
                let x = stem_tips[index].0;
                if hook_direction.unwrap_or(right) {
                    (x - self.stem_half_width, x + self.hook_length)
                } else {
                    (x - self.hook_length, x + self.stem_half_width)
                }
            }
        };
        let y1 = self.first.1 + self.slope * (x1 - self.first.0) + level_offset;
        let y2 = self.first.1 + self.slope * (x2 - self.first.0) + level_offset;
        dl.beam_angled(x1, y1 + draw_offset, x2, y2 + draw_offset, self.thickness);
    }
}

pub(super) fn beam_stem_attachments(
    beam_events: &[&EventLayout],
    stem_anchors: &[smufl::StemAnchors],
    stem_up: bool,
    staff_y: f64,
    staff_y_offsets: Option<&[f64]>,
    sp: f64,
    stem_width: f64,
) -> Vec<(f64, f64)> {
    beam_events
        .iter()
        .zip(stem_anchors)
        .map(|(event, anchors)| {
            let (top, bottom) = event.staff_position_span();
            let y = super::super::render_measure::cross_staff_y(event, staff_y, staff_y_offsets);
            if stem_up {
                (
                    event.x + anchors.up_se.0 * sp - stem_width * 0.5,
                    y + top * sp * 0.5,
                )
            } else {
                (
                    event.x + anchors.down_nw.0 * sp + stem_width * 0.5,
                    y + bottom * sp * 0.5,
                )
            }
        })
        .collect()
}

pub(super) fn draw_stem_to_beam(
    dl: &mut DisplayList,
    stem_x: f64,
    note_y: f64,
    beam_y: f64,
    stem_up: bool,
    stem_width: f64,
    beam_thickness: f64,
) {
    if stem_up {
        dl.stem(stem_x, beam_y + beam_thickness * 0.5, note_y, stem_width);
    } else {
        dl.stem(stem_x, note_y, beam_y - beam_thickness * 0.5, stem_width);
    }
}

#[allow(clippy::too_many_arguments)] // redraw shares quantized beam geometry but retains each event's effective staff
pub(super) fn draw_beam_stems(
    dl: &mut DisplayList,
    events: &[&EventLayout],
    anchors: &[smufl::StemAnchors],
    stem_tips: &[(f64, f64)],
    slope: f64,
    x_origin: f64,
    stem_up: bool,
    staff_y: f64,
    staff_y_offsets: Option<&[f64]>,
    sp: f64,
    stem_width: f64,
    beam_thickness: f64,
) {
    let first = stem_tips[0];
    for (index, event) in events.iter().enumerate() {
        let stem_x = stem_tips[index].0;
        let beam_y = first.1 + slope * (stem_x - first.0);
        let (top, bottom) = event.staff_position_span();
        let y = super::super::render_measure::cross_staff_y(event, staff_y, staff_y_offsets);
        let note_y = if stem_up {
            y + bottom * sp * 0.5 + anchors[index].up_se.1 * sp
        } else {
            y + top * sp * 0.5 + anchors[index].down_nw.1 * sp
        };
        draw_stem_to_beam(
            dl,
            stem_x + x_origin,
            note_y,
            beam_y,
            stem_up,
            stem_width,
            beam_thickness,
        );
    }
}

#[allow(clippy::too_many_arguments)] // rendering boundary: beam geometry and tagging inputs are independent
pub(super) fn render_between_staff_beam(
    dl: &mut DisplayList,
    ml: &MeasureLayout,
    beam_events: &[&EventLayout],
    effective_staves: &[u32],
    staff_y: f64,
    staff_y_offsets: Option<&[f64]>,
    sp: f64,
    config: &LayoutConfig,
    beam_thickness: f64,
    beam_gap: f64,
    max_beam_level: u32,
    explicit_hooks: &ExplicitHookDirections,
    beam_idx: usize,
    cmd_start: usize,
) -> bool {
    if effective_staves.iter().min() == effective_staves.iter().max() {
        return false;
    }
    let Some(_) = staff_y_offsets else {
        return false;
    };
    let event_ys: Vec<f64> = beam_events
        .iter()
        .map(|event| super::super::render_measure::cross_staff_y(event, staff_y, staff_y_offsets))
        .collect();
    let upper_staff_y = event_ys.iter().copied().fold(f64::INFINITY, f64::min);
    let lower_staff_y = event_ys.iter().copied().fold(f64::NEG_INFINITY, f64::max);
    if (lower_staff_y - upper_staff_y).abs() < 0.5 {
        return false;
    }
    let beam_y = (upper_staff_y + 4.0 * sp + lower_staff_y) * 0.5;
    let stem_width = config.stem_width * sp;
    let mut stems = Vec::new();
    for (index, event) in beam_events.iter().enumerate() {
        let event_y = event_ys[index];
        let stem_up = (event_y - lower_staff_y).abs() <= (event_y - upper_staff_y).abs();
        let (top, bottom) = event.staff_position_span();
        let anchors = crate::layout::render_events::event_stem_anchors(
            event,
            stem_up,
            ml.resolved.kit.as_ref(),
        );
        let (stem_x, notehead_y) = if stem_up {
            (
                event.x + anchors.up_se.0 * sp - stem_width * 0.5,
                event_y + bottom * sp * 0.5 + anchors.up_se.1 * sp,
            )
        } else {
            (
                event.x + anchors.down_nw.0 * sp + stem_width * 0.5,
                event_y + top * sp * 0.5 + anchors.down_nw.1 * sp,
            )
        };
        stems.push((stem_x, stem_up, notehead_y));
        draw_stem_to_beam(
            dl,
            stem_x,
            notehead_y,
            beam_y,
            stem_up,
            stem_width,
            beam_thickness,
        );
    }
    let stem_half_width = stem_width * 0.5;
    for level in 0..max_beam_level {
        let y = beam_y - beam_thickness * 0.5 - level as f64 * (beam_thickness + beam_gap);
        for segment in find_beam_sub_groups(beam_events, level + 1) {
            match segment {
                BeamSegment::Full { start, end } => dl.beam_angled(
                    stems[start].0 - stem_half_width,
                    y,
                    stems[end].0 + stem_half_width,
                    y,
                    beam_thickness,
                ),
                BeamSegment::Hook { index, right } => {
                    let event_id = beam_events[index].id.as_deref().unwrap_or("");
                    let points_right = explicit_hook_direction(explicit_hooks, event_id, level + 1)
                        .unwrap_or(right);
                    let x = stems[index].0;
                    let hook_length = 0.875 * sp;
                    let (x1, x2) = if points_right {
                        (x - stem_half_width, x + hook_length)
                    } else {
                        (x - hook_length, x + stem_half_width)
                    };
                    dl.beam_angled(x1, y, x2, y, beam_thickness);
                }
            }
        }
    }
    let beam_id = element_id::beam(ml.part_index, ml.resolved.index, beam_idx);
    tag_beam_commands(dl, cmd_start, &beam_id, true);
    dl.push_selection_group(
        beam_id,
        super::beam_member_element_ids(
            std::slice::from_ref(ml),
            &beam_events
                .iter()
                .filter_map(|event| event.id.clone())
                .collect::<Vec<_>>(),
        ),
    );
    true
}

#[allow(clippy::too_many_arguments)] // rendering boundary: authored and inferred break inputs are independent
pub(super) fn draw_beam_levels(
    dl: &mut DisplayList,
    beam_events: &[&EventLayout],
    stem_tips: &[(f64, f64)],
    first: (f64, f64),
    slope: f64,
    stem_up: bool,
    max_beam_level: u32,
    beam_thickness: f64,
    beam_gap: f64,
    explicit_hooks: &ExplicitHookDirections,
    explicit_beam_groups: &[Vec<HashSet<String>>],
    tuplet_boundary_breaks: &HashSet<usize>,
    sp: f64,
    config: &LayoutConfig,
) {
    let geometry = BeamSegmentGeometry {
        first,
        slope,
        stem_up,
        thickness: beam_thickness,
        gap: beam_gap,
        stem_half_width: config.stem_width * sp * 0.5,
        hook_length: 0.875 * sp,
    };
    for level in 0..max_beam_level {
        let mut segments = find_beam_sub_groups(beam_events, level + 1);
        if level > 0 {
            let group_index = (level - 1) as usize;
            if explicit_beam_groups
                .get(group_index)
                .is_some_and(|groups| !groups.is_empty())
            {
                let breaks =
                    compute_beam_break_indices(beam_events, &explicit_beam_groups[group_index]);
                segments = split_segments_at_breaks(segments, &breaks);
            } else if !tuplet_boundary_breaks.is_empty() {
                segments = split_segments_at_breaks(segments, tuplet_boundary_breaks);
            }
        }
        for segment in segments {
            geometry.draw_level_segment(dl, level, segment, stem_tips, explicit_hooks, |index| {
                beam_events[index].id.as_deref()
            });
        }
    }
}

#[allow(clippy::too_many_arguments)] // rendering correction needs existing glyph and beam geometry
pub(super) fn reposition_rests_under_beam(
    dl: &mut DisplayList,
    ml: &MeasureLayout,
    beam_events: &[&EventLayout],
    stem_tips: &[(f64, f64)],
    first: (f64, f64),
    slope: f64,
    stem_up: bool,
    max_beam_level: u32,
    beam_thickness: f64,
    beam_gap: f64,
    staff_y: f64,
    sp: f64,
    cmd_start: usize,
) {
    let first_beat = beam_events.first().unwrap().beat_position;
    let last_beat = beam_events.last().unwrap().beat_position;
    let first_x = stem_tips.first().unwrap().0;
    for voice in &ml.voice_layouts {
        if !beam_events.iter().any(|member| {
            (0..voice.events.len()).any(|index| {
                member
                    .id
                    .as_deref()
                    .is_some_and(|id| voice.events.id(index) == Some(id))
            })
        }) {
            continue;
        }
        for index in 0..voice.events.len() {
            let event = voice.events.event(index);
            let beat = voice.events.beat_position(index);
            if !event.is_rest()
                || event
                    .rest
                    .as_ref()
                    .and_then(|rest| rest.staff_position)
                    .is_some()
                || beat <= first_beat
                || beat >= last_beat
                || event.duration.base.flag_count() == 0
            {
                continue;
            }
            let glyph = smufl::rest_glyph(&event.duration.base);
            let rest_x = voice.events.x(index) + 0.2 * sp;
            let (_, bbox_y, _, bbox_height) = smufl::glyph_bbox(glyph);
            let beam_y = first.1 + slope * (rest_x - first_x);
            let beam_depth =
                (max_beam_level as f64 - 1.0) * (beam_thickness + beam_gap) + beam_thickness;
            let target_y = if stem_up {
                beam_y + beam_depth + 0.5 * sp - bbox_y * sp
            } else {
                beam_y - beam_depth - 0.5 * sp - (bbox_y + bbox_height) * sp
            };
            let default_y = staff_y + 2.0 * sp;
            let clamped_y = if stem_up {
                target_y.max(default_y)
            } else {
                target_y.min(default_y)
            };
            let half_space = 0.5 * sp;
            let position = (clamped_y - staff_y) / half_space;
            let nearest_half = (2.0 * position).round() * 0.5;
            let magnitude = staff_y.abs()
                + beam_y.abs()
                + clamped_y.abs()
                + slope.abs() * (rest_x.abs() + first_x.abs());
            let precision = 16.0 * f64::EPSILON * (magnitude / half_space).max(1.0);
            // Treat a mathematical midpoint consistently despite rounding of absolute coordinates.
            let position = if (position - nearest_half).abs() <= precision {
                nearest_half
            } else {
                position
            };
            let final_y = staff_y + position.round() * half_space;
            for command in dl.commands[..cmd_start].iter_mut().rev() {
                if let RenderCommand::DrawGlyph {
                    x, y, codepoint, ..
                } = command
                {
                    if *codepoint == glyph && (*x - rest_x).abs() < 0.1 {
                        *y = final_y;
                        break;
                    }
                }
            }
        }
    }
}
