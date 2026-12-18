use super::{resolve_one_measure_phase1, update_duration_histogram, FlatStaffMeterState};
use crate::layout::cache::{BoundaryState, CachedResolvedStaff};
use crate::layout::full_score::FlatStaff;
use crate::layout::measure::IncomingContinuations;
use crate::layout::mnx_layout::StaffSpanners;
use crate::layout::resolve::{
    collect_tie_targets, consume_tie_targets, resolve_all_ottavas, RepeatAccidentalGraph,
    SpanningBeamIndex,
};
use crate::model::{PartMeasure, ResolvedMeasure, Score};
use std::collections::{BTreeMap, BTreeSet, HashSet};
use std::ops::RangeInclusive;
use std::sync::Arc;

pub(super) struct RepeatStaffEdit<'a> {
    pub score: &'a Score,
    pub staff: &'a FlatStaff,
    pub use_written: bool,
    pub dirty: RangeInclusive<usize>,
    pub graph: &'a RepeatAccidentalGraph,
    pub meter_states: &'a [FlatStaffMeterState],
}

pub(super) struct RepeatScopeResult {
    pub visited: usize,
    pub changed_outside_dirty: Option<(usize, usize)>,
    pub beam_walked: usize,
    pub continuations_indexed: usize,
}

impl RepeatStaffEdit<'_> {
    pub(super) fn resolve(self, prior: &mut CachedResolvedStaff) -> Option<RepeatScopeResult> {
        let meter_states = self.meter_states;
        let mut staged = BTreeMap::new();
        let mut carried = BTreeMap::new();
        let mut successors = BTreeSet::new();
        // Tie targets whose membership in the carried state differs from the
        // retained state. A later bar only needs resolving when it names one
        // of them; other bars carry the new membership through unchanged.
        let mut pending = HashSet::new();
        let mut index = *self.dirty.start();
        while index < prior.resolved.len() && (index <= *self.dirty.end() || !pending.is_empty()) {
            if self.dirty.contains(&index) || mentions_any(&prior.resolved[index], &pending) {
                let incoming = incoming_state(prior, &staged, &carried, index).clone();
                let (resolved, state) =
                    self.resolve_cell(prior, incoming, &meter_states[index], index)?;
                let old = &prior.boundary_states[index];
                if state.accidental_state != old.accidental_state {
                    successors.extend(self.graph.successors(index).iter().copied());
                }
                pending = state
                    .tie_targets
                    .symmetric_difference(&old.tie_targets)
                    .cloned()
                    .collect();
                staged.insert(index, (resolved, state));
            } else {
                let incoming = &incoming_state(prior, &staged, &carried, index).tie_targets;
                let mut state = prior.boundary_states[index].clone();
                for id in &pending {
                    if incoming.contains(id) {
                        state.tie_targets.insert(id.clone());
                    } else {
                        state.tie_targets.remove(id);
                    }
                }
                carried.insert(index, state);
            }
            index += 1;
        }
        for index in successors {
            if staged.contains_key(&index) {
                continue;
            }
            let incoming = incoming_state(prior, &staged, &carried, index).clone();
            let (resolved, state) =
                self.resolve_cell(prior, incoming, &meter_states[index], index)?;
            let expected = carried
                .remove(&index)
                .unwrap_or_else(|| prior.boundary_states[index].clone());
            if state.tie_targets != expected.tie_targets {
                return None;
            }
            staged.insert(index, (resolved, state));
        }

        // The fallible checks are complete before modifying the retained state.
        // Courtesy flags are applied to freshly resolved notes so obsolete
        // courtesies are removed as well as added.
        let visited = staged.len();
        let resolved = Arc::make_mut(&mut prior.resolved);
        for (&index, (_, state)) in &mut staged {
            std::mem::swap(&mut prior.boundary_states[index], state);
        }
        for (index, state) in carried {
            prior.boundary_states[index] = state;
        }
        let mut changed_outside_dirty = None;
        let mut ottavas_changed = false;
        let mut rewritten = Vec::with_capacity(visited);
        for (index, (mut fresh, _)) in staged {
            rewritten.push(index);
            let old = &mut resolved[index];
            self.graph.apply(&mut fresh, |source| {
                let state = &prior.boundary_states[source];
                (&state.prev_display_key, &state.accidental_state)
            });
            if !self.dirty.contains(&index) && fresh.part.sequences != old.part.sequences {
                extend_range(&mut changed_outside_dirty, index, index);
            }
            ottavas_changed |= fresh.part.ottavas != old.part.ottavas;
            update_duration_histogram(&mut prior.duration_histogram, old, &fresh);
            fresh.spanning_beams = std::mem::take(&mut old.spanning_beams);
            *old = fresh;
        }
        let (spanning_changed, beam_walked) = SpanningBeamIndex::attach(
            &mut prior.beam_crossings,
            resolved,
            rewritten.iter().copied(),
        );
        if let Some((start, end)) = spanning_changed {
            extend_range(&mut changed_outside_dirty, start, end);
        }
        if ottavas_changed {
            prior.ottavas = resolve_all_ottavas(resolved).into();
        }
        let continuations_indexed = IncomingContinuations::refresh(
            &mut prior.continuations,
            resolved,
            rewritten.iter().copied(),
        );
        StaffSpanners::refresh(&mut prior.spanners, resolved, rewritten);
        Some(RepeatScopeResult {
            visited,
            changed_outside_dirty,
            beam_walked,
            continuations_indexed,
        })
    }

    fn resolve_cell(
        &self,
        prior: &CachedResolvedStaff,
        mut state: BoundaryState,
        meter: &FlatStaffMeterState,
        index: usize,
    ) -> Option<(ResolvedMeasure, BoundaryState)> {
        let (mut fresh, mode) = resolve_one_measure_phase1(
            index,
            self.score,
            self.staff,
            self.use_written,
            &mut state,
            meter,
            true,
        );
        debug_assert!(mode.is_none());

        let old = &prior.resolved[index];
        let prior_state = &prior.boundary_states[index];
        // Accidentals and tie targets are reconciled by the caller.
        let outgoing = std::mem::replace(
            &mut state.accidental_state,
            prior_state.accidental_state.clone(),
        );
        let ties = std::mem::replace(&mut state.tie_targets, prior_state.tie_targets.clone());
        let written_boundary_unchanged = state == *prior_state;
        state.accidental_state = outgoing;
        state.tie_targets = ties;
        if !written_boundary_unchanged
            || fresh.global != old.global
            || fresh.staff_has_lyrics != old.staff_has_lyrics
            || fresh.staff_has_tablature != old.staff_has_tablature
            || fresh.staff_tablature_only != old.staff_tablature_only
            || fresh.measure_repeat_covered != old.measure_repeat_covered
            || fresh.kit.is_some() != old.kit.is_some()
        {
            return None;
        }

        // Reuse signature restatements only if their phase-one inputs are
        // unchanged. Other content comes from the fresh resolve.
        if !restatement_inputs_match(&fresh.part, &old.part, old.repeat_clef_restatement) {
            return None;
        }
        fresh.part.clefs.clone_from(&old.part.clefs);
        fresh
            .repeat_key_restatement_from
            .clone_from(&old.repeat_key_restatement_from);
        fresh
            .repeat_time_restatement
            .clone_from(&old.repeat_time_restatement);
        fresh.repeat_clef_restatement = old.repeat_clef_restatement;
        fresh.repeat_ending_brackets = old.repeat_ending_brackets;
        fresh.trailing_barline_kind = old.trailing_barline_kind;
        Some((fresh, state))
    }
}

/// Whether a freshly resolved bar keeps the part inputs that repeat
/// restatements read (clefs and staff meters), plus the rarer inputs that
/// other bars project from (measure repeats, instrument changes, harp pedals
/// and condensing overrides). The retained clefs may start with the clef the
/// restatement pass prepended.
///
/// Both destructures list every field without `..`, so a new `PartMeasure`
/// field fails to compile until it is classified. "Compared" fields feed the
/// restatement, projection or condensing passes. "Local" fields do not; the
/// fresh resolve of this bar refreshes them.
fn restatement_inputs_match(fresh: &PartMeasure, old: &PartMeasure, restated_clef: bool) -> bool {
    let PartMeasure {
        // Compared: repeat restatements read the active clef.
        clefs,
        // Local: changes outside the dirty range widen the rewritten range.
        sequences: _,
        // Local: drawn from this bar's events only.
        arpeggios: _,
        // Local: drawn from this bar's events only.
        non_arpeggios: _,
        // Local: cross-bar beams are reattached by `SpanningBeamIndex`.
        beams: _,
        // Local: hairpin topology is refreshed through `StaffSpanners`.
        dynamics: _,
        // Local: the staff's ottava ranges are rebuilt when they change.
        ottavas: _,
        // Compared: later bars project the repeated content.
        measure_repeat,
        // Local: carried staff-line state is compared as boundary state.
        staff_configs: _,
        // Local: carried tuning state is compared as boundary state.
        string_configs: _,
        // Local: derived from this bar's span and the carried tuning.
        projected_string_configs: _,
        // Compared: later bars read the preceding pedal tuning.
        harp_pedals,
        // Local: pedal topology is refreshed through `StaffSpanners`.
        pedals: _,
        // Local: positioned text belongs to this bar.
        expressions: _,
        // Compared: selects the condensing merge mode, not reconciled here.
        condensing_override,
        // Local: only this bar's time signature reads it.
        grouping_display_overrides: _,
        // Compared: repeat restatements read the effective meter.
        staff_meters,
        // Compared: later bars project instrument and transposition state.
        instrument_changes,
        // Local: generated labels are placed per measure, not restated.
        condensing_labels: _,
    } = fresh;
    // The same classification for the retained bar, so neither side can
    // gain a field that escapes it.
    let PartMeasure {
        clefs: old_clefs,
        sequences: _,
        arpeggios: _,
        non_arpeggios: _,
        beams: _,
        dynamics: _,
        ottavas: _,
        measure_repeat: old_measure_repeat,
        staff_configs: _,
        string_configs: _,
        projected_string_configs: _,
        harp_pedals: old_harp_pedals,
        pedals: _,
        expressions: _,
        condensing_override: old_condensing_override,
        grouping_display_overrides: _,
        staff_meters: old_staff_meters,
        instrument_changes: old_instrument_changes,
        condensing_labels: _,
    } = old;
    let old_clefs = match (old_clefs.as_deref(), restated_clef) {
        (Some(clefs), true) => match clefs.get(1..) {
            Some(written) => Some(written),
            None => return false,
        },
        (None, true) => return false,
        (clefs, false) => clefs,
    };
    clefs.as_deref() == old_clefs
        && staff_meters == old_staff_meters
        && measure_repeat == old_measure_repeat
        && instrument_changes == old_instrument_changes
        && harp_pedals == old_harp_pedals
        && condensing_override == old_condensing_override
}

/// The carried state entering `index`, preferring states staged by this edit.
fn incoming_state<'s>(
    prior: &'s CachedResolvedStaff,
    staged: &'s BTreeMap<usize, (ResolvedMeasure, BoundaryState)>,
    carried: &'s BTreeMap<usize, BoundaryState>,
    index: usize,
) -> &'s BoundaryState {
    let Some(previous) = index.checked_sub(1) else {
        return &prior.initial_state;
    };
    staged
        .get(&previous)
        .map(|(_, state)| state)
        .or_else(|| carried.get(&previous))
        .unwrap_or(&prior.boundary_states[previous])
}

/// Whether a retained bar consumes or targets any of `ids`. Other bars
/// resolve identically whatever those ids' incoming membership.
fn mentions_any(measure: &ResolvedMeasure, ids: &HashSet<String>) -> bool {
    if ids.is_empty() {
        return false;
    }
    let mut remaining = ids.clone();
    let mut targets = Vec::new();
    for sequence in &measure.part.sequences {
        consume_tie_targets(&sequence.content, &mut remaining);
        collect_tie_targets(&sequence.content, &mut targets);
    }
    remaining.len() != ids.len() || targets.iter().any(|target| ids.contains(target))
}

fn extend_range(range: &mut Option<(usize, usize)>, start: usize, end: usize) {
    *range = Some(range.map_or((start, end), |(left, right)| {
        (left.min(start), right.max(end))
    }));
}
