//! Write two players as one voice when one of them only rests or doubles the
//! other. Standard engraving practice marks each hand-off with the player
//! label ("1." / "2.") and each joined unison with "a 2", instead of splitting
//! stems for a voice that is merely silent.

use super::super::element_id::source_auto_event_id;
use super::super::full_score::{FlatSource, FlatStaff};
use super::super::spacing::{sequence_timeline, SpacingEvent};
use super::empty_staves::collect_events;
use super::incoming_connections::{connection_scope, has_incoming_slur, has_incoming_tie};
use super::shared::filter_sequences_for_source;
use crate::model::*;

pub(super) fn overrides_merge_mode(measure: &PartMeasure) -> bool {
    measure.condensing_override.is_some() && !measure.uses_stemmed_solo()
}

pub(super) fn uses_solo_stems(staff: &FlatStaff, score: &Score, measure: usize) -> bool {
    if !staff.source_spans.is_empty() || !staff.is_condensing() {
        return false;
    }
    let active = super::staff_players::staff_players(staff, score, measure, (0, 1));
    let mut sources: Vec<_> = active.iter().filter(|source| source.active).collect();
    sources.sort_by_key(|source| source.ordinal);
    let [first, second] = sources.as_slice() else {
        return false;
    };
    first.player != second.player
        && [first, second].into_iter().find_map(|source| {
            score.parts[source.part]
                .measures
                .get(measure)?
                .condensing_override
                .as_deref()
        }) == Some(PartMeasure::STEMMED_SOLO)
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
    if !staff.is_condensing()
        || !score.part_is_active_at(a.part_index, measure, (0, 1))
        || !score.part_is_active_at(b.part_index, measure, (0, 1))
    {
        return None;
    }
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

/// Remove the doubled notes. A stemmed solo keeps the other player's rests;
/// the default single voice implies those rests with the handoff labels.
pub(super) fn merge_solo_handoff(
    part: &mut PartMeasure,
    staff: &FlatStaff,
    score: &Score,
    measure: usize,
) -> bool {
    let Some(carrier) = single_voice_source(staff, score, measure) else {
        return false;
    };
    let carrier_part = staff.sources[carrier].part_index;
    if part.sequences.len() != 2
        || part
            .sequences
            .iter()
            .any(|sequence| sequence.source_part_index.is_none())
    {
        return false;
    }
    if uses_solo_stems(staff, score, measure) {
        let silent = &mut part.sequences[1 - carrier];
        let part_index = staff.sources[1 - carrier].part_index;
        let voice = silent.source_seq_index.unwrap_or(0);
        project_rests(&mut silent.content, &mut 0, &|index| {
            source_auto_event_id(part_index, &format!("__auto_m{measure}_v{voice}_e{index}"))
        });
        part.condensing_override = Some(PartMeasure::STEMMED_SOLO.into());
    } else {
        part.sequences
            .retain(|sequence| sequence.source_part_index == Some(carrier_part));
        for sequence in &mut part.sequences {
            sequence.forced_stem_up = None;
        }
    }
    true
}

pub(super) fn restore_solo_rests(
    part: &mut PartMeasure,
    staff: &FlatStaff,
    score: &Score,
    measure: usize,
    player: usize,
) {
    if !uses_solo_stems(staff, score, measure) {
        return;
    }
    let active = super::staff_players::staff_players(staff, score, measure, (0, 1));
    let Some(solo) = active.iter().find(|source| source.source_index == player) else {
        return;
    };
    let Some(other) = active
        .iter()
        .find(|source| source.active && source.player != solo.player)
    else {
        return;
    };
    let upper = solo.ordinal < other.ordinal;
    let other = &staff.sources[other.source_index];
    for sequence in &mut part.sequences {
        sequence.forced_stem_up.get_or_insert(upper);
    }
    let Some(source_measure) = score.parts[other.part_index].measures.get(measure) else {
        return;
    };
    let rests = filter_sequences_for_source(source_measure, other, 0)
        .into_iter()
        .filter_map(|mut sequence| {
            let mut events = Vec::new();
            collect_events(&sequence.content, &mut events);
            if events.iter().any(|event| !event.is_rest()) {
                return None;
            }
            sequence.source_part_index = Some(other.part_index);
            sequence.forced_stem_up.get_or_insert(!upper);
            Some(sequence)
        })
        .collect::<Vec<_>>();
    if !rests.is_empty() {
        let index = if upper { part.sequences.len() } else { 0 };
        part.sequences.splice(index..index, rests);
        part.condensing_override = Some(PartMeasure::STEMMED_SOLO.into());
    }
}

fn project_rests(
    content: &mut Vec<SequenceContent>,
    event_index: &mut usize,
    source_id: &impl Fn(usize) -> String,
) {
    content.retain_mut(|item| {
        let duration = match item {
            SequenceContent::Event(event) => {
                let index = *event_index;
                *event_index += 1;
                if event.is_rest() {
                    event.id.get_or_insert_with(|| source_id(index));
                    return true;
                }
                TupletDuration {
                    duration: event.duration.clone(),
                    multiple: 1,
                }
            }
            SequenceContent::Tuplet(tuplet) => {
                project_rests(&mut tuplet.content, event_index, source_id);
                if !tuplet
                    .content
                    .iter()
                    .all(|item| matches!(item, SequenceContent::Space(_)))
                {
                    return true;
                }
                tuplet.outer.clone()
            }
            SequenceContent::MultiNoteTremolo(tremolo) => {
                *event_index += tremolo.content.len();
                tremolo.outer.clone()
            }
            SequenceContent::Grace(_) => return false,
            _ => return true,
        };
        *item = SequenceContent::Space(Space {
            duration: (0, 1),
            projected_duration: Some(duration),
            grace_anchor: None,
        });
        true
    });
}

pub(super) type HandoffLabel = (f64, String, usize, CondensingLabelSlot);

/// A split bar can start with the other player before both voices enter.
fn split_opening_solo(staff: &FlatStaff, score: &Score, measure: usize) -> Option<(usize, f64)> {
    let [first, second] = staff.sources.as_slice() else {
        return None;
    };
    let Sounding::Solo(previous) = ending_state(staff, score, measure.checked_sub(1)?)? else {
        return None;
    };
    let first_onset = |source: &FlatSource| {
        let pm = score.parts[source.part_index].measures.get(measure)?;
        let [sequence] = pm.sequences.as_slice() else {
            return None;
        };
        if source.staff_number.unwrap_or(1) != 1
            || source.voice_filter.is_some()
            || overrides_merge_mode(pm)
        {
            return None;
        }
        let event = sequence_timeline(sequence, 0, 1, 1.0)
            .events
            .into_iter()
            .find(|event| !event.event.is_rest())?;
        Some(event.end_beat - event.duration_beats)
    };
    let onsets = [first_onset(first)?, first_onset(second)?];
    let next = 1 - previous;
    (onsets[next] + 1e-9 < onsets[previous]).then_some((next, onsets[next]))
}

pub(super) fn label_split_opening(
    part: &mut PartMeasure,
    mode: Option<&super::super::condensing::MergeMode>,
    staff: &FlatStaff,
    score: &Score,
    measure: usize,
) {
    use super::super::condensing::{condensing_label_expression, unison_onset_position, MergeMode};

    if !matches!(mode, Some(MergeMode::SplitStems))
        || part.sequences.len() < 2
        || part.uses_stemmed_solo()
    {
        return;
    }
    let Some((player, beat)) = split_opening_solo(staff, score, measure) else {
        return;
    };
    let ordinal = super::staff_players::ordinal(staff, score, staff.sources[player].part_index)
        .unwrap_or(player);
    let label =
        condensing_label_expression(format!("{}.", ordinal + 1), unison_onset_position(beat));
    if let Some(expression) = super::source_engraving::apply_label_override(
        label,
        score,
        staff.sources[player].part_index,
        measure,
        CondensingLabelSlot::Entry,
    ) {
        part.expressions
            .get_or_insert_with(Vec::new)
            .push(expression);
    }
}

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
