//! Keys for paged broken slurs, built from what their pieces read.
//!
//! A piece reads the events and bounds of its own system, obstacle shapes
//! whose centres fall in its staff band, and articulations and fermatas
//! owned by its events. Those markings render with their owner, so they sit
//! in a piece system. Systems are identified by render identity and origin,
//! and each piece staff by the events compaction kept on it, so a key covers
//! every system a piece can read without walking its shapes.

use super::super::cross_system::CrossSystemSlurPlan;
use super::super::global_endpoints::SystemSlurBounds;
use super::super::obstacle_shapes::is_slur_obstacle_kind;
use crate::layout::config::LayoutConfig;
use crate::layout::render_geometry::staff_obstacle_band;
use crate::render::{DisplayList, ElementKind, ElementShape, ShapeGeom};
use std::collections::hash_map::DefaultHasher;
use std::collections::HashMap;
use std::fmt::Write;
use std::hash::{Hash, Hasher};

/// Translation rounding may move a shape centre by a few ulps.
const SLACK: f64 = 1e-3;

/// One patch system as broken-slur pieces see it.
pub(crate) struct PagedSystemIdentity {
    /// Render identity, placement and origins of the system's events and shapes.
    pub(crate) identity: u64,
    /// Placed centre-Y range of the system's slur obstacle shapes.
    pub(crate) center_y: Option<(f64, f64)>,
}

pub(crate) struct PagedCurveInputs<'a> {
    /// Patch systems by system index.
    pub(crate) systems: &'a [PagedSystemIdentity],
    pub(crate) bounds: &'a HashMap<(usize, usize, usize), SystemSlurBounds>,
    /// Cross-system ties, rendered before the slurs that clear them.
    pub(crate) ties: &'a DisplayList,
    /// Display list whose shapes before `prefix_shape_end` precede the context.
    pub(crate) prefix: &'a DisplayList,
    pub(crate) prefix_shape_end: usize,
    pub(crate) sp: f64,
    pub(crate) config: &'a LayoutConfig,
}

/// Key every planned slur by its read set; `None` emits it uncached.
pub(crate) fn plan_paged_curve_keys(
    plan: &CrossSystemSlurPlan<'_>,
    inputs: &PagedCurveInputs<'_>,
) -> Vec<Option<u64>> {
    let start = crate::timing::is_enabled().then(crate::timing::now_ms);
    let pass = pass_hash(inputs);
    let ties = pass.and_then(|_| shape_intervals(inputs.ties));
    let keys = match (pass, ties) {
        (Some(pass), Some(ties)) => {
            let systems = IntervalIndex::new(
                inputs
                    .systems
                    .iter()
                    .enumerate()
                    .filter_map(|(index, system)| {
                        let (lo, hi) = system.center_y?;
                        Some((index, lo - SLACK, hi + SLACK, system.identity))
                    })
                    .collect(),
            );
            let reads = Reads {
                plan,
                inputs,
                systems: &systems,
                ties: &ties,
                pass,
            };
            (0..plan.slurs.len()).map(|slur| reads.key(slur)).collect()
        }
        _ => vec![None; plan.slurs.len()],
    };
    if let Some(start) = start {
        crate::timing::record_split("curves.slurs.paged_keys", start);
    }
    keys
}

struct Reads<'r, 'p> {
    plan: &'r CrossSystemSlurPlan<'p>,
    inputs: &'r PagedCurveInputs<'r>,
    systems: &'r IntervalIndex,
    ties: &'r IntervalIndex,
    pass: u64,
}

impl Reads<'_, '_> {
    fn key(&self, slur: usize) -> Option<u64> {
        let plan = self.plan;
        let events = plan.events;
        let planned = &plan.slurs[slur];
        let (src, tgt) = (&events[planned.effective_source], &events[planned.target]);
        let mut hash = DefaultHasher::new();
        self.pass.hash(&mut hash);
        (
            &*events[planned.source].event_id,
            &*src.event_id,
            (src.system_idx, src.part_index, src.staff_idx),
            &*tgt.event_id,
            (tgt.system_idx, tgt.part_index, tgt.staff_idx),
        )
            .hash(&mut hash);
        write!(HashWriter(&mut hash), "{:?}", planned.slur).ok()?;
        for note in [&planned.slur.start_note, &planned.slur.end_note] {
            note.as_ref()
                .and_then(|id| plan.note_map.get(id))
                .map(|&(y, staff_y)| (y.to_bits(), staff_y.to_bits()))
                .hash(&mut hash);
        }
        let mut found = Vec::new();
        for system in src.system_idx..=tgt.system_idx.max(src.system_idx) {
            self.inputs.systems.get(system)?.identity.hash(&mut hash);
            let staff = (system, src.part_index, src.staff_idx);
            // Compaction decides which events of a staff survive; the
            // survivors' contents follow from their system's identity.
            for &member in plan.staff_events.members(staff) {
                events[member].event_id.hash(&mut hash);
            }
            let Some(bounds) = self.inputs.bounds.get(&staff) else {
                false.hash(&mut hash);
                continue;
            };
            (true, bounds.left_x.to_bits(), bounds.right_x.to_bits()).hash(&mut hash);
            let Some(&(first, last)) = plan.staff_events.extremes.get(&staff) else {
                continue;
            };
            let (first, last) = (events[first].eff_staff_y, events[last].eff_staff_y);
            if !first.is_finite() || !last.is_finite() {
                return None;
            }
            let lo = staff_obstacle_band(first.min(last), self.inputs.sp).0;
            let hi = staff_obstacle_band(first.max(last), self.inputs.sp).1;
            for index in [self.systems, self.ties] {
                index.query(lo, hi, &mut found);
                found.hash(&mut hash);
            }
        }
        Some(hash.finish())
    }
}

/// Spacing, configuration and the obstacle shapes preceding the context,
/// which every piece's shape index can see.
fn pass_hash(inputs: &PagedCurveInputs<'_>) -> Option<u64> {
    let mut hash = DefaultHasher::new();
    inputs.sp.to_bits().hash(&mut hash);
    write!(HashWriter(&mut hash), "{:?}", inputs.config).ok()?;
    let prefix = inputs.prefix;
    for shape in &prefix.element_shapes[..inputs.prefix_shape_end] {
        if is_slur_obstacle_kind(shape.kind) {
            hash_shape(&mut hash, prefix, shape)?;
        }
    }
    Some(hash.finish())
}

/// Centre-Y intervals of a display list's obstacle shapes, or `None` when one
/// merges by owner instead of by band.
fn shape_intervals(dl: &DisplayList) -> Option<IntervalIndex> {
    let mut entries = Vec::new();
    for (index, shape) in dl.element_shapes.iter().enumerate() {
        if !is_slur_obstacle_kind(shape.kind) {
            continue;
        }
        if matches!(shape.kind, ElementKind::Articulation | ElementKind::Fermata) {
            return None;
        }
        let bbox_center = shape
            .bbox(&dl.commands)
            .map(|bbox| bbox.y + bbox.height * 0.5);
        let band_center = match &shape.geom {
            ShapeGeom::Band { samples } => samples
                .first()
                .zip(samples.last())
                .map(|(first, last)| (first.1 + first.2 + last.1 + last.2) * 0.25),
            _ => None,
        };
        let mut finite = [bbox_center, band_center]
            .into_iter()
            .flatten()
            .filter(|y| y.is_finite());
        let Some(first) = finite.next() else {
            continue;
        };
        let (lo, hi) = finite.fold((first, first), |(lo, hi), y| (lo.min(y), hi.max(y)));
        let mut hash = DefaultHasher::new();
        hash_shape(&mut hash, dl, shape)?;
        entries.push((index, lo - SLACK, hi + SLACK, hash.finish()));
    }
    Some(IntervalIndex::new(entries))
}

fn hash_shape(hash: &mut DefaultHasher, dl: &DisplayList, shape: &ElementShape) -> Option<()> {
    write!(HashWriter(hash), "{shape:?}").ok()?;
    if let ShapeGeom::Cmd { cmd_idx } = &shape.geom {
        write!(HashWriter(hash), "{:?}", dl.commands.get(*cmd_idx as usize)).ok()?;
    }
    Some(())
}

/// Closed intervals sorted by start, with the running maximum of their ends.
struct IntervalIndex {
    /// `(order, lo, hi, identity)`, sorted by `lo`.
    entries: Vec<(usize, f64, f64, u64)>,
    max_hi: Vec<f64>,
}

impl IntervalIndex {
    fn new(mut entries: Vec<(usize, f64, f64, u64)>) -> Self {
        entries.sort_by(|left, right| left.1.total_cmp(&right.1));
        let mut hi = f64::NEG_INFINITY;
        let max_hi = entries
            .iter()
            .map(|entry| {
                hi = hi.max(entry.2);
                hi
            })
            .collect();
        Self { entries, max_hi }
    }

    /// Identities of the intervals meeting `[lo, hi]`, in their original order.
    fn query(&self, lo: f64, hi: f64, found: &mut Vec<u64>) {
        let end = self.entries.partition_point(|entry| entry.1 <= hi);
        let start = self.max_hi[..end].partition_point(|&max| max < lo);
        let mut hits: Vec<_> = self.entries[start..end]
            .iter()
            .filter(|entry| entry.2 >= lo)
            .map(|entry| (entry.0, entry.3))
            .collect();
        hits.sort_unstable_by_key(|hit| hit.0);
        found.clear();
        found.extend(hits.into_iter().map(|hit| hit.1));
    }
}

/// Feeds formatted output into a hasher without allocating.
struct HashWriter<'h>(&'h mut DefaultHasher);

impl Write for HashWriter<'_> {
    fn write_str(&mut self, text: &str) -> std::fmt::Result {
        self.0.write(text.as_bytes());
        Ok(())
    }
}
