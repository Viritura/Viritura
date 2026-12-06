use super::{resolve_one_measure_phase1, update_duration_histogram, FlatStaffMeterState};
use crate::layout::cache::{BoundaryState, CachedResolvedStaff};
use crate::layout::full_score::FlatStaff;
use crate::layout::mnx_layout::StaffSpanners;
use crate::layout::resolve::{RepeatAccidentalGraph, SpanningBeamIndex};
use crate::model::{ResolvedMeasure, Score};
use std::collections::{BTreeMap, BTreeSet};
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
}

impl RepeatStaffEdit<'_> {
    pub(super) fn resolve(self, prior: &mut CachedResolvedStaff) -> Option<RepeatScopeResult> {
        let meter_states = self.meter_states;
        let mut staged = BTreeMap::new();
        let mut successors = BTreeSet::new();
        for index in self.dirty.clone() {
            let (resolved, state) = self.resolve_cell(prior, &meter_states[index], index)?;
            if state.accidental_state != prior.boundary_states[index].accidental_state {
                successors.extend(self.graph.successors(index).iter().copied());
            }
            staged.insert(index, (resolved, state));
        }
        for index in successors {
            if let std::collections::btree_map::Entry::Vacant(slot) = staged.entry(index) {
                slot.insert(self.resolve_cell(prior, &meter_states[index], index)?);
            }
        }

        // The fallible checks are complete before modifying the retained state.
        // Courtesy flags are applied to freshly resolved notes so obsolete
        // courtesies are removed as well as added.
        let visited = staged.len();
        let resolved = Arc::make_mut(&mut prior.resolved);
        for (&index, (_, state)) in &mut staged {
            std::mem::swap(&mut prior.boundary_states[index], state);
        }
        let mut changed_outside_dirty = None;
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
        StaffSpanners::refresh(&mut prior.spanners, resolved, rewritten);
        Some(RepeatScopeResult {
            visited,
            changed_outside_dirty,
            beam_walked,
        })
    }

    fn resolve_cell(
        &self,
        prior: &CachedResolvedStaff,
        meter: &FlatStaffMeterState,
        index: usize,
    ) -> Option<(ResolvedMeasure, BoundaryState)> {
        let mut state = if index == 0 {
            prior.initial_state.clone()
        } else {
            prior.boundary_states[index - 1].clone()
        };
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
        let outgoing = std::mem::replace(
            &mut state.accidental_state,
            prior_state.accidental_state.clone(),
        );
        let written_boundary_unchanged = state == *prior_state;
        state.accidental_state = outgoing;
        if !written_boundary_unchanged
            || fresh.global != old.global
            || fresh.staff_has_lyrics != old.staff_has_lyrics
            || fresh.staff_has_tablature != old.staff_has_tablature
            || fresh.measure_repeat_covered != old.measure_repeat_covered
            || fresh.kit.is_some() != old.kit.is_some()
        {
            return None;
        }

        // Reuse signature restatements only if their phase-one inputs are
        // unchanged. The retained restated clef was prepended by that pass.
        let mut written_part = old.part.clone();
        if old.repeat_clef_restatement {
            written_part.clefs.as_mut()?.remove(0);
        }
        let sequences = std::mem::take(&mut fresh.part.sequences);
        written_part.sequences.clear();
        if fresh.part != written_part {
            return None;
        }
        fresh.part.sequences = sequences;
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

fn extend_range(range: &mut Option<(usize, usize)>, start: usize, end: usize) {
    *range = Some(range.map_or((start, end), |(left, right)| {
        (left.min(start), right.max(end))
    }));
}
