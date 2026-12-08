use super::LayoutCache;
use crate::layout::mnx_layout::DependencyCompaction;
use crate::layout::slurs::SlurPlanMemo;

impl LayoutCache {
    #[cfg(test)]
    pub(in crate::layout) fn capture_spanner_snapshot(&mut self) {
        self.dependency_compaction.snapshot = Some(Default::default());
    }

    #[cfg(test)]
    pub(in crate::layout) fn assert_spanner_snapshot_matches(&self, fresh: &Self) {
        self.dependency_compaction
            .snapshot
            .as_ref()
            .expect("enable snapshot capture before layout")
            .assert_matches(
                fresh
                    .dependency_compaction
                    .snapshot
                    .as_ref()
                    .expect("enable snapshot capture before fresh layout"),
            );
    }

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

    /// (compaction, planning) work of the last pass: events, notes and staff
    /// bounds that cross-system dependency compaction examined, and events
    /// the slur plan indexed or scanned.
    pub fn last_dependency_work(&self) -> (usize, usize) {
        (
            self.dependency_compaction.examined,
            self.dependency_compaction.plan.examined,
        )
    }

    /// Whether the last slur plan replayed cached records.
    pub fn last_slur_plan_reused(&self) -> bool {
        self.dependency_compaction.plan.last_reused()
    }

    /// (compaction, planning): whether the last pass rebuilt the keep index
    /// and the slur-plan records because most systems changed.
    pub fn last_dependency_rebuilds(&self) -> (bool, bool) {
        (
            self.dependency_compaction.rebuilt,
            self.dependency_compaction.plan.last_rebuilt(),
        )
    }

    /// Spanner bounds collected by the last pass, before compaction.
    pub fn last_spanner_bounds_full(&self) -> usize {
        self.dependency_compaction.spanner_bounds.0
    }

    /// Staff bounds recomputed, excluding compact snapshots spliced on reuse.
    pub fn last_spanner_bounds_rebuilt(&self) -> usize {
        self.dependency_compaction.fresh_spanner_bounds
    }

    pub(crate) fn set_last_spanner_context_clears(&mut self, cleared: usize) {
        self.dependency_compaction.cleared_context_systems = cleared;
    }

    pub fn last_spanner_context_clears(&self) -> usize {
        self.dependency_compaction.cleared_context_systems
    }

    /// Spanner bounds kept by the last compaction.
    pub fn last_spanner_bounds(&self) -> usize {
        self.dependency_compaction.spanner_bounds.1
    }
}
