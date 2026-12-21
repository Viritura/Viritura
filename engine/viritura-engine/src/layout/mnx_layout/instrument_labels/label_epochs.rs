//! Instrument labels resolved once per instrument-change epoch.
//!
//! Resolving the active part names at a measure scans every performer's
//! instrument changes, so resolving it at each system start grows with the
//! score. Labels can change only at the measures listed by
//! [`super::label_change_indices`]: each instrument-change measure and the measure
//! after it. Between two listed measures no part changes instrument, so the
//! labels at any measure equal those at the last listed measure at or before
//! it. The snapshots are resolved once per score setup and shared by every
//! system.

use super::super::super::full_score::{FlatStaff, GroupRange};
use super::active_names::{groups_at, staves_at};
use crate::model::Score;
use std::hash::{Hash, Hasher};
use std::sync::Arc;

#[derive(Clone, PartialEq, Eq)]
pub(in crate::layout) struct LabelEpochs {
    indices: Arc<[usize]>,
    snapshots: Arc<[(Vec<FlatStaff>, Vec<GroupRange>)]>,
}

impl std::fmt::Debug for LabelEpochs {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("LabelEpochs")
            .field("indices", &self.indices)
            .finish_non_exhaustive()
    }
}

impl LabelEpochs {
    /// `indices` must be the sorted label change indices, starting at 0.
    pub(in crate::layout) fn resolve(
        score: &Score,
        staves: &[FlatStaff],
        groups: &[GroupRange],
        indices: Arc<[usize]>,
    ) -> Self {
        let snapshots = indices
            .iter()
            .map(|&index| {
                (
                    staves_at(staves, score, index),
                    groups_at(groups, score, index),
                )
            })
            .collect();
        Self { indices, snapshots }
    }

    /// Labelled staves and groups active at `measure_index`.
    pub(in crate::layout) fn at(&self, measure_index: usize) -> (&[FlatStaff], &[GroupRange]) {
        let epoch = self
            .indices
            .partition_point(|&index| index <= measure_index)
            .saturating_sub(1);
        let (staves, groups) = &self.snapshots[epoch];
        (staves, groups)
    }

    /// Hash of every resolved label, seeded with the caller's context hash.
    pub(in crate::layout) fn dependency_hash(&self, context: u64) -> u64 {
        let mut hasher = std::collections::hash_map::DefaultHasher::new();
        context.hash(&mut hasher);
        for staff in self.snapshots.iter().flat_map(|(staves, _)| staves) {
            staff.label.hash(&mut hasher);
            staff.short_label.hash(&mut hasher);
            staff.resolved_full_label.hash(&mut hasher);
            staff.resolved_short_label.hash(&mut hasher);
        }
        for group in self.snapshots.iter().flat_map(|(_, groups)| groups) {
            group.show_group_name.hash(&mut hasher);
            group.label.hash(&mut hasher);
            group.short_label.hash(&mut hasher);
            group.resolved_full_label.hash(&mut hasher);
            group.resolved_short_label.hash(&mut hasher);
        }
        hasher.finish()
    }
}
