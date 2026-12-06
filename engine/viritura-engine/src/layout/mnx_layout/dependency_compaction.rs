//! Cross-system dependency compaction, reused across edits.
//!
//! The overlay only queries spanner endpoints and the staff context of
//! cross-system slurs, so every pass drops the other collected events and
//! notes. The keep predicate is a function of the slur, glissando and tie
//! sources, which compaction always keeps, and of where their target events
//! sit. Each retained system carries order-independent hashes of both, so an
//! edit that leaves them unchanged reuses the previous predicate and filters
//! only the systems collected this pass: data already filtered by the same
//! predicate is a fixed point. The same summaries carry an ordered planning
//! hash that lets the slur plan replay its records.

use super::super::slurs::{GlobalSlurEvent, SlurPlanMemo, SystemSlurBounds};
use super::super::ties::GlobalTieNote;
use crate::layout::cache::{
    LayoutCache, RetainedSegment, RetainedSlurData, SlurDataBlock, SlurDataSummary,
};
use std::collections::{hash_map::DefaultHasher, HashMap, HashSet};
use std::hash::{Hash, Hasher};
use std::ops::Range;

type StaffKey = (usize, usize, usize);

/// Compaction state carried across passes in the layout cache.
#[derive(Default)]
pub(in crate::layout) struct DependencyCompaction {
    predicate: Option<CachedPredicate>,
    pub(in crate::layout) plan: SlurPlanMemo,
    /// (events filtered, events collected) in the most recent pass.
    pub(in crate::layout) last_filtered: (usize, usize),
    /// (collected, kept) spanner bounds in the most recent pass.
    pub(in crate::layout) spanner_bounds: (usize, usize),
    pub(in crate::layout) fresh_spanner_bounds: usize,
    pub(in crate::layout) cleared_context_systems: usize,
    #[cfg(test)]
    pub(in crate::layout) snapshot: Option<SpannerSnapshot>,
}

#[cfg(test)]
#[derive(Default, Debug, PartialEq)]
pub(in crate::layout) struct SpannerSnapshot {
    events: Vec<GlobalSlurEvent>,
    notes: Vec<GlobalTieNote>,
    bounds: HashMap<StaffKey, SystemSlurBounds>,
}

#[cfg(test)]
impl SpannerSnapshot {
    pub(in crate::layout) fn assert_matches(&self, expected: &Self) {
        assert_eq!(self.events.len(), expected.events.len(), "slur event count");
        for (index, (actual, expected)) in self.events.iter().zip(&expected.events).enumerate() {
            let mut actual = actual.clone();
            Self::align_position(&mut actual.x, expected.x);
            Self::align_position(&mut actual.eff_staff_y, expected.eff_staff_y);
            Self::align_position(&mut actual.part_top_staff_y, expected.part_top_staff_y);
            Self::align_optional_position(
                &mut actual.accidental_right_x,
                expected.accidental_right_x,
            );
            Self::align_optional_position(&mut actual.dot_right_x, expected.dot_right_x);
            for (actual, expected) in actual
                .note_positions
                .iter_mut()
                .zip(&expected.note_positions)
            {
                Self::align_position(&mut actual.2, expected.2);
            }
            assert_eq!(&actual, expected, "slur event {index}");
        }
        assert_eq!(self.notes.len(), expected.notes.len(), "tie note count");
        for (index, (actual, expected)) in self.notes.iter().zip(&expected.notes).enumerate() {
            let mut actual = actual.clone();
            Self::align_position(&mut actual.x, expected.x);
            Self::align_position(&mut actual.stem_x, expected.stem_x);
            Self::align_position(&mut actual.measure_left_x, expected.measure_left_x);
            Self::align_position(&mut actual.measure_right_x, expected.measure_right_x);
            Self::align_position(&mut actual.eff_staff_y, expected.eff_staff_y);
            assert_eq!(&actual, expected, "tie note {index}");
        }
        assert_eq!(
            self.bounds.len(),
            expected.bounds.len(),
            "staff bound count"
        );
        for (key, expected) in &expected.bounds {
            let mut actual = *self.bounds.get(key).expect("expected staff bounds");
            Self::align_position(&mut actual.left_x, expected.left_x);
            Self::align_position(&mut actual.right_x, expected.right_x);
            assert_eq!(&actual, expected, "staff bounds {key:?}");
        }
    }

    fn align_position(actual: &mut f64, expected: f64) {
        // Retained translation can differ only at floating-point round-off.
        assert!((*actual - expected).abs() <= 1e-9, "{actual} != {expected}");
        *actual = expected;
    }

    fn align_optional_position(actual: &mut Option<f64>, expected: Option<f64>) {
        if let (Some(actual), Some(expected)) = (actual.as_mut(), expected) {
            Self::align_position(actual, expected);
        }
    }
}

impl DependencyCompaction {
    pub(in crate::layout) fn invalidate(&mut self) {
        #[cfg(test)]
        let capture = self.snapshot.is_some();
        *self = Self::default();
        #[cfg(test)]
        if capture {
            self.snapshot = Some(Default::default());
        }
    }
}

struct CachedPredicate {
    id: u64,
    sources: u64,
    targets: u64,
    predicate: CompactionPredicate,
}

/// The graph nodes the cross-system overlay can query.
struct CompactionPredicate {
    target_events: HashSet<String>,
    target_slur_notes: HashSet<String>,
    slur_context_staves: HashSet<StaffKey>,
    target_tie_notes: HashSet<String>,
}

impl CompactionPredicate {
    /// Cross-system slurs also query boundary notes and intervening
    /// obstacles, so every staff between a slur's systems stays in context.
    fn from_list(events: &[GlobalSlurEvent], notes: &[GlobalTieNote]) -> Self {
        let mut target_events: HashSet<String> = HashSet::new();
        let mut target_slur_notes: HashSet<String> = HashSet::new();
        for event in events {
            for glissando in &event.glissandos {
                target_events.insert(glissando.target.clone());
            }
            for slur in &event.slurs {
                target_events.insert(slur.target.clone());
                target_slur_notes.extend(slur.start_note.iter().cloned());
                target_slur_notes.extend(slur.end_note.iter().cloned());
            }
        }
        let mut target_locations: HashMap<&str, Vec<StaffKey>> = HashMap::new();
        for event in events {
            if target_events.contains(event.event_id.as_ref()) {
                target_locations
                    .entry(event.event_id.as_ref())
                    .or_default()
                    .push(staff_key(event));
            }
        }
        let mut slur_context_staves = HashSet::new();
        for event in events {
            for slur in &event.slurs {
                let Some(targets) = target_locations.get(slur.target.as_str()) else {
                    continue;
                };
                for &(target_system, target_part, target_staff) in targets {
                    if target_system <= event.system_idx {
                        continue;
                    }
                    for system in event.system_idx..=target_system {
                        slur_context_staves.insert((system, event.part_index, event.staff_idx));
                        slur_context_staves.insert((system, target_part, target_staff));
                    }
                }
            }
        }
        let target_tie_notes = notes
            .iter()
            .flat_map(|note| note.ties.iter().filter_map(|tie| tie.target.clone()))
            .collect();
        Self {
            target_events,
            target_slur_notes,
            slur_context_staves,
            target_tie_notes,
        }
    }

    fn keep_event(&self, event: &GlobalSlurEvent) -> bool {
        self.slur_context_staves.contains(&staff_key(event))
            || !event.slurs.is_empty()
            || !event.glissandos.is_empty()
            || self.target_events.contains(event.event_id.as_ref())
            || event
                .note_positions
                .iter()
                .any(|(note_id, _, _)| self.target_slur_notes.contains(note_id.as_ref()))
    }

    fn keep_note(&self, note: &GlobalTieNote) -> bool {
        !note.ties.is_empty() || self.target_tie_notes.contains(note.note_id.as_ref())
    }

    /// Filter one retained system's slur data and record its summary.
    fn compact_retained(&self, data: &mut RetainedSlurData, summary: Option<SlurDataSummary>) {
        data.events.retain(|event| self.keep_event(event));
        data.notes.retain(|note| self.keep_note(note));
        let required = required_bounds(&data.events, &data.notes);
        data.bounds.retain(|(key, _)| required.contains(key));
        data.compaction = summary;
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
    let filtered = match state {
        Some(state) if blocks_tile(blocks, lists.events.len(), lists.notes.len()) => {
            lists.compact_blocks(blocks, state)
        }
        state => {
            if let Some(state) = state {
                state.predicate = None;
                state.plan.topology = None;
            }
            lists.compact_all();
            collected
        }
    };
    if let Some(cache) = cache {
        let state = cache.dependency_compaction();
        state.spanner_bounds = (full_bounds, lists.bounds.len());
        state.fresh_spanner_bounds = blocks.iter().map(|block| block.fresh_bounds).sum();
        state.last_filtered = (filtered, collected);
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
/// retained segments.
fn blocks_tile(blocks: &[SlurDataBlock], events: usize, notes: usize) -> bool {
    let mut keys = HashSet::with_capacity(blocks.len());
    let (mut event_end, mut note_end) = (0, 0);
    for block in blocks {
        if block.events.start != event_end
            || block.notes.start != note_end
            || block.retained_key.is_some_and(|key| !keys.insert(key))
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

impl Lists<'_> {
    /// Untracked fallback: filter everything under a freshly built predicate.
    fn compact_all(&mut self) {
        let predicate = CompactionPredicate::from_list(self.events, self.notes);
        self.events.retain(|event| predicate.keep_event(event));
        self.notes.retain(|note| predicate.keep_note(note));
        let required: HashSet<StaffKey> = required_bounds(self.events, self.notes);
        self.bounds.retain(|key, _| required.contains(key));
        for segment in self.retained.values_mut() {
            if let Some(data) = segment.slur_data.as_mut() {
                predicate.compact_retained(data, None);
            }
        }
    }

    fn summary(&self, block: &SlurDataBlock) -> Option<SlurDataSummary> {
        let key = block.retained_key?;
        self.retained.get(&key)?.slur_data.as_ref()?.compaction
    }

    /// Order-independent (sources, targets) hashes of the current lists
    /// under `cached`, using retained summaries where they apply.
    fn dependency_hashes(&self, blocks: &[SlurDataBlock], cached: &CachedPredicate) -> (u64, u64) {
        let targets = &cached.predicate.target_events;
        blocks
            .iter()
            .fold((0u64, 0u64), |(sources, target_sum), block| {
                let (s, t) = match self.summary(block).filter(|s| s.predicate == cached.id) {
                    Some(summary) => (summary.sources, summary.targets),
                    None => (
                        source_hash(
                            &self.events[block.events.clone()],
                            &self.notes[block.notes.clone()],
                        ),
                        target_hash(&self.events[block.events.clone()], targets),
                    ),
                };
                (sources.wrapping_add(s), target_sum.wrapping_add(t))
            })
    }

    /// Compact block by block, reusing the cached predicate when the
    /// dependency hashes prove it unchanged. Returns the events filtered.
    fn compact_blocks(
        &mut self,
        blocks: &[SlurDataBlock],
        state: &mut DependencyCompaction,
    ) -> usize {
        let reused = state.predicate.take().filter(|cached| {
            self.dependency_hashes(blocks, cached) == (cached.sources, cached.targets)
        });
        let hit = reused.is_some();
        let (mut cached, pending): (CachedPredicate, Vec<bool>) = match reused {
            Some(cached) => {
                let pending = blocks
                    .iter()
                    .map(|block| self.summary(block).is_none_or(|s| s.predicate != cached.id))
                    .collect();
                (cached, pending)
            }
            None => {
                let predicate = CompactionPredicate::from_list(self.events, self.notes);
                let cached = CachedPredicate {
                    id: 0,
                    sources: 0,
                    targets: 0,
                    predicate,
                };
                (cached, vec![true; blocks.len()])
            }
        };
        let predicate = &cached.predicate;
        let event_ranges = retain_blocks(
            self.events,
            blocks.iter().map(|block| block.events.clone()),
            &pending,
            |event| predicate.keep_event(event),
        );
        let note_ranges = retain_blocks(
            self.notes,
            blocks.iter().map(|block| block.notes.clone()),
            &pending,
            |note| predicate.keep_note(note),
        );
        if hit {
            let systems: HashSet<usize> = blocks
                .iter()
                .zip(&pending)
                .filter_map(|(block, &pending)| pending.then_some(block.system_idx))
                .collect();
            let required = pending_bounds(self, &event_ranges, &note_ranges, &pending);
            self.bounds
                .retain(|key, _| !systems.contains(&key.0) || required.contains(key));
        } else {
            let required = required_bounds(self.events, self.notes);
            self.bounds.retain(|key, _| required.contains(key));
        }

        // Fresh summaries for every filtered block. Sources and targets are
        // kept by the predicate, so they hash the same before and after.
        let mut summaries: Vec<Option<SlurDataSummary>> = Vec::with_capacity(blocks.len());
        for (index, block) in blocks.iter().enumerate() {
            let summary = if pending[index] {
                let events = &self.events[event_ranges[index].clone()];
                let notes = &self.notes[note_ranges[index].clone()];
                Some(SlurDataSummary {
                    predicate: cached.id,
                    sources: source_hash(events, notes),
                    targets: target_hash(events, &predicate.target_events),
                    plan: plan_hash(events),
                })
            } else {
                self.summary(block)
            };
            summaries.push(summary);
        }
        if !hit {
            let (sources, targets) = summaries.iter().flatten().fold((0u64, 0u64), |acc, s| {
                (acc.0.wrapping_add(s.sources), acc.1.wrapping_add(s.targets))
            });
            cached.sources = sources;
            cached.targets = targets;
            cached.id = hash_one((sources, targets));
            for summary in summaries.iter_mut().flatten() {
                summary.predicate = cached.id;
            }
        }
        let predicate = &cached.predicate;
        let mut filtered = 0;
        for ((block, summary), &pending) in blocks.iter().zip(&summaries).zip(&pending) {
            if !pending {
                continue;
            }
            filtered += block.events.len();
            let data = block
                .retained_key
                .and_then(|key| self.retained.get_mut(&key))
                .and_then(|segment| segment.slur_data.as_mut());
            if let Some(data) = data {
                predicate.compact_retained(data, *summary);
            }
        }
        let mut topology = DefaultHasher::new();
        summaries.len().hash(&mut topology);
        for summary in summaries.iter().flatten() {
            summary.plan.hash(&mut topology);
        }
        state.plan.topology = Some(topology.finish());
        state.predicate = Some(cached);
        filtered
    }
}

/// Filter the `pending` blocks of `items` in place, returning every block's
/// new range.
fn retain_blocks<T>(
    items: &mut Vec<T>,
    ranges: impl Iterator<Item = Range<usize>>,
    pending: &[bool],
    keep: impl Fn(&T) -> bool,
) -> Vec<Range<usize>> {
    let ends: Vec<usize> = ranges.map(|range| range.end).collect();
    let mut kept = vec![0usize; ends.len()];
    let (mut index, mut block) = (0usize, 0usize);
    items.retain(|item| {
        while ends[block] <= index {
            block += 1;
        }
        index += 1;
        let keep = !pending[block] || keep(item);
        kept[block] += usize::from(keep);
        keep
    });
    let mut start = 0;
    kept.into_iter()
        .map(|count| {
            let range = start..start + count;
            start += count;
            range
        })
        .collect()
}

fn required_bounds(events: &[GlobalSlurEvent], notes: &[GlobalTieNote]) -> HashSet<StaffKey> {
    events
        .iter()
        .map(staff_key)
        .chain(notes.iter().map(note_staff_key))
        .collect()
}

fn pending_bounds(
    lists: &Lists<'_>,
    event_ranges: &[Range<usize>],
    note_ranges: &[Range<usize>],
    pending: &[bool],
) -> HashSet<StaffKey> {
    let mut required = HashSet::new();
    for (index, &pending) in pending.iter().enumerate() {
        if pending {
            required.extend(required_bounds(
                &lists.events[event_ranges[index].clone()],
                &lists.notes[note_ranges[index].clone()],
            ));
        }
    }
    required
}

fn hash_one(value: impl Hash) -> u64 {
    let mut hasher = DefaultHasher::new();
    value.hash(&mut hasher);
    hasher.finish()
}

/// Hash what identifies an event's slurs: their targets and note endpoints.
fn hash_slur_endpoints(event: &GlobalSlurEvent, hasher: &mut DefaultHasher) {
    event.slurs.len().hash(hasher);
    for slur in &event.slurs {
        (&slur.target, &slur.start_note, &slur.end_note).hash(hasher);
    }
}

/// Sum of per-source hashes: slur and glissando events and tied notes.
fn source_hash(events: &[GlobalSlurEvent], notes: &[GlobalTieNote]) -> u64 {
    let mut sum = 0u64;
    for event in events {
        if event.slurs.is_empty() && event.glissandos.is_empty() {
            continue;
        }
        let mut hasher = DefaultHasher::new();
        (0u8, staff_key(event), event.event_id.as_ref()).hash(&mut hasher);
        hash_slur_endpoints(event, &mut hasher);
        event.glissandos.len().hash(&mut hasher);
        for glissando in &event.glissandos {
            glissando.target.hash(&mut hasher);
        }
        sum = sum.wrapping_add(hasher.finish());
    }
    for note in notes.iter().filter(|note| !note.ties.is_empty()) {
        let mut hasher = DefaultHasher::new();
        (1u8, note.ties.len()).hash(&mut hasher);
        for tie in &note.ties {
            tie.target.hash(&mut hasher);
        }
        sum = sum.wrapping_add(hasher.finish());
    }
    sum
}

/// Sum of hashes of the events located at a predicate target.
fn target_hash(events: &[GlobalSlurEvent], targets: &HashSet<String>) -> u64 {
    events
        .iter()
        .filter(|event| targets.contains(event.event_id.as_ref()))
        .fold(0u64, |sum, event| {
            sum.wrapping_add(hash_one((2u8, event.event_id.as_ref(), staff_key(event))))
        })
}

/// Ordered hash of everything slur planning reads from `events`.
fn plan_hash(events: &[GlobalSlurEvent]) -> u64 {
    let mut hasher = DefaultHasher::new();
    events.len().hash(&mut hasher);
    for event in events {
        (
            event.event_id.as_ref(),
            staff_key(event),
            event.endpoint.mag < 1.0,
        )
            .hash(&mut hasher);
        hash_slur_endpoints(event, &mut hasher);
        event.note_positions.len().hash(&mut hasher);
        for (note_id, _, _) in &event.note_positions {
            note_id.as_ref().hash(&mut hasher);
        }
        event.tie_links.len().hash(&mut hasher);
        for (source, target) in &event.tie_links {
            (source.as_ref(), target.as_ref()).hash(&mut hasher);
        }
    }
    hasher.finish()
}
