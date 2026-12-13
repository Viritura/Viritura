use super::{collect_gated_boxes, marking_extent, shift_marking};
use crate::layout::config::LayoutConfig;
use crate::layout::dependent_stacking::{resolve_stacking, StackBox, StackSide};
use crate::layout::{element_id, types::MeasureLayout};
use crate::render::{BoundingBox, DisplayList, ElementKind, RenderCommand};
use std::collections::HashMap;

pub(in crate::layout) fn inline_dynamic_expressions(
    dl: &DisplayList,
    layouts: &[MeasureLayout],
    command_start: usize,
    dynamic_eid: &str,
    baseline: f64,
) -> Vec<String> {
    let mut riders = Vec::new();
    for layout in layouts {
        let Some(dynamic) = layout
            .resolved
            .part
            .dynamics
            .iter()
            .flatten()
            .find(|dynamic| {
                element_id::dynamic(
                    dynamic.source_part_index.unwrap_or(layout.part_index),
                    layout.resolved.index,
                    &dynamic.id,
                ) == dynamic_eid
            })
        else {
            continue;
        };
        for (index, expression) in layout
            .resolved
            .part
            .expressions
            .iter()
            .flatten()
            .enumerate()
        {
            if expression.avoid_collisions == Some(false)
                || expression
                    .voice
                    .as_ref()
                    .zip(dynamic.voice.as_ref())
                    .is_some_and(|(a, b)| a != b)
                || expression
                    .manual_offset
                    .is_some_and(|offset| offset != [0.0, 0.0])
                || (expression.position.beats() - dynamic.position.beats()).abs() >= 0.01
            {
                continue;
            }
            let eid = element_id::text_expression(
                expression,
                layout.part_index,
                layout.resolved.index,
                index,
            );
            if dl.commands.iter().zip(&dl.element_ids).skip(command_start).any(|(command, id)| {
                id.as_deref() == Some(eid.as_str())
                    && matches!(command, RenderCommand::DrawText { y, .. } if (y - baseline).abs() < 1e-6)
            }) {
                riders.push(eid);
            }
        }
    }
    riders
}

pub(in crate::layout) fn resolve_dynamic_group_shifts(
    dl: &DisplayList,
    shifts: &mut HashMap<String, f64>,
    sp: f64,
) {
    if dl.dynamic_ink_groups.is_empty() {
        return;
    }
    let field = super::MarkingCurveField::new(dl, 0);
    let mut bounds: HashMap<&str, Vec<BoundingBox>> = HashMap::new();
    for shape in &dl.element_shapes {
        if let Some(bbox) = shape.bbox(&dl.commands) {
            bounds.entry(&shape.element_id).or_default().push(bbox);
        }
    }
    for group in &dl.dynamic_ink_groups {
        let outward = if group.below { f64::max } else { f64::min };
        let mut dy = group
            .ids
            .iter()
            .filter_map(|id| shifts.get(id).copied())
            .fold(0.0, outward);
        let boxes: Vec<_> = group
            .ids
            .iter()
            .flat_map(|id| {
                bounds
                    .get(id.as_str())
                    .into_iter()
                    .flatten()
                    .map(|bbox| BoundingBox::new(bbox.x, bbox.y + dy, bbox.width, bbox.height))
            })
            .collect();
        dy += field.shift(&boxes, 0.5 * sp, group.below);
        if dy.abs() > 0.001 {
            for id in &group.ids {
                shifts.insert(id.clone(), dy);
            }
        }
    }
}

pub(in crate::layout) struct DynamicLane<'a> {
    pub layouts: &'a [MeasureLayout],
    pub left: f64,
    pub right: f64,
    pub y: f64,
    pub opening: f64,
    pub above: bool,
    pub staff_y: f64,
    pub dynamics: &'a HashMap<String, f64>,
}

pub(in crate::layout) fn placed_dynamic_midline(
    dl: &DisplayList,
    command_start: usize,
    element_id: &str,
    sp: f64,
) -> Option<f64> {
    dl.commands
        .iter()
        .enumerate()
        .skip(command_start)
        .find_map(|(index, command)| match command {
            RenderCommand::DrawGlyph { y, codepoint, .. }
                if (0xE520..=0xE54F).contains(codepoint)
                    && dl.element_ids.get(index).and_then(Option::as_deref) == Some(element_id) =>
            {
                Some(y - 0.5 * sp)
            }
            _ => None,
        })
}

pub(in crate::layout) fn clear_tuplet_lane(
    dl: &mut DisplayList,
    command_start: usize,
    lane: DynamicLane<'_>,
    config: &LayoutConfig,
) -> (f64, bool) {
    let riders: HashMap<_, _> = lane
        .dynamics
        .iter()
        .map(|(id, midline)| {
            (
                id,
                inline_dynamic_expressions(
                    dl,
                    lane.layouts,
                    command_start,
                    id,
                    midline + 0.5 * config.sp,
                ),
            )
        })
        .collect();
    let mut bounds = BoundingBox::new(
        lane.left.min(lane.right),
        lane.y - lane.opening,
        (lane.right - lane.left).abs(),
        lane.opening * 2.0,
    );
    for (id, midline) in lane.dynamics {
        for member in std::iter::once(id).chain(riders[id].iter()) {
            if let Some((left, right, top, bottom)) = marking_extent(dl, command_start, member) {
                bounds = bounds.union(&BoundingBox::new(
                    left,
                    top + lane.y - midline,
                    right - left,
                    bottom - top,
                ));
            }
        }
    }
    let side = if lane.above {
        StackSide::Above
    } else {
        StackSide::Below
    };
    let metrics = config.placement.resolve(ElementKind::Dynamic);
    let mut boxes = vec![StackBox {
        x0: bounds.x,
        x1: bounds.x + bounds.width,
        y_top: bounds.y,
        y_bottom: bounds.y + bounds.height,
        stack_gap: metrics.padding.vertical * config.sp,
        side_bearing: metrics.padding.horizontal * config.sp,
        stack_rank: metrics.stack_rank,
        side,
        pinned: false,
    }];
    for tuplet in collect_gated_boxes(dl, command_start, "/tuplet") {
        if ((tuplet.top + tuplet.bottom) * 0.5 < lane.staff_y + 2.0 * config.sp) != lane.above {
            continue;
        }
        boxes.push(StackBox {
            x0: tuplet.left,
            x1: tuplet.right,
            y_top: tuplet.top,
            y_bottom: tuplet.bottom,
            stack_gap: 0.0,
            side_bearing: 0.0,
            stack_rank: 0,
            side,
            pinned: true,
        });
    }
    if boxes.len() == 1 {
        return (lane.y, false);
    }
    let dy = resolve_stacking(&boxes)[0];
    let y = lane.y + dy;
    let mut moved = false;
    for (id, midline) in lane.dynamics {
        if (midline - y).abs() > 1e-6 {
            for member in std::iter::once(id).chain(riders[id].iter()) {
                shift_marking(dl, command_start, member, midline - y);
            }
            moved = true;
        }
    }
    (y, moved)
}
