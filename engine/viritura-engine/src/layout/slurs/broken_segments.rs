use super::curve_sampling::y_at_x;
use super::global_endpoints::{GlobalSlurEvent, SystemSlurBounds};
use super::obstacle_shapes::{
    collect_indexed_shape_obstacles, collect_span_tie_obstacles, ShapeObstacleIndex,
};
use super::participation::{obstacles_in_x_range, EventRenderInfo, SlurObstacle};
use super::render::{compute_shoulder_and_apex, compute_slur_bezier, HandleDeltas};
use super::scorer::{select_slur_candidate, SlurShapeInput};
use super::shape_defaults::{default_cp_indent_for_chord, default_shoulder_for_chord};
use super::tie_lanes::{tie_endpoint_lane, TieTips};
use crate::layout::config::LayoutConfig;
use crate::render::{DisplayList, ElementKind, RenderCommand, SlurGeometry};
use std::cell::OnceCell;
use std::collections::HashMap;
use std::ops::Range;

type StaffKey = (usize, usize, usize);

/// Global slur events grouped by rendered (system, part, staff). Extremes
/// locate each broken piece's edge events; members replace whole-score
/// filters with the same events in global order. When the events tile into
/// per-system ranges, each system is grouped only once a piece reads it.
pub(super) struct StaffEvents<'a> {
    pub(super) events: &'a [GlobalSlurEvent],
    systems: Option<HashMap<usize, SystemEvents>>,
    all: OnceCell<StaffGroups>,
}

struct SystemEvents {
    range: Range<usize>,
    groups: OnceCell<StaffGroups>,
}

#[derive(Default)]
struct StaffGroups {
    extremes: HashMap<StaffKey, (usize, usize)>,
    members: HashMap<StaffKey, Vec<usize>>,
}

impl StaffGroups {
    fn new(events: &[GlobalSlurEvent], range: Range<usize>) -> Self {
        let mut groups = Self::default();
        for i in range {
            let e = &events[i];
            let key = (e.system_idx, e.part_index, e.staff_idx);
            groups
                .extremes
                .entry(key)
                .and_modify(|(lo, hi)| {
                    if e.x < events[*lo].x {
                        *lo = i;
                    }
                    if e.x > events[*hi].x {
                        *hi = i;
                    }
                })
                .or_insert((i, i));
            groups.members.entry(key).or_default().push(i);
        }
        groups
    }
}

impl<'a> StaffEvents<'a> {
    pub(super) fn new(events: &'a [GlobalSlurEvent]) -> Self {
        Self {
            events,
            systems: None,
            all: OnceCell::new(),
        }
    }

    /// Group lazily by system. `systems` are `(system, event range)` pairs
    /// whose ranges hold exactly that system's events.
    pub(super) fn by_system(
        events: &'a [GlobalSlurEvent],
        systems: impl Iterator<Item = (usize, Range<usize>)>,
    ) -> Self {
        let systems = systems
            .map(|(system, range)| {
                let groups = OnceCell::new();
                (system, SystemEvents { range, groups })
            })
            .collect();
        Self {
            events,
            systems: Some(systems),
            all: OnceCell::new(),
        }
    }

    fn groups(&self, system: usize) -> Option<&StaffGroups> {
        match &self.systems {
            Some(systems) => {
                let entry = systems.get(&system)?;
                Some(
                    entry
                        .groups
                        .get_or_init(|| StaffGroups::new(self.events, entry.range.clone())),
                )
            }
            None => Some(
                self.all
                    .get_or_init(|| StaffGroups::new(self.events, 0..self.events.len())),
            ),
        }
    }

    /// The leftmost and rightmost event of a rendered staff.
    pub(in crate::layout::slurs) fn extremes(&self, key: StaffKey) -> Option<(usize, usize)> {
        self.groups(key.0)?.extremes.get(&key).copied()
    }

    pub(in crate::layout::slurs) fn members(&self, key: StaffKey) -> &[usize] {
        self.groups(key.0)
            .and_then(|groups| groups.members.get(&key))
            .map_or(&[], Vec::as_slice)
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) enum BrokenSegmentKind {
    Begin,
    Middle,
    End,
}

#[derive(Clone, Copy)]
pub(super) struct BrokenSegment {
    pub(super) system_idx: usize,
    pub(super) kind: BrokenSegmentKind,
    pub(super) bounds: SystemSlurBounds,
    pub(super) first_event_idx: usize,
    pub(super) last_event_idx: usize,
}

pub(super) struct ShapedBrokenSegment {
    pub(super) command: RenderCommand,
    pub(super) spine: (f64, f64, f64, f64),
    pub(super) p0: (f64, f64),
    pub(super) p3: (f64, f64),
}

impl ShapedBrokenSegment {
    pub(super) fn set_continuation(
        &mut self,
        incoming: bool,
        y: f64,
        curve_dir: f64,
        thickness: f64,
        endpoint_thickness: f64,
        line_style: u8,
    ) {
        if incoming {
            self.p0.1 = y;
            self.spine.1 = y;
        } else {
            self.p3.1 = y;
            self.spine.3 = y;
        }
        self.command = crate::layout::curves::engrave_stroke(
            &crate::layout::curves::StrokeSpine {
                x1: self.p0.0,
                y1: self.p0.1,
                cp1_x: self.spine.0,
                cp1_y: self.spine.1,
                cp2_x: self.spine.2,
                cp2_y: self.spine.3,
                x2: self.p3.0,
                y2: self.p3.1,
                curve_dir,
            },
            thickness,
            endpoint_thickness,
            line_style,
        );
    }
}

/// Keep the projected continuation low unless ink needs the shoulder's lift.
/// With fixed X coordinates, sampling the spine at a given X is linear in
/// the endpoint/control-point Y values, so the necessary lift is interpolable.
#[allow(clippy::too_many_arguments)] // Compares two spines against the same obstacle context.
fn clearance_limited_tip(
    mut spine: [(f64, f64); 4],
    free: [usize; 2],
    preferred: f64,
    shoulder: f64,
    obstacles: &[SlurObstacle],
    endpoint_ids: [&str; 2],
    curve_dir: f64,
    clearance: f64,
) -> f64 {
    if curve_dir * (shoulder - preferred) <= 0.0 {
        return preferred;
    }
    let mut lifted = spine;
    for i in free {
        spine[i].1 = preferred;
        lifted[i].1 = shoulder;
    }
    let mut fraction: f64 = 0.0;
    for obstacle in obstacles_in_x_range(obstacles, spine[0].0, spine[3].0) {
        if !obstacle.is_tie
            && obstacle
                .event_id
                .as_deref()
                .is_some_and(|id| endpoint_ids.contains(&id))
        {
            continue;
        }
        let edge = if curve_dir < 0.0 {
            obstacle.y_top
        } else {
            obstacle.y_bottom
        };
        let near = curve_dir * y_at_x(&spine, obstacle.x, 32);
        let far = curve_dir * y_at_x(&lifted, obstacle.x, 32);
        if far > near {
            fraction = fraction
                .max(((curve_dir * edge + clearance - near) / (far - near)).clamp(0.0, 1.0));
        }
    }
    preferred + (shoulder - preferred) * fraction
}

pub(super) fn project_continuation_y(
    outer: (f64, f64),
    virtual_opposite: (f64, f64),
    edge_x: f64,
    clearance_y: f64,
    curve_dir: f64,
) -> f64 {
    let fraction = ((edge_x - outer.0) / (virtual_opposite.0 - outer.0)).clamp(0.0, 1.0);
    let projected_y = outer.1 + (virtual_opposite.1 - outer.1) * fraction;
    if curve_dir < 0.0 {
        projected_y.min(clearance_y)
    } else {
        projected_y.max(clearance_y)
    }
}

pub(super) fn plan_broken_segments(
    source_system: usize,
    target_system: usize,
    part_index: usize,
    staff_index: usize,
    bounds: &HashMap<(usize, usize, usize), SystemSlurBounds>,
    extremes: impl Fn(StaffKey) -> Option<(usize, usize)>,
) -> Vec<BrokenSegment> {
    if target_system <= source_system {
        return Vec::new();
    }
    (source_system..=target_system)
        .filter_map(|system_idx| {
            let key = (system_idx, part_index, staff_index);
            let bounds = *bounds.get(&key)?;
            let (first_event_idx, last_event_idx) = extremes(key)?;
            let kind = if system_idx == source_system {
                BrokenSegmentKind::Begin
            } else if system_idx == target_system {
                BrokenSegmentKind::End
            } else {
                BrokenSegmentKind::Middle
            };
            Some(BrokenSegment {
                system_idx,
                kind,
                bounds,
                first_event_idx,
                last_event_idx,
            })
        })
        .collect()
}

#[allow(clippy::too_many_arguments)]
pub(super) fn shape_note_bound_segment(
    dl: &DisplayList,
    shape_index: &ShapeObstacleIndex,
    piece: &BrokenSegment,
    staff_events: &StaffEvents<'_>,
    source_event_id: &str,
    target_event_id: &str,
    x1: f64,
    mut y1: f64,
    x2: f64,
    mut y2: f64,
    curve_dir: f64,
    line_style: u8,
    thickness: f64,
    endpoint_thickness: f64,
    handle_deltas: Option<HandleDeltas>,
    paired_break: bool,
    sp: f64,
    config: &LayoutConfig,
) -> ShapedBrokenSegment {
    let events = staff_events.events;
    let first = &events[piece.first_event_idx];
    let last = &events[piece.last_event_idx];
    let (obstacles, start_tips, end_tips) =
        middle_obstacles_and_tie_tips(dl, shape_index, staff_events, piece, x1, x2, sp, config);
    // Standard engraving practice: a broken slur stays outside a tie that is
    // broken at the same system edge, so free continuation ends take the same
    // tie lane as note-bound ends.
    if handle_deltas.is_none() {
        y1 = tie_endpoint_lane(y1, start_tips, curve_dir, 0, sp);
        y2 = tie_endpoint_lane(y2, end_tips, curve_dir, 0, sp);
    }
    let chord_len = (x2 - x1).hypot(y2 - y1).max(0.01);
    let default_shoulder = default_shoulder_for_chord(chord_len, sp, config);
    let cp_indent = default_cp_indent_for_chord(chord_len, sp, config);
    let (shoulder, apex_shift, handles) = if handle_deltas.is_some() {
        (default_shoulder, 0.0, handle_deltas)
    } else {
        let collision = compute_shoulder_and_apex(
            x1,
            x2,
            y1,
            y2,
            chord_len,
            curve_dir < 0.0,
            curve_dir,
            sp,
            config,
            &obstacles,
            source_event_id,
            target_event_id,
            true,
            true,
        );
        let shape_input = SlurShapeInput {
            x1,
            y1,
            x2,
            y2,
            curve_dir,
            cp_indent,
            heuristic_shoulder: collision.needed_shoulder,
            heuristic_apex_shift: collision.apex_shift_frac,
            default_shoulder,
            shoulder_cap: config.slur_shoulder_max * sp,
            staff_y: (first.eff_staff_y + last.eff_staff_y) * 0.5,
            sp,
            obstacles: &obstacles,
            source_event_id,
            target_event_id,
            has_manual_shape: false,
        };
        let selected = select_slur_candidate(&shape_input);
        let shoulder = selected.candidate.shoulder;
        let apex_shift = selected.candidate.apex_shift;
        let handles = super::tie_clearance::tie_shape_handles(
            &shape_input,
            shoulder,
            apex_shift,
            thickness,
            endpoint_thickness,
            None,
        );
        (shoulder, apex_shift, handles)
    };
    let (command, spine) = compute_slur_bezier(
        x1,
        y1,
        x2,
        y2,
        curve_dir,
        shoulder,
        cp_indent,
        apex_shift,
        thickness,
        endpoint_thickness,
        line_style,
        handles,
    );
    let mut segment = ShapedBrokenSegment {
        command,
        spine,
        p0: (x1, y1),
        p3: (x2, y2),
    };
    if handle_deltas.is_none() {
        // Standard engraving practice: a broken slur continues at its free
        // end instead of curling back toward the staff as a complete arch.
        let outside_staff = |y: f64, staff_y: f64| {
            if curve_dir < 0.0 {
                y.min(staff_y - 0.5 * sp)
            } else {
                y.max(staff_y + 4.5 * sp)
            }
        };
        let (incoming, preferred, shoulder) = match piece.kind {
            BrokenSegmentKind::Begin => (
                false,
                outside_staff(y2, last.eff_staff_y),
                outside_staff(spine.3, last.eff_staff_y),
            ),
            BrokenSegmentKind::End => (
                true,
                outside_staff(y1, first.eff_staff_y),
                outside_staff(spine.1, first.eff_staff_y),
            ),
            BrokenSegmentKind::Middle => return segment,
        };
        let y = if paired_break {
            clearance_limited_tip(
                [(x1, y1), (spine.0, spine.1), (spine.2, spine.3), (x2, y2)],
                if incoming { [0, 1] } else { [2, 3] },
                preferred,
                shoulder,
                &obstacles,
                [source_event_id, target_event_id],
                curve_dir,
                super::tuning::ENCOMPASS_CLEARANCE_SP * sp + thickness * 0.5,
            )
        } else {
            shoulder
        };
        segment.set_continuation(
            incoming,
            y,
            curve_dir,
            thickness,
            endpoint_thickness,
            line_style,
        );
    }
    segment
}

#[allow(clippy::too_many_arguments)]
pub(super) fn emit_middle_segments(
    dl: &mut DisplayList,
    shape_index: &ShapeObstacleIndex,
    pieces: &[BrokenSegment],
    staff_events: &StaffEvents<'_>,
    element_id: &str,
    curve_dir: f64,
    line_style: u8,
    thickness: f64,
    endpoint_thickness: f64,
    sp: f64,
    config: &LayoutConfig,
) {
    let events = staff_events.events;
    for piece in pieces
        .iter()
        .filter(|piece| piece.kind == BrokenSegmentKind::Middle)
    {
        let first = &events[piece.first_event_idx];
        let last = &events[piece.last_event_idx];
        let x1 = piece.bounds.left_x + 0.5 * sp;
        let x2 = piece.bounds.right_x - 0.5 * sp;
        if x2 - x1 < sp {
            continue;
        }
        let note_offset = 0.7 * sp;
        let y1_pos = if curve_dir < 0.0 {
            first.y_pos
        } else {
            first.y_pos_bottom
        };
        let y2_pos = if curve_dir < 0.0 {
            last.y_pos
        } else {
            last.y_pos_bottom
        };
        let mut y1 = first.eff_staff_y + y1_pos * sp * 0.5 + curve_dir * note_offset;
        let mut y2 = last.eff_staff_y + y2_pos * sp * 0.5 + curve_dir * note_offset;
        let chord_len = (x2 - x1).hypot(y2 - y1).max(0.01);
        let default_shoulder = default_shoulder_for_chord(chord_len, sp, config);
        let cp_indent = default_cp_indent_for_chord(chord_len, sp, config);
        let (obstacles, start_tips, end_tips) =
            middle_obstacles_and_tie_tips(dl, shape_index, staff_events, piece, x1, x2, sp, config);
        y1 = tie_endpoint_lane(y1, start_tips, curve_dir, 0, sp);
        y2 = tie_endpoint_lane(y2, end_tips, curve_dir, 0, sp);
        let collision = compute_shoulder_and_apex(
            x1,
            x2,
            y1,
            y2,
            chord_len,
            curve_dir < 0.0,
            curve_dir,
            sp,
            config,
            &obstacles,
            element_id,
            element_id,
            false,
            false,
        );
        y1 = collision.y1;
        y2 = collision.y2;
        let shoulder = collision.needed_shoulder;
        let apex_shift = collision.apex_shift_frac;
        let shape_input = SlurShapeInput {
            x1,
            y1,
            x2,
            y2,
            curve_dir,
            cp_indent,
            heuristic_shoulder: shoulder,
            heuristic_apex_shift: apex_shift,
            default_shoulder,
            shoulder_cap: config.slur_shoulder_max * sp,
            staff_y: (first.eff_staff_y + last.eff_staff_y) * 0.5,
            sp,
            obstacles: &obstacles,
            source_event_id: element_id,
            target_event_id: element_id,
            has_manual_shape: false,
        };
        let selected = select_slur_candidate(&shape_input);
        let handles = super::tie_clearance::tie_shape_handles(
            &shape_input,
            selected.candidate.shoulder,
            selected.candidate.apex_shift,
            thickness,
            endpoint_thickness,
            None,
        );
        let (command, spine) = compute_slur_bezier(
            x1,
            y1,
            x2,
            y2,
            curve_dir,
            selected.candidate.shoulder,
            cp_indent,
            selected.candidate.apex_shift,
            thickness,
            endpoint_thickness,
            line_style,
            handles,
        );
        let segment_id = format!("{element_id}/mid/{}", piece.system_idx);
        dl.slur_geometries.push(SlurGeometry {
            element_id: segment_id.clone(),
            p0_x: x1,
            p0_y: y1,
            p1_x: spine.0,
            p1_y: spine.1,
            p2_x: spine.2,
            p2_y: spine.3,
            p3_x: x2,
            p3_y: y2,
            thickness,
            curve_dir,
            sp,
        });
        let band = crate::layout::curves::sample_cubic_band(
            (x1, y1),
            (spine.0, spine.1),
            (spine.2, spine.3),
            (x2, y2),
            thickness,
        );
        dl.push_shape_band(
            band,
            segment_id.clone(),
            ElementKind::Slur,
            Some(piece.system_idx as u32),
            Some(first.staff_idx as u32),
        );
        dl.push_tagged(command, segment_id);
    }
}

#[allow(clippy::too_many_arguments)] // segment span plus the shared shape index
fn middle_obstacles_and_tie_tips(
    dl: &DisplayList,
    shape_index: &ShapeObstacleIndex,
    staff_events: &StaffEvents<'_>,
    piece: &BrokenSegment,
    x1: f64,
    x2: f64,
    sp: f64,
    config: &LayoutConfig,
) -> (Vec<SlurObstacle>, TieTips, TieTips) {
    let start = crate::timing::is_enabled().then(crate::timing::now_ms);
    let events = staff_events.events;
    let half_height = config.notehead_ry * sp;
    let mut obstacles = Vec::new();
    let mut event_map = HashMap::new();
    let first = &events[piece.first_event_idx];
    let members = staff_events.members((piece.system_idx, first.part_index, first.staff_idx));
    for event in members
        .iter()
        .map(|&i| &events[i])
        .filter(|event| event.x >= x1 && event.x <= x2)
    {
        event_map.insert(
            event.event_id.to_string(),
            EventRenderInfo {
                endpoint: event.endpoint.clone(),
            },
        );
        let note_top = event.eff_staff_y + event.y_pos * sp * 0.5 - half_height;
        let note_bottom = event.eff_staff_y + event.y_pos_bottom * sp * 0.5 + half_height;
        let (mut top, mut bottom) = if event.stem_up {
            (
                note_top.min(event.eff_staff_y + event.y_pos * sp * 0.5 - config.stem_length * sp),
                note_bottom,
            )
        } else {
            (
                note_top,
                note_bottom.max(
                    event.eff_staff_y + event.y_pos_bottom * sp * 0.5 + config.stem_length * sp,
                ),
            )
        };
        if let Some(beam_top) = event.beam_top_y {
            top = top.min(beam_top);
        }
        if let Some(beam_bottom) = event.beam_bottom_y {
            bottom = bottom.max(beam_bottom);
        }
        obstacles.push(SlurObstacle {
            event_id: Some(event.event_id.to_string()),
            voice_idx: event.voice_idx,
            x: event.x + event.notehead_w * 0.5,
            y_top: top,
            y_bottom: bottom,
            notehead_y_top: Some(note_top),
            notehead_y_bottom: Some(note_bottom),
            is_tie: false,
            is_articulation: false,
        });
        if let Some((y_top, y_bottom)) = event.articulation_extent {
            obstacles.push(SlurObstacle {
                event_id: Some(event.event_id.to_string()),
                voice_idx: event.voice_idx,
                x: event.x + event.notehead_w * 0.5,
                y_top,
                y_bottom,
                notehead_y_top: None,
                notehead_y_bottom: None,
                is_tie: false,
                is_articulation: true,
            });
        }
    }
    collect_indexed_shape_obstacles(
        dl,
        shape_index,
        &mut event_map,
        &mut obstacles,
        events[piece.first_event_idx].eff_staff_y,
        piece.system_idx,
        sp,
    );
    obstacles.sort_by(|left, right| left.x.total_cmp(&right.x));
    let staff_y = (events[piece.first_event_idx].eff_staff_y
        + events[piece.last_event_idx].eff_staff_y)
        * 0.5;
    let (start_tips, end_tips) = collect_span_tie_obstacles(
        dl,
        shape_index,
        &mut obstacles,
        staff_y,
        x1,
        x2,
        piece.system_idx,
        sp,
    );
    if let Some(start) = start {
        crate::timing::accumulate_split("curves.slurs.page_obstacles", start);
    }
    (obstacles, start_tips, end_tips)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn plans_one_piece_for_every_occupied_system() {
        let mut bounds = HashMap::new();
        let mut extremes = HashMap::new();
        for system_idx in 2..=5 {
            bounds.insert(
                (system_idx, 3, 1),
                SystemSlurBounds {
                    left_x: 10.0,
                    right_x: 200.0,
                },
            );
            extremes.insert((system_idx, 3, 1), (system_idx * 2, system_idx * 2 + 1));
        }
        let pieces = plan_broken_segments(2, 5, 3, 1, &bounds, |key| extremes.get(&key).copied());

        assert_eq!(pieces.len(), 4);
        assert_eq!(pieces[0].kind, BrokenSegmentKind::Begin);
        assert_eq!(pieces[1].kind, BrokenSegmentKind::Middle);
        assert_eq!(pieces[2].kind, BrokenSegmentKind::Middle);
        assert_eq!(pieces[3].kind, BrokenSegmentKind::End);
    }
}
