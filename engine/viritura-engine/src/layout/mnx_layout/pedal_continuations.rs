//! Cross-system pedal continuations on scoped patch passes.
//!
//! A pedal that crosses a system break reads only the measure bounds of the
//! systems from its start to its end. Each continuation is cached with those
//! systems' render identities and placements, so a local edit re-renders only
//! the pedals whose systems changed, and only their systems' bounds are copied
//! into scratch context.

use super::super::cache::LayoutCache;
use super::super::cross_system::{
    render_layout_pedal_continuation, render_layout_staff_spanner_continuations,
    visit_layout_pedal_continuations, PedalContinuation,
};
use super::super::types::MeasureLayout;
use super::horizon_spanners::StaffSpannerInputs;
use super::patch_dependents::{postpass_segment, PatchDependentSources};
use super::retained_segments::{display_list_store_marker, extract_overlay_segment};
use crate::model::Pedal;
use crate::render::DisplayList;
use std::collections::{HashMap, HashSet};

/// Flat staff, part, staff number, start measure and pedal index.
type PedalRoute = (usize, usize, u32, usize, usize);

/// Every input a continuation's output reads.
#[derive(PartialEq)]
struct PedalKey {
    end_measure: usize,
    pedal: Pedal,
    /// Spatium and the pedal line metrics, as bits.
    metrics: [u64; 4],
    first_system: usize,
    /// Render identity and current origin of each system the pedal spans.
    systems: Vec<(u64, u64, u64)>,
}

/// Rendered continuations of the last scoped pass and the work it did.
#[derive(Default)]
pub(in crate::layout) struct PedalContinuationCache {
    entries: HashMap<PedalRoute, (PedalKey, DisplayList)>,
    pub(in crate::layout) last: PedalContinuationVisits,
}

/// Work done by the last scoped pedal continuation pass.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub(in crate::layout) struct PedalContinuationVisits {
    /// Systems whose measure bounds were copied into scratch context.
    pub context_systems: usize,
    pub rendered: usize,
    pub replayed: usize,
}

/// Render pedal continuations for a scoped patch pass, replaying each one
/// whose spanned systems kept their identity and placement.
pub(super) fn render_scoped_pedal_continuations(
    dl: &mut DisplayList,
    inputs: &StaffSpannerInputs<'_>,
    patch: &PatchDependentSources<'_>,
    mut cache: Option<&mut LayoutCache>,
) {
    let systems = patch.placements.len();
    if systems != patch.order.len() || systems != inputs.chunks.len() {
        render_with_full_context(dl, inputs, patch);
        return;
    }
    let starts = system_starts(inputs.chunks);
    let mut previous = cache
        .as_deref_mut()
        .map(LayoutCache::take_pedal_continuations)
        .unwrap_or_default();
    let mut next = PedalContinuationCache::default();
    let mut context = HashSet::new();
    let config = inputs.config;
    let metrics = [
        inputs.sp.to_bits(),
        config.pedal_min_distance.to_bits(),
        config.pedal_line_width.to_bits(),
        config.pedal_hook_height.to_bits(),
    ];
    visit_layout_pedal_continuations(inputs.score, inputs.flat_staves, |staff, continuation| {
        let first = system_of(&starts, continuation.start_measure);
        let last = system_of(&starts, continuation.end_measure);
        // Both ends on one system: the per-system pass drew the pedal.
        if first == last {
            return;
        }
        let key = PedalKey {
            end_measure: continuation.end_measure,
            pedal: continuation.pedal.clone(),
            metrics,
            first_system: first,
            systems: (first..=last)
                .map(|system| {
                    let identity = patch.order[system];
                    let retained = &patch.retained[&identity];
                    (
                        identity,
                        retained.current_x0.to_bits(),
                        retained.current_y0.to_bits(),
                    )
                })
                .collect(),
        };
        let route = (
            staff,
            continuation.part_index,
            continuation.staff_number,
            continuation.start_measure,
            continuation.pedal_index,
        );
        let segment = match previous.entries.remove(&route) {
            Some((cached, segment)) if cached == key => {
                next.last.replayed += 1;
                segment
            }
            _ => {
                next.last.rendered += 1;
                context.extend(first..=last);
                render_isolated(dl, inputs, patch, staff, &continuation, first..=last)
            }
        };
        dl.append(segment.clone());
        next.entries.insert(route, (key, segment));
    });
    next.last.context_systems = context.len();
    if let Some(cache) = cache {
        cache.set_pedal_continuations(next);
    }
}

/// First measure index of each system, kept non-decreasing for lookup.
fn system_starts(chunks: &[Vec<Vec<MeasureLayout>>]) -> Vec<usize> {
    let mut floor = 0;
    chunks
        .iter()
        .map(|staves| {
            let first = staves
                .iter()
                .filter_map(|measures| measures.first())
                .map(|measure| measure.resolved.index)
                .min()
                .unwrap_or(floor);
            floor = floor.max(first);
            floor
        })
        .collect()
}

fn system_of(starts: &[usize], measure: usize) -> usize {
    starts
        .partition_point(|&start| start <= measure)
        .saturating_sub(1)
}

/// Append one system's measure bounds at its current placement.
fn push_system_bounds(context: &mut DisplayList, patch: &PatchDependentSources<'_>, system: usize) {
    let retained = &patch.retained[&patch.order[system]];
    let (segment, dx, dy) = postpass_segment(&patch.placements[system], retained);
    let mut bounds = DisplayList::new(context.width, context.height);
    bounds.measure_bounds.clone_from(&segment.measure_bounds);
    bounds.translate(dx, dy);
    context.append(bounds);
}

/// Render one continuation against only its spanned systems' bounds.
fn render_isolated(
    dl: &DisplayList,
    inputs: &StaffSpannerInputs<'_>,
    patch: &PatchDependentSources<'_>,
    staff: usize,
    continuation: &PedalContinuation<'_>,
    systems: std::ops::RangeInclusive<usize>,
) -> DisplayList {
    let mut context = DisplayList::new(dl.width, dl.height);
    for system in systems {
        push_system_bounds(&mut context, patch, system);
    }
    let marker = display_list_store_marker(&context);
    render_layout_pedal_continuation(&mut context, staff, continuation, inputs.sp, inputs.config);
    let mut segment = extract_overlay_segment(&context, marker, 0.0, 0.0);
    segment.parts.clear();
    segment
}

/// Systems that cannot be matched to their layouts render every
/// continuation against all systems' bounds.
fn render_with_full_context(
    dl: &mut DisplayList,
    inputs: &StaffSpannerInputs<'_>,
    patch: &PatchDependentSources<'_>,
) {
    let mut context = DisplayList::new(dl.width, dl.height);
    for system in 0..patch.placements.len().min(patch.order.len()) {
        push_system_bounds(&mut context, patch, system);
    }
    let marker = display_list_store_marker(&context);
    render_layout_staff_spanner_continuations(
        &mut context,
        inputs.score,
        inputs.flat_staves,
        inputs.sp,
        inputs.config,
    );
    let mut segment = extract_overlay_segment(&context, marker, 0.0, 0.0);
    segment.parts.clear();
    dl.append(segment);
}
