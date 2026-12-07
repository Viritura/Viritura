//! Move-based reuse of the global cross-system slur and tie lists.
//!
//! Every pass appends each reused system's retained slur data to the global
//! lists. Cloning that data costs time proportional to the whole score on a
//! local edit. After compaction, each keyed block of the global lists equals
//! its segment's retained data translated by the splice offset, and that data
//! does not change until the segment is next rendered. The next pass therefore
//! moves a block out of the prior lists when its segment is reused at the same
//! offset, and clones the retained data otherwise. Offsets equal within
//! [`OFFSET_EPSILON`] count as the same: summing system heights can move every
//! later system by a few ulps when an edit changes one height by an ulp
//! (platform libm results differ at that scale), which is not a visible move.

use super::retained_segments::{insert_retained_bounds, splice_retained_slur_data};
use crate::layout::cache::{LayoutCache, RetainedSegment, RetainedSlurData, SlurDataBlock};
use crate::layout::slurs::{GlobalSlurEvent, SystemSlurBounds};
use crate::layout::ties::{GlobalTieNote, TieBlock, TieBlockSummary};
use std::collections::HashMap;
use std::ops::Range;
use std::rc::Rc;

type StaffKey = (usize, usize, usize);
type Offset = (u64, u64);

/// Largest splice offset difference treated as no move, matching the retained
/// dependent solve's geometry tolerance.
const OFFSET_EPSILON: f64 = 1e-9;

fn same_offset(a: Offset, b: Offset) -> bool {
    let near = |a: u64, b: u64| (f64::from_bits(a) - f64::from_bits(b)).abs() <= OFFSET_EPSILON;
    a == b || (near(a.0, b.0) && near(a.1, b.1))
}

#[cfg(test)]
thread_local! {
    static CLONED: std::cell::Cell<usize> = const { std::cell::Cell::new(0) };
}

/// Retained events and notes cloned by the splice fallback on this thread.
#[cfg(test)]
pub(in crate::layout) fn cloned_slur_list_items() -> usize {
    CLONED.with(std::cell::Cell::get)
}

/// The previous pass's compacted lists, with each keyed block's range and
/// splice offset.
pub(in crate::layout) struct RetainedSlurLists {
    events: Vec<GlobalSlurEvent>,
    notes: Vec<GlobalTieNote>,
    blocks: HashMap<u64, PriorBlock>,
}

struct PriorBlock {
    events: Range<usize>,
    notes: Range<usize>,
    offset: Offset,
}

struct PriorLists {
    events: std::vec::IntoIter<GlobalSlurEvent>,
    notes: std::vec::IntoIter<GlobalTieNote>,
    consumed: (usize, usize),
    blocks: HashMap<u64, PriorBlock>,
}

impl PriorLists {
    /// Move `key`'s block onto the current lists when it was spliced at
    /// `offset` and lies after every block already moved. Returns the offset
    /// the moved data actually carries.
    fn move_block(
        &mut self,
        key: u64,
        offset: Offset,
        events: &mut Vec<GlobalSlurEvent>,
        notes: &mut Vec<GlobalTieNote>,
    ) -> Option<Offset> {
        let block = self.blocks.remove(&key)?;
        if !same_offset(block.offset, offset)
            || block.events.start < self.consumed.0
            || block.notes.start < self.consumed.1
        {
            return None;
        }
        advance(&mut self.events, block.events.start - self.consumed.0);
        advance(&mut self.notes, block.notes.start - self.consumed.1);
        events.extend(self.events.by_ref().take(block.events.len()));
        notes.extend(self.notes.by_ref().take(block.notes.len()));
        self.consumed = (block.events.end, block.notes.end);
        Some(block.offset)
    }
}

fn advance<T>(items: &mut std::vec::IntoIter<T>, count: usize) {
    if let Some(last) = count.checked_sub(1) {
        items.nth(last);
    }
}

/// The global slur and tie lists a pass builds.
pub(in crate::layout) struct SlurLists {
    pub events: Vec<GlobalSlurEvent>,
    pub notes: Vec<GlobalTieNote>,
    prior: Option<PriorLists>,
    /// Retained key and splice offset of every appended block, in order.
    offsets: Vec<Option<(u64, Offset)>>,
}

impl SlurLists {
    pub(super) fn take(cache: Option<&mut LayoutCache>) -> Self {
        let prior = cache
            .and_then(LayoutCache::take_slur_lists)
            .map(|lists| PriorLists {
                events: lists.events.into_iter(),
                notes: lists.notes.into_iter(),
                consumed: (0, 0),
                blocks: lists.blocks,
            });
        Self {
            events: Vec::new(),
            notes: Vec::new(),
            prior,
            offsets: Vec::new(),
        }
    }

    /// Append a reused system's retained data translated by `(dx, dy)`.
    pub(super) fn splice(
        &mut self,
        key: u64,
        data: &RetainedSlurData,
        (dx, dy): (f64, f64),
        bounds: &mut HashMap<StaffKey, SystemSlurBounds>,
    ) {
        let offset = (dx.to_bits(), dy.to_bits());
        let moved = self
            .prior
            .as_mut()
            .and_then(|prior| prior.move_block(key, offset, &mut self.events, &mut self.notes));
        // Record the translation the block's data carries, so tolerance never
        // accumulates across passes.
        self.offsets.push(Some((key, moved.unwrap_or(offset))));
        if moved.is_some() {
            insert_retained_bounds(data, dx, bounds);
            return;
        }
        #[cfg(test)]
        CLONED.with(|cloned| cloned.set(cloned.get() + data.events.len() + data.notes.len()));
        splice_retained_slur_data(data, dx, dy, bounds, &mut self.events, &mut self.notes);
    }

    /// Record a block collected fresh this pass and captured at its origin
    /// under `key`.
    pub(super) fn collected(&mut self, key: Option<u64>) {
        self.offsets
            .push(key.map(|key| (key, (0f64.to_bits(), 0f64.to_bits()))));
    }

    /// The compacted tie-note list split into its retained blocks, each with
    /// the tie summary stored on its retained data. `None` when a block has
    /// no retained data or the blocks do not tile the list.
    pub(super) fn tie_blocks(
        &self,
        retained: &HashMap<u64, RetainedSegment>,
    ) -> Option<Vec<TieBlock>> {
        let mut blocks = Vec::with_capacity(self.offsets.len());
        let mut end = 0;
        for entry in &self.offsets {
            let (key, _) = (*entry)?;
            let data = retained.get(&key)?.slur_data.as_ref()?;
            let notes = end..end + data.notes.len();
            end = notes.end;
            let mut cell = data.tie_summary.borrow_mut();
            let summary = match cell.as_ref() {
                Some(summary) if summary.describes(&data.notes) => Rc::clone(summary),
                _ => {
                    let summary = Rc::new(TieBlockSummary::new(&data.notes));
                    *cell = Some(Rc::clone(&summary));
                    summary
                }
            };
            blocks.push(TieBlock {
                key,
                notes,
                summary,
            });
        }
        (end == self.notes.len()).then_some(blocks)
    }

    /// Keep the compacted lists for the next pass when every block maps to
    /// the retained data it was built from.
    pub(super) fn retain(
        self,
        cache: &mut LayoutCache,
        blocks: &[SlurDataBlock],
        retained: &HashMap<u64, RetainedSegment>,
    ) {
        cache.set_slur_lists(self.into_retained(blocks, retained));
    }

    fn into_retained(
        self,
        blocks: &[SlurDataBlock],
        retained: &HashMap<u64, RetainedSegment>,
    ) -> Option<RetainedSlurLists> {
        if self.offsets.len() != blocks.len() {
            return None;
        }
        let mut ranges = HashMap::with_capacity(blocks.len());
        let (mut event_end, mut note_end) = (0, 0);
        for (block, entry) in blocks.iter().zip(&self.offsets) {
            let (key, offset) = (*entry)?;
            if block.retained_key != Some(key) {
                return None;
            }
            // Compaction filters a block and its retained data with the same
            // predicate, so the retained lengths locate the compacted block.
            let data = retained.get(&key)?.slur_data.as_ref()?;
            let events = event_end..event_end + data.events.len();
            let notes = note_end..note_end + data.notes.len();
            (event_end, note_end) = (events.end, notes.end);
            let block = PriorBlock {
                events,
                notes,
                offset,
            };
            if ranges.insert(key, block).is_some() {
                return None;
            }
        }
        (event_end == self.events.len() && note_end == self.notes.len()).then_some(
            RetainedSlurLists {
                events: self.events,
                notes: self.notes,
                blocks: ranges,
            },
        )
    }
}
