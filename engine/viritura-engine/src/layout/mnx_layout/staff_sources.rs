use super::super::full_score::FlatStaff;
use crate::render::MeasureBounds;
use std::collections::HashMap;

pub(super) fn shared_lane_staff_offsets(
    flat_staves: &[FlatStaff],
    staff_y_offsets: &[f64],
    part_index: usize,
    staff_index: usize,
) -> Vec<f64> {
    let belongs_to_part = |staff: &FlatStaff| {
        staff
            .sources
            .iter()
            .any(|source| source.part_index == part_index)
    };
    if !flat_staves.get(staff_index).is_some_and(belongs_to_part) {
        return Vec::new();
    }
    let mut first = staff_index;
    while first > 0 && belongs_to_part(&flat_staves[first - 1]) {
        first -= 1;
    }
    let mut end = staff_index + 1;
    while end < flat_staves.len() && belongs_to_part(&flat_staves[end]) {
        end += 1;
    }
    staff_y_offsets[first..end].to_vec()
}

pub(super) fn shares_part(left: &FlatStaff, right: &FlatStaff) -> bool {
    left.sources.iter().any(|source| {
        right
            .sources
            .iter()
            .any(|other| other.part_index == source.part_index)
    })
}

pub(super) fn assign_measure_sources(
    bounds: &mut [MeasureBounds],
    score: &crate::model::Score,
    staff: Option<&FlatStaff>,
    measure_staves: Option<&HashMap<usize, &FlatStaff>>,
) {
    for bounds in bounds {
        let Some(staff) = measure_staves
            .and_then(|staves| staves.get(&bounds.index).copied())
            .or(staff)
        else {
            continue;
        };
        if let Some(source) = staff.sources.first() {
            bounds.part_index = source.part_index;
            bounds.part_id = score.stable_part_id(source.part_index);
        }
        bounds.source_part_indices.clear();
        for source in &staff.sources {
            if !bounds.source_part_indices.contains(&source.part_index) {
                bounds.source_part_indices.push(source.part_index);
            }
        }
        if bounds.source_part_indices.len() == 1 {
            bounds.source_part_indices.clear();
        }
    }
}
