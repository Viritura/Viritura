//! Retained per-staff index of slur and tie sources, keyed by measure.
//!
//! A system that opens on the target of a slur or tie sourced earlier on the
//! same staff reserves room for the broken curve's entry. Scanning every
//! earlier measure for such a source makes each rebuilt system's cost grow
//! with its position in the score. This index records the slur targets
//! (event ids) and tie targets (note ids) each measure sources, plus the
//! inverted map from each target to its source measures, so the query visits
//! only the opening measure and a local edit re-indexes only the measures
//! resolve rewrote.

use super::helpers::collect_flat_events;
use crate::model::ResolvedMeasure;
use std::borrow::Borrow;
use std::collections::{HashMap, HashSet};
use std::sync::Arc;

#[cfg(test)]
thread_local! {
    static MEASURE_SCANS: std::cell::Cell<usize> = const { std::cell::Cell::new(0) };
    static WIDEST_EXTENSION: std::cell::Cell<usize> = const { std::cell::Cell::new(0) };
}

#[cfg(test)]
pub(super) fn record_continuation_measure_scan() {
    MEASURE_SCANS.with(|scans| scans.set(scans.get() + 1));
}

#[cfg(test)]
pub(crate) fn take_continuation_measure_scans() -> usize {
    MEASURE_SCANS.with(|scans| scans.replace(0))
}

#[cfg(test)]
pub(crate) fn take_widest_continuation_extension() -> usize {
    WIDEST_EXTENSION.with(|widest| widest.replace(0))
}

#[derive(Clone, Debug, Default, PartialEq, Eq)]
struct MeasureSources {
    slur_targets: Vec<String>,
    tie_targets: Vec<String>,
}

impl MeasureSources {
    fn new(measure: &ResolvedMeasure) -> Self {
        #[cfg(test)]
        record_continuation_measure_scan();
        let mut sources = Self::default();
        for sequence in &measure.part.sequences {
            for (_, event) in collect_flat_events(&sequence.content, 0.0, 1.0) {
                sources
                    .slur_targets
                    .extend(event.slurs.iter().flatten().map(|slur| slur.target.clone()));
                sources.tie_targets.extend(
                    event
                        .notes()
                        .iter()
                        .flat_map(|note| note.ties.iter().flatten())
                        .filter_map(|tie| tie.target.clone()),
                );
            }
        }
        sources
    }
}

/// Source measures for every slur and tie target on one staff. Each list is
/// sorted ascending and keeps one entry per source, so removing one source
/// leaves the others.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub(crate) struct IncomingContinuations {
    measures: Vec<MeasureSources>,
    slur_sources: HashMap<String, Vec<usize>>,
    tie_sources: HashMap<String, Vec<usize>>,
}

fn add_source(map: &mut HashMap<String, Vec<usize>>, target: &str, measure_index: usize) {
    let sources = map.entry(target.to_owned()).or_default();
    let at = sources.partition_point(|&source| source <= measure_index);
    sources.insert(at, measure_index);
}

fn remove_source(map: &mut HashMap<String, Vec<usize>>, target: &str, measure_index: usize) {
    let Some(sources) = map.get_mut(target) else {
        return;
    };
    if let Ok(at) = sources.binary_search(&measure_index) {
        sources.remove(at);
    }
    if sources.is_empty() {
        map.remove(target);
    }
}

fn sourced_before(
    map: &HashMap<String, Vec<usize>>,
    targets: &HashSet<&str>,
    measure_index: usize,
) -> bool {
    targets.iter().any(|target| {
        map.get(*target)
            .and_then(|sources| sources.first())
            .is_some_and(|&first| first < measure_index)
    })
}

impl IncomingContinuations {
    /// Index every measure. Used where resolve already visited the whole staff.
    pub(crate) fn new(staff: &[ResolvedMeasure]) -> Self {
        let mut index = Self {
            measures: Vec::with_capacity(staff.len()),
            ..Self::default()
        };
        for measure in staff {
            index.push_measure(measure);
        }
        index
    }

    /// Extend a pass-local index only as far as the requested system opening.
    pub(crate) fn extend_to<R: Borrow<ResolvedMeasure>>(
        &mut self,
        resolved: &[R],
        measure_index: usize,
    ) {
        let end = measure_index.min(resolved.len());
        let start = self.measures.len().min(end);
        #[cfg(test)]
        WIDEST_EXTENSION.with(|widest| widest.set(widest.get().max(end - start)));
        for measure in &resolved[start..end] {
            self.push_measure(measure.borrow());
        }
    }

    /// Re-index only the measures resolve rewrote and return how many were
    /// indexed. A staff whose length changed is indexed from scratch.
    pub(crate) fn refresh(
        index: &mut Arc<Self>,
        staff: &[ResolvedMeasure],
        measures: impl IntoIterator<Item = usize>,
    ) -> usize {
        if index.measures.len() != staff.len() {
            *index = Arc::new(Self::new(staff));
            return staff.len();
        }
        let mut measures = measures.into_iter().peekable();
        if measures.peek().is_none() {
            return 0;
        }
        let index = Arc::make_mut(index);
        let mut indexed = 0;
        for measure_index in measures {
            index.replace(measure_index, MeasureSources::new(&staff[measure_index]));
            indexed += 1;
        }
        indexed
    }

    fn push_measure(&mut self, measure: &ResolvedMeasure) {
        let measure_index = self.measures.len();
        self.measures.push(MeasureSources::default());
        self.replace(measure_index, MeasureSources::new(measure));
    }

    fn replace(&mut self, measure_index: usize, sources: MeasureSources) {
        let old = std::mem::replace(&mut self.measures[measure_index], sources);
        for target in &old.slur_targets {
            remove_source(&mut self.slur_sources, target, measure_index);
        }
        for target in &old.tie_targets {
            remove_source(&mut self.tie_sources, target, measure_index);
        }
        let new = &self.measures[measure_index];
        for target in &new.slur_targets {
            add_source(&mut self.slur_sources, target, measure_index);
        }
        for target in &new.tie_targets {
            add_source(&mut self.tie_sources, target, measure_index);
        }
    }

    pub(crate) fn len(&self) -> usize {
        self.measures.len()
    }

    /// Whether a measure before `measure_index` slurs to one of `event_ids`
    /// or ties to one of `note_ids`.
    pub(crate) fn sourced_before(
        &self,
        measure_index: usize,
        event_ids: &HashSet<&str>,
        note_ids: &HashSet<&str>,
    ) -> bool {
        sourced_before(&self.slur_sources, event_ids, measure_index)
            || sourced_before(&self.tie_sources, note_ids, measure_index)
    }
}
