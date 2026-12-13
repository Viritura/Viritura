use super::super::cache::{LayoutCache, RetainedSegment, SystemPlacement};
use super::super::config::LayoutConfig;
use super::super::cross_system::{
    render_cross_system_curves_cached, render_cross_system_tie_layer, CrossSystemTies,
};
use super::super::slurs::{
    append_cross_system_dependencies, append_dynamic_group_dependencies,
    apply_cross_system_dependent_shifts, plan_paged_curve_keys,
    resolve_cross_system_slur_dependents, translate_dependents, CrossSystemSlurPlan, CurveReuse,
    GlobalSlurEvent, PagedCurveInputs, PagedSystemIdentity, PostpassShapes, SlurContextScope,
    SystemSlurBounds,
};
use super::super::ties::CrossSystemTiePass;
use super::slur_list_reuse::SlurLists;
use crate::render::DisplayList;
use std::cell::RefCell;
use std::collections::hash_map::DefaultHasher;
use std::collections::HashMap;
use std::hash::{Hash, Hasher};
use std::sync::Arc;

mod retained_solve;
pub(in crate::layout) use retained_solve::{DependentSolveState, DependentSolveVisits};

/// Append each patch system's slur obstacles as scratch context. Paged
/// systems no planned slur piece can query skip their shapes; returns
/// (systems with shapes, systems, paged shapes) for the cache metrics. Pedal
/// continuations copy their own systems' bounds when they render.
fn append_postpass_context(
    display_list: &mut DisplayList,
    has_slurs: bool,
    slur_scope: Option<&SlurContextScope<'_>>,
    placements: &[SystemPlacement],
    order: &[u64],
    retained: &HashMap<u64, RetainedSegment>,
    stitched: bool,
) -> (usize, usize, usize) {
    let shapes = if stitched {
        PostpassShapes::Stitched
    } else {
        PostpassShapes::Paged
    };
    let start = crate::timing::is_enabled().then(crate::timing::now_ms);
    assert_eq!(placements.len(), order.len(), "patch system order mismatch");
    let mut kept = 0;
    let mut paged_shapes = 0;
    let dynamic_groups = !display_list.dynamic_ink_groups.is_empty()
        || order
            .iter()
            .any(|hash| !retained[hash].segment.dynamic_ink_groups.is_empty());
    for (placement, hash) in placements.iter().zip(order) {
        let system = retained.get(hash).expect("patch system is retained");
        let (segment, dx, dy) = postpass_segment(placement, system);
        let index = system.postpass_shapes();
        if dynamic_groups {
            append_dynamic_group_dependencies(display_list, segment, index, dx, dy);
        }
        if !has_slurs {
            continue;
        }
        if !stitched && slur_scope.is_some_and(|scope| !index.may_feed_slur_context(dy, scope)) {
            continue;
        }
        kept += 1;
        if !stitched {
            paged_shapes += index.paged_len();
        }
        append_cross_system_dependencies(display_list, segment, index, dx, dy, shapes);
    }
    if let Some(start) = start {
        crate::timing::record_split("curves.context_assembly", start);
    }
    (
        kept,
        if has_slurs { placements.len() } else { 0 },
        paged_shapes,
    )
}

pub(super) fn postpass_segment<'a>(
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
    pub sp: f64,
    pub scoped: bool,
    pub prefix_shape_end: usize,
    pub placements: &'a [SystemPlacement],
    pub order: &'a [u64],
    pub retained: &'a HashMap<u64, RetainedSegment>,
    pub stitched: bool,
    /// Retained solve, taken from the cache for this pass.
    pub solve: RefCell<DependentSolveState>,
    pub curves: PagedCurveSources<'a>,
}

/// Cross-system curve inputs that paged broken-slur keys also read.
pub(super) struct PagedCurveSources<'a> {
    pub lists: &'a SlurLists,
    pub bounds: &'a HashMap<(usize, usize, usize), SystemSlurBounds>,
    pub config: &'a LayoutConfig,
}

pub(super) struct PlannedCurves<'e> {
    pub plan: CrossSystemSlurPlan<'e>,
    /// Cross-system ties rendered ahead of the keys that read them; present
    /// exactly when the paged curve cache planned this pass.
    pub ties: Option<DisplayList>,
}

impl PatchDependentSources<'_> {
    /// Plan this pass's cross-system slurs and append their scratch context.
    /// Paged pieces only query their own systems' staff bands, so other
    /// systems' obstacle shapes stay out of the context, and slurs whose read
    /// set is unchanged replay without contributing any context.
    pub(super) fn plan_slurs<'e>(
        &self,
        display_list: &mut DisplayList,
        events: &'e [GlobalSlurEvent],
        mut cache: Option<&mut LayoutCache>,
    ) -> PlannedCurves<'e> {
        let memo = cache.as_deref_mut().map(LayoutCache::slur_plan_memo);
        let plan = CrossSystemSlurPlan::new(events, memo);
        let paged = self.scoped && !self.stitched;
        let mut ties = None;
        let emitted = cache
            .as_deref_mut()
            .filter(|_| paged)
            .and_then(|cache| self.plan_paged_curves(&plan, display_list, cache, &mut ties));
        let split = crate::timing::split_start();
        let scope = paged.then(|| plan.context_scope(self.sp, emitted.as_deref()));
        crate::timing::accumulate_since("curves.context_scope", split);
        let (kept, total, shapes) = if self.scoped {
            append_postpass_context(
                display_list,
                plan.has_slurs(),
                scope.as_ref(),
                self.placements,
                self.order,
                self.retained,
                self.stitched,
            )
        } else {
            (0, 0, 0)
        };
        if let Some(cache) = cache {
            cache.set_slur_context(kept, total, shapes);
        }
        PlannedCurves { plan, ties }
    }

    /// Emit the planned cross-system curves, replaying from the stitched
    /// cache for chunked galleys or the paged cache when it planned.
    pub(super) fn emit_curves(
        &self,
        display_list: &mut DisplayList,
        planned: PlannedCurves<'_>,
        events: &[GlobalSlurEvent],
        mut cache: Option<&mut LayoutCache>,
    ) -> HashMap<String, f64> {
        let paged = planned.ties.is_some();
        let layer = match planned.ties {
            Some(layer) => Some(layer),
            None if self.scoped => Some(self.tie_layer(display_list, cache.as_deref_mut())),
            None => None,
        };
        let ties = layer.map_or(CrossSystemTies::Render(&self.curves.lists.notes), |layer| {
            CrossSystemTies::Rendered(Box::new(layer))
        });
        let reuse = match cache {
            Some(c) if self.stitched => c
                .stitched_curves()
                .map_or(CurveReuse::None, CurveReuse::Stitched),
            Some(c) if paged => c.paged_curves().map_or(CurveReuse::None, CurveReuse::Paged),
            _ => CurveReuse::None,
        };
        render_cross_system_curves_cached(
            display_list,
            ties,
            events,
            &planned.plan,
            self.curves.bounds,
            self.sp,
            self.curves.config,
            self.stitched,
            reuse,
            |dl, shape_end, slur_start, sp| self.resolve(dl, shape_end, slur_start, sp),
        )
    }

    /// Key the planned slurs and return which of them emit this pass.
    fn plan_paged_curves(
        &self,
        plan: &CrossSystemSlurPlan<'_>,
        display_list: &DisplayList,
        cache: &mut LayoutCache,
        ties: &mut Option<DisplayList>,
    ) -> Option<Vec<bool>> {
        cache.paged_curves()?;
        let curves = &self.curves;
        let split = crate::timing::split_start();
        let systems = self.paged_system_identities()?;
        crate::timing::accumulate_since("curves.paged_identities", split);
        let layer = self.tie_layer(display_list, Some(cache));
        let (keys, work) = plan_paged_curve_keys(
            plan,
            &PagedCurveInputs {
                systems: &systems,
                bounds: curves.bounds,
                ties: &layer,
                prefix: display_list,
                prefix_shape_end: self.prefix_shape_end,
                sp: self.sp,
                config: curves.config,
            },
        );
        let split = crate::timing::split_start();
        let hits = cache.paged_curves()?.plan(keys, work);
        crate::timing::accumulate_since("curves.paged_plan", split);
        *ties = Some(layer);
        Some(hits.into_iter().map(|hit| !hit).collect())
    }

    /// Cross-system ties rendered into their own layer, from the retained tie
    /// lookups when the tie-note list tiles into retained blocks.
    fn tie_layer(
        &self,
        display_list: &DisplayList,
        cache: Option<&mut LayoutCache>,
    ) -> DisplayList {
        let curves = &self.curves;
        let notes = &curves.lists.notes;
        let start = crate::timing::is_enabled().then(crate::timing::now_ms);
        let blocks = cache.and_then(|cache| {
            let blocks = curves.lists.tie_blocks(self.retained)?;
            let index = cache.cross_system_tie_index();
            index.update(&blocks).then_some((index, blocks))
        });
        let Some((index, blocks)) = blocks else {
            return render_cross_system_tie_layer(
                display_list,
                notes,
                curves.bounds,
                self.sp,
                curves.config,
                self.stitched,
            );
        };
        let mut layer = DisplayList::new(display_list.width, display_list.height);
        let pass = CrossSystemTiePass {
            notes,
            bounds: curves.bounds,
            sp: self.sp,
            config: curves.config,
            stitched_horizon: self.stitched,
        };
        index.render(&mut layer, &pass, &blocks);
        if let Some(start) = start {
            crate::timing::record_split("curves.ties", start);
        }
        layer
    }

    /// Each patch system's placed identity, as broken-slur pieces read it:
    /// render identity, origins (translation rounding included) and the
    /// placed centre range of its obstacle shapes.
    fn paged_system_identities(&self) -> Option<Vec<PagedSystemIdentity>> {
        if self.placements.len() != self.order.len() {
            return None;
        }
        let systems = self.placements.iter().zip(self.order).enumerate();
        systems
            .map(|(index, (placement, hash))| {
                let system = self.retained.get(hash)?;
                let (_, _, dy) = postpass_segment(placement, system);
                let origins = [
                    system.current_x0,
                    system.current_y0,
                    system.rendered_x0,
                    system.rendered_y0,
                    system.slur_data_x0,
                    system.slur_data_y0,
                    dy,
                ];
                let mut identity = DefaultHasher::new();
                (index, hash, origins.map(f64::to_bits)).hash(&mut identity);
                let center_y = system.postpass_shapes().paged_center_y();
                let members = system.slur_data.as_ref().and_then(|data| data.compaction);
                Some(PagedSystemIdentity {
                    identity: identity.finish(),
                    center_y: center_y.map(|(lo, hi)| (lo + dy, hi + dy)),
                    members: members.map(|summary| summary.plan),
                })
            })
            .collect()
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
        let mut shifts = self.solve.borrow_mut().solve(&retained_solve::SolveInputs {
            display_list,
            prefix_shape_end: self.prefix_shape_end,
            geometries: &display_list.slur_geometries[slur_geometry_start..],
            sp,
            stitched: self.stitched,
            placements: self.placements,
            order: self.order,
            retained: self.retained,
        });
        crate::layout::render_annotations::resolve_dynamic_group_shifts(
            display_list,
            &mut shifts,
            sp,
        );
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
