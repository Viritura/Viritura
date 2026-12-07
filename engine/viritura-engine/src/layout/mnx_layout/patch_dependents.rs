use super::super::cache::{LayoutCache, RetainedSegment, SystemPlacement};
use super::super::slurs::{
    append_cross_system_dependencies, apply_cross_system_dependent_shifts,
    resolve_cross_system_slur_dependents, translate_dependents, CrossSystemSlurPlan,
    GlobalSlurEvent, PostpassShapes, SlurContextScope,
};
use crate::model::Score;
use crate::render::DisplayList;
use std::cell::RefCell;
use std::collections::HashMap;
use std::sync::Arc;

mod retained_solve;
pub(in crate::layout) use retained_solve::{DependentSolveState, DependentSolveVisits};

/// Append each patch system's slur obstacles and pedal bounds as scratch
/// context. Paged systems no planned slur piece can query skip their shapes;
/// returns (systems with shapes, systems) for the cache metric.
#[allow(clippy::too_many_arguments)] // patch placements plus the slur scope
fn append_postpass_context(
    display_list: &mut DisplayList,
    score: &Score,
    has_slurs: bool,
    slur_scope: Option<&SlurContextScope<'_>>,
    placements: &[SystemPlacement],
    order: &[u64],
    retained: &HashMap<u64, RetainedSegment>,
    stitched: bool,
) -> (usize, usize) {
    let pedals = score.parts.iter().any(|part| {
        part.measures.iter().any(|measure| {
            measure
                .pedals
                .as_ref()
                .is_some_and(|pedals| !pedals.is_empty())
        })
    });
    if !has_slurs && !pedals {
        return (0, 0);
    }
    let shapes = has_slurs.then_some(if stitched {
        PostpassShapes::Stitched
    } else {
        PostpassShapes::Paged
    });
    let start = crate::timing::is_enabled().then(crate::timing::now_ms);
    assert_eq!(placements.len(), order.len(), "patch system order mismatch");
    let mut kept = 0;
    for (placement, hash) in placements.iter().zip(order) {
        let system = retained.get(hash).expect("patch system is retained");
        let (segment, dx, dy) = postpass_segment(placement, system);
        let index = system.postpass_shapes();
        let system_shapes = shapes.filter(|_| {
            stitched || slur_scope.is_none_or(|scope| index.may_feed_slur_context(dy, scope))
        });
        kept += usize::from(system_shapes.is_some());
        if system_shapes.is_none() && !pedals {
            continue;
        }
        append_cross_system_dependencies(
            display_list,
            segment,
            index,
            dx,
            dy,
            system_shapes,
            pedals,
        );
    }
    if let Some(start) = start {
        crate::timing::record_split("curves.context_assembly", start);
    }
    (kept, placements.len())
}

fn postpass_segment<'a>(
    placement: &'a SystemPlacement,
    system: &'a RetainedSegment,
) -> (&'a DisplayList, f64, f64) {
    match placement {
        SystemPlacement::Fresh { segment } => (segment.as_ref(), 0.0, 0.0),
        SystemPlacement::Reuse { .. } => (
            system.segment.as_ref(),
            system.current_x0 - system.rendered_x0,
            system.current_y0 - system.rendered_y0,
        ),
    }
}

pub(super) struct PatchDependentSources<'a> {
    pub score: &'a Score,
    pub sp: f64,
    pub scoped: bool,
    pub prefix_shape_end: usize,
    pub placements: &'a [SystemPlacement],
    pub order: &'a [u64],
    pub retained: &'a HashMap<u64, RetainedSegment>,
    pub stitched: bool,
    /// Retained solve, taken from the cache for this pass.
    pub solve: RefCell<DependentSolveState>,
}

impl PatchDependentSources<'_> {
    /// Plan this pass's cross-system slurs and append their scratch context.
    /// Paged pieces only query their own systems' staff bands, so other
    /// systems' obstacle shapes stay out of the context.
    pub(super) fn plan_slurs<'e>(
        &self,
        display_list: &mut DisplayList,
        events: &'e [GlobalSlurEvent],
        mut cache: Option<&mut LayoutCache>,
    ) -> CrossSystemSlurPlan<'e> {
        let memo = cache.as_deref_mut().map(LayoutCache::slur_plan_memo);
        let plan = CrossSystemSlurPlan::new(events, memo);
        let scope = (self.scoped && !self.stitched).then(|| plan.context_scope(self.sp));
        let (kept, total) = if self.scoped {
            append_postpass_context(
                display_list,
                self.score,
                plan.has_slurs(),
                scope.as_ref(),
                self.placements,
                self.order,
                self.retained,
                self.stitched,
            )
        } else {
            (0, 0)
        };
        if let Some(cache) = cache {
            cache.set_slur_context_systems(kept, total);
        }
        plan
    }

    pub(super) fn resolve(
        &self,
        display_list: &mut DisplayList,
        scratch_shape_end: usize,
        slur_geometry_start: usize,
        sp: f64,
    ) -> HashMap<String, f64> {
        if !self.scoped {
            *self.solve.borrow_mut() = DependentSolveState::default();
            return resolve_cross_system_slur_dependents(
                display_list,
                scratch_shape_end,
                slur_geometry_start,
                sp,
            );
        }
        let start = crate::timing::is_enabled().then(crate::timing::now_ms);
        assert_eq!(
            self.placements.len(),
            self.order.len(),
            "patch system order mismatch"
        );
        let shifts = self.solve.borrow_mut().solve(&retained_solve::SolveInputs {
            display_list,
            prefix_shape_end: self.prefix_shape_end,
            geometries: &display_list.slur_geometries[slur_geometry_start..],
            sp,
            stitched: self.stitched,
            placements: self.placements,
            order: self.order,
            retained: self.retained,
        });
        if let Some(start) = start {
            crate::timing::record_split("curves.dependents.solve", start);
        }
        let start = start.map(|_| crate::timing::now_ms());
        translate_dependents(display_list, scratch_shape_end, &shifts);
        if let Some(start) = start {
            crate::timing::record_split("curves.dependents.apply", start);
        }
        shifts
    }
}

fn owner_shifts(system: &RetainedSegment, shifts: &HashMap<String, f64>) -> HashMap<String, f64> {
    if shifts.is_empty() {
        return HashMap::new();
    }
    system
        .postpass_shapes()
        .dependent_ids()
        .filter_map(|id| shifts.get(id).map(|&dy| (id.to_owned(), dy)))
        .collect()
}

/// Publish `shifts` to the patch prefix and to the systems at `positions`
/// (every system when `None`). Unlisted systems must already carry their
/// published shifts.
pub(super) fn publish_dependent_shifts(
    prefix: Option<&mut DisplayList>,
    placements: &mut [SystemPlacement],
    order: &[u64],
    retained: &mut HashMap<u64, RetainedSegment>,
    shifts: &HashMap<String, f64>,
    positions: Option<&[usize]>,
) {
    let start = crate::timing::is_enabled().then(crate::timing::now_ms);
    if let Some(prefix) = prefix {
        apply_cross_system_dependent_shifts(prefix, shifts);
    }
    assert_eq!(placements.len(), order.len(), "patch system order mismatch");
    let all: Vec<usize>;
    let positions = if let Some(positions) = positions {
        positions
    } else {
        all = (0..order.len()).collect();
        &all
    };
    for &index in positions {
        let placement = &mut placements[index];
        let system = retained
            .get_mut(&order[index])
            .expect("patch system is retained");
        let current_shifts = owner_shifts(system, shifts);
        match placement {
            SystemPlacement::Fresh { segment } => {
                if !current_shifts.is_empty() {
                    apply_cross_system_dependent_shifts(Arc::make_mut(segment), &current_shifts);
                }
            }
            SystemPlacement::Reuse { .. }
                if current_shifts != system.published_dependent_shifts =>
            {
                let mut segment = system.segment.as_ref().clone();
                segment.translate(
                    system.current_x0 - system.rendered_x0,
                    system.current_y0 - system.rendered_y0,
                );
                apply_cross_system_dependent_shifts(&mut segment, &current_shifts);
                *placement = SystemPlacement::Fresh {
                    segment: Arc::new(segment),
                };
            }
            SystemPlacement::Reuse { .. } => continue,
        }
        system.published_x0 = system.current_x0;
        system.published_y0 = system.current_y0;
        system.published_dependent_shifts = current_shifts;
    }
    if let Some(start) = start {
        crate::timing::record_split("curves.dependents.publish", start);
    }
}
