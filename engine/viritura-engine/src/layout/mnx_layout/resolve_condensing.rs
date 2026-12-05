#![allow(unused_imports)]

use super::super::condensing::*;
use super::super::*;
use super::shared::*;
use crate::layout::resolve::{
    barline_context_matches, measure_barline_context, RepeatAccidentalGraph,
};
use crate::model::*;
use crate::render::*;
use std::collections::{HashMap, HashSet};
use std::sync::Arc;

mod repeat_scope;
mod staff_meter;
use repeat_scope::{RepeatScopeResult, RepeatStaffEdit};
use staff_meter::FlatStaffMeterState;
pub(super) use staff_meter::{flat_staff_meter_states, has_incompatible_staff_meters};

pub(super) type ResolvedStaffSnapshot = Arc<[ResolvedMeasure]>;
pub(super) struct ResolvedStaffSet {
    pub(super) measures: Vec<ResolvedStaffSnapshot>,
    pub(super) ottavas: Vec<Arc<[ResolvedOttavaRange]>>,
    pub(super) spanners: Vec<Arc<super::StaffSpanners>>,
    pub(super) duration_histogram: DurationHistogram,
    pub(super) resolved_start: Option<usize>,
    pub(super) resolved_end: Option<usize>,
}

pub(super) fn resolve_dirty_flat_staves(
    region: &mut cache::DirtyRegion,
    flat_staves: &[FlatStaff],
) {
    region.affected_flat_staves = flat_staves
        .iter()
        .map(|staff| {
            staff
                .sources
                .iter()
                .any(|source| region.affects_part(source.part_index))
        })
        .collect();
}

pub(super) fn build_resolved_staff_aux(
    resolved: &[ResolvedMeasure],
) -> (Arc<[ResolvedOttavaRange]>, DurationHistogram) {
    (
        resolve_all_ottavas(resolved).into(),
        collect_duration_histogram(resolved),
    )
}

pub(super) fn merge_duration_histogram(into: &mut DurationHistogram, from: &DurationHistogram) {
    for (target, value) in into.iter_mut().zip(from) {
        *target += *value;
    }
}

fn update_duration_histogram(
    total: &mut DurationHistogram,
    old: &ResolvedMeasure,
    new: &ResolvedMeasure,
) {
    let old_duration = collect_duration_histogram(std::slice::from_ref(old));
    let new_duration = collect_duration_histogram(std::slice::from_ref(new));
    for ((total, old), new) in total.iter_mut().zip(old_duration).zip(new_duration) {
        *total = total.saturating_sub(old) + new;
    }
}

#[allow(clippy::too_many_lines)] // single resolve pass; natural extent exceeds the 200-line threshold
pub(super) fn resolve_staves_with_condensing_labels(
    score: &Score,
    flat_staves: &[FlatStaff],
    use_written: bool,
    repeat_salt: u64,
    instrument_state: u64,
    dirty_region: Option<&cache::DirtyRegion>,
    mut cache: Option<&mut cache::LayoutCache>,
) -> ResolvedStaffSet {
    let display_staves: Vec<_> = flat_staves
        .iter()
        .map(|staff| {
            let mut display = staff.clone();
            display.chord_symbol_transposition =
                super::chord_symbols::display_transposition(score, staff, use_written);
            display
        })
        .collect();
    let flat_staves = &display_staves;
    let measure_count = score.global.measures.len();
    let full_span = flat_staves.len() * measure_count;

    // Phase A scoped path is engaged only when (1) the cache exists, (2) the
    // `scoped_resolve` toggle is on, (3) a dirty range survives the `|dirty|>K`
    // guard, and (4) we hold a prior cache under the matching salt. Dirty
    // condensing staves still run a full per-staff resolve because their label
    // sequence depends on prior merge modes; unaffected condensing staves are
    // safe to reuse wholesale.
    let repeat_navigation = crate::layout::resolve::has_repeat_navigation(&score.global.measures);
    let scope_on = cache
        .as_deref()
        .map(|c| c.range_scope().scoped_resolve)
        .unwrap_or(false);
    let effective_range = cache::LayoutCache::effective_dirty_range(
        dirty_region.map(cache::DirtyRegion::measure_range),
        measure_count,
        cache::DEFAULT_RANGE_SCOPE_K,
    );
    let mut hasher = DefaultHasher::new();
    resolve_staves_salt(flat_staves, use_written, measure_count).hash(&mut hasher);
    repeat_salt.hash(&mut hasher);
    let repeat_salt = hasher.finish();
    let salt = super::super::instrument_changes::combine_salt(repeat_salt, instrument_state);
    // The carried accidental state has different semantics in repeat mode.
    let salt = if repeat_navigation {
        salt ^ 0x9e37_79b9_7f4a_7c15
    } else {
        salt
    };
    let resolved_content_unchanged =
        dirty_region.is_some_and(|region| !region.flags.contains(cache::DirtyFlags::CONTENT));

    let prior_cache: Option<Vec<cache::CachedResolvedStaff>> =
        if scope_on && (effective_range.is_some() || resolved_content_unchanged) {
            cache
                .as_deref_mut()
                .and_then(|c| c.take_resolved_staves(salt))
        } else {
            None
        };

    let prior_cache = prior_cache.filter(|staves| {
        !repeat_navigation
            || effective_range.is_none_or(|(start, end)| {
                staves.first().is_none_or(|staff| {
                    (start..=end).all(|index| {
                        staff
                            .resolved
                            .get(index)
                            .is_some_and(|measure| measure.global == score.global.measures[index])
                    })
                })
            })
    });
    let mut repeat_graph = cache
        .as_deref_mut()
        .and_then(|c| c.repeat_accidental_graph.take())
        .filter(|_| repeat_navigation && prior_cache.is_some());

    // Phase O: convert `prior_cache` (Option<Vec<CachedResolvedStaff>>) into
    // a Vec<Option<...>> so we can `.take()` per-staff entries and pass them
    // by value into `resolve_staff_scoped`. Owned access lets the scoped path
    // move (not clone) the prefix/suffix ResolvedMeasures.
    let mut prior_cache_drain: Vec<Option<cache::CachedResolvedStaff>> = prior_cache
        .map(|v| v.into_iter().map(Some).collect())
        .unwrap_or_default();

    let mut resolved_span = 0usize;
    let mut resolved_start = None;
    let mut resolved_end = None;
    let mut staff_aux_reuses = 0usize;
    let mut all_staff_resolved: Vec<ResolvedStaffSnapshot> = Vec::with_capacity(flat_staves.len());
    let mut all_staff_ottavas: Vec<Arc<[ResolvedOttavaRange]>> =
        Vec::with_capacity(flat_staves.len());
    let mut all_staff_spanners = Vec::with_capacity(flat_staves.len());
    let mut duration_histogram = [0usize; 12];
    let mut fresh_cache: Vec<cache::CachedResolvedStaff> = Vec::with_capacity(flat_staves.len());

    for (staff_idx, flat_staff) in flat_staves.iter().enumerate() {
        // Compute transposition for this staff's primary part
        let (transposition, key_fifths_flip_at) =
            compute_flat_staff_transposition(flat_staff, score, use_written);

        // Decide scoped vs full for THIS staff. Scoped requires no condensing
        // for this staff AND a matching prior entry AND a surviving range.
        let mut prior_owned: Option<cache::CachedResolvedStaff> = prior_cache_drain
            .get_mut(staff_idx)
            .and_then(|slot| slot.take());
        let prior_valid = prior_owned.is_some()
            && prior_owned.as_ref().unwrap().resolved.len() == measure_count
            && prior_owned.as_ref().unwrap().transposition == transposition
            && prior_owned.as_ref().unwrap().key_fifths_flip_at == key_fifths_flip_at;
        let affected = dirty_region
            .map(|region| region.affects_flat_staff(staff_idx))
            .unwrap_or(true);

        // The common orchestral fast path: a patch in one part leaves every
        // unrelated staff's complete resolved snapshot and carried-state cache
        // untouched. Arc cloning is pointer-only; no measure is visited.
        if (resolved_content_unchanged || (scope_on && !affected)) && prior_valid {
            let prior = prior_owned.expect("valid prior checked");
            let resolved = Arc::clone(&prior.resolved);
            let ottavas = Arc::clone(&prior.ottavas);
            merge_duration_histogram(&mut duration_histogram, &prior.duration_histogram);
            all_staff_spanners.push(Arc::clone(&prior.spanners));
            fresh_cache.push(prior);
            all_staff_resolved.push(resolved);
            all_staff_ottavas.push(ottavas);
            continue;
        }

        let initial_state = cache::BoundaryState {
            active_time: TimeSignature::default(),
            active_key: KeySignature {
                fifths: 0,
                ..Default::default()
            },
            last_clef: None,
            prev_display_key: KeySignature::default(),
            active_staff_lines: super::super::staff_lines::DEFAULT_STAFF_LINES,
            active_string_config: None,
            effective_staff_meter: None,
            accidental_state: HashMap::new(),
            tie_targets: HashSet::new(),
        };

        // Affected non-condensing staff: restart at the dirty boundary and stop
        // at carried-state convergence. `Arc::make_mut` in the helper is
        // zero-copy here because the prior pass's consumer snapshot is gone and
        // the cache owns the sole strong reference.
        if repeat_navigation && affected && !flat_staff.is_condensing() && prior_valid {
            if let (Some((start, end)), Some(prior), Some(graph)) = (
                effective_range,
                prior_owned.as_mut(),
                repeat_graph.as_deref(),
            ) {
                let edit = RepeatStaffEdit {
                    score,
                    staff: flat_staff,
                    use_written,
                    dirty: start..=end,
                    graph,
                };
                if let Some(RepeatScopeResult {
                    visited,
                    changed_outside_dirty,
                }) = edit.resolve(prior)
                {
                    resolved_span += visited;
                    if let Some((start, end)) = changed_outside_dirty {
                        resolved_start =
                            Some(resolved_start.map_or(start, |prior: usize| prior.min(start)));
                        resolved_end =
                            Some(resolved_end.map_or(end, |prior: usize| prior.max(end)));
                    }
                    all_staff_spanners.push(Arc::clone(&prior.spanners));
                    all_staff_resolved.push(Arc::clone(&prior.resolved));
                    all_staff_ottavas.push(Arc::clone(&prior.ottavas));
                    merge_duration_histogram(&mut duration_histogram, &prior.duration_histogram);
                    staff_aux_reuses += 1;
                    fresh_cache
                        .push(prior_owned.expect("scoped repeat resolve requires retained staff"));
                    continue;
                }
            }
        }

        if !repeat_navigation && affected && !flat_staff.is_condensing() && prior_valid {
            let (dirty_start, dirty_end) = effective_range.expect("prior cache requires range");
            let mut prior = prior_owned.expect("valid prior checked");
            let mut spanners = std::mem::take(&mut prior.spanners);
            let (
                resolved,
                ottavas,
                staff_duration_histogram,
                staff_aux_reused,
                boundary_states,
                boundary_fps,
                this_span,
                spanning_changed,
            ) = resolve_staff_scoped(
                score,
                flat_staff,
                transposition,
                key_fifths_flip_at,
                use_written,
                dirty_start,
                dirty_end,
                measure_count,
                prior,
            );
            resolved_span += this_span;
            let end = dirty_start + this_span - 1;
            resolved_end = Some(resolved_end.map_or(end, |prior: usize| prior.max(end)));
            if let Some((start, end)) = spanning_changed {
                resolved_start =
                    Some(resolved_start.map_or(start, |prior: usize| prior.min(start)));
                resolved_end = Some(resolved_end.map_or(end, |prior: usize| prior.max(end)));
            }
            staff_aux_reuses += usize::from(staff_aux_reused);
            merge_duration_histogram(&mut duration_histogram, &staff_duration_histogram);
            // Only the cells the scoped walk rewrote get fresh spanner hashes.
            super::StaffSpanners::refresh(
                &mut spanners,
                &resolved,
                dirty_start..dirty_start + this_span,
            );
            all_staff_spanners.push(Arc::clone(&spanners));
            fresh_cache.push(cache::CachedResolvedStaff {
                resolved: Arc::clone(&resolved),
                ottavas: Arc::clone(&ottavas),
                duration_histogram: staff_duration_histogram,
                boundary_fps,
                boundary_states,
                initial_state,
                transposition,
                key_fifths_flip_at,
                spanners,
            });
            all_staff_resolved.push(resolved);
            all_staff_ottavas.push(ottavas);
            continue;
        }

        // Cold cache, full/global fallback, or an affected condensing staff.
        // Condensing labels depend on the complete merge-mode history, so the
        // conservative per-staff full pass is required until that history is
        // retained as a separate dependency node.
        if repeat_navigation && repeat_graph.is_none() {
            repeat_graph = Some(Arc::new(RepeatAccidentalGraph::new(
                &score.global.measures,
                measure_count,
            )));
        }
        let (mut resolved, boundary_states, boundary_fps, condensing_modes) = resolve_staff_full(
            score,
            flat_staff,
            transposition,
            key_fifths_flip_at,
            use_written,
            measure_count,
            &initial_state,
            scope_on && !flat_staff.is_condensing(),
            repeat_graph.as_deref(),
        );
        resolved_span += measure_count;

        // Phase 2: condensing labels. Skip entirely for non-condensing staves
        // (the loop is a no-op — `mode` is `None` for every measure — so it's
        // safe to short-circuit). Phase A's scoped path only engages for
        // non-condensing staves, so skipping is correct on the fast path.
        if flat_staff.is_condensing() {
            apply_condensing_labels(
                &mut resolved,
                flat_staff,
                score,
                &condensing_modes,
                measure_count,
            );
        }
        if let (true, Some(region), Some(layout_cache)) = (affected, dirty_region, cache.as_deref())
        {
            for measure in resolved.iter().take(region.measure_start) {
                if layout_cache
                    .natural_width_content_hash(measure.index * 1000 + staff_idx)
                    .is_some_and(|prior| prior != measure_content_hash(measure))
                {
                    resolved_start = Some(
                        resolved_start
                            .map_or(measure.index, |start: usize| start.min(measure.index)),
                    );
                }
            }
            for measure in resolved.iter().skip(region.measure_end + 1) {
                if layout_cache
                    .natural_width_content_hash(measure.index * 1000 + staff_idx)
                    .is_some_and(|prior| prior != measure_content_hash(measure))
                {
                    resolved_end =
                        Some(resolved_end.map_or(measure.index, |end| end.max(measure.index)));
                }
            }
        }
        let resolved: ResolvedStaffSnapshot = resolved.into();
        let (ottavas, staff_duration_histogram) = build_resolved_staff_aux(&resolved);
        merge_duration_histogram(&mut duration_histogram, &staff_duration_histogram);
        let spanners = Arc::new(super::StaffSpanners::new(&resolved));
        all_staff_spanners.push(Arc::clone(&spanners));

        // Cache and current pass share the immutable measure slice. This keeps
        // the previously-expensive `resolved_mut.clone()` out of both cold and
        // scoped paths while preserving independent carried-state vectors.
        if scope_on {
            fresh_cache.push(cache::CachedResolvedStaff {
                resolved: Arc::clone(&resolved),
                ottavas: Arc::clone(&ottavas),
                duration_histogram: staff_duration_histogram,
                boundary_fps,
                boundary_states,
                initial_state,
                transposition,
                key_fifths_flip_at,
                spanners,
            });
        }

        all_staff_resolved.push(resolved);
        all_staff_ottavas.push(ottavas);
    }

    if scope_on {
        if let Some(c) = cache {
            c.set_resolved_staves(salt, fresh_cache);
            c.repeat_accidental_graph = repeat_graph;
            c.set_last_resolved_span(resolved_span, full_span);
            c.set_staff_aux_reuses(staff_aux_reuses);
        }
    }

    ResolvedStaffSet {
        measures: all_staff_resolved,
        ottavas: all_staff_ottavas,
        spanners: all_staff_spanners,
        duration_histogram,
        resolved_start,
        resolved_end,
    }
}

/// Hash identifying the flat-staff layout structure. When this salt changes,
/// the cached resolve is dropped (different staff set, different transposition
/// regime, different measure count). Excludes per-measure content so an edit
/// preserves the salt.
pub(super) fn resolve_staves_salt(
    flat_staves: &[FlatStaff],
    use_written: bool,
    measure_count: usize,
) -> u64 {
    let mut hasher = DefaultHasher::new();
    use_written.hash(&mut hasher);
    measure_count.hash(&mut hasher);
    flat_staves.len().hash(&mut hasher);
    for s in flat_staves {
        s.chord_symbol_source.hash(&mut hasher);
        s.chord_symbol_transposition.hash(&mut hasher);
        s.sources.len().hash(&mut hasher);
        for src in &s.sources {
            src.part_index.hash(&mut hasher);
            src.staff_number.hash(&mut hasher);
            src.voice_filter.hash(&mut hasher);
            src.stem_direction.hash(&mut hasher);
            src.visible_part_staves.hash(&mut hasher);
        }
    }
    hasher.finish()
}

/// Full per-staff Phase 1 resolve. Returns `(resolved, boundary_states,
/// boundary_fps, condensing_modes)`. When `track_state == false`, the
/// `boundary_states` and `boundary_fps` vectors are returned empty — saving
/// the per-measure JSON-into-hash cost (~20 ms total on Rhapsody) on the
/// today's full path where no future scoped resolve will consume them.
pub(super) fn resolve_staff_full(
    score: &Score,
    flat_staff: &FlatStaff,
    transposition: Option<(i32, i32)>,
    key_fifths_flip_at: Option<i32>,
    use_written: bool,
    measure_count: usize,
    initial: &cache::BoundaryState,
    track_state: bool,
    repeat_graph: Option<&RepeatAccidentalGraph>,
) -> (
    Vec<ResolvedMeasure>,
    Vec<cache::BoundaryState>,
    Vec<u64>,
    Vec<Option<MergeMode>>,
) {
    let meter_states = flat_staff_meter_states(flat_staff, score, measure_count);
    let repeat_navigation = repeat_graph.is_some();
    let mut state = initial.clone();
    let mut resolved = Vec::with_capacity(measure_count);
    let mut condensing_modes: Vec<Option<MergeMode>> = Vec::with_capacity(measure_count);
    let mut repeat_accidental_states = Vec::new();
    let mut boundary_states: Vec<cache::BoundaryState> = if track_state {
        Vec::with_capacity(measure_count)
    } else {
        Vec::new()
    };
    let mut boundary_fps: Vec<u64> = if track_state && !repeat_navigation {
        Vec::with_capacity(measure_count)
    } else {
        Vec::new()
    };
    for (mi, meter_state) in meter_states.iter().enumerate() {
        let (rm, mode) = resolve_one_measure_phase1(
            mi,
            score,
            flat_staff,
            use_written,
            &mut state,
            meter_state,
            repeat_navigation,
        );
        resolved.push(rm);
        condensing_modes.push(mode);
        if repeat_navigation {
            let accidentals = if track_state {
                state.accidental_state.clone()
            } else {
                std::mem::take(&mut state.accidental_state)
            };
            repeat_accidental_states.push(accidentals);
        }
        if track_state {
            boundary_states.push(state.clone());
        }
        if track_state && !repeat_navigation {
            boundary_fps.push(cache::boundary_state_fingerprint(
                &state,
                transposition,
                key_fifths_flip_at,
            ));
        }
    }
    crate::layout::resolve::attach_spanning_beams(&mut resolved);
    if let Some(graph) = repeat_graph {
        crate::layout::resolve::apply_repeat_signature_restatements(
            &mut resolved,
            &score.global.measures,
        );
        crate::layout::resolve::apply_repeat_courtesy_accidentals(
            &mut resolved,
            graph,
            &repeat_accidental_states,
        );
    }
    (resolved, boundary_states, boundary_fps, condensing_modes)
}

/// Output of [`resolve_staff_scoped`]: the same four arrays as
/// [`resolve_staff_full`] needed by a non-condensing staff (resolved measures,
/// boundary states, boundary fingerprints) plus the count of measures that
/// actually re-ran (the "resolved span") and the measure range, if any, whose
/// spanning beams changed outside that span.
pub(super) type ScopedResolveResult = (
    ResolvedStaffSnapshot,
    Arc<[ResolvedOttavaRange]>,
    DurationHistogram,
    bool,
    Vec<cache::BoundaryState>,
    Vec<u64>,
    usize,
    Option<(usize, usize)>,
);

/// Range-scoped per-staff Phase 1 resolve. Restarts at `dirty_start` from the
/// cached carried state, runs forward, and at each `mi >= dirty_end + 1`
/// compares the carried-state fingerprint against the cached one — on match
/// the suffix `[mi+1..]` is spliced from the cache verbatim and the pass
/// stops. Returns the same shape as [`resolve_staff_full`] plus the count of
/// measures that actually re-ran (the "resolved span") so the oracle can prove
/// non-vacuous engagement.
///
/// Phase O: `prior` is taken by VALUE so the prefix/suffix ResolvedMeasures
/// are MOVED (not cloned). The clone of a single ResolvedMeasure dominates the
/// per-call cost on Rhapsody (the PartMeasure carries Vec<Sequence>), so
/// avoiding it on the ~99% of measures that are unchanged is essential.
pub(super) fn resolve_staff_scoped(
    score: &Score,
    flat_staff: &FlatStaff,
    transposition: Option<(i32, i32)>,
    key_fifths_flip_at: Option<i32>,
    use_written: bool,
    dirty_start: usize,
    dirty_end: usize,
    measure_count: usize,
    prior: cache::CachedResolvedStaff,
) -> ScopedResolveResult {
    let meter_states = flat_staff_meter_states(flat_staff, score, measure_count);
    let retained_ottavas = Arc::clone(&prior.ottavas);
    let mut duration_histogram = prior.duration_histogram;
    let mut ottavas_unchanged = true;
    // Restart state going INTO `dirty_start` is the cached boundary state
    // AFTER `dirty_start - 1` (or the initial state if `dirty_start == 0`).
    let mut state = if dirty_start == 0 {
        prior.initial_state.clone()
    } else {
        prior
            .boundary_states
            .get(dirty_start - 1)
            .cloned()
            .unwrap_or_else(|| prior.initial_state.clone())
    };

    // Phase O: move prior into mutable owned vectors so the prefix below is
    // a zero-cost truncate and the suffix is a zero-cost append-back. The
    // dirty range will be overwritten via index assignment.
    let mut resolved = prior.resolved;
    let mut boundary_states = prior.boundary_states;
    let mut boundary_fps = prior.boundary_fps;
    let resolved_mut = Arc::make_mut(&mut resolved);

    let mut converged_at: Option<usize> = None;
    for mi in dirty_start..measure_count {
        let (rm, mode) = resolve_one_measure_phase1(
            mi,
            score,
            flat_staff,
            use_written,
            &mut state,
            &meter_states[mi],
            false,
        );
        update_duration_histogram(&mut duration_histogram, &resolved_mut[mi], &rm);
        ottavas_unchanged &= resolved_mut[mi].part.ottavas == rm.part.ottavas;
        // Phase O: in-place overwrite of the cached entries for the re-run
        // range, instead of building parallel Vecs and clone-extending.
        resolved_mut[mi] = rm;
        debug_assert!(mode.is_none(), "scoped resolver is non-condensing only");
        boundary_states[mi] = state.clone();
        let fp = cache::boundary_state_fingerprint(&state, transposition, key_fifths_flip_at);
        let prior_fp = boundary_fps[mi];
        boundary_fps[mi] = fp;

        // Convergence check: only after we've crossed the dirty range. A
        // boundary fingerprint match means the carried state going INTO mi+1
        // matches the prior pass, so the suffix is byte-identical — already
        // in place (we wrote nothing past `mi`).
        if mi >= dirty_end
            && prior_fp == fp
            && barline_context_matches(resolved_mut, &score.global.measures, mi)
        {
            converged_at = Some(mi);
            break;
        }
    }

    // A beam edited inside the dirty span can change the spanning groups
    // recorded on neighbouring measures outside it.
    let spanning_changed = crate::layout::resolve::attach_spanning_beams(resolved_mut);

    let this_span = converged_at
        .map(|c| c - dirty_start + 1)
        .unwrap_or(measure_count - dirty_start);

    let ottavas = if ottavas_unchanged {
        retained_ottavas
    } else {
        resolve_all_ottavas(&resolved).into()
    };

    (
        resolved,
        ottavas,
        duration_histogram,
        ottavas_unchanged,
        boundary_states,
        boundary_fps,
        this_span,
        spanning_changed,
    )
}

/// Pure per-measure Phase 1 helper. Reads `state` (the carried clef/key/time/
/// prev-display-key), mutates it for the next measure, and returns the
/// `ResolvedMeasure` and the staff's per-measure condensing mode (for Phase 2).
pub(super) fn resolve_one_measure_phase1(
    mi: usize,
    score: &Score,
    flat_staff: &FlatStaff,
    use_written: bool,
    state: &mut cache::BoundaryState,
    meter_state: &FlatStaffMeterState,
    repeat_navigation: bool,
) -> (ResolvedMeasure, Option<MergeMode>) {
    let (transposition, key_fifths_flip_at) =
        super::structure_flattening::flat_staff_transposition_at(
            flat_staff,
            score,
            use_written,
            mi,
        );
    let global = score
        .global
        .measures
        .get(mi)
        .cloned()
        .unwrap_or(GlobalMeasure {
            caesura: None,
            id: None,
            number: None,
            time: None,
            key: None,
            barline: None,
            repeat_start: None,
            repeat_end: None,
            ending: None,
            tempos: None,
            segno: None,
            fine: None,
            jump: None,
            coda: None,
            extensions: None,
        });
    if let Some(ref t) = global.time {
        state.active_time = t.clone();
    }
    if let Some(ref k) = global.key {
        state.active_key = k.clone();
    }
    state.effective_staff_meter = meter_state.effective.clone();
    let (mut virtual_pm, condensing_mode) =
        build_virtual_part_measure(flat_staff, mi, score, !meter_state.compatible);
    super::super::tablature::carry_string_configs(&mut virtual_pm, &mut state.active_string_config);
    meter_state.apply_authored_change(&mut virtual_pm);
    crate::layout::resolve::project_global_fermatas_on_staff(
        &mut virtual_pm,
        &global,
        state.active_time.measure_beats(),
        meter_state.effective.as_ref(),
    );
    let measure_staff_lines = super::super::staff_lines::resolve_measure_staff_lines(
        &mut state.active_staff_lines,
        virtual_pm.staff_configs.as_deref(),
    );

    crate::layout::resolve::carry_forward_start_clef(&mut virtual_pm, &mut state.last_clef);

    // Transpose key signature when transposition is active.
    let (display_key, diatonic_adjustment) = crate::layout::resolve::resolve_display_key(
        &state.active_key,
        transposition,
        key_fifths_flip_at,
    );
    if display_key != state.prev_display_key {
        state.accidental_state.clear();
    }
    let display_transposition = transposition
        .map(|(staff_distance, half_steps)| (staff_distance + diatonic_adjustment, half_steps));
    let incoming_ties: Vec<_> = state.tie_targets.iter().cloned().collect();
    let empty_accidental_state = HashMap::new();
    state.accidental_state = crate::layout::resolve::apply_automatic_courtesy_accidentals(
        &mut virtual_pm,
        display_transposition,
        &incoming_ties,
        if repeat_navigation {
            &empty_accidental_state
        } else {
            &state.accidental_state
        },
    );
    let mut new_tie_targets = Vec::new();
    for sequence in &virtual_pm.sequences {
        crate::layout::resolve::consume_tie_targets(&sequence.content, &mut state.tie_targets);
        crate::layout::resolve::collect_tie_targets(&sequence.content, &mut new_tie_targets);
    }
    state.tie_targets.extend(new_tie_targets);
    let barlines = measure_barline_context(&score.global.measures, mi);
    let rm = ResolvedMeasure {
        system_end: Default::default(),
        use_beams: super::super::support_flags::engraving_flags(score).0,
        index: mi,
        chord_symbols: {
            let mut chord_staff = flat_staff.clone();
            chord_staff.chord_symbol_transposition =
                super::chord_symbols::display_transposition_at(score, flat_staff, use_written, mi);
            super::chord_symbols::visible_global_chord_symbols(score, mi, &chord_staff)
        },
        global,
        part: virtual_pm,
        measure_repeat_covered: flat_staff.sources.iter().any(|source| {
            score.parts.get(source.part_index).is_some_and(|part| {
                crate::layout::resolve::measure_is_covered_by_repeat(&part.measures, mi)
            })
        }),
        trailing_barline_kind: barlines.trailing_barline_kind,
        prev_barline_type: barlines.prev_barline_type,
        prev_has_repeat_end: barlines.prev_has_repeat_end,
        active_time: state.active_time.clone(),
        active_key: display_key.clone(),
        repeat_key_restatement_from: None,
        repeat_time_restatement: None,
        repeat_clef_restatement: false,
        repeat_ending_brackets: false,
        prev_key: state.prev_display_key.clone(),
        tie_continuation_ids: Vec::new(),
        spanning_beams: Vec::new(),
        repeat_glissandos: flat_staff
            .sources
            .iter()
            .flat_map(|source| {
                super::super::glissando::resolve_repeat_glissandos(score, source.part_index, mi)
            })
            .collect(),
        active_staff_lines: measure_staff_lines,
        transposition,
        written_diatonic_adjustment: diatonic_adjustment,
        source_transpositions: Default::default(),
        condensing_change: false, // set in Phase 2 (condensing staves only)
        kit: flat_staff
            .sources
            .first()
            .and_then(|s| score.parts.get(s.part_index))
            .and_then(|p| p.kit.clone()),
        staff_has_lyrics: flat_staff.has_lyrics(score),
        staff_has_tablature: flat_staff.has_tablature(score),
        effective_staff_meter: meter_state.effective.clone(),
    };
    state.prev_display_key = display_key;
    (rm, condensing_mode)
}

/// Phase 2: place condensing labels. Extracted from the original
/// `resolve_staves_with_condensing_labels` for clarity; only invoked for
/// condensing staves (the non-condensing case is a no-op).
pub(super) fn apply_condensing_labels(
    resolved: &mut [ResolvedMeasure],
    flat_staff: &FlatStaff,
    score: &Score,
    condensing_modes: &[Option<MergeMode>],
    measure_count: usize,
) {
    let source_count = flat_staff.sources.len() as u32;
    // Detect label style from the staff's instrument family. String sections
    // use Unis./Div. idioms; everything else (winds, brass, etc.) uses the
    // orchestral a 2 / 1. / 2. / +2 idiom.
    let label_style = {
        let is_string_section = flat_staff.sources.iter().all(|src| {
            let name = score
                .parts
                .get(src.part_index)
                .map(|p| p.name.as_str())
                .unwrap_or("")
                .to_lowercase();
            name.contains("violin")
                || name.contains("viola")
                || name.contains("violoncello")
                || name.contains("cello")
                || name.contains("contrabass")
                || name.contains("double bass")
        });
        if is_string_section && source_count >= 2 {
            LabelStyle::StringSection
        } else {
            LabelStyle::Orchestral
        }
    };
    let mut prev_mode: Option<&MergeMode> = None;
    let mut a2_placed: HashSet<usize> = HashSet::new();
    for mi in 0..measure_count {
        let mode = condensing_modes[mi].as_ref();
        let is_condensing_change = if let Some(m) = mode {
            let mode_changed = prev_mode != Some(m);
            if mode_changed {
                let label = label_for_mode_styled(m, source_count, prev_mode, label_style);
                if let Some(text) = label.text() {
                    let placed_early = if mi > 0 && matches!(m, MergeMode::Unison) {
                        let prev_pms: Vec<Option<&PartMeasure>> = flat_staff
                            .sources
                            .iter()
                            .map(|src| {
                                let part = &score.parts[src.part_index];
                                if mi - 1 < part.measures.len() {
                                    Some(&part.measures[mi - 1])
                                } else {
                                    None
                                }
                            })
                            .collect();
                        let available: Vec<&PartMeasure> =
                            prev_pms.iter().filter_map(|pm| *pm).collect();
                        if available.len() > 1 && !a2_placed.contains(&(mi - 1)) {
                            if let Some(onset_beat) = find_unison_onset_beat(&available) {
                                let active_ts = &resolved[mi - 1].active_time;
                                resolved[mi - 1]
                                    .part
                                    .expressions
                                    .get_or_insert_with(Vec::new)
                                    .push(condensing_label_expression(
                                        text.clone(),
                                        unison_onset_position(onset_beat, active_ts),
                                    ));
                                a2_placed.insert(mi - 1);
                                true
                            } else {
                                false
                            }
                        } else {
                            available.len() > 1 && a2_placed.contains(&(mi - 1))
                        }
                    } else {
                        false
                    };
                    if !placed_early {
                        let ratio = resolved[mi]
                            .effective_staff_meter
                            .as_ref()
                            .map_or(1.0, |meter| meter.ratio_to_global.as_f64());
                        let position = first_sounding_position(&resolved[mi].part, ratio);
                        resolved[mi]
                            .part
                            .expressions
                            .get_or_insert_with(Vec::new)
                            .push(condensing_label_expression(text, position));
                    }
                }
            }
            mode_changed && prev_mode.is_some()
        } else {
            false
        };
        if is_condensing_change {
            resolved[mi].condensing_change = true;
        }

        if !a2_placed.contains(&mi) {
            let active_time = resolved[mi].active_time.clone();
            if append_partial_unison_label(
                &mut resolved[mi].part,
                mode,
                flat_staff,
                score,
                mi,
                &active_time,
            ) {
                a2_placed.insert(mi);
            }
        }

        prev_mode = mode;
    }
}
