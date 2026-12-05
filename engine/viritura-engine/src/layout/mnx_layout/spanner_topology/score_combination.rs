use super::staff_summary::CellSpanners;
use super::StaffSpanners;
use std::collections::hash_map::DefaultHasher;
use std::collections::HashMap;
use std::hash::{Hash, Hasher};
use std::sync::Arc;

/// Score-wide spanner topology retained across edits. Each resolved cell
/// contributes position-mixed terms to wrapping sums, so an edit removes and
/// re-adds only the cells whose summary `Arc` changed instead of walking every
/// resolved event.
#[derive(Default)]
pub(in crate::layout) struct SpannerTopology {
    staves: Vec<Arc<StaffSpanners>>,
    /// Wrapping sum of every cell's staff- and measure-mixed source hash.
    sources: u64,
    target_counts: HashMap<u64, u32>,
    /// Count and wrapping sum of the staff-mixed locations defining each id.
    definitions: HashMap<u64, (u32, u64)>,
    /// Invariant: the wrapping sum of `definitions[id]` over targeted ids.
    matched: u64,
    #[cfg(test)]
    changed_cells: usize,
}

fn mix(value: impl Hash) -> u64 {
    let mut hasher = DefaultHasher::new();
    value.hash(&mut hasher);
    hasher.finish()
}

impl SpannerTopology {
    /// Replace changed cell summaries and return the score fingerprint.
    pub(in crate::layout) fn update(&mut self, staves: &[Arc<StaffSpanners>]) -> u64 {
        if staves.len() != self.staves.len() {
            *self = Self {
                staves: vec![Arc::default(); staves.len()],
                ..Self::default()
            };
        }
        #[cfg(test)]
        {
            self.changed_cells = 0;
        }
        for (staff, current) in staves.iter().enumerate() {
            if Arc::ptr_eq(&self.staves[staff], current) {
                continue;
            }
            let previous = std::mem::replace(&mut self.staves[staff], Arc::clone(current));
            let cells = previous.cells.len().max(current.cells.len());
            for measure in 0..cells {
                let (old, new) = (previous.cells.get(measure), current.cells.get(measure));
                if old.zip(new).is_some_and(|(old, new)| Arc::ptr_eq(old, new)) {
                    continue;
                }
                #[cfg(test)]
                {
                    self.changed_cells += 1;
                }
                if let Some(old) = old {
                    self.remove(staff, measure, old);
                }
                if let Some(new) = new {
                    self.add(staff, measure, new);
                }
            }
        }
        mix((self.sources, self.matched))
    }

    /// Cells whose contribution the last [`Self::update`] replaced.
    #[cfg(test)]
    pub(in crate::layout) fn changed_cells(&self) -> usize {
        self.changed_cells
    }

    fn remove(&mut self, staff: usize, measure: usize, cell: &CellSpanners) {
        self.sources = self
            .sources
            .wrapping_sub(mix((staff, measure, cell.sources)));
        for &(id, location) in &cell.definitions {
            let mixed = mix((staff, location));
            if let Some(entry) = self.definitions.get_mut(&id) {
                entry.0 -= 1;
                entry.1 = entry.1.wrapping_sub(mixed);
                if entry.0 == 0 {
                    self.definitions.remove(&id);
                }
            }
            if self.target_counts.contains_key(&id) {
                self.matched = self.matched.wrapping_sub(mixed);
            }
        }
        for id in &cell.targets {
            let Some(count) = self.target_counts.get_mut(id) else {
                continue;
            };
            *count -= 1;
            if *count == 0 {
                self.target_counts.remove(id);
                let defined = self.definitions.get(id).map_or(0, |entry| entry.1);
                self.matched = self.matched.wrapping_sub(defined);
            }
        }
    }

    fn add(&mut self, staff: usize, measure: usize, cell: &CellSpanners) {
        self.sources = self
            .sources
            .wrapping_add(mix((staff, measure, cell.sources)));
        for &id in &cell.targets {
            let count = self.target_counts.entry(id).or_default();
            *count += 1;
            if *count == 1 {
                let defined = self.definitions.get(&id).map_or(0, |entry| entry.1);
                self.matched = self.matched.wrapping_add(defined);
            }
        }
        for &(id, location) in &cell.definitions {
            let mixed = mix((staff, location));
            let entry = self.definitions.entry(id).or_default();
            entry.0 += 1;
            entry.1 = entry.1.wrapping_add(mixed);
            if self.target_counts.contains_key(&id) {
                self.matched = self.matched.wrapping_add(mixed);
            }
        }
    }
}
