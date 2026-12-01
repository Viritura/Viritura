use super::{apply_automatic_courtesy_accidentals, AccidentalState};
use crate::layout::page_turn::expand_playback_order;
use crate::model::{GlobalMeasure, KeySignature, ResolvedMeasure};
use std::collections::HashSet;

pub(crate) fn has_repeat_navigation(measures: &[GlobalMeasure]) -> bool {
    measures.iter().any(|measure| measure.repeat_end.is_some())
}

/// Written-measure dependencies shared by every staff. Preserve first-visit
/// order because the courtesy pass mutates each target as it goes.
pub(crate) struct RepeatAccidentalGraph {
    incoming: Vec<Vec<usize>>,
    outgoing: Vec<Vec<usize>>,
}

impl RepeatAccidentalGraph {
    pub(crate) fn new(globals: &[GlobalMeasure], measure_count: usize) -> Self {
        let order = match expand_playback_order(globals) {
            Ok(order) => order,
            Err(error) => {
                eprintln!("repeat accidental navigation could not be resolved: {error}");
                (0..measure_count).collect()
            }
        };
        let mut incoming = vec![Vec::new(); measure_count];
        let mut outgoing = vec![Vec::new(); measure_count];
        let mut seen = HashSet::new();
        for pair in order.windows(2) {
            let (source, target) = (pair[0], pair[1]);
            if source < measure_count && target < measure_count && seen.insert((source, target)) {
                incoming[target].push(source);
                outgoing[source].push(target);
            }
        }
        Self { incoming, outgoing }
    }

    pub(crate) fn successors(&self, measure: usize) -> &[usize] {
        &self.outgoing[measure]
    }

    pub(crate) fn apply<'a>(
        &self,
        target: &mut ResolvedMeasure,
        predecessor: impl Fn(usize) -> (&'a KeySignature, &'a AccidentalState),
    ) {
        for &source in &self.incoming[target.index] {
            let (key, state) = predecessor(source);
            if *key == target.active_key {
                apply_predecessor(target, state);
            }
        }
    }
}

pub(crate) fn apply_repeat_courtesy_accidentals(
    resolved: &mut [ResolvedMeasure],
    graph: &RepeatAccidentalGraph,
    states: &[AccidentalState],
) {
    debug_assert_eq!(states.len(), resolved.len());
    for (target, sources) in graph.incoming.iter().enumerate() {
        for &source in sources {
            if resolved[source].active_key == resolved[target].active_key {
                apply_predecessor(&mut resolved[target], &states[source]);
            }
        }
    }
}

fn apply_predecessor(measure: &mut ResolvedMeasure, state: &AccidentalState) {
    if !state.is_empty() {
        let transposition = measure.display_transposition();
        apply_automatic_courtesy_accidentals(
            &mut measure.part,
            transposition,
            &measure.tie_continuation_ids,
            state,
        );
    }
}
