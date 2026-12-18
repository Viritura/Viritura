//! Dynamics shared by the players of a condensed staff.

use std::collections::HashMap;

use crate::model::DynamicGroup;

/// Append one source's dynamics to a condensed staff measure.
///
/// Standard engraving practice for condensed parts: when every player reaches
/// the same dynamic at the same moment, the staff prints it once for all of
/// them. A group with the same meaning as one already contributed by another
/// source is therefore dropped, and any group that visually continues it is
/// relinked to the surviving copy so chained dynamics stay aligned.
pub(crate) fn append_source_dynamics(target: &mut Vec<DynamicGroup>, incoming: Vec<DynamicGroup>) {
    let mut merged_ids: HashMap<String, String> = HashMap::new();
    for mut group in incoming {
        if let Some(previous) = group
            .visually_continues
            .as_ref()
            .and_then(|id| merged_ids.get(id))
        {
            group.visually_continues = Some(previous.clone());
        }
        let shared = target.iter().find(|existing| {
            existing.source_part_index != group.source_part_index
                && existing.same_semantics(&group)
                && existing.visually_continues == group.visually_continues
        });
        if let Some(shared) = shared {
            merged_ids.insert(group.id.clone(), shared.id.clone());
        } else {
            target.push(group);
        }
    }
}
