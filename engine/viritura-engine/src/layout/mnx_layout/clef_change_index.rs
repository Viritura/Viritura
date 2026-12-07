//! Shown-staff clef-change measures retained across local edits.
//!
//! A start-of-measure clef change shifts the barline every shown staff
//! shares, so the render loop needs the set of such measures over all shown
//! staves. Clefs come from the model's part measures, so a classified edit
//! can change them only inside its dirty region, widened by staff resolution
//! to every measure whose carried state the edit changed. The index keeps each
//! shown staff's clef-change measures and rescans only the cells of edited
//! parts inside the regions recorded since the last automatic-flow pass.

use super::render_setup::clef_change_hash;
use super::resolve_condensing::ResolvedStaffSnapshot;
use crate::layout::cache::{DirtyRegion, LayoutCache};
use crate::layout::full_score::FlatStaff;
use crate::layout::render_measure::starts_with_clef_change;
use crate::model::ResolvedMeasure;
use std::collections::HashSet;

#[derive(Default)]
pub(in crate::layout) struct ClefChangeIndex {
    measure_count: usize,
    /// Sorted clef-change measures of each shown staff.
    staves: Vec<Vec<usize>>,
    /// Classified edits since the index was last refreshed.
    pending: Vec<DirtyRegion>,
    /// Resolved measures read by the last refresh.
    #[cfg(test)]
    pub(in crate::layout) scanned: usize,
}

impl ClefChangeIndex {
    /// Record a classified edit to rescan at the next refresh.
    pub(in crate::layout) fn invalidate(&mut self, region: &DirtyRegion) {
        self.pending.push(region.clone());
    }

    /// Widen the latest recorded edit to the measures whose resolved state
    /// it changed, such as clefs restated where a repeat returns.
    pub(in crate::layout) fn widen(&mut self, start: Option<usize>, end: Option<usize>) {
        if let Some(region) = self.pending.last_mut() {
            region.measure_start =
                start.map_or(region.measure_start, |s| s.min(region.measure_start));
            region.measure_end = end.map_or(region.measure_end, |e| e.max(region.measure_end));
        }
    }

    fn scan(resolved: &[ResolvedStaffSnapshot]) -> Self {
        let measure_count = resolved.first().map_or(0, |staff| staff.len());
        let staves = resolved.iter().map(|staff| changes_in(staff)).collect();
        Self {
            measure_count,
            staves,
            pending: Vec::new(),
            #[cfg(test)]
            scanned: resolved.iter().map(|staff| staff.len()).sum(),
        }
    }

    fn fits(&self, resolved: &[ResolvedStaffSnapshot]) -> bool {
        self.staves.len() == resolved.len()
            && resolved
                .iter()
                .all(|staff| staff.len() == self.measure_count)
    }

    /// Rescan the edited cells of each staff whose sources the edits touch.
    fn refresh(&mut self, staves: &[FlatStaff], resolved: &[ResolvedStaffSnapshot]) {
        #[cfg(test)]
        {
            self.scanned = 0;
        }
        for region in std::mem::take(&mut self.pending) {
            let (start, end) = region.measure_range();
            let end = end.min(self.measure_count.saturating_sub(1));
            if start > end {
                continue;
            }
            for (index, staff) in staves.iter().enumerate() {
                if !staff
                    .sources
                    .iter()
                    .any(|source| region.affects_part(source.part_index))
                {
                    continue;
                }
                let cells = &resolved[index][start..=end];
                #[cfg(test)]
                {
                    self.scanned += cells.len();
                }
                let changes = &mut self.staves[index];
                if cells
                    .iter()
                    .zip(start..)
                    .any(|(measure, position)| measure.index != position)
                {
                    *changes = changes_in(&resolved[index]);
                    continue;
                }
                let (from, to) = (
                    changes.partition_point(|&measure| measure < start),
                    changes.partition_point(|&measure| measure <= end),
                );
                changes.splice(from..to, changes_in(cells));
            }
        }
    }
}

fn changes_in(measures: &[ResolvedMeasure]) -> Vec<usize> {
    measures
        .iter()
        .filter(|measure| starts_with_clef_change(measure))
        .map(|measure| measure.index)
        .collect()
}

/// Clef-change measures over the shown staves and their hash, rescanning
/// only cells a classified edit touched since the last pass.
pub(super) fn shown(
    cache: Option<&mut LayoutCache>,
    staves: &[FlatStaff],
    resolved: &[ResolvedStaffSnapshot],
) -> (HashSet<usize>, u64) {
    let Some(cache) = cache else {
        let measures = crate::layout::render_measure::clef_change_measure_set_resolved(resolved);
        let hash = clef_change_hash(&measures);
        return (measures, hash);
    };
    let _split = crate::timing::split_scope("clef_change_set");
    let mut index = match cache.take_clef_changes() {
        Some(mut index) if index.fits(resolved) => {
            index.refresh(staves, resolved);
            index
        }
        _ => ClefChangeIndex::scan(resolved),
    };
    let measures: HashSet<usize> = index.staves.iter().flatten().copied().collect();
    let hash = clef_change_hash(&measures);
    index.pending.clear();
    cache.set_clef_changes(index);
    (measures, hash)
}
