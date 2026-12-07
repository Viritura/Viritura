//! Final staff ink used by page fitting, including dependent collision flow.

use super::super::config::LayoutConfig;
use super::super::full_score::{FlatStaff, GroupRange};
use super::super::page::vertical_ink_extent;
use super::super::render_annotations::substrate_obstacles::text_command_bbox;
use super::super::render_annotations::{
    between_lane_element_ids, has_multiple_number_locations, number_ink_boxes, number_location_key,
    reserves_number_ink, BarNumberRowPositions, FixedAboveInkBox,
};
use super::super::types::MeasureLayout;
use super::shared::render_system_staff_content;
use crate::model::Score;
use crate::render::{BoundingBox, DisplayList, RenderCommand};

pub(super) fn number_ink_bounds(
    layouts: &[Vec<&MeasureLayout>],
    staves: &[FlatStaff],
    offsets: &[f64],
    score: &Score,
    config: &LayoutConfig,
    staff: usize,
    groups: &[GroupRange],
) -> Option<BoundingBox> {
    if !reserves_number_ink(&config.bar_numbers) {
        return None;
    }
    let source = staves.get(staff)?.sources.first()?;
    let shared =
        super::staff_sources::shared_lane_staff_offsets(staves, offsets, source.part_index, staff);
    let lane =
        super::super::render_measure::shared_staff_lane(offsets[staff], config.sp, Some(&shared));
    if !has_multiple_number_locations(&config.bar_numbers)
        && !super::super::render_measure::should_render_ordinary_measure_number(
            &lane,
            Some(staff),
            offsets[staff],
            Some(offsets),
            Some(&shared),
            config,
        )
    {
        return None;
    }
    let ink = render_single_staff_ink(layouts, staves, offsets, score, config, staff, groups, &[]);
    number_ink_boxes(&ink)
        .cloned()
        .reduce(|bounds, next| bounds.union(&next))
}

#[allow(clippy::too_many_arguments)] // Row positions reuse the same scratch staff and group context as ink reservations.
pub(super) fn number_row_positions(
    layouts: &[Vec<&MeasureLayout>],
    staves: &[FlatStaff],
    offsets: &[f64],
    score: &Score,
    config: &LayoutConfig,
    staff: usize,
    groups: &[GroupRange],
) -> BarNumberRowPositions {
    let ink = render_single_staff_ink(layouts, staves, offsets, score, config, staff, groups, &[]);
    let mut rows = BarNumberRowPositions::default();
    for element in ink
        .element_bboxes
        .iter()
        .filter(|element| element.element_id.ends_with("/bar-number-staff"))
    {
        let above = if has_multiple_number_locations(&config.bar_numbers) {
            element
                .element_id
                .contains(&format!("/{}/", number_location_key(staff, true)))
        } else {
            config.bar_numbers.placement == Some(crate::model::BarNumberPlacement::AboveSystem)
        };
        let center = element.bbox.y + element.bbox.height * 0.5;
        if above {
            rows.above = Some(center);
        } else {
            rows.below = Some(center);
        }
    }
    rows
}

pub(super) fn staff_above_protrusion(
    layouts: &[Vec<&MeasureLayout>],
    staves: &[FlatStaff],
    offsets: &[f64],
    score: &Score,
    config: &LayoutConfig,
    staff: usize,
    groups: &[GroupRange],
) -> f64 {
    let foreign =
        super::cross_staff_ink::foreign_above_ink(layouts, staves, offsets, score, config, groups);
    let ink = render_single_staff_ink(
        layouts,
        staves,
        offsets,
        score,
        config,
        staff,
        groups,
        &foreign[staff],
    );
    let lane_ids = shared_lane_element_ids(layouts, staves, config, staff);
    ink.commands
        .iter()
        .zip(ink.element_ids.iter().chain(std::iter::repeat(&None)))
        .filter(|(_, id)| !id.as_ref().is_some_and(|id| is_lane_element(id, &lane_ids)))
        .filter_map(|(command, _)| vertical_ink_extent(command))
        .chain(
            ink.element_bboxes
                .iter()
                .filter(|element| element.element_id.ends_with("/bar-number-staff"))
                .map(|element| (element.bbox.y, element.bbox.y + element.bbox.height)),
        )
        .map(|(top, _)| offsets[staff] - top)
        .fold(0.0_f64, f64::max)
}

/// Markings in the inter-staff lane shared with the staff above. Staff
/// placement reserves that lane on its own, so counting their ink as this
/// staff's upward protrusion would reserve the same space twice.
fn shared_lane_element_ids(
    layouts: &[Vec<&MeasureLayout>],
    staves: &[FlatStaff],
    config: &LayoutConfig,
    staff: usize,
) -> Vec<String> {
    let part_of = |index: usize| {
        staves
            .get(index)
            .and_then(|flat| flat.sources.first())
            .map(|source| source.part_index)
    };
    if staff == 0 || part_of(staff).is_none() || part_of(staff) != part_of(staff - 1) {
        return Vec::new();
    }
    layouts
        .get(staff)
        .into_iter()
        .flatten()
        .flat_map(|measure| between_lane_element_ids(measure, config))
        .collect()
}

fn is_lane_element(id: &str, lane_ids: &[String]) -> bool {
    lane_ids.iter().any(|lane| {
        id.strip_prefix(lane.as_str())
            .is_some_and(|rest| rest.is_empty() || rest.starts_with('/'))
    })
}

#[allow(clippy::too_many_arguments)] // Scratch staff renders need the full staff context plus sibling obstacles.
pub(super) fn render_single_staff_ink(
    layouts: &[Vec<&MeasureLayout>],
    staves: &[FlatStaff],
    offsets: &[f64],
    score: &Score,
    config: &LayoutConfig,
    staff: usize,
    groups: &[GroupRange],
    external_fixed_ink_boxes: &[FixedAboveInkBox],
) -> DisplayList {
    // The staff renderer reads only its own staff's measures; the clef-change
    // set is the one input spanning every staff, so only `staff` is cloned.
    let clefs = super::super::render_measure::clef_change_measure_set_from_layouts(layouts);
    let layouts: Vec<Vec<MeasureLayout>> = layouts
        .iter()
        .enumerate()
        .map(|(index, measures)| {
            if index == staff {
                measures.iter().map(|measure| (*measure).clone()).collect()
            } else {
                Vec::new()
            }
        })
        .collect();
    let mut scratch = DisplayList::new(0.0, 0.0);
    render_system_staff_content(
        &mut scratch,
        &layouts,
        staves,
        None,
        offsets,
        score,
        None,
        config.sp,
        config,
        0,
        2,
        false,
        0,
        &clefs,
        None,
        staff,
        &mut Vec::new(),
        None,
        groups,
        external_fixed_ink_boxes,
    );
    scratch
}

pub(super) fn outer_extents(
    layouts: &[Vec<MeasureLayout>],
    staves: &[FlatStaff],
    offsets: &[f64],
    score: &Score,
    config: &LayoutConfig,
    groups: &[GroupRange],
) -> (f64, f64) {
    let Some((&first_y, &last_y)) = offsets.first().zip(offsets.last()) else {
        return (0.0, 0.0);
    };
    let ink = render_staff_ink(layouts, staves, offsets, score, config, groups);
    let extents = ink.commands.iter().filter_map(vertical_ink_extent).chain(
        ink.element_bboxes
            .iter()
            .filter(|element| element.element_id.ends_with("/bar-number-staff"))
            .map(|element| (element.bbox.y, element.bbox.y + element.bbox.height)),
    );
    extents.fold((0.0_f64, 0.0_f64), |(above, below), (top, bottom)| {
        (
            above.max(first_y - top),
            below.max(bottom - last_y - 4.0 * config.sp),
        )
    })
}

/// Outer extents credited to each measure of the system: every painted
/// command counts toward all measures its horizontal span overlaps, so ink
/// that only arises across measures (long slurs, hairpins, stacked text)
/// stays attached to the measures it covers when the system is recombined.
pub(super) fn measure_outer_extents(
    layouts: &[Vec<MeasureLayout>],
    staves: &[FlatStaff],
    offsets: &[f64],
    score: &Score,
    config: &LayoutConfig,
    groups: &[GroupRange],
) -> Vec<(f64, f64)> {
    let Some(((&first_y, &last_y), top_staff)) =
        offsets.first().zip(offsets.last()).zip(layouts.first())
    else {
        return Vec::new();
    };
    let spans: Vec<(f64, f64)> = top_staff
        .iter()
        .map(|measure| (measure.x, measure.x + measure.width))
        .collect();
    let mut extents = vec![(0.0_f64, 0.0_f64); spans.len()];
    let Some(last_index) = spans.len().checked_sub(1) else {
        return extents;
    };
    let ink = render_staff_ink(layouts, staves, offsets, score, config, groups);
    for command in &ink.commands {
        let Some((top, bottom)) = vertical_ink_extent(command) else {
            continue;
        };
        let (above, below) = (first_y - top, bottom - last_y - 4.0 * config.sp);
        let (left, right) = horizontal_extent(command).unwrap_or((f64::MIN, f64::MAX));
        let mut covered = spans
            .iter()
            .enumerate()
            .filter(|(_, (start, end))| left <= *end && right >= *start)
            .map(|(index, _)| index)
            .peekable();
        // Ink beyond the measure frame (system brace, overhanging text)
        // belongs to the nearest measure.
        let fallback =
            (covered.peek().is_none()).then(|| if right < spans[0].0 { 0 } else { last_index });
        for index in covered.chain(fallback) {
            let extent = &mut extents[index];
            *extent = (extent.0.max(above), extent.1.max(below));
        }
    }
    extents
}

fn horizontal_extent(command: &RenderCommand) -> Option<(f64, f64)> {
    command
        .bbox()
        .or_else(|| text_command_bbox(command))
        .map(|bounds| (bounds.x, bounds.x + bounds.width))
}

fn render_staff_ink(
    layouts: &[Vec<MeasureLayout>],
    staves: &[FlatStaff],
    offsets: &[f64],
    score: &Score,
    config: &LayoutConfig,
    groups: &[GroupRange],
) -> DisplayList {
    let clef_changes = super::super::render_measure::clef_change_measure_set_from_layouts(layouts);
    let mut scratch = DisplayList::new(0.0, 0.0);
    let mut accidentals = Vec::new();
    let foreign =
        super::cross_staff_ink::foreign_above_ink(layouts, staves, offsets, score, config, groups);
    for (staff, foreign) in foreign.iter().enumerate() {
        render_system_staff_content(
            &mut scratch,
            layouts,
            staves,
            None,
            offsets,
            score,
            None,
            config.sp,
            config,
            0,
            2,
            false,
            0,
            &clef_changes,
            None,
            staff,
            &mut accidentals,
            None,
            groups,
            foreign,
        );
    }
    let staff_layouts: Vec<_> = layouts
        .iter()
        .zip(offsets)
        .map(|(layouts, y)| (layouts.as_slice(), *y))
        .collect();
    super::super::render_annotations::render_harp_pedal_diagrams(
        &mut scratch,
        &staff_layouts,
        config,
        0,
    );
    scratch
}
