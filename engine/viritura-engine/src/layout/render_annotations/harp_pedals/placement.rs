use super::super::{dynamics, expressions, substrate_obstacles, text_content};
use crate::layout::{element_id, text_styles::FontFamily, LayoutConfig, MeasureLayout};
use crate::model::{
    DynamicGroupType, HarpPedalDisplay, HarpPedalSetting, MultiStaffPlacement, TextExpression,
};
use crate::render::{BoundingBox, DisplayList};
use std::collections::HashMap;

#[derive(Clone, Copy)]
enum Lane {
    Above(f64),
    Below(f64),
    Between(f64),
}

impl Lane {
    fn matches(self, other: Self) -> bool {
        match (self, other) {
            (Self::Above(a), Self::Above(b))
            | (Self::Below(a), Self::Below(b))
            | (Self::Between(a), Self::Between(b)) => (a - b).abs() < 0.01,
            _ => false,
        }
    }
}

struct PedalDynamic {
    part: usize,
    measure: usize,
    fraction: (u32, u32),
    lane: Lane,
    bbox: BoundingBox,
}

/// Diagrams are system-wide dependents: a between-staves diagram can share
/// its lane with a dynamic attached to either adjoining staff. Emit outside
/// retained staff layers so changing that dynamic cannot replay stale pedals.
pub(in crate::layout) fn render_harp_pedal_diagrams(
    dl: &mut DisplayList,
    staves: &[(&[MeasureLayout], f64)],
    config: &LayoutConfig,
    command_start: usize,
) {
    if !staves.iter().any(|(layouts, _)| {
        layouts.iter().any(|ml| {
            ml.resolved
                .part
                .harp_pedals
                .iter()
                .flatten()
                .any(is_diagram)
        })
    }) {
        return;
    }
    let sp = config.sp;
    let mut source_offsets: HashMap<usize, Vec<f64>> = HashMap::new();
    for (layouts, y) in staves {
        if let Some(ml) = layouts.first() {
            source_offsets.entry(ml.part_index).or_default().push(*y);
        }
    }
    for offsets in source_offsets.values_mut() {
        offsets.sort_by(f64::total_cmp);
        offsets.dedup_by(|a, b| (*a - *b).abs() < 0.01);
    }
    let dynamics = collect_dynamics(dl, staves, &source_offsets, sp);
    for (layouts, staff_y) in staves {
        for ml in *layouts {
            if !ml
                .resolved
                .part
                .harp_pedals
                .iter()
                .flatten()
                .any(is_diagram)
            {
                continue;
            }
            let prefixes: Vec<_> = ml
                .voice_layouts
                .iter()
                .map(|voice| {
                    element_id::event(
                        voice.part_index_override.unwrap_or(ml.part_index),
                        ml.resolved.index,
                        voice.seq_index_override.unwrap_or(voice.voice_index),
                        "",
                    )
                })
                .collect();
            let ids: Vec<_> = dl.element_ids[command_start..]
                .iter()
                .map(|id| {
                    id.as_ref()
                        .filter(|id| prefixes.iter().any(|prefix| id.starts_with(prefix)))
                        .cloned()
                })
                .collect();
            let above_boxes = substrate_obstacles::collect_above_glyph_boxes(
                &dl.commands[command_start..],
                &ids,
                *staff_y,
            );
            let offsets = source_offsets.get(&ml.part_index).map(Vec::as_slice);
            for setting in ml
                .resolved
                .part
                .harp_pedals
                .iter()
                .flatten()
                .filter(|s| is_diagram(s))
            {
                let expression = placed_diagram(ml, setting, *staff_y, sp, offsets, &dynamics);
                expressions::render_expressions(
                    dl,
                    ml,
                    *staff_y,
                    sp,
                    config,
                    &above_boxes,
                    &[],
                    offsets,
                    Some(&source_offsets),
                    &[expression],
                );
            }
        }
    }
}

fn placed_diagram(
    ml: &MeasureLayout,
    setting: &HarpPedalSetting,
    staff_y: f64,
    sp: f64,
    offsets: Option<&[f64]>,
    dynamics: &[PedalDynamic],
) -> (TextExpression, String, Option<f64>) {
    let (mut expr, id, baseline_offset) = super::diagram_expression(setting);
    let (anchor, _) = expressions::expression_anchor(ml, &expr, sp);
    let width = text_content::content_width(&expr.text, 2.0 * sp, FontFamily::Serif, false);
    let center = if matches!(
        setting.placement,
        None | Some(MultiStaffPlacement::Auto | MultiStaffPlacement::Between)
    ) {
        dynamics::grand_staff_gap_center(staff_y, sp, offsets)
    } else {
        None
    };
    let lane = center.map_or_else(
        || {
            if setting.placement == Some(MultiStaffPlacement::Above) {
                Lane::Above(staff_y)
            } else {
                Lane::Below(staff_y)
            }
        },
        Lane::Between,
    );
    let [offset_x, offset_y] = setting.manual_offset.unwrap_or([0.0, 0.0]);
    let mut x = anchor + offset_x * sp;
    if setting.avoid_collisions.unwrap_or(true) {
        for dynamic in dynamics {
            if dynamic.part == ml.part_index
                && dynamic.measure == ml.resolved.index
                && lane.matches(dynamic.lane)
                && same_position(setting.position.fraction, dynamic.fraction)
                && x < dynamic.bbox.x + dynamic.bbox.width + 0.5 * sp
                && x + width > dynamic.bbox.x - 0.5 * sp
            {
                x = dynamic.bbox.x + dynamic.bbox.width + 0.5 * sp;
            }
        }
        if x + width > ml.x + ml.width {
            expr.placement = Some(MultiStaffPlacement::Above);
            x = anchor + offset_x * sp;
        }
    }
    expr.manual_offset = Some([(x - anchor) / sp, offset_y]);
    (expr, id, baseline_offset)
}

fn is_diagram(setting: &HarpPedalSetting) -> bool {
    matches!(setting.display, None | Some(HarpPedalDisplay::Diagram))
}

fn same_position(a: (u32, u32), b: (u32, u32)) -> bool {
    u64::from(a.0) * u64::from(b.1) == u64::from(b.0) * u64::from(a.1)
}

fn collect_dynamics(
    dl: &DisplayList,
    staves: &[(&[MeasureLayout], f64)],
    offsets: &HashMap<usize, Vec<f64>>,
    sp: f64,
) -> Vec<PedalDynamic> {
    let mut result = Vec::new();
    for (layouts, staff_y) in staves {
        for ml in *layouts {
            for dynamic in ml.resolved.part.dynamics.iter().flatten() {
                if dynamic.group_type != DynamicGroupType::Immediate
                    || dynamic.prefix.as_ref().is_some_and(|text| !text.is_empty())
                    || dynamic.suffix.as_ref().is_some_and(|text| !text.is_empty())
                {
                    continue;
                }
                let part = dynamic.source_part_index.unwrap_or(ml.part_index);
                let id = element_id::dynamic(part, ml.resolved.index, &dynamic.id);
                let Some(bounds) = dl
                    .element_bboxes
                    .iter()
                    .rev()
                    .find(|bounds| bounds.element_id == id)
                else {
                    continue;
                };
                let staff_offsets = offsets.get(&part).map(Vec::as_slice);
                let lane = dynamics::grand_staff_between_y(
                    *staff_y,
                    sp,
                    staff_offsets,
                    Some(offsets),
                    dynamic,
                )
                .map_or_else(
                    || {
                        if dynamics::dynamic_places_above_on_staff(
                            ml,
                            dynamic,
                            *staff_y,
                            sp,
                            staff_offsets,
                            Some(offsets),
                        ) {
                            Lane::Above(*staff_y)
                        } else {
                            Lane::Below(*staff_y)
                        }
                    },
                    Lane::Between,
                );
                result.push(PedalDynamic {
                    part,
                    measure: ml.resolved.index,
                    fraction: dynamic.position.fraction,
                    lane,
                    bbox: bounds.bbox.clone(),
                });
            }
        }
    }
    result
}
