//! Marks that standard engraving practice places outside slurs and ties:
//! fermatas and trills (with their wavy extension). They are attached to their
//! event before curve geometry exists, so this post-pass keeps each mark's
//! horizontal anchor and moves it vertically past any curve ink on its side.

use super::{
    slur_lower_edge_over_span, slur_upper_edge_over_span, tie_lower_edge_over_span,
    tie_upper_edge_over_span,
};
use crate::render::smufl::smufl;
use crate::render::*;
use std::collections::{HashMap, HashSet};

const CLEARANCE_SP: f64 = 0.3;
const TRILL_SUFFIX: &str = "/trill";
const TRILL_LINE_PREFIX: &str = "trill-line/";

/// Commands that move as one unit, on one side of the staff.
struct OutsideMark {
    commands: Vec<usize>,
    /// Ids whose every hitbox belongs to this mark. Empty for fermatas, whose
    /// projected global copies share one id and are matched per command.
    owned_ids: Vec<String>,
    is_below: bool,
}

pub(crate) fn push_marks_outside_curves(
    dl: &mut DisplayList,
    staff_cmd_start: usize,
    slur_geom_start: usize,
    sp: f64,
) {
    let slurs: Vec<SlurGeometry> = dl.slur_geometries[slur_geom_start..].to_vec();
    let ties = tie_curves(dl, staff_cmd_start);
    let clearance = CLEARANCE_SP * sp;
    for mark in collect_outside_marks(dl, staff_cmd_start) {
        let boxes: Vec<BoundingBox> = mark
            .commands
            .iter()
            .filter_map(|&idx| dl.commands[idx].bbox())
            .collect();
        let bands: Vec<Vec<(f64, f64)>> = boxes
            .iter()
            .map(|bbox| curve_bands(&slurs, &ties, bbox.x, bbox.x + bbox.width))
            .collect();
        let shift = outward_shift(&boxes, &bands, clearance, mark.is_below);
        if shift > 0.0 {
            let dy = if mark.is_below { shift } else { -shift };
            shift_mark(dl, &mark, dy);
        }
    }
}

/// Distance the mark must move away from the staff so that no curve ink
/// intrudes on its clearance zone. Only curves that actually reach the zone
/// count, so a slur elsewhere in the score (another staff or system sharing
/// the same x range) never displaces the mark. Re-checks after each move in
/// case the mark lands on a second curve.
fn outward_shift(
    boxes: &[BoundingBox],
    bands: &[Vec<(f64, f64)>],
    clearance: f64,
    is_below: bool,
) -> f64 {
    const MAX_PASSES: usize = 8;
    let mut shift = 0.0_f64;
    for _ in 0..MAX_PASSES {
        let mut need = 0.0_f64;
        for (bbox, curve_bands) in boxes.iter().zip(bands) {
            let dy = if is_below { shift } else { -shift };
            let (top, bottom) = (bbox.y + dy, bbox.y + bbox.height + dy);
            for &(upper, lower) in curve_bands {
                if upper >= bottom + clearance || lower <= top - clearance {
                    continue;
                }
                need = need.max(if is_below {
                    lower + clearance - top
                } else {
                    bottom - (upper - clearance)
                });
            }
        }
        if need <= f64::EPSILON {
            break;
        }
        shift += need;
    }
    shift
}

pub(in crate::layout) fn marking_curve_shift(
    dl: &DisplayList,
    command_start: usize,
    boxes: &[BoundingBox],
    clearance: f64,
    is_below: bool,
) -> f64 {
    MarkingCurveField::new(dl, command_start).shift(boxes, clearance, is_below)
}

pub(in crate::layout) struct MarkingCurveField<'a> {
    commands: &'a [RenderCommand],
    curves: Vec<(BoundingBox, &'a ElementShape)>,
}

impl<'a> MarkingCurveField<'a> {
    pub(in crate::layout) fn new(dl: &'a DisplayList, _command_start: usize) -> Self {
        Self {
            commands: &dl.commands,
            curves: dl
                .element_shapes
                .iter()
                .filter(|shape| matches!(shape.kind, ElementKind::Tie | ElementKind::Slur))
                .filter_map(|shape| shape.bbox(&dl.commands).map(|bbox| (bbox, shape)))
                .collect(),
        }
    }

    pub(in crate::layout) fn shift(
        &self,
        boxes: &[BoundingBox],
        clearance: f64,
        below: bool,
    ) -> f64 {
        let mut total = 0.0;
        for _ in 0..8 {
            let shifted: Vec<_> = boxes
                .iter()
                .map(|bbox| BoundingBox::new(bbox.x, bbox.y + total, bbox.width, bbox.height))
                .collect();
            let bands: Vec<_> = shifted
                .iter()
                .map(|bbox| {
                    let top = bbox.y - clearance;
                    let bottom = bbox.y + bbox.height + clearance;
                    self.curves
                        .iter()
                        .filter(|(bounds, _)| {
                            bounds.y <= bottom
                                && bounds.y + bounds.height >= top
                                && bounds.x <= bbox.x + bbox.width
                                && bounds.x + bounds.width >= bbox.x
                        })
                        .filter_map(|(_, shape)| {
                            shape.span_extent(self.commands, bbox.x, bbox.x + bbox.width)
                        })
                        .collect()
                })
                .collect();
            let amount = outward_shift(&shifted, &bands, clearance, below);
            if amount <= f64::EPSILON {
                break;
            }
            total += if below { amount } else { -amount };
        }
        total
    }
}

type CubicCurve = [(f64, f64); 4];

/// Outer and inner contours of every tie in the staff range.
fn tie_curves(dl: &DisplayList, start: usize) -> Vec<(CubicCurve, CubicCurve)> {
    (start..dl.commands.len())
        .filter(|&idx| {
            dl.element_ids
                .get(idx)
                .and_then(Option::as_deref)
                .is_some_and(|id| id.starts_with("tie/"))
        })
        .filter_map(|idx| match dl.commands[idx] {
            RenderCommand::DrawFilledBezier {
                x1,
                y1,
                x2,
                y2,
                ocx1,
                ocy1,
                ocx2,
                ocy2,
                icx1,
                icy1,
                icx2,
                icy2,
                ..
            } => Some((
                [(x1, y1), (ocx1, ocy1), (ocx2, ocy2), (x2, y2)],
                [(x1, y1), (icx1, icy1), (icx2, icy2), (x2, y2)],
            )),
            _ => None,
        })
        .collect()
}

/// Vertical `(upper, lower)` ink extent of each curve overlapping `[left, right]`.
fn curve_bands(
    slurs: &[SlurGeometry],
    ties: &[(CubicCurve, CubicCurve)],
    left: f64,
    right: f64,
) -> Vec<(f64, f64)> {
    let slur_bands = slurs.iter().filter_map(|slur| {
        let xs = [slur.p0_x, slur.p1_x, slur.p2_x, slur.p3_x];
        if xs.into_iter().fold(f64::INFINITY, f64::min) > right
            || xs.into_iter().fold(f64::NEG_INFINITY, f64::max) < left
        {
            return None;
        }
        Some((
            slur_upper_edge_over_span(slur, left, right)?,
            slur_lower_edge_over_span(slur, left, right)?,
        ))
    });
    let tie_bands = ties.iter().filter_map(|(outer, inner)| {
        let xs = outer.iter().chain(inner).map(|point| point.0);
        if xs.clone().fold(f64::INFINITY, f64::min) > right
            || xs.fold(f64::NEG_INFINITY, f64::max) < left
        {
            return None;
        }
        let upper = [outer, inner]
            .into_iter()
            .filter_map(|c| tie_upper_edge_over_span(c[0], c[1], c[2], c[3], left, right))
            .min_by(f64::total_cmp)?;
        let lower = [outer, inner]
            .into_iter()
            .filter_map(|c| tie_lower_edge_over_span(c[0], c[1], c[2], c[3], left, right))
            .max_by(f64::total_cmp)?;
        Some((upper, lower))
    });
    slur_bands.chain(tie_bands).collect()
}

fn collect_outside_marks(dl: &DisplayList, start: usize) -> Vec<OutsideMark> {
    let mut marks = Vec::new();
    let mut trill_commands: HashMap<&str, Vec<usize>> = HashMap::new();
    let mut trill_order: Vec<&str> = Vec::new();
    let mut line_commands: Vec<(&str, usize)> = Vec::new();
    let mut attached_lines = HashSet::new();
    for idx in start..dl.commands.len() {
        let id = dl.element_ids.get(idx).and_then(Option::as_deref);
        if let Some(id) = id.filter(|id| id.ends_with(TRILL_SUFFIX)) {
            let commands = trill_commands.entry(id).or_default();
            if commands.is_empty() {
                trill_order.push(id);
            }
            commands.push(idx);
            continue;
        }
        if let Some(id) = id.filter(|id| id.starts_with(TRILL_LINE_PREFIX)) {
            line_commands.push((id, idx));
            continue;
        }
        let RenderCommand::DrawGlyph { codepoint, .. } = &dl.commands[idx] else {
            continue;
        };
        if let Some(is_below) = fermata_side(*codepoint) {
            marks.push(OutsideMark {
                commands: vec![idx],
                owned_ids: Vec::new(),
                is_below,
            });
        }
    }
    for trill_id in trill_order {
        let mut commands = trill_commands.remove(trill_id).unwrap_or_default();
        let has_symbol = commands.iter().any(|&idx| {
            matches!(
                dl.commands[idx],
                RenderCommand::DrawGlyph {
                    codepoint: smufl::ORNAMENT_TRILL,
                    ..
                }
            )
        });
        let mut owned_ids = has_symbol
            .then(|| trill_id.to_string())
            .into_iter()
            .collect::<Vec<_>>();
        // Extension ids are `trill-line/{source event suffix}/{target}`.
        let suffix = trill_id
            .strip_suffix(TRILL_SUFFIX)
            .and_then(|base| base.rsplit('/').next())
            .unwrap_or_default();
        let line_prefix = format!("{TRILL_LINE_PREFIX}{suffix}/");
        for &(line_id, idx) in &line_commands {
            if line_id.starts_with(&line_prefix) {
                commands.push(idx);
                attached_lines.insert(line_id);
                if !owned_ids.iter().any(|id| id == line_id) {
                    owned_ids.push(line_id.to_string());
                }
            }
        }
        if commands.is_empty() {
            continue;
        }
        marks.push(OutsideMark {
            commands,
            owned_ids,
            is_below: false,
        });
    }
    let mut orphan_lines: HashMap<&str, Vec<usize>> = HashMap::new();
    let mut orphan_order = Vec::new();
    for &(line_id, idx) in &line_commands {
        if attached_lines.contains(line_id) {
            continue;
        }
        if !orphan_lines.contains_key(line_id) {
            orphan_order.push(line_id);
        }
        orphan_lines.entry(line_id).or_default().push(idx);
    }
    for line_id in orphan_order {
        marks.push(OutsideMark {
            commands: orphan_lines.remove(line_id).unwrap_or_default(),
            owned_ids: vec![line_id.to_string()],
            is_below: false,
        });
    }
    marks
}

fn fermata_side(codepoint: u32) -> Option<bool> {
    match codepoint {
        smufl::FERMATA_BELOW
        | smufl::FERMATA_VERY_SHORT_BELOW
        | smufl::FERMATA_SHORT_BELOW
        | smufl::FERMATA_LONG_BELOW
        | smufl::FERMATA_VERY_LONG_BELOW
        | smufl::FERMATA_LONG_HENZE_BELOW
        | smufl::FERMATA_SHORT_HENZE_BELOW => Some(true),
        smufl::FERMATA_ABOVE
        | smufl::FERMATA_VERY_SHORT_ABOVE
        | smufl::FERMATA_SHORT_ABOVE
        | smufl::FERMATA_LONG_ABOVE
        | smufl::FERMATA_VERY_LONG_ABOVE
        | smufl::FERMATA_LONG_HENZE_ABOVE
        | smufl::FERMATA_SHORT_HENZE_ABOVE => Some(false),
        _ => None,
    }
}

fn shift_mark(dl: &mut DisplayList, mark: &OutsideMark, dy: f64) {
    let mut moved: Vec<(String, BoundingBox)> = Vec::new();
    for &idx in &mark.commands {
        let original = dl.commands[idx].bbox();
        if let RenderCommand::DrawGlyph { y, .. } = &mut dl.commands[idx] {
            *y += dy;
        }
        if let (Some(id), Some(original)) =
            (dl.element_ids.get(idx).and_then(Option::as_ref), original)
        {
            moved.push((id.clone(), original));
        }
    }
    for element_bbox in &mut dl.element_bboxes {
        let owned = mark.owned_ids.contains(&element_bbox.element_id);
        let matches_command = moved
            .iter()
            .any(|(id, bbox)| *id == element_bbox.element_id && *bbox == element_bbox.bbox);
        if owned || matches_command {
            element_bbox.bbox.y += dy;
        }
    }
    for shape in &mut dl.element_shapes {
        if !mark.owned_ids.contains(&shape.element_id) {
            continue;
        }
        if let ShapeGeom::Rect { bbox } = &mut shape.geom {
            bbox.y += dy;
        }
    }
    // Command-backed ElementShapes follow their commands automatically.
}
