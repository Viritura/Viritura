use super::LayoutCache;
use crate::layout::mnx_layout::DependencyCompaction;
use crate::layout::slurs::SlurPlanMemo;

impl LayoutCache {
    pub(in crate::layout) fn dependency_compaction(&mut self) -> &mut DependencyCompaction {
        &mut self.dependency_compaction
    }

    pub(crate) fn slur_plan_memo(&mut self) -> &mut SlurPlanMemo {
        &mut self.dependency_compaction.plan
    }

    /// (events filtered, events collected) by the last cross-system
    /// dependency compaction. Retained systems already filtered under an
    /// unchanged predicate are skipped.
    pub fn last_dependency_compaction(&self) -> (usize, usize) {
        self.dependency_compaction.last_filtered
    }

    /// Whether the last cross-system slur plan replayed cached records.
    pub fn last_slur_plan_reused(&self) -> bool {
        self.dependency_compaction.plan.last_reused()
    }

    /// Spanner bounds collected by the last pass, before compaction.
    pub fn last_spanner_bounds_full(&self) -> usize {
        self.dependency_compaction.spanner_bounds.0
    }

    /// Spanner bounds kept by the last compaction.
    pub fn last_spanner_bounds(&self) -> usize {
        self.dependency_compaction.spanner_bounds.1
    }
}
