//! Retained cross-system dependent solve for patch passes.
//!
//! A dependent marking's shift depends only on its placed box and the slur
//! geometries in order, merged per element id across every occurrence. A
//! local edit therefore re-solves only the ids held by systems whose
//! placement changed or which a changed geometry can reach, replays each of
//! those ids over all of its holders in system order, and publishes only to
//! those holders. Every other id keeps its previous shift.

use super::super::super::cache::{RetainedSegment, SystemPlacement};
use super::super::super::slurs::{DependentScope, DependentShiftSolver};
use super::postpass_segment;
use crate::render::{DisplayList, FieldRole, SlurGeometry};
use std::collections::{BTreeSet, HashMap, HashSet};

const DEPENDENT_GEOMETRY_EPSILON: f64 = 1e-9;

/// Work done by the latest patch dependent solve.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct DependentSolveVisits {
    /// Whether every system was solved, as on a first or incompatible pass.
    pub full: bool,
    /// Systems whose dependent markings were visited.
    pub segments: usize,
    /// Dependent marking shapes visited.
    pub dependents: usize,
    /// Systems offered for shift publishing.
    pub published: usize,
}

struct SolvedPosition {
    hash: u64,
    offset: (u64, u64),
    ids: Vec<String>,
}

/// Dependent solve retained between patch passes, by system position.
#[derive(Default)]
pub(in crate::layout) struct DependentSolveState {
    /// Spatium bits and stitched flag of the retained solve; `None` forces a
    /// full solve.
    key: Option<(u64, bool)>,
    geometries: Vec<SlurGeometry>,
    positions: Vec<SolvedPosition>,
    /// Ascending system positions holding each dependent id.
    holders: HashMap<String, Vec<usize>>,
    shifts: HashMap<String, f64>,
    /// Positions to publish after the latest solve; `None` publishes all.
    publish: Option<Vec<usize>>,
    visits: DependentSolveVisits,
}

pub(super) struct SolveInputs<'a> {
    pub display_list: &'a DisplayList,
    pub prefix_shape_end: usize,
    pub geometries: &'a [SlurGeometry],
    pub sp: f64,
    pub stitched: bool,
    pub placements: &'a [SystemPlacement],
    pub order: &'a [u64],
    pub retained: &'a HashMap<u64, RetainedSegment>,
}

impl SolveInputs<'_> {
    fn position(&self, index: usize) -> (&RetainedSegment, &DisplayList, f64, f64) {
        let system = self
            .retained
            .get(&self.order[index])
            .expect("patch system is retained");
        let (segment, dx, dy) = postpass_segment(&self.placements[index], system);
        (system, segment, dx, dy)
    }

    fn prefix_has_dependents(&self) -> bool {
        self.display_list.element_shapes[..self.prefix_shape_end]
            .iter()
            .any(|shape| {
                shape.kind.field_role() == Some(FieldRole::Dependent)
                    && !shape.element_id.is_empty()
            })
    }
}

fn offset_bits(dx: f64, dy: f64) -> (u64, u64) {
    (dx.to_bits(), dy.to_bits())
}

fn stable_geometry_bits(value: f64) -> u64 {
    let scaled = value / DEPENDENT_GEOMETRY_EPSILON;
    if scaled.is_finite() {
        (scaled.round() * DEPENDENT_GEOMETRY_EPSILON).to_bits()
    } else {
        value.to_bits()
    }
}

pub(super) fn same_position(a: f64, b: f64) -> bool {
    a == b || (a.is_finite() && b.is_finite() && (a - b).abs() <= DEPENDENT_GEOMETRY_EPSILON)
}

fn geometry_key(geometry: &SlurGeometry) -> (&str, [u64; 11]) {
    let values = [
        geometry.p0_x,
        geometry.p0_y,
        geometry.p1_x,
        geometry.p1_y,
        geometry.p2_x,
        geometry.p2_y,
        geometry.p3_x,
        geometry.p3_y,
        geometry.thickness,
        geometry.curve_dir,
        geometry.sp,
    ];
    (
        geometry.element_id.as_str(),
        values.map(stable_geometry_bits),
    )
}

/// Geometries present in only one of the two passes, counted as a multiset.
fn changed_geometries(old: &[SlurGeometry], new: &[SlurGeometry]) -> Vec<SlurGeometry> {
    let mut counts = HashMap::<_, (isize, &SlurGeometry)>::new();
    for geometry in old {
        counts
            .entry(geometry_key(geometry))
            .or_insert((0, geometry))
            .0 -= 1;
    }
    for geometry in new {
        counts
            .entry(geometry_key(geometry))
            .or_insert((0, geometry))
            .0 += 1;
    }
    counts
        .into_values()
        .filter(|(count, _)| *count != 0)
        .map(|(_, geometry)| geometry.clone())
        .collect()
}

impl DependentSolveState {
    pub(super) fn solve(&mut self, inputs: &SolveInputs<'_>) -> HashMap<String, f64> {
        let key = Some((inputs.sp.to_bits(), inputs.stitched));
        let prefix_dependents = inputs.prefix_has_dependents();
        if self.key != key || self.positions.len() != inputs.order.len() || prefix_dependents {
            self.solve_all(inputs);
            // Prefix occurrences are not tracked per id, so the next pass
            // must solve everything again.
            self.key = key.filter(|_| !prefix_dependents);
        } else {
            self.solve_changed(inputs);
        }
        self.geometries = inputs.geometries.to_vec();
        self.shifts.clone()
    }

    /// Positions to publish after the latest solve; `None` publishes all.
    pub(in crate::layout) fn publish_positions(&self) -> Option<&[usize]> {
        self.publish.as_deref()
    }

    pub(in crate::layout) fn visits(&self) -> DependentSolveVisits {
        self.visits
    }

    fn solve_all(&mut self, inputs: &SolveInputs<'_>) {
        let scope = DependentScope::new(inputs.geometries, inputs.sp, inputs.stitched);
        let mut solver =
            DependentShiftSolver::with_axis(inputs.geometries, inputs.sp, inputs.stitched);
        solver.visit_prefix(inputs.display_list, inputs.prefix_shape_end);
        self.positions.clear();
        self.holders.clear();
        let mut visits = DependentSolveVisits {
            full: true,
            published: inputs.order.len(),
            ..DependentSolveVisits::default()
        };
        for index in 0..inputs.order.len() {
            let (system, segment, dx, dy) = inputs.position(index);
            let shapes = system.postpass_shapes();
            let visited = solver.visit_segment(segment, shapes, dx, dy, &scope);
            visits.segments += usize::from(visited > 0);
            visits.dependents += visited;
            let ids: Vec<String> = shapes.dependent_ids().map(str::to_owned).collect();
            for id in &ids {
                self.holders.entry(id.clone()).or_default().push(index);
            }
            self.positions.push(SolvedPosition {
                hash: inputs.order[index],
                offset: offset_bits(dx, dy),
                ids,
            });
        }
        self.shifts = solver.finish();
        self.publish = None;
        self.visits = visits;
    }

    /// Positions whose own dependent inputs changed since the retained solve.
    /// This is a bounds test per system; the reach lookup can move to a
    /// shared slur-to-system index without changing the solve.
    fn changed_positions(&self, inputs: &SolveInputs<'_>, changed: &[SlurGeometry]) -> Vec<usize> {
        let scope =
            (!changed.is_empty()).then(|| DependentScope::new(changed, inputs.sp, inputs.stitched));
        (0..inputs.order.len())
            .filter(|&index| {
                let (system, _, dx, dy) = inputs.position(index);
                let solved = &self.positions[index];
                let fresh = matches!(inputs.placements[index], SystemPlacement::Fresh { .. });
                let placement_changed = !same_position(f64::from_bits(solved.offset.0), dx)
                    || !same_position(f64::from_bits(solved.offset.1), dy);
                fresh
                    || solved.hash != inputs.order[index]
                    || placement_changed
                    || scope.as_ref().is_some_and(|scope| {
                        system.postpass_shapes().intersects_scope(dx, dy, scope)
                    })
            })
            .collect()
    }

    fn solve_changed(&mut self, inputs: &SolveInputs<'_>) {
        let changed = changed_geometries(&self.geometries, inputs.geometries);
        let affected = self.changed_positions(inputs, &changed);
        let mut ids = HashSet::new();
        for &index in &affected {
            let (system, _, dx, dy) = inputs.position(index);
            let solved = &mut self.positions[index];
            for id in &solved.ids {
                if let Some(holders) = self.holders.get_mut(id) {
                    holders.retain(|&holder| holder != index);
                    if holders.is_empty() {
                        self.holders.remove(id);
                    }
                }
            }
            ids.extend(solved.ids.drain(..));
            solved.hash = inputs.order[index];
            solved.offset = offset_bits(dx, dy);
            solved.ids = system
                .postpass_shapes()
                .dependent_ids()
                .map(str::to_owned)
                .collect();
            for id in &solved.ids {
                let holders = self.holders.entry(id.clone()).or_default();
                if let Err(at) = holders.binary_search(&index) {
                    holders.insert(at, index);
                }
                ids.insert(id.clone());
            }
        }
        let mut visit: BTreeSet<usize> = affected.into_iter().collect();
        for id in &ids {
            visit.extend(self.holders.get(id).into_iter().flatten().copied());
        }
        let id_refs: HashSet<&str> = ids.iter().map(String::as_str).collect();
        let mut solver =
            DependentShiftSolver::with_axis(inputs.geometries, inputs.sp, inputs.stitched);
        let mut visits = DependentSolveVisits::default();
        for &index in &visit {
            let (system, segment, dx, dy) = inputs.position(index);
            visits.segments += 1;
            visits.dependents +=
                solver.visit_segment_ids(segment, system.postpass_shapes(), dx, dy, &id_refs);
        }
        for id in &ids {
            self.shifts.remove(id);
        }
        self.shifts.extend(solver.finish());
        visits.published = visit.len();
        self.publish = Some(visit.into_iter().collect());
        self.visits = visits;
    }
}
