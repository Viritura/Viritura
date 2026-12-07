//! Incremental keep predicate for cross-system dependency compaction.
//!
//! The predicate is a function of every system's slur, glissando and tie
//! sources and of where slur targets sit. Each tracked block records what it
//! contributed, so a pass removes and adds only the contributions of the
//! blocks it collected again, and recomputes slur context only for the
//! targets those blocks touch. Predicate elements that disappear are mapped
//! back to the retained blocks that may still hold events kept for them.

use super::super::super::slurs::GlobalSlurEvent;
use super::super::super::ties::GlobalTieNote;
use super::{staff_key, StaffKey};
use std::collections::{HashMap, HashSet};
use std::hash::Hash;
use std::rc::Rc;

/// Multiset counts whose support is a predicate set.
struct Counts<K>(HashMap<K, usize>);

impl<K> Default for Counts<K> {
    fn default() -> Self {
        Self(HashMap::new())
    }
}

impl<K: Hash + Eq> Counts<K> {
    fn add(&mut self, key: K) {
        *self.0.entry(key).or_default() += 1;
    }

    /// Remove one occurrence, returning whether it was the last.
    fn remove(&mut self, key: &K) -> bool {
        match self.0.get_mut(key) {
            Some(count) if *count > 1 => {
                *count -= 1;
                false
            }
            Some(_) => {
                self.0.remove(key);
                true
            }
            None => false,
        }
    }
}

/// Values recorded per id, with multiplicity.
struct Occurrences<V>(HashMap<Rc<str>, Vec<V>>);

impl<V> Default for Occurrences<V> {
    fn default() -> Self {
        Self(HashMap::new())
    }
}

impl<V: PartialEq + Copy> Occurrences<V> {
    fn add(&mut self, id: &Rc<str>, value: V) {
        self.0.entry(Rc::clone(id)).or_default().push(value);
    }

    fn remove(&mut self, id: &str, value: V) {
        let Some(values) = self.0.get_mut(id) else {
            return;
        };
        if let Some(position) = values.iter().position(|&v| v == value) {
            values.swap_remove(position);
        }
        if values.is_empty() {
            self.0.remove(id);
        }
    }

    fn get(&self, id: &str) -> &[V] {
        self.0.get(id).map_or(&[], Vec::as_slice)
    }
}

/// What one block's spanner sources contribute. Compaction always keeps
/// sources, so these are the same before and after filtering.
#[derive(Default)]
pub(super) struct Sources {
    /// Slur and glissando target event ids.
    targets: Vec<Rc<str>>,
    /// `(slur target, source staff)` of every slur.
    slurs: Vec<(Rc<str>, StaffKey)>,
    slur_notes: Vec<Rc<str>>,
    tie_targets: Vec<Rc<str>>,
}

impl Sources {
    pub(super) fn collect(events: &[GlobalSlurEvent], notes: &[GlobalTieNote]) -> Self {
        let mut sources = Self::default();
        for event in events {
            for glissando in &event.glissandos {
                sources.targets.push(Rc::from(glissando.target.as_str()));
            }
            for slur in &event.slurs {
                let target: Rc<str> = Rc::from(slur.target.as_str());
                sources.targets.push(Rc::clone(&target));
                sources.slurs.push((target, staff_key(event)));
                let endpoints = slur.start_note.iter().chain(&slur.end_note);
                sources
                    .slur_notes
                    .extend(endpoints.map(|note| Rc::from(note.as_str())));
            }
        }
        for note in notes {
            let targets = note.ties.iter().filter_map(|tie| tie.target.as_deref());
            sources.tie_targets.extend(targets.map(Rc::from));
        }
        sources
    }
}

/// Ids of one block's kept events, event notes and tie notes.
#[derive(Default)]
struct Kept {
    events: Vec<(Rc<str>, StaffKey)>,
    notes: Vec<Rc<str>>,
    tie_notes: Vec<Rc<str>>,
}

impl Kept {
    fn len(&self) -> usize {
        self.events.len() + self.notes.len() + self.tie_notes.len()
    }
}

struct BlockRecord {
    stamp: u64,
    system_idx: usize,
    sources: Sources,
    kept: Kept,
}

/// A predicate element whose last contribution was removed this pass.
enum Released {
    Target(Rc<str>),
    SlurNote(Rc<str>),
    TieNote(Rc<str>),
    Context(StaffKey),
}

/// The graph nodes the cross-system overlay can query, maintained per block.
#[derive(Default)]
pub(super) struct KeepIndex {
    blocks: HashMap<u64, BlockRecord>,
    next_stamp: u64,
    target_events: Counts<Rc<str>>,
    target_slur_notes: Counts<Rc<str>>,
    target_tie_notes: Counts<Rc<str>>,
    /// Staves between a cross-system slur's systems, which keep obstacles.
    slur_context: Counts<StaffKey>,
    slurs_by_target: Occurrences<StaffKey>,
    /// Staff of every kept event, by event id.
    locations: Occurrences<StaffKey>,
    /// System of every kept event note and tie note, by note id.
    note_systems: Occurrences<usize>,
    tie_note_systems: Occurrences<usize>,
    released: Vec<Released>,
}

impl KeepIndex {
    /// Forget every block. Stamps keep increasing, so data summarized before
    /// the reset never matches a later record.
    pub(super) fn reset(&mut self) {
        let next_stamp = self.next_stamp;
        *self = Self::default();
        self.next_stamp = next_stamp;
    }

    /// Whether `key`'s data was filtered under this index and still sits at
    /// `system_idx`.
    pub(super) fn is_current(&self, key: u64, system_idx: usize, stamp: Option<u64>) -> bool {
        self.blocks
            .get(&key)
            .is_some_and(|record| Some(record.stamp) == stamp && record.system_idx == system_idx)
    }

    /// Tracked blocks absent from `current`.
    pub(super) fn departed(&self, current: &HashSet<u64>) -> Vec<u64> {
        self.blocks
            .keys()
            .filter(|key| !current.contains(key))
            .copied()
            .collect()
    }

    /// Replace the contributions of `stale` blocks with the sources of
    /// `fresh` ones, whose events are still unfiltered, and bring slur context
    /// up to date. Returns the items examined.
    pub(super) fn replace_sources(
        &mut self,
        stale: &[u64],
        fresh: &[(&[GlobalSlurEvent], &Sources)],
    ) -> usize {
        let old: Vec<BlockRecord> = stale
            .iter()
            .filter_map(|key| self.blocks.remove(key))
            .collect();
        let mut touched: HashSet<Rc<str>> = HashSet::new();
        let mut examined = 0;
        // Only slur targets carry context. Ids whose slurs come from fresh
        // sources are added from those sources below, so checking the
        // current slurs is enough for every other id.
        let slurs = &self.slurs_by_target.0;
        for record in &old {
            examined += record.kept.len();
            touched.extend(
                record
                    .sources
                    .slurs
                    .iter()
                    .map(|(target, _)| Rc::clone(target)),
            );
            let kept = record.kept.events.iter().map(|(id, _)| id);
            touched.extend(kept.filter(|id| slurs.contains_key(*id)).cloned());
        }
        for &(events, sources) in fresh {
            examined += events.len();
            touched.extend(sources.slurs.iter().map(|(target, _)| Rc::clone(target)));
            let ids = events.iter().map(|event| &event.event_id);
            touched.extend(ids.filter(|id| slurs.contains_key(*id)).cloned());
        }
        for target in &touched {
            self.slur_context_pairs(target, false);
        }
        for record in old {
            self.remove_sources(&record.sources);
            self.remove_kept(&record.kept, record.system_idx);
        }
        for &(events, sources) in fresh {
            self.add_sources(sources);
            for event in events {
                if self.is_target(&event.event_id) {
                    self.locations.add(&event.event_id, staff_key(event));
                }
            }
        }
        for target in &touched {
            self.slur_context_pairs(target, true);
        }
        examined
    }

    /// Track a block filtered under the current predicate, returning its
    /// stamp. Its slur targets were already located by
    /// [`Self::replace_sources`].
    pub(super) fn insert(
        &mut self,
        key: u64,
        system_idx: usize,
        sources: Sources,
        events: &[GlobalSlurEvent],
        notes: &[GlobalTieNote],
    ) -> u64 {
        let kept = self.index_kept(events, notes, true);
        self.next_stamp += 1;
        let stamp = self.next_stamp;
        let record = BlockRecord {
            stamp,
            system_idx,
            sources,
            kept,
        };
        self.blocks.insert(key, record);
        stamp
    }

    /// Re-record what a refiltered block keeps, returning its new stamp.
    /// Refiltering drops only events and notes that are neither sources nor
    /// targets, so the predicate itself is unchanged.
    pub(super) fn refiltered(
        &mut self,
        key: u64,
        events: &[GlobalSlurEvent],
        notes: &[GlobalTieNote],
    ) -> Option<u64> {
        let record = self.blocks.get_mut(&key)?;
        let (old, system_idx) = (std::mem::take(&mut record.kept), record.system_idx);
        self.remove_kept(&old, system_idx);
        let kept = self.index_kept(events, notes, false);
        self.next_stamp += 1;
        let record = self.blocks.get_mut(&key)?;
        record.kept = kept;
        record.stamp = self.next_stamp;
        Some(record.stamp)
    }

    /// Systems whose retained data may still hold events or notes kept only
    /// for a predicate element released this pass.
    pub(super) fn released_systems(&mut self) -> HashSet<usize> {
        let mut systems = HashSet::new();
        for released in std::mem::take(&mut self.released) {
            match released {
                Released::Target(id) if !self.is_target(&id) => {
                    systems.extend(self.locations.get(&id).iter().map(|key| key.0));
                }
                Released::SlurNote(id) if !self.target_slur_notes.0.contains_key(&id) => {
                    systems.extend(self.note_systems.get(&id));
                }
                Released::TieNote(id) if !self.target_tie_notes.0.contains_key(&id) => {
                    systems.extend(self.tie_note_systems.get(&id));
                }
                Released::Context(key) if !self.slur_context.0.contains_key(&key) => {
                    systems.insert(key.0);
                }
                _ => {}
            }
        }
        systems
    }

    pub(super) fn is_target(&self, event_id: &str) -> bool {
        self.target_events.0.contains_key(event_id)
    }

    pub(super) fn keep_event(&self, event: &GlobalSlurEvent) -> bool {
        self.slur_context.0.contains_key(&staff_key(event))
            || !event.slurs.is_empty()
            || !event.glissandos.is_empty()
            || self.is_target(&event.event_id)
            || event
                .note_positions
                .iter()
                .any(|(note_id, _, _)| self.target_slur_notes.0.contains_key(note_id))
    }

    pub(super) fn keep_note(&self, note: &GlobalTieNote) -> bool {
        !note.ties.is_empty() || self.target_tie_notes.0.contains_key(&note.note_id)
    }

    fn add_sources(&mut self, sources: &Sources) {
        for target in &sources.targets {
            self.target_events.add(Rc::clone(target));
        }
        for (target, staff) in &sources.slurs {
            self.slurs_by_target.add(target, *staff);
        }
        for note in &sources.slur_notes {
            self.target_slur_notes.add(Rc::clone(note));
        }
        for note in &sources.tie_targets {
            self.target_tie_notes.add(Rc::clone(note));
        }
    }

    fn remove_sources(&mut self, sources: &Sources) {
        for target in &sources.targets {
            if self.target_events.remove(target) {
                self.released.push(Released::Target(Rc::clone(target)));
            }
        }
        for (target, staff) in &sources.slurs {
            self.slurs_by_target.remove(target, *staff);
        }
        for note in &sources.slur_notes {
            if self.target_slur_notes.remove(note) {
                self.released.push(Released::SlurNote(Rc::clone(note)));
            }
        }
        for note in &sources.tie_targets {
            if self.target_tie_notes.remove(note) {
                self.released.push(Released::TieNote(Rc::clone(note)));
            }
        }
    }

    /// Record a block's kept events and notes. Slur targets of a freshly
    /// filtered block are already located.
    fn index_kept(
        &mut self,
        events: &[GlobalSlurEvent],
        notes: &[GlobalTieNote],
        targets_located: bool,
    ) -> Kept {
        let mut kept = Kept::default();
        for event in events {
            let staff = staff_key(event);
            if !(targets_located && self.is_target(&event.event_id)) {
                self.locations.add(&event.event_id, staff);
            }
            kept.events.push((Rc::clone(&event.event_id), staff));
            for (note_id, _, _) in &event.note_positions {
                self.note_systems.add(note_id, event.system_idx);
                kept.notes.push(Rc::clone(note_id));
            }
        }
        for note in notes {
            self.tie_note_systems.add(&note.note_id, note.system_idx);
            kept.tie_notes.push(Rc::clone(&note.note_id));
        }
        kept
    }

    fn remove_kept(&mut self, kept: &Kept, system_idx: usize) {
        for (id, staff) in &kept.events {
            self.locations.remove(id, *staff);
        }
        for note in &kept.notes {
            self.note_systems.remove(note, system_idx);
        }
        for note in &kept.tie_notes {
            self.tie_note_systems.remove(note, system_idx);
        }
    }

    /// Add or remove the context staves of every cross-system slur to
    /// `target`: both endpoint staves in each system the slur crosses.
    fn slur_context_pairs(&mut self, target: &str, add: bool) {
        let mut staves = Vec::new();
        for &(system, part, staff) in self.slurs_by_target.get(target) {
            for &(target_system, target_part, target_staff) in self.locations.get(target) {
                if target_system <= system {
                    continue;
                }
                for between in system..=target_system {
                    staves.push((between, part, staff));
                    staves.push((between, target_part, target_staff));
                }
            }
        }
        for key in staves {
            if add {
                self.slur_context.add(key);
            } else if self.slur_context.remove(&key) {
                self.released.push(Released::Context(key));
            }
        }
    }
}
