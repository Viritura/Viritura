use super::super::config::LayoutConfig;
use super::super::full_score::FlatStaff;
use super::super::slurs::{GlobalSlurEvent, SystemSlurBounds};
use super::super::ties::GlobalTieNote;
use super::super::types::MeasureLayout;
use std::collections::HashMap;

/// Collect cross-system curve events and per-staff bounds without rendering.
#[allow(clippy::too_many_arguments)] // collection boundary: system geometry and outputs are independent inputs
pub(super) fn collect_system_slur_data(
    all_staff_layouts: &[Vec<MeasureLayout>],
    flat_staves: &[FlatStaff],
    staff_y_offsets: &[f64],
    margin_left: f64,
    sp: f64,
    config: &LayoutConfig,
    system_index: usize,
    slur_bounds: &mut HashMap<(usize, usize, usize), SystemSlurBounds>,
    global_slur_events: &mut Vec<GlobalSlurEvent>,
    global_tie_notes: &mut Vec<GlobalTieNote>,
) {
    for (route, measure_layouts) in
        system_staff_routes(flat_staves, all_staff_layouts.len(), system_index)
            .zip(all_staff_layouts)
    {
        let right_x = measure_layouts
            .last()
            .map_or(margin_left, |layout| layout.x + layout.width);
        super::super::cross_system::collect_staff_spanner_endpoints(
            measure_layouts,
            staff_y_offsets,
            sp,
            config,
            route,
            SystemSlurBounds::from_measure_layouts(measure_layouts, margin_left, right_x, sp),
            slur_bounds,
            global_slur_events,
            global_tie_notes,
        );
    }
}

/// The `(system, part, staff)` key of each staff's slur bounds in a system.
pub(super) fn system_staff_routes(
    flat_staves: &[FlatStaff],
    staff_count: usize,
    system_index: usize,
) -> impl Iterator<Item = (usize, usize, usize)> + '_ {
    (0..staff_count).map(move |staff_index| {
        let part_index = flat_staves
            .get(staff_index)
            .and_then(|staff| staff.sources.first())
            .map_or(staff_index, |source| source.part_index);
        (system_index, part_index, staff_index)
    })
}
