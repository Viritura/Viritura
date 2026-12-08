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
    definitions: HashMap<u64, DefinitionLocations>,
    references: HashMap<u64, Vec<usize>>,
    changed_range: Option<(usize, usize)>,
    /// Invariant: the wrapping sum of `definitions[id]` over targeted ids.
    matched: u64,
    #[cfg(test)]
    changed_cells: usize,
}

#[derive(Default)]
struct DefinitionLocations {
    count: u32,
    hash: u64,
    measures: Vec<usize>,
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
        self.changed_range = None;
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
                    self.include_dependencies(measure, old);
                    self.remove(staff, measure, old);
                }
                if let Some(new) = new {
                    self.add(staff, measure, new);
                    self.include_dependencies(measure, new);
                }
            }
        }
        mix((self.sources, self.matched))
    }

    /// Old and new endpoints of every changed source or referenced definition.
    /// The inclusive interval also covers intervening curve obstacle context.
    pub(in crate::layout) fn changed_range(&self) -> Option<(usize, usize)> {
        self.changed_range
    }

    fn include_dependencies(&mut self, measure: usize, cell: &CellSpanners) {
        let (mut start, mut end) = self.changed_range.unwrap_or((measure, measure));
        start = start.min(measure);
        end = end.max(measure);
        for id in &cell.targets {
            if let Some(locations) = self.definitions.get(id) {
                for &target in &locations.measures {
                    start = start.min(target);
                    end = end.max(target);
                }
            }
        }
        for (id, _) in &cell.definitions {
            if let Some(sources) = self.references.get(id) {
                for &source in sources {
                    start = start.min(source);
                    end = end.max(source);
                }
            }
        }
        self.changed_range = Some((start, end));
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
                entry.count -= 1;
                entry.hash = entry.hash.wrapping_sub(mixed);
                let index = entry
                    .measures
                    .iter()
                    .position(|&index| index == measure)
                    .expect("retained definition has its source measure");
                entry.measures.swap_remove(index);
                if entry.count == 0 {
                    self.definitions.remove(&id);
                }
            }
            if self.target_counts.contains_key(&id) {
                self.matched = self.matched.wrapping_sub(mixed);
            }
        }
        for id in &cell.targets {
            let references = self.references.get_mut(id).expect("retained target");
            let index = references
                .iter()
                .position(|&index| index == measure)
                .expect("retained target has its source measure");
            references.swap_remove(index);
            if references.is_empty() {
                self.references.remove(id);
            }
            let Some(count) = self.target_counts.get_mut(id) else {
                continue;
            };
            *count -= 1;
            if *count == 0 {
                self.target_counts.remove(id);
                let defined = self.definitions.get(id).map_or(0, |entry| entry.hash);
                self.matched = self.matched.wrapping_sub(defined);
            }
        }
    }

    fn add(&mut self, staff: usize, measure: usize, cell: &CellSpanners) {
        self.sources = self
            .sources
            .wrapping_add(mix((staff, measure, cell.sources)));
        for &id in &cell.targets {
            self.references.entry(id).or_default().push(measure);
            let count = self.target_counts.entry(id).or_default();
            *count += 1;
            if *count == 1 {
                let defined = self.definitions.get(&id).map_or(0, |entry| entry.hash);
                self.matched = self.matched.wrapping_add(defined);
            }
        }
        for &(id, location) in &cell.definitions {
            let mixed = mix((staff, location));
            let entry = self.definitions.entry(id).or_default();
            entry.count += 1;
            entry.hash = entry.hash.wrapping_add(mixed);
            entry.measures.push(measure);
            if self.target_counts.contains_key(&id) {
                self.matched = self.matched.wrapping_add(mixed);
            }
        }
    }
}
