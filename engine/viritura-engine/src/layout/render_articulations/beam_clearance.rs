//! Standard engraving practice: an articulation on the stem side of a beamed
//! note sits beyond the beam, keeping the usual articulation distance from the
//! beam ink. Articulations are placed before beams are quanted, against the
//! nominal stem length, so this pass moves each event's stem-side stack once
//! the real beam geometry is known.

use crate::layout::config::LayoutConfig;
use crate::render::smufl::smufl;
use crate::render::{DisplayList, ElementKind, RenderCommand, ShapeGeom};
use std::collections::{HashMap, HashSet};

struct ArticulationInk {
    cmd_idx: usize,
    element_id: String,
    above: bool,
    left: f64,
    right: f64,
    top: f64,
    bottom: f64,
}

/// Vertical extent of a polygon's ink at `x`, if `x` lies within its span.
fn vertical_span_at(points: &[(f64, f64)], x: f64) -> Option<(f64, f64)> {
    let mut span: Option<(f64, f64)> = None;
    for (index, &(x0, y0)) in points.iter().enumerate() {
        let (x1, y1) = points[(index + 1) % points.len()];
        if x < x0.min(x1) || x > x0.max(x1) {
            continue;
        }
        let y = if (x1 - x0).abs() < f64::EPSILON {
            y0.min(y1)
        } else {
            y0 + (y1 - y0) * (x - x0) / (x1 - x0)
        };
        let extra = if (x1 - x0).abs() < f64::EPSILON {
            y0.max(y1)
        } else {
            y
        };
        span = Some(match span {
            Some((top, bottom)) => (top.min(y), bottom.max(extra)),
            None => (y, extra),
        });
    }
    span
}

/// Beam ink extent across `[left, right]`, clamped to the polygon's span.
fn beam_span_over(points: &[(f64, f64)], left: f64, right: f64) -> Option<(f64, f64)> {
    let (min_x, max_x) = points
        .iter()
        .fold((f64::INFINITY, f64::NEG_INFINITY), |(lo, hi), &(x, _)| {
            (lo.min(x), hi.max(x))
        });
    let (left, right) = (left.max(min_x), right.min(max_x));
    if left > right {
        return None;
    }
    let mut samples = vec![left, right];
    samples.extend(
        points
            .iter()
            .map(|&(x, _)| x)
            .filter(|&x| x > left && x < right),
    );
    samples
        .into_iter()
        .filter_map(|x| vertical_span_at(points, x))
        .reduce(|(t0, b0), (t1, b1)| (t0.min(t1), b0.max(b1)))
}

fn articulation_inks(dl: &DisplayList, cmd_start: usize) -> Vec<ArticulationInk> {
    dl.element_shapes
        .iter()
        .filter(|shape| matches!(shape.kind, ElementKind::Articulation))
        .filter_map(|shape| {
            let ShapeGeom::Cmd { cmd_idx } = shape.geom else {
                return None;
            };
            let cmd_idx = cmd_idx as usize;
            if cmd_idx < cmd_start {
                return None;
            }
            let command = dl.commands.get(cmd_idx)?;
            let RenderCommand::DrawGlyph { codepoint, .. } = command else {
                return None;
            };
            if !smufl::is_articulation(*codepoint) {
                return None;
            }
            let bbox = command.bbox()?;
            Some(ArticulationInk {
                cmd_idx,
                element_id: shape.element_id.clone(),
                // SMuFL articulations alternate above (even) / below (odd).
                above: codepoint % 2 == 0,
                left: bbox.x,
                right: bbox.x + bbox.width,
                top: bbox.y,
                bottom: bbox.y + bbox.height,
            })
        })
        .collect()
}

/// Beam polygons of this measure keyed by the event IDs they beam together.
fn beam_polygons_by_event(dl: &DisplayList, cmd_start: usize) -> HashMap<&str, Vec<usize>> {
    let mut polygons_by_group: HashMap<&str, Vec<usize>> = HashMap::new();
    for shape in &dl.element_shapes {
        let ShapeGeom::Cmd { cmd_idx } = shape.geom else {
            continue;
        };
        let cmd_idx = cmd_idx as usize;
        if !matches!(shape.kind, ElementKind::Beam) || cmd_idx < cmd_start {
            continue;
        }
        if matches!(
            dl.commands.get(cmd_idx),
            Some(RenderCommand::DrawPolygon { .. })
        ) {
            polygons_by_group
                .entry(shape.element_id.as_str())
                .or_default()
                .push(cmd_idx);
        }
    }
    let mut by_event: HashMap<&str, Vec<usize>> = HashMap::new();
    for group in &dl.selection_groups {
        let Some(polygons) = polygons_by_group.get(group.element_id.as_str()) else {
            continue;
        };
        for member in &group.member_ids {
            by_event
                .entry(member.as_str())
                .or_default()
                .extend(polygons.iter().copied());
        }
    }
    by_event
}

/// Move stem-side articulations of beamed events clear of their beam ink.
pub(crate) fn clear_articulations_from_beams(
    dl: &mut DisplayList,
    cmd_start: usize,
    config: &LayoutConfig,
    sp: f64,
) {
    let gap = config.artic_min_distance * sp;
    let inks = articulation_inks(dl, cmd_start);
    if inks.is_empty() {
        return;
    }
    let polygons = beam_polygons_by_event(dl, cmd_start);
    // One shift per (event, side) so a stacked articulation column moves as a unit.
    let mut shifts: HashMap<(String, bool), f64> = HashMap::new();
    for ink in &inks {
        let Some((event_id, _)) = ink.element_id.rsplit_once("/art-") else {
            continue;
        };
        let Some(beam_cmds) = polygons.get(event_id) else {
            continue;
        };
        for &beam_idx in beam_cmds {
            let RenderCommand::DrawPolygon { points, .. } = &dl.commands[beam_idx] else {
                continue;
            };
            let Some((beam_top, beam_bottom)) = beam_span_over(points, ink.left, ink.right) else {
                continue;
            };
            let shift = shifts
                .entry((event_id.to_owned(), ink.above))
                .or_insert(0.0);
            if ink.above {
                *shift = shift.min(beam_top - gap - ink.bottom);
            } else {
                *shift = shift.max(beam_bottom + gap - ink.top);
            }
        }
    }
    shifts.retain(|_, dy| dy.abs() > f64::EPSILON);
    if shifts.is_empty() {
        return;
    }
    let mut moved: HashSet<usize> = HashSet::new();
    for ink in &inks {
        let Some((event_id, _)) = ink.element_id.rsplit_once("/art-") else {
            continue;
        };
        let Some(&dy) = shifts.get(&(event_id.to_owned(), ink.above)) else {
            continue;
        };
        if !moved.insert(ink.cmd_idx) {
            continue;
        }
        dl.commands[ink.cmd_idx].translate_in_place(0.0, dy);
        let Some(moved_bbox) = dl.commands[ink.cmd_idx].bbox() else {
            continue;
        };
        if let Some(entry) = dl.element_bboxes.iter_mut().find(|entry| {
            entry.element_id == ink.element_id
                && (entry.bbox.y - ink.top).abs() < 1e-6
                && (entry.bbox.x - ink.left).abs() < 1e-6
        }) {
            entry.bbox = moved_bbox;
        }
    }
}
