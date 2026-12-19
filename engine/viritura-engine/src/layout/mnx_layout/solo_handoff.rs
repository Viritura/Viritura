//! Write two players as one voice when one of them only rests or doubles the
//! other. Standard engraving practice marks each hand-off with the player
//! label ("1." / "2.") and each joined unison with "a 2", instead of splitting
//! stems for a voice that is merely silent.

use super::super::full_score::{FlatSource, FlatStaff};
use super::super::spacing::{sequence_timeline, SpacingEvent};
use super::incoming_connections::{connection_scope, has_incoming_slur, has_incoming_tie};
use crate::model::*;

pub(super) const STEMMED_SOLO_OVERRIDE: &str = "stemmedSolo";

pub(super) fn overrides_merge_mode(measure: &PartMeasure) -> bool {
    measure
        .condensing_override
        .as_deref()
        .is_some_and(|mode| mode != STEMMED_SOLO_OVERRIDE)
}

pub(super) fn uses_solo_stems(staff: &FlatStaff, score: &Score, measure: usize) -> bool {
    let [first, _] = staff.sources.as_slice() else {
        return false;
    };
    staff.source_spans.is_empty()
        && score.parts[first.part_index]
            .measures
            .get(measure)
            .and_then(|pm| pm.condensing_override.as_deref())
            == Some(STEMMED_SOLO_OVERRIDE)
}

pub(super) fn resumes_solo_number(staff: &FlatStaff, score: &Score, measure: usize) -> bool {
    !uses_solo_stems(staff, score, measure)
        && measure
            .checked_sub(1)
            .is_some_and(|previous| uses_solo_stems(staff, score, previous))
}

#[derive(Clone, Copy, PartialEq)]
enum Sounding {
    Unison,
    Solo(usize),
    Divided,
}

/// The source that carries the single voice, when the bar can be written as
/// one: every note of the other source doubles it exactly, and it plays alone
/// at least once.
fn single_voice_source(staff: &FlatStaff, score: &Score, measure: usize) -> Option<usize> {
    let [a, b] = staff.sources.as_slice() else {
        return None;
    };
    if [a, b].iter().any(|source| {
        source.staff_number.unwrap_or(1) != 1
            || source.voice_filter.is_some()
            || source.stem_direction.is_some()
    }) {
        return None;
    }
    let (a_part, b_part) = (&score.parts[a.part_index], &score.parts[b.part_index]);
    let (a_measure, b_measure) = (a_part.measures.get(measure)?, b_part.measures.get(measure)?);
    if [a_measure, b_measure].iter().any(|pm| {
        pm.sequences.len() != 1
            || overrides_merge_mode(pm)
            || pm.beams.as_ref().is_some_and(|beams| !beams.is_empty())
            || pm.ottavas.is_some()
            || pm.arpeggios.is_some()
            || pm.non_arpeggios.is_some()
            || pm.measure_repeat.is_some()
    }) || a_measure.clefs != b_measure.clefs
        || super::source_engraving::different_written_states([a_part, b_part].into_iter(), true)
    {
        return None;
    }
    let sources = [
        (&a_measure.sequences[0], a.part_index),
        (&b_measure.sequences[0], b.part_index),
    ];
    (0..2).find(|&carrier| {
        let (voice, _) = sources[carrier];
        let (other, other_part) = sources[1 - carrier];
        let scope = connection_scope(score, other_part, measure);
        let lead = sequence_timeline(voice, 0, 1, 1.0).events;
        let doubled = sequence_timeline(other, 0, 1, 1.0).events;
        let mut shared = false;
        let covered = doubled.iter().all(|event| {
            if event.event.is_rest() {
                return event.event.fermata.is_none() && event.event.markings.is_none();
            }
            shared = true;
            lead.iter().any(|lead| {
                lead.key == event.key
                    && (lead.end_beat - event.end_beat).abs() < 1e-9
                    && doubles(lead.event, event.event)
                    && !has_incoming_slur(&scope, event.event)
                    && !has_incoming_tie(&scope, event.event)
            })
        });
        let solo = lead.iter().any(|event| is_solo(event, &doubled));
        covered && shared && solo
    })
}

fn is_solo(event: &SpacingEvent<'_>, other: &[SpacingEvent<'_>]) -> bool {
    !event.event.is_rest()
        && !other
            .iter()
            .any(|other| other.key == event.key && !other.event.is_rest())
}

fn doubles(lead: &Event, other: &Event) -> bool {
    let pitches = |event: &Event| {
        event
            .notes()
            .iter()
            .map(|note| note.pitch.clone())
            .collect::<Vec<_>>()
    };
    !lead.is_rest()
        && lead.duration == other.duration
        && pitches(lead) == pitches(other)
        && lead.markings == other.markings
        && lead.fermata == other.fermata
        && other.slurs.is_none()
        && other.glissandos.is_none()
        && other.lyrics.is_none()
        && other.notes().iter().all(|note| note.ties.is_none())
}

/// Keep only the carrying player's sequence; the other player's notes are
/// unison copies and its rests are implied by the hand-off labels.
pub(super) fn merge_solo_handoff(
    part: &mut PartMeasure,
    staff: &FlatStaff,
    score: &Score,
    measure: usize,
) {
    let Some(carrier) = single_voice_source(staff, score, measure) else {
        return;
    };
    let carrier_part = staff.sources[carrier].part_index;
    if part.sequences.len() != 2
        || part
            .sequences
            .iter()
            .any(|sequence| sequence.source_part_index.is_none())
    {
        return;
    }
    let stemmed_solo = uses_solo_stems(staff, score, measure);
    part.sequences
        .retain(|sequence| sequence.source_part_index == Some(carrier_part));
    for sequence in &mut part.sequences {
        sequence.forced_stem_up = None;
        if stemmed_solo {
            let other =
                &score.parts[staff.sources[1 - carrier].part_index].measures[measure].sequences[0];
            let doubled = sequence_timeline(other, 0, 1, 1.0).events;
            let solo_events: Vec<_> = sequence_timeline(sequence, 0, 1, 1.0)
                .events
                .iter()
                .map(|event| is_solo(event, &doubled))
                .collect();
            let direction = if carrier == 0 {
                StemDirection::Up
            } else {
                StemDirection::Down
            };
            apply_solo_stems(
                &mut sequence.content,
                &mut solo_events.into_iter(),
                direction,
            );
        }
    }
}

// Traverse timed events in the same order as the spacing timeline, excluding graces.
fn apply_solo_stems(
    content: &mut [SequenceContent],
    solo: &mut impl Iterator<Item = bool>,
    direction: StemDirection,
) {
    for item in content {
        match item {
            SequenceContent::Tuplet(tuplet) => {
                apply_solo_stems(&mut tuplet.content, solo, direction)
            }
            other => {
                let events = match other {
                    SequenceContent::Event(event) => std::slice::from_mut(event),
                    SequenceContent::MultiNoteTremolo(tremolo) => tremolo.content.as_mut_slice(),
                    _ => continue,
                };
                for event in events {
                    if solo.next() == Some(true) {
                        event.stem_direction.get_or_insert(direction);
                    }
                }
            }
        }
    }
}

pub(super) type HandoffLabel = (f64, String, usize, CondensingLabelSlot);

/// Labels for a bar written by [`merge_solo_handoff`], as (beat, text,
/// owning source, slot). Returns `None` when the bar is not merged; otherwise
/// also reports whether the bar ends in unison.
pub(super) fn handoff_labels(
    staff: &FlatStaff,
    score: &Score,
    measure: usize,
) -> Option<(Vec<HandoffLabel>, bool)> {
    let carrier = single_voice_source(staff, score, measure)?;
    let sequence = |source: &FlatSource, measure: usize| {
        score.parts[source.part_index]
            .measures
            .get(measure)
            .and_then(|pm| pm.sequences.first())
    };
    let lead = sequence(&staff.sources[carrier], measure)?;
    let other = sequence(&staff.sources[1 - carrier], measure)?;
    let doubled = sequence_timeline(other, 0, 1, 1.0).events;
    let stemmed_solo = uses_solo_stems(staff, score, measure);
    let mut current = measure
        .checked_sub(1)
        .and_then(|previous| ending_state(staff, score, previous));
    if matches!(current, Some(Sounding::Solo(_))) && resumes_solo_number(staff, score, measure) {
        current = None;
    }
    let mut labels = Vec::new();
    for event in sequence_timeline(lead, 0, 1, 1.0).events {
        if event.event.is_rest() {
            continue;
        }
        let state = if is_solo(&event, &doubled) {
            Sounding::Solo(carrier)
        } else {
            Sounding::Unison
        };
        if current != Some(state) {
            current = Some(state);
            if stemmed_solo && matches!(state, Sounding::Solo(_)) {
                continue;
            }
            let beat = event.end_beat - event.duration_beats;
            let label = match state {
                Sounding::Unison => (
                    format!("a {}", staff.sources.len()),
                    staff.sources[0].part_index,
                    CondensingLabelSlot::Unison,
                ),
                _ => (
                    format!("{}.", carrier + 1),
                    staff.sources[carrier].part_index,
                    CondensingLabelSlot::Entry,
                ),
            };
            if labels.iter().all(|(_, _, _, slot)| *slot != label.2) {
                labels.push((beat, label.0, label.1, label.2));
            }
        }
    }
    Some((labels, current == Some(Sounding::Unison)))
}

/// Who was sounding at the end of `measure`, judged by each source's final event.
fn ending_state(staff: &FlatStaff, score: &Score, measure: usize) -> Option<Sounding> {
    let last: Vec<_> = staff
        .sources
        .iter()
        .map(|source| {
            score.parts[source.part_index]
                .measures
                .get(measure)
                .and_then(|pm| pm.sequences.first())
                .and_then(|sequence| {
                    sequence_timeline(sequence, 0, 1, 1.0)
                        .events
                        .last()
                        .map(|e| e.event)
                })
                .filter(|event| !event.is_rest())
        })
        .collect();
    match last.as_slice() {
        [Some(a), Some(b)] => {
            let pitches = |event: &Event| {
                event
                    .notes()
                    .iter()
                    .map(|note| note.pitch.clone())
                    .collect::<Vec<_>>()
            };
            Some(if pitches(a) == pitches(b) {
                Sounding::Unison
            } else {
                Sounding::Divided
            })
        }
        [Some(_), None] => Some(Sounding::Solo(0)),
        [None, Some(_)] => Some(Sounding::Solo(1)),
        _ => None,
    }
}
