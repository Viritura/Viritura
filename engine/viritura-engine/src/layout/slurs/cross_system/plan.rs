//! One pass of endpoint resolution for cross-system slurs.
//!
//! Every authored slur's endpoints are resolved through tie chains before
//! context assembly. When compaction tiles the events by system, the plan
//! memo keeps per-system records and replans only the slurs whose inputs a
//! changed system touched. The emission pass replays the planned slurs in
//! event order, and paged context assembly uses the touched systems to skip
//! obstacle shapes no broken piece can query.

mod block_records;

use super::super::broken_segments::StaffEvents;
use super::super::global_endpoints::GlobalSlurEvent;
use super::super::tie_chains::build_global_tie_chain_index;
use crate::layout::render_geometry::staff_obstacle_band;
use crate::model::event::Slur;
use block_records::BlockRecords;
use std::collections::{HashMap, HashSet};
use std::ops::Range;

pub(in crate::layout::slurs) struct PlannedSlur {
    pub(in crate::layout::slurs) source: usize,
    pub(in crate::layout::slurs) effective_source: usize,
    pub(in crate::layout::slurs) target: usize,
    /// The authored slur with tie-resolved `start_note` / `end_note`.
    pub(in crate::layout::slurs) slur: Slur,
}

/// Position-free planning output: event indices, resolved note ids and
/// which events hold the referenced notes.
#[derive(Default)]
struct PlanRecords {
    has_slurs: bool,
    slurs: Vec<PlannedSlurRecord>,
    /// `(event, note position)` of the last occurrence of each referenced note.
    notes: Vec<(usize, usize)>,
}

struct PlannedSlurRecord {
    source: usize,
    effective_source: usize,
    target: usize,
    slur_index: usize,
    start_note: Option<String>,
    end_note: Option<String>,
}

/// One system's slice of the compacted event list, as cross-system
/// compaction leaves it. Blocks tile the list in ascending system order.
pub(crate) struct CompactedBlock {
    pub(crate) system_idx: usize,
    pub(crate) events: Range<usize>,
    /// Ordered hash of everything planning reads from the block's events,
    /// when summarized.
    pub(crate) plan: Option<u64>,
}

/// Plan state carried across passes.
#[derive(Default)]
pub(crate) struct SlurPlanMemo {
    /// This pass's compacted blocks, when compaction tracked them.
    pub(crate) blocks: Option<Vec<CompactedBlock>>,
    records: BlockRecords,
    last_reused: bool,
    /// Whether the most recent plan rebuilt every system's records.
    last_rebuilt: bool,
    /// Items indexed, withdrawn or replanned by the most recent plan.
    pub(crate) examined: usize,
}

impl SlurPlanMemo {
    /// Whether the most recent plan replanned nothing.
    pub(crate) fn last_reused(&self) -> bool {
        self.last_reused
    }

    pub(crate) fn last_rebuilt(&self) -> bool {
        self.last_rebuilt
    }
}

/// Whether `blocks` tile `events` in ascending system order.
fn tiles(blocks: &[CompactedBlock], events: usize) -> bool {
    let mut end = 0;
    let mut previous = None;
    for block in blocks {
        if block.events.start != end || previous.is_some_and(|system| system >= block.system_idx) {
            return false;
        }
        end = block.events.end;
        previous = Some(block.system_idx);
    }
    end == events
}

/// Cross-system slurs of one pass, in global event order.
pub(crate) struct CrossSystemSlurPlan<'a> {
    pub(in crate::layout::slurs) events: &'a [GlobalSlurEvent],
    has_slurs: bool,
    pub(in crate::layout::slurs) slurs: Vec<PlannedSlur>,
    pub(in crate::layout::slurs) note_map: HashMap<String, (f64, f64)>,
    pub(in crate::layout::slurs) staff_events: StaffEvents<'a>,
    /// Event range of each system, when the events tile by system.
    systems: Option<HashMap<usize, Range<usize>>>,
}

impl<'a> CrossSystemSlurPlan<'a> {
    pub(crate) fn new(events: &'a [GlobalSlurEvent], memo: Option<&mut SlurPlanMemo>) -> Self {
        let start = crate::timing::is_enabled().then(crate::timing::now_ms);
        let plan = match memo {
            Some(memo) => match memo.blocks.take() {
                Some(blocks) if tiles(&blocks, events.len()) => {
                    let update = memo.records.update(events, &blocks);
                    memo.last_reused = update.reused;
                    memo.last_rebuilt = update.rebuilt;
                    memo.examined = update.work;
                    Self::from_records(events, &update.records, Some(&blocks))
                }
                _ => {
                    memo.records = BlockRecords::default();
                    memo.last_reused = false;
                    memo.last_rebuilt = false;
                    memo.examined = 2 * events.len();
                    Self::from_records(events, &plan_records(events), None)
                }
            },
            None => Self::from_records(events, &plan_records(events), None),
        };
        if let Some(start) = start {
            crate::timing::record_split("curves.slur_plan", start);
        }
        plan
    }

    /// Whether any event authors a slur, planned or not.
    pub(crate) fn has_slurs(&self) -> bool {
        self.has_slurs
    }

    /// Materialize records against the current event positions. Slurs are
    /// cloned from their current events so style edits never reuse stale data.
    fn from_records(
        events: &'a [GlobalSlurEvent],
        records: &PlanRecords,
        blocks: Option<&[CompactedBlock]>,
    ) -> Self {
        let mut plan = Self {
            events,
            has_slurs: records.has_slurs,
            slurs: Vec::with_capacity(records.slurs.len()),
            note_map: HashMap::new(),
            staff_events: StaffEvents::new(&[]),
            systems: None,
        };
        for record in &records.slurs {
            let mut slur = events[record.source].slurs[record.slur_index].clone();
            slur.start_note.clone_from(&record.start_note);
            slur.end_note.clone_from(&record.end_note);
            plan.slurs.push(PlannedSlur {
                source: record.source,
                effective_source: record.effective_source,
                target: record.target,
                slur,
            });
        }
        if plan.slurs.is_empty() {
            return plan;
        }
        for &(event, position) in &records.notes {
            let (note_id, y, eff) = &events[event].note_positions[position];
            plan.note_map.insert(note_id.to_string(), (*y, *eff));
        }
        plan.staff_events = match blocks {
            Some(blocks) => {
                let systems = blocks
                    .iter()
                    .map(|block| (block.system_idx, block.events.clone()));
                plan.systems = Some(systems.clone().collect());
                StaffEvents::by_system(events, systems)
            }
            None => StaffEvents::new(events),
        };
        plan
    }

    /// Systems and staff bands any broken piece of a planned slur can query.
    /// `emitted` limits the scope to the slurs that will emit this pass.
    pub(crate) fn context_scope(&self, sp: f64, emitted: Option<&[bool]>) -> SlurContextScope<'a> {
        let events = self.events;
        let mut scope = SlurContextScope {
            bands: Vec::new(),
            event_ids: HashSet::new(),
            unbounded: false,
        };
        let mut touched: Vec<usize> = Vec::new();
        for (index, planned) in self.slurs.iter().enumerate() {
            if emitted.is_some_and(|emitted| !emitted[index]) {
                continue;
            }
            let source = events[planned.effective_source].system_idx;
            let target = events[planned.target].system_idx;
            touched.extend(source.min(target)..=source.max(target));
        }
        touched.sort_unstable();
        touched.dedup();
        let touched_events: Box<dyn Iterator<Item = &'a GlobalSlurEvent>> = match &self.systems {
            Some(systems) => Box::new(
                touched
                    .iter()
                    .filter_map(|system| systems.get(system))
                    .flat_map(|range| &events[range.clone()]),
            ),
            None => Box::new(
                events
                    .iter()
                    .filter(|event| touched.binary_search(&event.system_idx).is_ok()),
            ),
        };
        let mut extents: HashMap<usize, (f64, f64)> = HashMap::new();
        for event in touched_events {
            let y = event.eff_staff_y;
            if !y.is_finite() {
                scope.unbounded = true;
                return scope;
            }
            scope.event_ids.insert(event.event_id.as_ref());
            extents
                .entry(event.system_idx)
                .and_modify(|(lo, hi)| {
                    *lo = lo.min(y);
                    *hi = hi.max(y);
                })
                .or_insert((y, y));
        }
        let mut bands: Vec<(f64, f64)> = extents
            .values()
            .map(|&(lo, hi)| (staff_obstacle_band(lo, sp).0, staff_obstacle_band(hi, sp).1))
            .collect();
        bands.sort_by(|left, right| left.0.total_cmp(&right.0));
        for band in bands {
            match scope.bands.last_mut() {
                Some(last) if band.0 <= last.1 => last.1 = last.1.max(band.1),
                _ => scope.bands.push(band),
            }
        }
        scope
    }
}

/// Resolve every authored slur through tie chains and keep the cross-system
/// ones, recording only indices and resolved note ids.
fn plan_records(events: &[GlobalSlurEvent]) -> PlanRecords {
    let mut records = PlanRecords::default();
    if events.iter().all(|event| event.slurs.is_empty()) {
        return records;
    }
    records.has_slurs = true;
    let tie_chains = build_global_tie_chain_index(events);
    let resolved: Vec<_> = events
        .iter()
        .enumerate()
        .flat_map(|(i, event)| {
            event
                .slurs
                .iter()
                .enumerate()
                .map(move |(k, slur)| (i, k, slur))
        })
        .map(|(i, k, slur)| {
            let source = tie_chains.resolve(&events[i].event_id, slur.start_note.as_deref(), true);
            let target = tie_chains.resolve_slur_target(
                &slur.target,
                slur.end_note.as_deref(),
                events[i].endpoint.mag < 1.0,
            );
            (i, k, source, target)
        })
        .collect();

    // Lookup maps are only queried for resolved endpoints, so every other
    // event and note is skipped.
    let referenced: HashSet<&str> = resolved
        .iter()
        .flat_map(|(_, _, source, target)| [source.event_id.as_str(), target.event_id.as_str()])
        .collect();
    // Condensed expansion staves duplicate source event IDs, so keep every
    // candidate and prefer the source's own rendered staff below.
    let mut idx_map: HashMap<&str, Vec<usize>> = HashMap::with_capacity(referenced.len());
    for (i, event) in events.iter().enumerate() {
        let id = event.event_id.as_ref();
        if referenced.contains(id) {
            idx_map.entry(id).or_default().push(i);
        }
    }

    for (i, k, source, target) in &resolved {
        let (Some(sources), Some(targets)) = (
            idx_map.get(source.event_id.as_str()),
            idx_map.get(target.event_id.as_str()),
        ) else {
            continue;
        };
        let Some((effective_source, target_idx)) = plan_slur(events, sources, targets, &events[*i])
        else {
            continue;
        };
        records.slurs.push(PlannedSlurRecord {
            source: *i,
            effective_source,
            target: target_idx,
            slur_index: *k,
            start_note: source.note_id.clone(),
            end_note: target.note_id.clone(),
        });
    }
    if records.slurs.is_empty() {
        return records;
    }

    let referenced_notes: HashSet<&str> = resolved
        .iter()
        .flat_map(|(_, _, source, target)| [source.note_id.as_deref(), target.note_id.as_deref()])
        .flatten()
        .collect();
    let mut last: HashMap<&str, (usize, usize)> = HashMap::new();
    for (i, event) in events.iter().enumerate() {
        if referenced_notes.is_empty() {
            break;
        }
        for (k, (note_id, _, _)) in event.note_positions.iter().enumerate() {
            if referenced_notes.contains(note_id.as_ref()) {
                last.insert(note_id.as_ref(), (i, k));
            }
        }
    }
    records.notes = last.into_values().collect();
    records
}

/// Resolve the rendered source and target indices of one slur from every
/// occurrence of its resolved endpoints, or `None` when the per-staff pass
/// owns it.
fn plan_slur(
    events: &[GlobalSlurEvent],
    source_indices: &[usize],
    target_indices: &[usize],
    src: &GlobalSlurEvent,
) -> Option<(usize, usize)> {
    let prefer = |candidates: &[usize], part, staff| {
        crate::layout::cross_system::prefer_target(
            candidates,
            part,
            staff,
            |i| events[i].part_index,
            |i| events[i].staff_idx,
        )
    };
    let src_i = prefer(source_indices, src.part_index, src.staff_idx)?;
    let effective = &events[src_i];
    let src_key = (
        effective.system_idx,
        effective.part_index,
        effective.staff_idx,
    );
    // A same-system target means the per-staff pass, not continuation halves,
    // owns the slur. The same-staff check is also the duplicate-ID guard for
    // condensed staff expansion.
    if target_indices.iter().any(|&i| {
        let target = &events[i];
        target.system_idx == effective.system_idx
            || (target.system_idx, target.part_index, target.staff_idx) == src_key
    }) {
        return None;
    }
    let tgt_i = prefer(target_indices, effective.part_index, effective.staff_idx)?;
    Some((src_i, tgt_i))
}

/// Paged context reachable from the planned slurs' broken pieces. Pieces
/// query obstacle shapes by centre Y within a staff band of their system's
/// events, plus articulations and fermatas owned by those events.
pub(crate) struct SlurContextScope<'a> {
    bands: Vec<(f64, f64)>,
    event_ids: HashSet<&'a str>,
    unbounded: bool,
}

impl SlurContextScope<'_> {
    pub(crate) fn is_unbounded(&self) -> bool {
        self.unbounded
    }

    pub(crate) fn has_event(&self, event_id: &str) -> bool {
        self.event_ids.contains(event_id)
    }

    /// Whether `[lo, hi]` meets any staff band of a touched system.
    pub(crate) fn intersects(&self, lo: f64, hi: f64) -> bool {
        let start = self.bands.partition_point(|band| band.1 < lo);
        self.bands.get(start).is_some_and(|band| band.0 <= hi)
    }
}
