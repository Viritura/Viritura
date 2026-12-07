//! Slur plan records maintained per system across passes.
//!
//! Each system's compacted events are indexed under their system and local
//! position, so the tie graph and event candidates stay valid while other
//! systems change. A system is reindexed only when its planning hash
//! changes, and a slur elsewhere is replanned only when one of the event or
//! note ids its resolution read appears in a reindexed system.

use super::super::super::global_endpoints::GlobalSlurEvent;
use super::super::super::tie_chains::{resolve_endpoint, resolve_slur_target, TieGraph};
use super::{plan_slur, CompactedBlock, PlanRecords, PlannedSlurRecord};
use std::collections::{HashMap, HashSet};
use std::rc::Rc;

/// (system, local event index).
type Pos = (usize, usize);
/// (system, local event index, note or link index within the event).
type NotePos = (usize, usize, usize);

/// Every indexed occurrence, kept in global order so first and last
/// occurrences match a scan of the whole event list.
#[derive(Default)]
struct Graph {
    events: HashMap<Rc<str>, Vec<Pos>>,
    notes: HashMap<Rc<str>, Vec<NotePos>>,
    outgoing: HashMap<Rc<str>, Vec<(NotePos, Rc<str>)>>,
    incoming: HashMap<Rc<str>, Vec<(NotePos, Rc<str>)>>,
}

fn insert_sorted<V, K: Ord>(
    map: &mut HashMap<Rc<str>, Vec<V>>,
    id: &Rc<str>,
    value: V,
    key: impl Fn(&V) -> K,
) {
    let list = map.entry(Rc::clone(id)).or_default();
    let position = list.partition_point(|existing| key(existing) < key(&value));
    list.insert(position, value);
}

fn remove_sorted<V>(map: &mut HashMap<Rc<str>, Vec<V>>, id: &str, matches: impl Fn(&V) -> bool) {
    let Some(list) = map.get_mut(id) else {
        return;
    };
    if let Some(position) = list.iter().position(matches) {
        list.remove(position);
    }
    if list.is_empty() {
        map.remove(id);
    }
}

struct Planned {
    effective_source: Pos,
    target: Pos,
    start_note: Option<String>,
    end_note: Option<String>,
}

/// One authored slur and the ids its resolution read.
struct Entry {
    local: usize,
    slur: usize,
    deps: Vec<Rc<str>>,
    planned: Option<Planned>,
}

/// What one system contributed, kept so it can be withdrawn.
struct SystemRecord {
    plan: Option<u64>,
    events: Vec<Rc<str>>,
    notes: Vec<(Rc<str>, NotePos)>,
    links: Vec<(Rc<str>, Rc<str>, NotePos)>,
    entries: Vec<Entry>,
    /// Entries that plan a cross-system slur, in order.
    cross: Vec<usize>,
}

impl SystemRecord {
    fn len(&self) -> usize {
        self.events.len() + self.notes.len() + self.links.len()
    }

    fn ids(&self) -> impl Iterator<Item = &Rc<str>> {
        let notes = self.notes.iter().map(|(id, _)| id);
        let links = self
            .links
            .iter()
            .flat_map(|(source, target, _)| [source, target]);
        self.events.iter().chain(notes).chain(links)
    }
}

/// Incremental slur plan state for tiled per-system events.
#[derive(Default)]
pub(super) struct BlockRecords {
    graph: Graph,
    systems: HashMap<usize, SystemRecord>,
    /// Entries, as (system, entry), whose resolution read each id.
    dependents: HashMap<Rc<str>, HashSet<(usize, usize)>>,
    authored: usize,
}

/// The outcome of bringing [`BlockRecords`] up to date.
pub(super) struct RecordUpdate {
    pub(super) records: PlanRecords,
    /// Items indexed or withdrawn plus slurs replanned.
    pub(super) work: usize,
    pub(super) reused: bool,
    /// Whether most systems changed, so every record was rebuilt.
    pub(super) rebuilt: bool,
}

struct View<'a> {
    graph: &'a Graph,
    events: &'a [GlobalSlurEvent],
    starts: &'a HashMap<usize, usize>,
}

impl View<'_> {
    fn global(&self, (system, local): Pos) -> usize {
        self.starts[&system] + local
    }

    /// Global indices and positions of every occurrence of `event_id`.
    fn candidates(&self, event_id: &str) -> Option<(Vec<usize>, &[Pos])> {
        let positions = self.graph.events.get(event_id)?;
        let indices = positions.iter().map(|&pos| self.global(pos)).collect();
        Some((indices, positions))
    }
}

impl TieGraph for View<'_> {
    fn event_notes(&self, event_id: &str) -> Vec<&str> {
        let mut notes: Vec<&str> = Vec::new();
        for &pos in self
            .graph
            .events
            .get(event_id)
            .map_or(&[][..], Vec::as_slice)
        {
            for (note_id, _, _) in &self.events[self.global(pos)].note_positions {
                if !notes.contains(&note_id.as_ref()) {
                    notes.push(note_id);
                }
            }
        }
        notes
    }

    fn link(&self, note_id: &str, toward_start: bool) -> Option<&str> {
        let links = if toward_start {
            &self.graph.incoming
        } else {
            &self.graph.outgoing
        };
        links.get(note_id)?.first().map(|(_, other)| other.as_ref())
    }

    fn note_owner(&self, note_id: &str) -> Option<&str> {
        let &(system, local, _) = self.graph.notes.get(note_id)?.first()?;
        Some(&self.events[self.global((system, local))].event_id)
    }
}

impl BlockRecords {
    /// Bring the records up to date with `events`, tiled by `blocks` in
    /// ascending system order, and return this pass's plan records.
    pub(super) fn update(
        &mut self,
        events: &[GlobalSlurEvent],
        blocks: &[CompactedBlock],
    ) -> RecordUpdate {
        let starts: HashMap<usize, usize> = blocks
            .iter()
            .map(|block| (block.system_idx, block.events.start))
            .collect();
        let mut changed: Vec<&CompactedBlock> = blocks
            .iter()
            .filter(|block| {
                block.plan.is_none()
                    || self
                        .systems
                        .get(&block.system_idx)
                        .is_none_or(|record| record.plan != block.plan)
            })
            .collect();
        // Withdrawing most systems one by one costs more than a rebuild.
        let rebuilt = 2 * changed.len() > blocks.len();
        if rebuilt {
            *self = Self::default();
            changed = blocks.iter().collect();
        }
        let mut withdrawn: Vec<usize> = self
            .systems
            .keys()
            .filter(|system| !starts.contains_key(system))
            .copied()
            .collect();
        withdrawn.extend(changed.iter().map(|block| block.system_idx));
        let mut dirty: HashSet<Rc<str>> = HashSet::new();
        let mut work = 0;
        for &system in &withdrawn {
            if let Some(record) = self.systems.remove(&system) {
                work += self.withdraw(system, record, &mut dirty);
            }
        }
        for block in &changed {
            let record = self.index(block, &events[block.events.clone()]);
            work += record.len();
            dirty.extend(record.ids().cloned());
            self.authored += record.entries.len();
            self.systems.insert(block.system_idx, record);
        }

        let mut replan: HashSet<(usize, usize)> = HashSet::new();
        for id in &dirty {
            if let Some(entries) = self.dependents.get(id) {
                replan.extend(entries.iter().copied());
            }
        }
        for block in &changed {
            let entries = self.systems[&block.system_idx].entries.len();
            replan.extend((0..entries).map(|entry| (block.system_idx, entry)));
        }
        let reused = withdrawn.is_empty() && replan.is_empty();
        work += replan.len();
        let mut replanned_systems = HashSet::new();
        for (system, entry) in replan {
            self.replan(events, &starts, system, entry);
            replanned_systems.insert(system);
        }
        for system in replanned_systems {
            let record = self.systems.get_mut(&system).expect("replanned system");
            record.cross = (0..record.entries.len())
                .filter(|&entry| record.entries[entry].planned.is_some())
                .collect();
        }
        RecordUpdate {
            records: self.records(events, blocks, &starts),
            work,
            reused,
            rebuilt,
        }
    }

    /// Withdraw a system's index entries and its slurs' dependencies,
    /// adding every id it held to `dirty`. Returns the items withdrawn.
    fn withdraw(
        &mut self,
        system: usize,
        record: SystemRecord,
        dirty: &mut HashSet<Rc<str>>,
    ) -> usize {
        for (local, id) in record.events.iter().enumerate() {
            remove_sorted(&mut self.graph.events, id, |&pos| pos == (system, local));
        }
        for (id, pos) in &record.notes {
            remove_sorted(&mut self.graph.notes, id, |existing| existing == pos);
        }
        for (source, target, pos) in &record.links {
            remove_sorted(&mut self.graph.outgoing, source, |(existing, _)| {
                existing == pos
            });
            remove_sorted(&mut self.graph.incoming, target, |(existing, _)| {
                existing == pos
            });
        }
        for (index, entry) in record.entries.iter().enumerate() {
            self.drop_dependents(system, index, &entry.deps);
        }
        self.authored -= record.entries.len();
        dirty.extend(record.ids().cloned());
        record.len()
    }

    fn drop_dependents(&mut self, system: usize, entry: usize, deps: &[Rc<str>]) {
        for id in deps {
            if let Some(entries) = self.dependents.get_mut(id) {
                entries.remove(&(system, entry));
                if entries.is_empty() {
                    self.dependents.remove(id);
                }
            }
        }
    }

    /// Index one system's events, with unplanned entries for its slurs.
    fn index(&mut self, block: &CompactedBlock, events: &[GlobalSlurEvent]) -> SystemRecord {
        let system = block.system_idx;
        let mut record = SystemRecord {
            plan: block.plan,
            events: Vec::with_capacity(events.len()),
            notes: Vec::new(),
            links: Vec::new(),
            entries: Vec::new(),
            cross: Vec::new(),
        };
        for (local, event) in events.iter().enumerate() {
            insert_sorted(
                &mut self.graph.events,
                &event.event_id,
                (system, local),
                |&pos| pos,
            );
            record.events.push(Rc::clone(&event.event_id));
            for (index, (note_id, _, _)) in event.note_positions.iter().enumerate() {
                let pos = (system, local, index);
                insert_sorted(&mut self.graph.notes, note_id, pos, |&pos| pos);
                record.notes.push((Rc::clone(note_id), pos));
            }
            for (index, (source, target)) in event.tie_links.iter().enumerate() {
                let pos = (system, local, index);
                let link = (pos, Rc::clone(target));
                insert_sorted(&mut self.graph.outgoing, source, link, |link| link.0);
                let link = (pos, Rc::clone(source));
                insert_sorted(&mut self.graph.incoming, target, link, |link| link.0);
                record
                    .links
                    .push((Rc::clone(source), Rc::clone(target), pos));
            }
            record
                .entries
                .extend((0..event.slurs.len()).map(|slur| Entry {
                    local,
                    slur,
                    deps: Vec::new(),
                    planned: None,
                }));
        }
        record
    }

    /// Resolve one slur through tie chains against the current index.
    fn replan(
        &mut self,
        events: &[GlobalSlurEvent],
        starts: &HashMap<usize, usize>,
        system: usize,
        index: usize,
    ) {
        let entry = &mut self
            .systems
            .get_mut(&system)
            .expect("planned system")
            .entries[index];
        let (local, slur) = (entry.local, entry.slur);
        let old = std::mem::take(&mut entry.deps);
        self.drop_dependents(system, index, &old);
        let view = View {
            graph: &self.graph,
            events,
            starts,
        };
        let src = &events[view.global((system, local))];
        let authored = &src.slurs[slur];
        let mut deps: Vec<Rc<str>> =
            vec![Rc::clone(&src.event_id), Rc::from(authored.target.as_str())];
        let mut visit = |note: &str| deps.push(Rc::from(note));
        let source = resolve_endpoint(
            &view,
            &src.event_id,
            authored.start_note.as_deref(),
            true,
            &mut visit,
        );
        let target = resolve_slur_target(
            &view,
            &authored.target,
            authored.end_note.as_deref(),
            src.endpoint.mag < 1.0,
            &mut visit,
        );
        deps.push(Rc::from(source.event_id.as_str()));
        deps.push(Rc::from(target.event_id.as_str()));
        let planned = view
            .candidates(&source.event_id)
            .zip(view.candidates(&target.event_id))
            .and_then(
                |((sources, source_positions), (targets, target_positions))| {
                    let (effective, target_index) = plan_slur(events, &sources, &targets, src)?;
                    let position = |indices: &[usize], positions: &[Pos], index: usize| {
                        positions[indices.iter().position(|&i| i == index).expect("candidate")]
                    };
                    Some(Planned {
                        effective_source: position(&sources, source_positions, effective),
                        target: position(&targets, target_positions, target_index),
                        start_note: source.note_id.clone(),
                        end_note: target.note_id.clone(),
                    })
                },
            );
        deps.sort_unstable();
        deps.dedup();
        for id in &deps {
            self.dependents
                .entry(Rc::clone(id))
                .or_default()
                .insert((system, index));
        }
        let entry = &mut self
            .systems
            .get_mut(&system)
            .expect("planned system")
            .entries[index];
        entry.deps = deps;
        entry.planned = planned;
    }

    /// Materialize this pass's records in global event order.
    fn records(
        &self,
        events: &[GlobalSlurEvent],
        blocks: &[CompactedBlock],
        starts: &HashMap<usize, usize>,
    ) -> PlanRecords {
        let view = View {
            graph: &self.graph,
            events,
            starts,
        };
        let mut records = PlanRecords {
            has_slurs: self.authored > 0,
            ..PlanRecords::default()
        };
        let mut referenced: HashSet<&str> = HashSet::new();
        for block in blocks {
            let record = &self.systems[&block.system_idx];
            for &index in &record.cross {
                let entry = &record.entries[index];
                let Some(planned) = &entry.planned else {
                    continue;
                };
                referenced.extend(planned.start_note.as_deref());
                referenced.extend(planned.end_note.as_deref());
                records.slurs.push(PlannedSlurRecord {
                    source: block.events.start + entry.local,
                    effective_source: view.global(planned.effective_source),
                    target: view.global(planned.target),
                    slur_index: entry.slur,
                    start_note: planned.start_note.clone(),
                    end_note: planned.end_note.clone(),
                });
            }
        }
        for note_id in referenced {
            let last = self.graph.notes.get(note_id).and_then(|notes| notes.last());
            if let Some(&(system, local, position)) = last {
                records.notes.push((view.global((system, local)), position));
            }
        }
        records
    }
}
