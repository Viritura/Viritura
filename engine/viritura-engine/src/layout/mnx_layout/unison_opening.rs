use super::super::condensing::{analyze_merge_mode, MergeMode};
use super::super::full_score::FlatStaff;
use super::incoming_connections::{has_incoming_slur, has_incoming_tie};
use crate::model::*;

/// Keep an established two-player unison through the shared opening of a bar
/// that later divides. Leave both sequences intact from the split onward.
pub(super) fn preserve_unison_opening(
    part: &mut PartMeasure,
    staff: &FlatStaff,
    score: &Score,
    measure: usize,
) {
    let [a, b] = staff.sources.as_slice() else {
        return;
    };
    if a.staff_number.unwrap_or(1) != 1
        || b.staff_number.unwrap_or(1) != 1
        || a.voice_filter.is_some()
        || b.voice_filter.is_some()
        || a.stem_direction.is_some()
        || b.stem_direction.is_some()
    {
        return;
    }
    let Some(previous) = measure.checked_sub(1) else {
        return;
    };
    let (a_part, b_part) = (&score.parts[a.part_index], &score.parts[b.part_index]);
    let (Some(a_prev), Some(b_prev), Some(a_now), Some(b_now)) = (
        a_part.measures.get(previous),
        b_part.measures.get(previous),
        a_part.measures.get(measure),
        b_part.measures.get(measure),
    ) else {
        return;
    };
    if [a_prev, b_prev, a_now, b_now]
        .iter()
        .any(|pm| pm.sequences.len() != 1 || super::solo_handoff::overrides_merge_mode(pm))
        || a_prev.clefs != b_prev.clefs
        || [a_now, b_now].iter().any(|pm| {
            pm.beams.as_ref().is_some_and(|beams| !beams.is_empty())
                || pm.arpeggios.is_some()
                || pm.non_arpeggios.is_some()
                || pm.ottavas.is_some()
                || pm.measure_repeat.is_some()
        })
        || a_now.clefs != b_now.clefs
        || a_now.dynamics != b_now.dynamics
        || a_now.expressions != b_now.expressions
        || analyze_merge_mode(&[a_prev, b_prev]) != MergeMode::Unison
    {
        return;
    }
    let [upper, lower] = part.sequences.as_mut_slice() else {
        return;
    };
    let (Some(SequenceContent::Event(a_last)), Some(SequenceContent::Event(b_last))) = (
        a_prev.sequences[0].content.last(),
        b_prev.sequences[0].content.last(),
    ) else {
        return;
    };
    // The second player's opening is hidden, so nothing else may end there.
    let b_scope = [b_prev, b_now];
    let mut spaces = Vec::new();
    let mut prefix_event_count = 0;
    let mut beat = 0.0;
    for (index, (a_item, b_item)) in upper.content.iter().zip(&lower.content).enumerate() {
        let Some((duration, events)) = shared_item(
            a_item,
            b_item,
            (index == 0).then_some((a_last, b_last)),
            &b_scope,
        ) else {
            break;
        };
        beat += duration.duration.total_beats() * f64::from(duration.multiple);
        prefix_event_count += events;
        spaces.push(SequenceContent::Space(Space {
            duration: (0, 1),
            projected_duration: Some(duration),
            grace_anchor: None,
        }));
    }
    let split = spaces.len();
    if split == 0
        || beat < 1.0
        || (beat - beat.round()).abs() > 1e-9
        || !can_split(
            &upper.content[split - 1],
            upper.content.get(split),
            lower.content.get(split),
        )
        || !lower.content[split..]
            .iter()
            .all(can_preserve_event_indices)
    {
        return;
    }
    // The invisible opening must not renumber the second player's remaining
    // events: their selection paths still address the original source.
    let sequence = lower.source_seq_index.unwrap_or(0);
    preserve_event_indices(
        &mut lower.content[split..],
        &mut prefix_event_count,
        &|index| {
            let id = format!("__auto_m{measure}_v{sequence}_e{index}");
            super::super::element_id::source_auto_event_id(b.part_index, &id)
        },
    );
    lower.content.splice(..split, spaces);
}

fn can_split(
    previous: &SequenceContent,
    a: Option<&SequenceContent>,
    b: Option<&SequenceContent>,
) -> bool {
    match (a, b) {
        (Some(SequenceContent::Event(a)), Some(SequenceContent::Event(b))) => {
            !a.is_rest()
                && !b.is_rest()
                && a.stem_direction.is_none()
                && b.stem_direction.is_none()
                && a.duration.total_beats() != b.duration.total_beats()
                && !(a.duration.base.flag_count() > 0
                    && matches!(previous, SequenceContent::Event(event)
                        if event.duration.base.flag_count() > 0))
        }
        // Keep each tuplet intact if the players diverge within it.
        (Some(SequenceContent::Tuplet(a)), Some(SequenceContent::Tuplet(b))) => {
            a.span.is_none()
                && b.span.is_none()
                && a.content.iter().zip(&b.content).any(|(a, b)| {
                    matches!((a, b), (SequenceContent::Event(a), SequenceContent::Event(b))
                        if !a.is_rest() && !b.is_rest()
                            && a.notes().iter().map(|note| &note.pitch)
                                .ne(b.notes().iter().map(|note| &note.pitch)))
                })
        }
        _ => false,
    }
}

fn can_preserve_event_indices(item: &SequenceContent) -> bool {
    match item {
        SequenceContent::Event(_) | SequenceContent::Space(_) => true,
        SequenceContent::Tuplet(tuplet) => {
            tuplet.span.is_none() && tuplet.content.iter().all(can_preserve_event_indices)
        }
        _ => false,
    }
}

fn preserve_event_indices(
    content: &mut [SequenceContent],
    index: &mut usize,
    id: &impl Fn(usize) -> String,
) {
    for item in content {
        match item {
            SequenceContent::Event(event) => {
                event.id.get_or_insert_with(|| id(*index));
                *index += 1;
            }
            SequenceContent::Tuplet(tuplet) => {
                preserve_event_indices(&mut tuplet.content, index, id);
            }
            _ => {}
        }
    }
}

fn shared_item(
    a: &SequenceContent,
    b: &SequenceContent,
    incoming: Option<(&Event, &Event)>,
    b_scope: &[&PartMeasure],
) -> Option<(TupletDuration, usize)> {
    match (a, b) {
        (SequenceContent::Event(a), SequenceContent::Event(b))
            if shared_event(a, b, incoming, b_scope) =>
        {
            Some((
                TupletDuration {
                    duration: a.duration.clone(),
                    multiple: 1,
                },
                1,
            ))
        }
        (SequenceContent::Tuplet(a), SequenceContent::Tuplet(b))
            if a.span.is_none()
                && a.content.len() == b.content.len()
                && Tuplet {
                    content: Vec::new(),
                    ..a.clone()
                } == Tuplet {
                    content: Vec::new(),
                    ..b.clone()
                } =>
        {
            let mut count = 0;
            for (a_item, b_item) in a.content.iter().zip(&b.content) {
                count += shared_item(a_item, b_item, None, b_scope)?.1;
            }
            Some((a.outer.clone(), count))
        }
        _ => None,
    }
}

/// Authored IDs only distinguish the two players' copies of a shared event,
/// so they are ignored except where an incoming tie or slur ends on the
/// second player's hidden copy.
fn shared_event(
    a: &Event,
    b: &Event,
    incoming: Option<(&Event, &Event)>,
    b_scope: &[&PartMeasure],
) -> bool {
    if a.is_rest()
        || b.is_rest()
        || a.slurs.is_some()
        || a.glissandos.is_some()
        || a.lyrics.is_some()
        || a.notes().len() != b.notes().len()
        || has_incoming_slur(b_scope, b)
    {
        return false;
    }
    if a.notes()
        .iter()
        .chain(b.notes())
        .any(|note| note.ties.is_some())
    {
        return false;
    }
    let incoming_tie = has_incoming_tie(b_scope, b);
    let mut a = a.clone();
    let mut b = b.clone();
    a.id = None;
    b.id = None;
    let mut tied_into = false;
    for (an, bn) in a
        .notes
        .iter_mut()
        .flatten()
        .zip(b.notes.iter_mut().flatten())
    {
        let (a_id, b_id) = (an.id.take(), bn.id.take());
        // The preceding unison retains the first player's tie. Only drop
        // the other target when both sources tied from the same pitch.
        let tied = |last: Option<&Event>, note: &Note, id: Option<String>| {
            last.zip(id)
                .is_some_and(|(last, id)| ties_to(last, note, &id))
        };
        let a_tied = tied(incoming.map(|(a_last, _)| a_last), an, a_id);
        let b_tied = tied(incoming.map(|(_, b_last)| b_last), bn, b_id);
        if a_tied != b_tied {
            return false;
        }
        tied_into |= b_tied;
    }
    // Any other tie into the hidden copy would lose its endpoint.
    (tied_into || !incoming_tie) && a == b
}

fn ties_to(previous: &Event, note: &Note, id: &str) -> bool {
    previous.notes().iter().any(|source| {
        source.pitch == note.pitch
            && source
                .ties
                .iter()
                .flatten()
                .any(|tie| tie.lv != Some(true) && tie.target.as_deref() == Some(id))
    })
}
