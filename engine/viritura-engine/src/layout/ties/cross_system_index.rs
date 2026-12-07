//! Retained lookups for the cross-system tie pass.
//!
//! The cold pass builds a note-id lookup and the set of tie targets from
//! every tied note in the score, then emits the few ties whose ends lie on
//! different systems. Each system's block of the global tie-note list is its
//! retained segment's data, translated. A block summary records what the pass
//! reads from those notes apart from their positions: note ids, tie targets,
//! and the ties whose target is not in the block. Summaries live with the
//! retained data, and the score-wide lookups add or remove only the blocks
//! whose summary changed since the last pass.

use super::{cross_jump, CrossSystemTiePass, GlobalTieNote};
use crate::render::DisplayList;
use std::collections::{HashMap, HashSet};
use std::ops::Range;
use std::rc::Rc;

#[cfg(test)]
thread_local! {
    static SUMMARISED: std::cell::Cell<usize> = const { std::cell::Cell::new(0) };
}

/// Notes summarised for the retained cross-system tie lookups on this thread.
#[cfg(test)]
pub(crate) fn cross_system_tie_notes_summarised() -> usize {
    SUMMARISED.with(std::cell::Cell::get)
}

/// What the cross-system tie pass reads from one system's tie notes, apart
/// from their positions.
pub(crate) struct TieBlockSummary {
    /// Notes summarised. Compaction only removes notes, so an unchanged
    /// length means unchanged notes.
    len: usize,
    has_ties: bool,
    cross_jump: bool,
    /// Every note id, by position in the block.
    ids: Vec<Rc<str>>,
    /// Targets of ties other than laissez-vibrer ties.
    targets: Vec<Rc<str>>,
    /// `(note, tie)` positions of ties whose target is not in the block.
    outgoing: Vec<(usize, usize)>,
}

impl TieBlockSummary {
    pub(crate) fn new(notes: &[GlobalTieNote]) -> Self {
        #[cfg(test)]
        SUMMARISED.with(|count| count.set(count.get() + notes.len()));
        let own: HashSet<&str> = notes.iter().map(|note| note.note_id.as_ref()).collect();
        let mut summary = Self {
            len: notes.len(),
            has_ties: false,
            cross_jump: false,
            ids: notes.iter().map(|note| Rc::clone(&note.note_id)).collect(),
            targets: Vec::new(),
            outgoing: Vec::new(),
        };
        for (index, note) in notes.iter().enumerate() {
            summary.has_ties |= !note.ties.is_empty();
            for (tie_index, tie) in note.ties.iter().enumerate() {
                if tie.lv == Some(true) {
                    continue;
                }
                let Some(target) = tie.target.as_deref() else {
                    continue;
                };
                summary.targets.push(Rc::from(target));
                if tie.target_type.as_deref() == Some("crossJump") {
                    summary.cross_jump = true;
                } else if !own.contains(target) {
                    summary.outgoing.push((index, tie_index));
                }
            }
        }
        summary
    }

    pub(crate) fn describes(&self, notes: &[GlobalTieNote]) -> bool {
        self.len == notes.len()
    }
}

/// One system's block of the global tie-note list this pass.
pub(crate) struct TieBlock {
    pub(crate) key: u64,
    pub(crate) notes: Range<usize>,
    pub(crate) summary: Rc<TieBlockSummary>,
}

/// Score-wide note-id and tie-target lookups, combined from block summaries.
#[derive(Default)]
pub(crate) struct CrossSystemTieIndex {
    blocks: HashMap<u64, Rc<TieBlockSummary>>,
    /// Blocks and block positions of the notes carrying each id.
    ids: HashMap<Rc<str>, Vec<(u64, usize)>>,
    /// Ties targeting each id.
    targets: HashMap<Rc<str>, usize>,
    tied_blocks: usize,
    cross_jump_blocks: usize,
}

impl CrossSystemTieIndex {
    /// Bring the lookups up to `blocks`. Returns `false`, leaving the index
    /// empty, when two blocks share a key.
    pub(crate) fn update(&mut self, blocks: &[TieBlock]) -> bool {
        let mut current = HashSet::with_capacity(blocks.len());
        for block in blocks {
            if !current.insert(block.key) {
                *self = Self::default();
                return false;
            }
            match self.blocks.get(&block.key) {
                Some(prior) if Rc::ptr_eq(prior, &block.summary) => continue,
                Some(prior) => {
                    let prior = Rc::clone(prior);
                    self.remove(block.key, &prior);
                }
                None => {}
            }
            self.add(block.key, &block.summary);
        }
        let stale: Vec<(u64, Rc<TieBlockSummary>)> = self
            .blocks
            .iter()
            .filter(|(key, _)| !current.contains(key))
            .map(|(&key, summary)| (key, Rc::clone(summary)))
            .collect();
        for (key, summary) in stale {
            self.remove(key, &summary);
        }
        true
    }

    fn add(&mut self, key: u64, summary: &Rc<TieBlockSummary>) {
        for (index, id) in summary.ids.iter().enumerate() {
            self.ids
                .entry(Rc::clone(id))
                .or_default()
                .push((key, index));
        }
        for target in &summary.targets {
            *self.targets.entry(Rc::clone(target)).or_default() += 1;
        }
        self.tied_blocks += usize::from(summary.has_ties);
        self.cross_jump_blocks += usize::from(summary.cross_jump);
        self.blocks.insert(key, Rc::clone(summary));
    }

    fn remove(&mut self, key: u64, summary: &TieBlockSummary) {
        for id in &summary.ids {
            if let Some(entries) = self.ids.get_mut(id) {
                entries.retain(|&(block, _)| block != key);
                if entries.is_empty() {
                    self.ids.remove(id);
                }
            }
        }
        for target in &summary.targets {
            if let Some(count) = self.targets.get_mut(target) {
                *count -= 1;
                if *count == 0 {
                    self.targets.remove(target);
                }
            }
        }
        self.tied_blocks -= usize::from(summary.has_ties);
        self.cross_jump_blocks -= usize::from(summary.cross_jump);
        self.blocks.remove(&key);
    }

    /// Emit the cross-system ties of `pass.notes`, tiled by `blocks`, exactly
    /// as the cold pass does.
    pub(crate) fn render(
        &self,
        dl: &mut DisplayList,
        pass: &CrossSystemTiePass<'_>,
        blocks: &[TieBlock],
    ) {
        if self.tied_blocks == 0 {
            return;
        }
        let notes = pass.notes;
        if self.cross_jump_blocks > 0 {
            cross_jump::render(dl, notes, pass.sp, pass.config);
        }
        let starts: HashMap<u64, usize> = blocks
            .iter()
            .map(|block| (block.key, block.notes.start))
            .collect();
        let mut candidates = Vec::new();
        for block in blocks {
            for &(index, tie_index) in &block.summary.outgoing {
                let src = &notes[block.notes.start + index];
                let tie = &src.ties[tie_index];
                let Some(entries) = tie.target.as_deref().and_then(|id| self.ids.get(id)) else {
                    continue;
                };
                candidates.clear();
                candidates.extend(entries.iter().map(|(key, index)| starts[key] + index));
                candidates.sort_unstable();
                let referenced = self.targets.contains_key(src.note_id.as_ref());
                pass.emit_to_target(dl, src, tie, &candidates, referenced);
            }
        }
    }
}
