//! Forward index of slur and tie targets for system-start continuation space.
//!
//! A system whose first onset receives a slur or tie from an earlier measure
//! reserves room for the broken curve. Answering that by rescanning every
//! preceding measure costs one pass per system and staff, which grows with
//! the square of score length. The index records, per staff, the earliest
//! measure that targets each event (slur) or note (tie) id, and extends
//! forward only as far as the systems requested so far.

use super::helpers::collect_flat_events;
use crate::model::ResolvedMeasure;
use std::borrow::Borrow;
use std::collections::HashMap;

#[cfg(test)]
thread_local! {
    static MEASURE_SCANS: std::cell::Cell<usize> = const { std::cell::Cell::new(0) };
    static WIDEST_EXTENSION: std::cell::Cell<usize> = const { std::cell::Cell::new(0) };
}

/// Measures scanned for incoming continuations since the last call.
#[cfg(test)]
pub(crate) fn take_continuation_measure_scans() -> usize {
    MEASURE_SCANS.with(|scans| scans.replace(0))
}

/// Most measures one system start scanned since the last call.
#[cfg(test)]
pub(crate) fn take_widest_continuation_extension() -> usize {
    WIDEST_EXTENSION.with(|widest| widest.replace(0))
}

/// Slur and tie targets of one staff's measures `[0, scanned)`.
#[derive(Default)]
pub(crate) struct IncomingContinuations {
    scanned: usize,
    /// Event id -> earliest measure position with a slur targeting it.
    slur_targets: HashMap<String, usize>,
    /// Note id -> earliest measure position with a tie targeting it.
    tie_targets: HashMap<String, usize>,
}

impl IncomingContinuations {
    /// Index every measure before `measure_index` not yet scanned.
    pub(crate) fn extend_to<R: Borrow<ResolvedMeasure>>(
        &mut self,
        resolved: &[R],
        measure_index: usize,
    ) {
        let end = measure_index.min(resolved.len());
        #[cfg(test)]
        WIDEST_EXTENSION
            .with(|widest| widest.set(widest.get().max(end.saturating_sub(self.scanned))));
        let start = self.scanned.min(end);
        for (position, measure) in resolved[..end].iter().enumerate().skip(start) {
            #[cfg(test)]
            MEASURE_SCANS.with(|scans| scans.set(scans.get() + 1));
            for sequence in &measure.borrow().part.sequences {
                for (_, event) in collect_flat_events(&sequence.content, 0.0, 1.0) {
                    for slur in event.slurs.iter().flatten() {
                        self.slur_targets
                            .entry(slur.target.clone())
                            .or_insert(position);
                    }
                    for note in event.notes() {
                        for target in note
                            .ties
                            .iter()
                            .flatten()
                            .filter_map(|tie| tie.target.as_ref())
                        {
                            self.tie_targets.entry(target.clone()).or_insert(position);
                        }
                    }
                }
            }
        }
        self.scanned = self.scanned.max(end);
    }

    /// Whether a measure before `measure_index` slurs to one of `event_ids`
    /// or ties to one of `note_ids`. The index must reach `measure_index`.
    pub(crate) fn reaches<'a>(
        &self,
        measure_index: usize,
        mut event_ids: impl Iterator<Item = &'a str>,
        mut note_ids: impl Iterator<Item = &'a str>,
    ) -> bool {
        let before = |targets: &HashMap<String, usize>, id: &str| {
            targets
                .get(id)
                .is_some_and(|&position| position < measure_index)
        };
        event_ids.any(|id| before(&self.slur_targets, id))
            || note_ids.any(|id| before(&self.tie_targets, id))
    }
}
