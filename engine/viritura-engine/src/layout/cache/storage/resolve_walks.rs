use super::LayoutCache;

/// Per-staff walks a resolve pass takes beyond the measures it re-resolves.
/// Reported so profiling runs can show each walk stays bounded per edit.
#[derive(Clone, Copy, Debug, Default)]
pub(super) struct ResolveWalks {
    meter_state_measures: usize,
    beam_attach_measures: usize,
    continuation_measures: usize,
}

impl LayoutCache {
    pub(crate) fn set_last_resolve_walks(
        &mut self,
        meter_states: usize,
        beam_attach: usize,
        continuations: usize,
    ) {
        self.resolve_walks = ResolveWalks {
            meter_state_measures: meter_states,
            beam_attach_measures: beam_attach,
            continuation_measures: continuations,
        };
    }

    /// Staff meter states computed by the last resolve pass. They are retained
    /// with the score setup, so edits that reuse the setup compute none.
    pub fn last_meter_state_measures(&self) -> usize {
        self.resolve_walks.meter_state_measures
    }

    /// Measures indexed for barline-crossing beams by the last resolve pass.
    /// Full resolves count every measure of the staff; scoped resolves count
    /// only rewritten measures once the staff's index is retained.
    pub fn last_beam_attach_measures(&self) -> usize {
        self.resolve_walks.beam_attach_measures
    }

    /// Measures whose slur and tie sources the last resolve pass indexed for
    /// system openings. Full resolves count every measure of the staff;
    /// scoped resolves count only rewritten measures.
    pub fn last_continuation_measures_indexed(&self) -> usize {
        self.resolve_walks.continuation_measures
    }

    #[cfg(test)]
    pub(crate) fn resolved_staff_continuations(
        &self,
        staff_index: usize,
    ) -> Option<(
        &[crate::model::ResolvedMeasure],
        &crate::layout::measure::IncomingContinuations,
    )> {
        let staff = self.resolved_staves.as_ref()?.get(staff_index)?;
        Some((&staff.resolved, &staff.continuations))
    }
}
