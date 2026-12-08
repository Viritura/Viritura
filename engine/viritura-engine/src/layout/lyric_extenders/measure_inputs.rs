//! Which part-measure edits can change the lyric dependency.
//!
//! The dependency reads each event's rhythmic placement, identity, rest state,
//! and lyrics, plus the sequence fields that locate events and full-measure
//! rests. Pitches, markings, slurs, and other notation never reach it, so an
//! edit limited to those keeps a retained dependency valid. The destructuring
//! patterns are exhaustive so that a new model field must be classified here.

use crate::model::{
    Event, Grace, MultiNoteTremolo, PartMeasure, Sequence, SequenceContent, Tuplet,
};

/// Whether `after` feeds the lyric dependency exactly as `before` did.
pub(in crate::layout) fn measure_inputs_match(before: &PartMeasure, after: &PartMeasure) -> bool {
    before.staff_meters == after.staff_meters
        && before.sequences.len() == after.sequences.len()
        && before
            .sequences
            .iter()
            .zip(&after.sequences)
            .all(|(before, after)| sequence_inputs_match(before, after))
}

fn sequence_inputs_match(before: &Sequence, after: &Sequence) -> bool {
    let Sequence {
        content,
        full_measure,
        staff,
        voice,
        direction_hint: _,
        forced_stem_up: _,
        source_part_index,
        source_seq_index,
    } = before;
    *full_measure == after.full_measure
        && *staff == after.staff
        && *voice == after.voice
        && *source_part_index == after.source_part_index
        && *source_seq_index == after.source_seq_index
        && content_inputs_match(content, &after.content)
}

fn content_inputs_match(before: &[SequenceContent], after: &[SequenceContent]) -> bool {
    before.len() == after.len()
        && before
            .iter()
            .zip(after)
            .all(|(before, after)| match (before, after) {
                (SequenceContent::Event(before), SequenceContent::Event(after)) => {
                    event_inputs_match(before, after)
                }
                (SequenceContent::Tuplet(before), SequenceContent::Tuplet(after)) => {
                    tuplet_inputs_match(before, after)
                }
                (
                    SequenceContent::MultiNoteTremolo(before),
                    SequenceContent::MultiNoteTremolo(after),
                ) => tremolo_inputs_match(before, after),
                (SequenceContent::Grace(before), SequenceContent::Grace(after)) => {
                    grace_inputs_match(before, after)
                }
                (SequenceContent::Space(before), SequenceContent::Space(after)) => before == after,
                (SequenceContent::Other(before), SequenceContent::Other(after)) => before == after,
                _ => false,
            })
}

fn events_inputs_match(before: &[Event], after: &[Event]) -> bool {
    before.len() == after.len()
        && before
            .iter()
            .zip(after)
            .all(|(before, after)| event_inputs_match(before, after))
}

fn event_inputs_match(before: &Event, after: &Event) -> bool {
    let Event {
        duration,
        id,
        notes: _,
        rest: _,
        staff: _,
        slurs: _,
        glissandos: _,
        markings: _,
        fermata: _,
        lyrics,
        stem_direction: _,
    } = before;
    *duration == after.duration
        && *id == after.id
        && *lyrics == after.lyrics
        && before.is_rest() == after.is_rest()
}

fn tuplet_inputs_match(before: &Tuplet, after: &Tuplet) -> bool {
    let Tuplet {
        inner,
        outer,
        content,
        bracket: _,
        show_number: _,
        show_value: _,
        placement: _,
        staff: _,
        span: _,
    } = before;
    *inner == after.inner && *outer == after.outer && content_inputs_match(content, &after.content)
}

fn tremolo_inputs_match(before: &MultiNoteTremolo, after: &MultiNoteTremolo) -> bool {
    let MultiNoteTremolo {
        content,
        marks: _,
        outer,
        individual_duration: _,
    } = before;
    *outer == after.outer && events_inputs_match(content, &after.content)
}

fn grace_inputs_match(before: &Grace, after: &Grace) -> bool {
    let Grace {
        content,
        source_grace_indices: _,
        grace_type: _,
        slash: _,
        color: _,
    } = before;
    events_inputs_match(content, &after.content)
}
