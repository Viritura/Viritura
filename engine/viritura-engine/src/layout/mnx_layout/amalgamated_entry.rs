use super::super::full_score::FlatStaff;
use super::chord_merging::merge_chord_event;
use super::incoming_connections::{connection_scope, has_incoming_slur, has_incoming_tie};
use crate::model::*;

/// Keep the opening rests on the entering player's voice, then share a stem
/// when both players have the same rhythm through the end of the bar.
pub(super) fn merge_aligned_entry(
    part: &mut PartMeasure,
    staff: &FlatStaff,
    score: &Score,
    measure_index: usize,
) {
    let [a, b] = staff.sources.as_slice() else {
        return;
    };
    let [first, second] = part.sequences.as_mut_slice() else {
        return;
    };
    let (a_part, b_part) = (&score.parts[a.part_index], &score.parts[b.part_index]);
    let (Some(a_measure), Some(b_measure)) = (
        a_part.measures.get(measure_index),
        b_part.measures.get(measure_index),
    ) else {
        return;
    };
    if [a, b]
        .iter()
        .any(|source| source.staff_number.unwrap_or(1) != 1 || source.voice_filter.is_some())
        || [a_measure, b_measure].iter().any(|measure| {
            measure.sequences.len() != 1
                || super::solo_handoff::overrides_merge_mode(measure)
                || measure
                    .beams
                    .as_ref()
                    .is_some_and(|beams| !beams.is_empty())
                || measure.ottavas.is_some()
        })
        || a_measure.clefs != b_measure.clefs
        || a_measure.dynamics != b_measure.dynamics
        || a_measure.expressions != b_measure.expressions
        || super::source_engraving::different_written_states([a_part, b_part].into_iter(), true)
    {
        return;
    }
    let (entering, playing, upper_enters) = match (first.content.first(), second.content.first()) {
        (Some(SequenceContent::Event(a)), Some(SequenceContent::Event(b))) => {
            match (a.is_rest(), b.is_rest()) {
                (true, false) => (first, second, true),
                (false, true) => (second, first, false),
                _ => return,
            }
        }
        _ => return,
    };
    let Some(playing_part) = playing.source_part_index else {
        return;
    };
    // The ongoing player's events become spaces from the entry onward.
    let playing_scope = connection_scope(score, playing_part, measure_index);
    let (Some(delayed), Some(ongoing)) = (plain_events(entering), plain_events(playing)) else {
        return;
    };
    let Some(entry) = delayed.iter().position(|event| !event.is_rest()) else {
        return;
    };
    if delayed.len() != ongoing.len()
        || delayed
            .iter()
            .zip(&ongoing)
            .any(|(a, b)| a.duration != b.duration)
        || ongoing[..entry].iter().any(|event| event.is_rest())
        || (ongoing[entry - 1].duration.base.flag_count() > 0
            && ongoing[entry].duration.base.flag_count() > 0)
        || !delayed[entry..]
            .iter()
            .zip(&ongoing[entry..])
            .all(|(a, b)| {
                (if upper_enters {
                    can_share_stem(a, b)
                } else {
                    can_share_stem(b, a)
                }) && !has_incoming_slur(&playing_scope, b)
                    && !has_incoming_tie(&playing_scope, b)
            })
    {
        return;
    }
    let chords: Vec<_> = (entry..delayed.len())
        .map(|index| {
            let a = delayed[index];
            let b = ongoing[index];
            merge_chord_event(
                a,
                [(&*entering, index, a), (&*playing, index, b)],
                measure_index,
            )
        })
        .collect();
    for (index, chord) in (entry..).zip(chords) {
        playing.content[index] = SequenceContent::Space(Space {
            duration: (0, 1),
            projected_duration: Some(TupletDuration {
                duration: chord.duration.clone(),
                multiple: 1,
            }),
            grace_anchor: None,
        });
        entering.content[index] = SequenceContent::Event(chord);
    }
}

fn plain_events(sequence: &Sequence) -> Option<Vec<&Event>> {
    sequence
        .content
        .iter()
        .map(|item| match item {
            SequenceContent::Event(event) => Some(event),
            _ => None,
        })
        .collect()
}

fn can_share_stem(a: &Event, b: &Event) -> bool {
    let ([na], [nb]) = (a.notes(), b.notes()) else {
        return false;
    };
    na.pitch != nb.pitch
        && na.pitch.diatonic_position() >= nb.pitch.diatonic_position()
        && a.markings == b.markings
        && a.fermata == b.fermata
        && [a, b].iter().all(|event| {
            event.slurs.is_none()
                && event.glissandos.is_none()
                && event.lyrics.is_none()
                && event.staff.is_none()
                && event.stem_direction.is_none()
        })
        && [na, nb]
            .iter()
            .all(|note| note.ties.is_none() && note.staff.is_none())
}
