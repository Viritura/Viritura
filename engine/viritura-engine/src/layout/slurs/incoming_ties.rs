use crate::layout::types::MeasureLayout;
use crate::model::Note;
use std::collections::{HashMap, HashSet};

/// Identify incoming ties for slur clearance without moving the endpoints.
pub(super) fn incoming_tied_events(measures: &[MeasureLayout]) -> HashSet<&str> {
    let mut owners = HashMap::new();
    let mut targets = HashSet::new();
    let mut index_notes = |event_id, notes| index_event(event_id, notes, &mut owners, &mut targets);
    for measure in measures {
        for voice in &measure.voice_layouts {
            for index in 0..voice.events.len() {
                if let Some(id) = voice.events.id(index) {
                    index_notes(id, voice.events.event(index).notes());
                }
                for grace in voice.events.grace_notes(index) {
                    if let Some(id) = grace.id.as_deref() {
                        index_notes(id, grace.event.notes());
                    }
                }
            }
        }
    }
    targets
        .into_iter()
        .filter_map(|id| owners.get(id).copied())
        .collect()
}

fn index_event<'a>(
    event_id: &'a str,
    notes: &'a [Note],
    owners: &mut HashMap<&'a str, &'a str>,
    targets: &mut HashSet<&'a str>,
) {
    for note in notes {
        if let Some(id) = note.id.as_deref() {
            owners.entry(id).or_insert(event_id);
            targets.extend(
                note.ties
                    .iter()
                    .flatten()
                    .filter_map(|tie| tie.target.as_deref()),
            );
        }
    }
}
