//! Cross-system dependency compaction, reused across edits.
//!
//! The overlay only queries spanner endpoints and the staff context of
//! cross-system slurs, so every pass drops the other collected events and
//! notes. The keep predicate is a function of the slur, glissando and tie
//! sources, which compaction always keeps, and of where their target events
//! sit. [`KeepIndex`] maintains it per retained block: a pass replaces only
//! the contributions of blocks collected again, filters those blocks, and
//! refilters the retained blocks that may hold events kept only for a
//! predicate element that disappeared. Data already filtered under the same
//! predicate is a fixed point, and each block's summary carries the stamp of
//! its last filtering plus an ordered planning hash the slur plan reads.

mod keep_index;
#[cfg(test)]
mod snapshot;
mod summary_hashes;

use super::super::slurs::{CompactedBlock, GlobalSlurEvent, SlurPlanMemo, SystemSlurBounds};
use super::super::ties::GlobalTieNote;
use crate::layout::cache::{LayoutCache, RetainedSegment, SlurDataBlock, SlurDataSummary};
use keep_index::{KeepIndex, Sources};
#[cfg(test)]
use snapshot::SpannerSnapshot;
use std::collections::{HashMap, HashSet};
use std::ops::Range;
use summary_hashes::{plan_hash, source_hash, target_hash};

type StaffKey = (usize, usize, usize);

/// Compaction state carried across passes in the layout cache.
#[derive(Default)]
pub(in crate::layout) struct DependencyCompaction {
    index: KeepIndex,
    pub(in crate::layout) plan: SlurPlanMemo,
    /// (events filtered, events collected) in the most recent pass.
    pub(in crate::layout) last_filtered: (usize, usize),
    /// Events, notes and staff bounds examined in the most recent pass.
    pub(in crate::layout) examined: usize,
    /// Whether the most recent tracked pass rebuilt the keep index because
    /// most blocks changed.
    pub(in crate::layout) rebuilt: bool,
    /// (collected, kept) spanner bounds in the most recent pass.
    pub(in crate::layout) spanner_bounds: (usize, usize),
    pub(in crate::layout) fresh_spanner_bounds: usize,
    pub(in crate::layout) cleared_context_systems: usize,
    #[cfg(test)]
    pub(in crate::layout) snapshot: Option<SpannerSnapshot>,
}

impl DependencyCompaction {
    pub(in crate::layout) fn invalidate(&mut self) {
        let mut index = std::mem::take(&mut self.index);
        index.reset();
        #[cfg(test)]
        let capture = self.snapshot.is_some();
        *self = Self {
            index,
            ..Self::default()
        };
        #[cfg(test)]
        if capture {
            self.snapshot = Some(Default::default());
        }
    }
}

fn staff_key(event: &GlobalSlurEvent) -> StaffKey {
    (event.system_idx, event.part_index, event.staff_idx)
}

fn note_staff_key(note: &GlobalTieNote) -> StaffKey {
    (note.system_idx, note.part_index, note.staff_idx)
}

/// Reduce cross-system dependency snapshots to the graph nodes the overlay
/// can query, in both the global lists and the retained per-system data.
/// `blocks` are the per-system ranges the render loop appended, in order.
pub(super) fn compact_cross_system_dependencies(
    events: &mut Vec<GlobalSlurEvent>,
    notes: &mut Vec<GlobalTieNote>,
    bounds: &mut HashMap<StaffKey, SystemSlurBounds>,
    retained: &mut HashMap<u64, RetainedSegment>,
    blocks: &[SlurDataBlock],
    mut cache: Option<&mut LayoutCache>,
) {
    let start = crate::timing::is_enabled().then(crate::timing::now_ms);
    let full_bounds = bounds.len();
    let collected = events.len();
    let mut lists = Lists {
        events,
        notes,
        bounds,
        retained,
    };
    let state = cache.as_deref_mut().map(LayoutCache::dependency_compaction);
    let (filtered, examined) = match state {
        Some(state) if tracked(blocks, lists.events.len(), lists.notes.len()) => {
            lists.compact_tracked(blocks, state)
        }
        state => {
            if let Some(state) = state {
                state.index.reset();
                state.plan.blocks = None;
                state.rebuilt = false;
            }
            lists.compact_all();
            (collected, 2 * collected + lists.notes.len() + full_bounds)
        }
    };
    if let Some(cache) = cache {
        let state = cache.dependency_compaction();
        state.spanner_bounds = (full_bounds, lists.bounds.len());
        state.fresh_spanner_bounds = blocks.iter().map(|block| block.fresh_bounds).sum();
        state.last_filtered = (filtered, collected);
        state.examined = examined;
        #[cfg(test)]
        if let Some(snapshot) = state.snapshot.as_mut() {
            snapshot.events.clone_from(lists.events);
            snapshot.notes.clone_from(lists.notes);
            snapshot.bounds.clone_from(lists.bounds);
        }
    }
    if let Some(start) = start {
        crate::timing::record_split("curves.compact_dependencies", start);
    }
}

/// Whether the blocks partition both lists in order and name distinct
/// retained segments, so each block can be tracked by its key.
fn tracked(blocks: &[SlurDataBlock], events: usize, notes: usize) -> bool {
    let mut keys = HashSet::with_capacity(blocks.len());
    let (mut event_end, mut note_end) = (0, 0);
    for block in blocks {
        if block.events.start != event_end
            || block.notes.start != note_end
            || !block.retained_key.is_some_and(|key| keys.insert(key))
        {
            return false;
        }
        event_end = block.events.end;
        note_end = block.notes.end;
    }
    event_end == events && note_end == notes
}

struct Lists<'a> {
    events: &'a mut Vec<GlobalSlurEvent>,
    notes: &'a mut Vec<GlobalTieNote>,
    bounds: &'a mut HashMap<StaffKey, SystemSlurBounds>,
    retained: &'a mut HashMap<u64, RetainedSegment>,
}

/// Every block's key, which [`tracked`] guarantees.
fn block_key(block: &SlurDataBlock) -> u64 {
    block.retained_key.unwrap_or_default()
}

impl Lists<'_> {
    /// Untracked fallback: filter everything under a freshly built predicate.
    fn compact_all(&mut self) {
        let mut index = KeepIndex::default();
        let sources = Sources::collect(self.events, self.notes);
        index.replace_sources(&[], &[(self.events.as_slice(), &sources)]);
        self.events.retain(|event| index.keep_event(event));
        self.notes.retain(|note| index.keep_note(note));
        let required = required_bounds(self.events, self.notes);
        self.bounds.retain(|key, _| required.contains(key));
        for segment in self.retained.values_mut() {
            if let Some(data) = segment.slur_data.as_mut() {
                data.events.retain(|event| index.keep_event(event));
                data.notes.retain(|note| index.keep_note(note));
                let required = required_bounds(&data.events, &data.notes);
                data.bounds.retain(|(key, _)| required.contains(key));
                data.compaction = None;
            }
        }
    }

    fn summary(&self, block: &SlurDataBlock) -> Option<SlurDataSummary> {
        self.retained
            .get(&block_key(block))?
            .slur_data
            .as_ref()?
            .compaction
    }

    /// Filter the blocks collected this pass and the retained blocks a
    /// released predicate element reaches. Returns (events filtered, items
    /// examined).
    fn compact_tracked(
        &mut self,
        blocks: &[SlurDataBlock],
        state: &mut DependencyCompaction,
    ) -> (usize, usize) {
        let index = &state.index;
        let mut pending: Vec<bool> = blocks
            .iter()
            .map(|block| {
                let stamp = self.summary(block).map(|summary| summary.predicate);
                !index.is_current(block_key(block), block.system_idx, stamp)
            })
            .collect();
        // Withdrawing most blocks one by one costs more than a rebuild.
        state.rebuilt = 2 * pending.iter().filter(|&&pending| pending).count() > blocks.len();
        let index = &mut state.index;
        if state.rebuilt {
            index.reset();
            pending.fill(true);
        }
        let current: HashSet<u64> = blocks.iter().map(block_key).collect();
        let mut stale = index.departed(&current);
        let mut sources: Vec<Option<Sources>> = Vec::with_capacity(blocks.len());
        for (block, &pending) in blocks.iter().zip(&pending) {
            sources.push(pending.then(|| {
                stale.push(block_key(block));
                Sources::collect(
                    &self.events[block.events.clone()],
                    &self.notes[block.notes.clone()],
                )
            }));
        }
        let fresh: Vec<(&[GlobalSlurEvent], &Sources)> = blocks
            .iter()
            .zip(&sources)
            .filter_map(|(block, sources)| {
                Some((&self.events[block.events.clone()], sources.as_ref()?))
            })
            .collect();
        let mut examined = index.replace_sources(&stale, &fresh);
        let released = index.released_systems();
        let selected: Vec<bool> = blocks
            .iter()
            .zip(&pending)
            .map(|(block, &pending)| pending || released.contains(&block.system_idx))
            .collect();

        let index = &state.index;
        let (event_ranges, filtered_events) = filter_blocks(
            self.events,
            blocks.iter().map(|block| block.events.clone()),
            &selected,
            |event| index.keep_event(event),
        );
        let (note_ranges, filtered_notes) = filter_blocks(
            self.notes,
            blocks.iter().map(|block| block.notes.clone()),
            &selected,
            |note| index.keep_note(note),
        );
        examined += filtered_events + filtered_notes;

        let mut compacted = Vec::with_capacity(blocks.len());
        let mut unsummarized = HashSet::new();
        for (position, block) in blocks.iter().enumerate() {
            let key = block_key(block);
            let events = &self.events[event_ranges[position].clone()];
            let notes = &self.notes[note_ranges[position].clone()];
            let mut summary = self.summary(block);
            if selected[position] {
                let index = &mut state.index;
                let stamp = match sources[position].take() {
                    Some(sources) => {
                        Some(index.insert(key, block.system_idx, sources, events, notes))
                    }
                    None => index.refiltered(key, events, notes),
                };
                summary = stamp.map(|stamp| SlurDataSummary {
                    predicate: stamp,
                    sources: source_hash(events, notes),
                    targets: target_hash(events, |id| index.is_target(id)),
                    plan: plan_hash(events),
                });
                let data = self
                    .retained
                    .get_mut(&key)
                    .and_then(|segment| segment.slur_data.as_mut());
                match data {
                    Some(data) => {
                        data.events.retain(|event| index.keep_event(event));
                        data.notes.retain(|note| index.keep_note(note));
                        let required = required_bounds(events, notes);
                        for (staff, _) in &data.bounds {
                            if !required.contains(staff) {
                                self.bounds.remove(staff);
                            }
                        }
                        examined += data.events.len() + data.notes.len() + data.bounds.len();
                        data.bounds.retain(|(staff, _)| required.contains(staff));
                        data.compaction = summary;
                    }
                    None => {
                        unsummarized.insert(block.system_idx);
                    }
                }
            }
            compacted.push(CompactedBlock {
                system_idx: block.system_idx,
                events: event_ranges[position].clone(),
                plan: summary.map(|summary| summary.plan),
            });
        }
        if !unsummarized.is_empty() {
            examined += self.bounds.len();
            let required = required_bounds(self.events, self.notes);
            self.bounds
                .retain(|key, _| !unsummarized.contains(&key.0) || required.contains(key));
        }
        let ascending = compacted
            .windows(2)
            .all(|pair| pair[0].system_idx < pair[1].system_idx);
        state.plan.blocks = ascending.then_some(compacted);
        let filtered = blocks
            .iter()
            .zip(&selected)
            .filter_map(|(block, &selected)| selected.then_some(block.events.len()))
            .sum();
        (filtered, examined)
    }
}

/// Filter the `selected` blocks of `items` in place, returning every block's
/// new range and the items the predicate examined. Unselected blocks only
/// move, and do not move at all before the first dropped item.
fn filter_blocks<T>(
    items: &mut Vec<T>,
    ranges: impl Iterator<Item = Range<usize>>,
    selected: &[bool],
    keep: impl Fn(&T) -> bool,
) -> (Vec<Range<usize>>, usize) {
    let mut kept = Vec::with_capacity(selected.len());
    let (mut write, mut examined) = (0usize, 0usize);
    for (range, &selected) in ranges.zip(selected) {
        let start = write;
        if selected {
            examined += range.len();
            for read in range {
                if keep(&items[read]) {
                    items.swap(write, read);
                    write += 1;
                }
            }
        } else if write == range.start {
            write = range.end;
        } else {
            for read in range {
                items.swap(write, read);
                write += 1;
            }
        }
        kept.push(start..write);
    }
    items.truncate(write);
    (kept, examined)
}

fn required_bounds(events: &[GlobalSlurEvent], notes: &[GlobalTieNote]) -> HashSet<StaffKey> {
    events
        .iter()
        .map(staff_key)
        .chain(notes.iter().map(note_staff_key))
        .collect()
}
