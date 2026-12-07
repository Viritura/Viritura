//! Per-layout memo of which parts carry lyric lines and of the score's lyric
//! dependency.
//!
//! Every rendered staff asks whether its part has lyrics before it collects
//! extender context, and answering scans every measure of the part. A layout
//! pass renders each system's staves at least once, so without the memo the
//! scan repeats once per system and grows with score length on local edits.
//! The dependency is likewise resolved at most once per layout, or adopted
//! from the layout cache when an edit left its inputs untouched.

use super::dependency::LyricDependency;
use crate::model::Score;
use std::cell::RefCell;
use std::marker::PhantomData;
use std::sync::Arc;

struct PresenceMemo {
    score: *const Score,
    parts: Vec<Option<bool>>,
    dependency: Option<Arc<LyricDependency>>,
}

thread_local! {
    static PRESENCE: RefCell<Option<PresenceMemo>> = const { RefCell::new(None) };
}

#[cfg(test)]
thread_local! {
    static PART_SCANS: std::cell::Cell<usize> = const { std::cell::Cell::new(0) };
}

#[cfg(test)]
pub(in crate::layout) fn take_part_lyric_scans() -> usize {
    PART_SCANS.with(|scans| scans.replace(0))
}

/// Keeps the memo alive for one layout of `score`. The borrow guarantees the
/// score is neither mutated nor freed while its address keys the memo.
pub(in crate::layout) struct LyricPresenceScope<'a> {
    previous: Option<PresenceMemo>,
    _score: PhantomData<&'a Score>,
}

impl<'a> LyricPresenceScope<'a> {
    pub(in crate::layout) fn enter(score: &'a Score) -> Self {
        let memo = PresenceMemo {
            score: std::ptr::from_ref(score),
            parts: vec![None; score.parts.len()],
            dependency: None,
        };
        Self {
            previous: PRESENCE.with(|presence| presence.replace(Some(memo))),
            _score: PhantomData,
        }
    }
}

impl Drop for LyricPresenceScope<'_> {
    fn drop(&mut self) {
        let previous = self.previous.take();
        PRESENCE.with(|presence| *presence.borrow_mut() = previous);
    }
}

fn memoized(score: &Score, part_index: usize) -> Option<bool> {
    PRESENCE.with(|presence| {
        presence
            .borrow()
            .as_ref()
            .filter(|memo| std::ptr::eq(memo.score, score))
            .and_then(|memo| memo.parts.get(part_index).copied().flatten())
    })
}

fn remember(score: &Score, part_index: usize, has_lines: bool) {
    PRESENCE.with(|presence| {
        if let Some(slot) = presence
            .borrow_mut()
            .as_mut()
            .filter(|memo| std::ptr::eq(memo.score, score))
            .and_then(|memo| memo.parts.get_mut(part_index))
        {
            *slot = Some(has_lines);
        }
    });
}

pub(super) fn part_has_lyric_lines(score: &Score, part_index: usize) -> bool {
    let Some(part) = score.parts.get(part_index) else {
        return false;
    };
    if let Some(has_lines) = memoized(score, part_index) {
        return has_lines;
    }
    #[cfg(test)]
    PART_SCANS.with(|scans| scans.set(scans.get() + 1));
    let has_lines = (1..=part.staves.max(1))
        .any(|staff| crate::layout::resolve::part_staff_has_lyrics(part, staff));
    remember(score, part_index, has_lines);
    has_lines
}

/// The lyric dependency of `score`, scanned at most once per layout pass.
pub(super) fn dependency(score: &Score) -> Arc<LyricDependency> {
    let memoized = PRESENCE.with(|presence| {
        presence
            .borrow()
            .as_ref()
            .filter(|memo| std::ptr::eq(memo.score, score))
            .and_then(|memo| memo.dependency.clone())
    });
    memoized.unwrap_or_else(|| {
        let dependency = Arc::new(LyricDependency::scan(score));
        adopt(score, &dependency);
        dependency
    })
}

/// Use `dependency` for the rest of this layout of `score`.
pub(super) fn adopt(score: &Score, dependency: &Arc<LyricDependency>) {
    PRESENCE.with(|presence| {
        if let Some(memo) = presence
            .borrow_mut()
            .as_mut()
            .filter(|memo| std::ptr::eq(memo.score, score))
        {
            memo.dependency = Some(Arc::clone(dependency));
        }
    });
}
