use super::LayoutCache;
use crate::layout::cache::RetainedSegment;
use crate::layout::mnx_layout::{DependentSolveState, RetainedSlurLists};
use std::collections::HashMap;

impl LayoutCache {
    /// Take ownership of the retained-segment store, leaving it empty.
    ///
    /// The auto-flow render loop drains the old store at the start of a pass,
    /// reuses entries that still match, and re-inserts the survivors into a
    /// fresh map that is handed back via `set_retained_segments`. Draining (vs.
    /// in-place mutation) guarantees segments belonging to reflowed systems are
    /// evicted rather than leaking across the session.
    pub(crate) fn take_retained_segments(&mut self) -> HashMap<u64, RetainedSegment> {
        self.slur_lists = None;
        std::mem::take(&mut self.retained_segments)
    }

    /// Install the retained-segment store rebuilt during a layout pass.
    /// The retained dependent solve described the previous store.
    pub(crate) fn set_retained_segments(&mut self, segments: HashMap<u64, RetainedSegment>) {
        self.retained_segments = segments;
        self.slur_lists = None;
        self.dependent_solve = Default::default();
    }

    /// Take the slur lists stored with the retained segments. Taking the
    /// segments themselves discards the lists.
    pub(in crate::layout) fn take_slur_lists(&mut self) -> Option<RetainedSlurLists> {
        self.slur_lists.take()
    }

    pub(in crate::layout) fn set_slur_lists(&mut self, lists: Option<RetainedSlurLists>) {
        self.slur_lists = lists;
    }

    /// Number of retained system segments currently held. For tests/diagnostics.
    #[cfg(test)]
    pub(crate) fn retained_segment_count(&self) -> usize {
        self.retained_segments.len()
    }

    pub(in crate::layout) fn take_dependent_solve(cache: Option<&mut Self>) -> DependentSolveState {
        cache
            .map(|cache| std::mem::take(&mut cache.dependent_solve))
            .unwrap_or_default()
    }

    /// Install the retained segments a patch pass published together with
    /// the dependent solve that produced their shifts.
    pub(in crate::layout) fn set_patch_segments(
        &mut self,
        segments: HashMap<u64, RetainedSegment>,
        solve: DependentSolveState,
    ) {
        self.retained_segments = segments;
        self.last_dependent_solve_visits = solve.visits();
        self.dependent_solve = solve;
    }

    /// Work done by the last patch pass's cross-system dependent solve.
    #[cfg(test)]
    pub(in crate::layout) fn last_dependent_solve_visits(
        &self,
    ) -> crate::layout::mnx_layout::DependentSolveVisits {
        self.last_dependent_solve_visits
    }

    #[cfg(test)]
    pub(crate) fn has_published_dependent_shifts(&self) -> bool {
        self.retained_segments
            .values()
            .any(|segment| !segment.published_dependent_shifts.is_empty())
    }
}
