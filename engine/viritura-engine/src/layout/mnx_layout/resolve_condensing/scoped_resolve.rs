//! Range-scoped resolve of one non-condensing staff, restarting at the
//! dirty boundary and stopping at carried-state convergence.

use super::*;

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
    meter_states: &[FlatStaffMeterState],
    prior: cache::CachedResolvedStaff,
    beam_crossings: &mut Option<SpanningBeamIndex>,
    beam_walked: &mut usize,
) -> ScopedResolveResult {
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

    let this_span = converged_at
        .map(|c| c - dirty_start + 1)
        .unwrap_or(measure_count - dirty_start);

    // A beam edited inside the dirty span can change the spanning groups
    // recorded on neighbouring measures outside it.
    let (spanning_changed, walked) = SpanningBeamIndex::attach(
        beam_crossings,
        resolved_mut,
        dirty_start..dirty_start + this_span,
    );
    *beam_walked += walked;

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
