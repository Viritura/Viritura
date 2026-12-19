use super::empty_staves::collect_events;
use crate::model::{Event, PartMeasure, Score};

/// A source part's previous and current measures: the only places an
/// incoming tie or slur that ends in the current measure can start.
pub(super) fn connection_scope(score: &Score, part: usize, measure: usize) -> Vec<&PartMeasure> {
    let measures = &score.parts[part].measures;
    measure
        .checked_sub(1)
        .and_then(|previous| measures.get(previous))
        .into_iter()
        .chain(measures.get(measure))
        .collect()
}

/// Whether a slur in `scope` ends on `event`. Condensing must keep such an
/// event drawn so the curve retains its endpoint.
pub(super) fn has_incoming_slur(scope: &[&PartMeasure], event: &Event) -> bool {
    let Some(id) = event.id.as_deref() else {
        return false;
    };
    any_event(scope, |source| {
        source.slurs.iter().flatten().any(|slur| slur.target == id)
    })
}

/// Whether a tie in `scope` ends on one of `event`'s notes.
pub(super) fn has_incoming_tie(scope: &[&PartMeasure], event: &Event) -> bool {
    let ids: Vec<&str> = event
        .notes()
        .iter()
        .filter_map(|note| note.id.as_deref())
        .collect();
    !ids.is_empty()
        && any_event(scope, |source| {
            source
                .notes()
                .iter()
                .flat_map(|note| note.ties.iter().flatten())
                .any(|tie| tie.target.as_deref().is_some_and(|id| ids.contains(&id)))
        })
}

fn any_event(scope: &[&PartMeasure], test: impl Fn(&Event) -> bool) -> bool {
    scope
        .iter()
        .flat_map(|measure| &measure.sequences)
        .any(|sequence| {
            let mut events = Vec::new();
            collect_events(&sequence.content, &mut events);
            events.into_iter().any(&test)
        })
}
