//! Align simultaneous events on a condensed staff and engrave their notes as chords.

use super::super::{element_id, spacing::sequence_timeline};
use crate::model::*;

/// Keep the first sequence's written structure, including tuplets, and merge
/// events from the other sequences at matching rhythmic positions.
pub(super) fn merge_sequences_as_chords(
    sequences: &[Sequence],
    measure_index: usize,
) -> Vec<Sequence> {
    let [template, others @ ..] = sequences else {
        return Vec::new();
    };
    if others.is_empty() {
        return sequences.to_vec();
    }

    let timelines: Vec<_> = sequences
        .iter()
        .map(|sequence| sequence_timeline(sequence, 0, 1, 1.0).events)
        .collect();
    let mut content = template.content.clone();
    let mut index = 0;
    merge_content(&mut content, &mut index, &|index| {
        let event = timelines[0][index];
        let sources = std::iter::once((template, index, event.event)).chain(
            others
                .iter()
                .zip(&timelines[1..])
                .filter_map(|(source, timeline)| {
                    let i = timeline.binary_search_by_key(&event.key, |e| e.key).ok()?;
                    let other = timeline[i];
                    Some((source, other.event_index, other.event))
                }),
        );
        merge_chord_event(event.event, sources, measure_index)
    });

    vec![Sequence {
        content,
        full_measure: sequences.iter().find_map(|s| s.full_measure.clone()),
        staff: None,
        voice: if others
            .iter()
            .all(|sequence| sequence.voice == template.voice)
        {
            template.voice.clone()
        } else {
            None
        },
        direction_hint: None,
        forced_stem_up: None,
        source_part_index: None,
        source_seq_index: None,
    }]
}

fn merge_content(
    content: &mut [SequenceContent],
    index: &mut usize,
    merge: &impl Fn(usize) -> Event,
) {
    for item in content {
        match item {
            SequenceContent::Event(event) => {
                *event = merge(*index);
                *index += 1;
            }
            SequenceContent::Tuplet(tuplet) => merge_content(&mut tuplet.content, index, merge),
            // Alternating tremolos keep their template events.
            SequenceContent::MultiNoteTremolo(tremolo) => *index += tremolo.content.len(),
            _ => {}
        }
    }
}

pub(super) fn merge_chord_event<'a>(
    template: &Event,
    sources: impl IntoIterator<Item = (&'a Sequence, usize, &'a Event)>,
    measure_index: usize,
) -> Event {
    let mut chord = template.clone();
    let mut notes = Vec::new();
    let mut slurs = Vec::new();
    for (sequence, index, event) in sources {
        let source_id = sequence
            .source_part_index
            .zip(sequence.source_seq_index)
            .map(|(part, sequence)| {
                element_id::event(
                    part,
                    measure_index,
                    sequence,
                    &element_id::event_suffix(event.id.as_deref(), index),
                )
            });
        if !event.is_rest() {
            notes.extend(
                event
                    .notes()
                    .iter()
                    .cloned()
                    .enumerate()
                    .map(|(index, mut note)| {
                        note.source_part_index = sequence.source_part_index;
                        note.source_event_id.clone_from(&source_id);
                        note.source_note_index = Some(index);
                        note
                    }),
            );
        }
        slurs.extend(event.slurs.iter().flatten().cloned());
    }
    if !notes.is_empty() {
        notes.sort_by_key(|note| note.pitch.diatonic_position());
        notes.dedup_by(|a, b| a.pitch == b.pitch);
        chord.notes = Some(notes);
        chord.rest = None;
    }
    chord.slurs = (!slurs.is_empty()).then_some(slurs);
    chord
}
