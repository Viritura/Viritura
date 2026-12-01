use super::super::cache::{RetainedSegment, SystemPlacement};
use super::super::slurs::{
    append_cross_system_dependencies, apply_cross_system_dependent_shifts, GlobalSlurEvent,
};
use crate::model::Score;
use crate::render::DisplayList;
use std::collections::HashMap;
use std::sync::Arc;

pub(super) fn append_postpass_context(
    display_list: &mut DisplayList,
    score: &Score,
    events: &[GlobalSlurEvent],
    cached_overlay: Option<&DisplayList>,
    placements: &[SystemPlacement],
    order: &[u64],
    retained: &HashMap<u64, RetainedSegment>,
) {
    let slurs = cached_overlay.map_or_else(
        || events.iter().any(|event| !event.slurs.is_empty()),
        |overlay| !overlay.slur_geometries.is_empty(),
    );
    let pedals = cached_overlay.is_none()
        && score.parts.iter().any(|part| {
            part.measures.iter().any(|measure| {
                measure
                    .pedals
                    .as_ref()
                    .is_some_and(|pedals| !pedals.is_empty())
            })
        });
    if !slurs && !pedals {
        return;
    }
    assert_eq!(placements.len(), order.len(), "patch system order mismatch");
    for (placement, hash) in placements.iter().zip(order) {
        let system = retained.get(hash).expect("patch system is retained");
        let (segment, dx, dy) = match placement {
            SystemPlacement::Fresh { segment } => (segment.as_ref(), 0.0, 0.0),
            SystemPlacement::Reuse { .. } => (
                system.segment.as_ref(),
                system.current_x0 - system.rendered_x0,
                system.current_y0 - system.rendered_y0,
            ),
        };
        append_cross_system_dependencies(display_list, segment, dx, dy, slurs, pedals);
    }
}

fn segment_shifts(segment: &DisplayList, shifts: &HashMap<String, f64>) -> HashMap<String, f64> {
    let mut result = HashMap::new();
    if shifts.is_empty() {
        return result;
    }
    let ids = segment
        .element_ids
        .iter()
        .flatten()
        .map(String::as_str)
        .chain(
            segment
                .element_bboxes
                .iter()
                .map(|bbox| bbox.element_id.as_str()),
        )
        .chain(
            segment
                .element_shapes
                .iter()
                .map(|shape| shape.element_id.as_str()),
        );
    for id in ids {
        if let Some(&dy) = shifts.get(id) {
            result.insert(id.to_string(), dy);
        }
    }
    result
}

pub(super) fn publish_dependent_shifts(
    prefix: Option<&mut DisplayList>,
    placements: &mut [SystemPlacement],
    order: &[u64],
    retained: &mut HashMap<u64, RetainedSegment>,
    shifts: &HashMap<String, f64>,
) {
    if let Some(prefix) = prefix {
        apply_cross_system_dependent_shifts(prefix, shifts);
    }
    assert_eq!(placements.len(), order.len(), "patch system order mismatch");
    for (placement, hash) in placements.iter_mut().zip(order) {
        let system = retained.get_mut(hash).expect("patch system is retained");
        let current_shifts = segment_shifts(&system.segment, shifts);
        match placement {
            SystemPlacement::Fresh { segment } => {
                if !current_shifts.is_empty() {
                    apply_cross_system_dependent_shifts(Arc::make_mut(segment), &current_shifts);
                }
            }
            SystemPlacement::Reuse { .. }
                if current_shifts != system.published_dependent_shifts =>
            {
                let mut segment = system.segment.as_ref().clone();
                segment.translate(
                    system.current_x0 - system.rendered_x0,
                    system.current_y0 - system.rendered_y0,
                );
                apply_cross_system_dependent_shifts(&mut segment, &current_shifts);
                *placement = SystemPlacement::Fresh {
                    segment: Arc::new(segment),
                };
            }
            SystemPlacement::Reuse { .. } => continue,
        }
        system.published_x0 = system.current_x0;
        system.published_y0 = system.current_y0;
        system.published_dependent_shifts = current_shifts;
    }
}
