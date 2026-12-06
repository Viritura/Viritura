use crate::layout::cache::{LayoutCache, RetainedSegment};
use crate::layout::mnx_layout::StaffSpanners;
use std::collections::HashMap;
use std::sync::Arc;

pub(super) struct SpannerInvalidation {
    pub(super) stable: bool,
    pub(super) reuse_safe: bool,
    pub(super) dirty_range: Option<(usize, usize)>,
}

impl SpannerInvalidation {
    pub(super) fn update(
        mut cache: Option<&mut LayoutCache>,
        staves: &[Arc<StaffSpanners>],
        dirty_range: Option<(usize, usize)>,
    ) -> Self {
        let stable = cache
            .as_deref_mut()
            .is_some_and(|cache| cache.update_spanner_topology(staves));
        let changed = cache.and_then(|cache| cache.changed_spanner_range());
        let dirty_range = if stable {
            dirty_range
        } else {
            dirty_range.map(|(start, end)| {
                changed.map_or((start, end), |(source, target)| {
                    (start.min(source), end.max(target))
                })
            })
        };
        Self {
            stable,
            reuse_safe: stable || changed.is_some(),
            dirty_range,
        }
    }

    /// Compacted snapshots outside the old and new endpoints still contain
    /// all the context the new graph can query. Membership changes remain a
    /// conservative full invalidation.
    pub(super) fn invalidate_context(
        &self,
        plan_stable: bool,
        dirty_systems: &[bool],
        retained: &mut HashMap<u64, RetainedSegment>,
    ) -> usize {
        let mut cleared = 0;
        for segment in retained.values_mut() {
            let clear = !plan_stable
                || (!self.stable
                    && segment
                        .slur_data
                        .as_ref()
                        .is_some_and(|data| !self.reuse_safe || dirty_systems[data.system_idx]));
            if clear && segment.slur_data.take().is_some() {
                cleared += 1;
            }
        }
        cleared
    }
}
