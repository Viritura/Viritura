//! Performer staves.
//!
//! A layout staff that lists two or more parts of one switching performer
//! shows one player: it engraves whichever part the performer plays, takes
//! that part's clef, transposition, and name, and marks each switch with the
//! performer's change label instead of condensing labels.

use super::super::full_score::{FlatSource, FlatStaff};
use super::source_engraving::clef_before_measure;
use crate::layout::page::same_instrument;
use crate::model::{Part, PartMeasure, PositionedClef, RhythmicPosition, Score};

/// The source parts that belong to one switching performer with at least two
/// parts among `sources`.
pub(super) fn performer_parts(sources: &[FlatSource], score: &Score) -> Vec<usize> {
    let mut parts = Vec::new();
    for source in sources {
        let part = source.part_index;
        if parts.contains(&part) {
            continue;
        }
        let Some(performer) = score.switching_performer(part) else {
            continue;
        };
        let shared = sources
            .iter()
            .any(|other| other.part_index != part && performer.parts.contains(&other.part_index));
        if shared {
            parts.push(part);
        }
    }
    parts
}

fn plays_in(score: &Score, part: usize, measure: usize) -> bool {
    score
        .switching_performer(part)
        .is_none_or(|performer| performer.parts_active_in(measure).contains(&part))
}

/// Standard engraving practice: a doubling player shares a staff with other
/// players only while they all play the same instrument. A measure range in
/// which the player's instrument differs from another sounding player's
/// needs separate staves.
pub(super) fn needs_separate_staves(
    staff: &FlatStaff,
    score: &Score,
    measures: std::ops::Range<usize>,
) -> bool {
    if staff.performer_parts.is_empty() {
        return false;
    }
    let player = |part: usize| {
        staff
            .performer_parts
            .contains(&part)
            .then(|| score.switching_performer_index(part))
            .flatten()
    };
    measures.into_iter().any(|measure| {
        let present: Vec<usize> = staff
            .sources
            .iter()
            .map(|source| source.part_index)
            .filter(|&part| {
                !staff.performer_parts.contains(&part) || plays_in(score, part, measure)
            })
            .collect();
        present.iter().enumerate().any(|(index, &a)| {
            present[..index].iter().any(|&b| {
                let same_player = player(a).is_some() && player(a) == player(b);
                !same_player && known_different(&score.parts[a], &score.parts[b])
            })
        })
    })
}

/// Two parts are known to be different instruments only when both carry an
/// instrument identity; an unidentified part is assumed to match the staff.
fn known_different(a: &Part, b: &Part) -> bool {
    a.instrument_extensions.instrument_id.is_some()
        && b.instrument_extensions.instrument_id.is_some()
        && !same_instrument(a, b)
}

/// Source indices grouped for separate staves: each doubling player's parts
/// stay together on one staff, and every other source gets its own.
pub(super) fn split_units(staff: &FlatStaff, score: &Score) -> Vec<Vec<usize>> {
    let mut units: Vec<(Option<usize>, Vec<usize>)> = Vec::new();
    for (index, source) in staff.sources.iter().enumerate() {
        let player = staff
            .performer_parts
            .contains(&source.part_index)
            .then(|| score.switching_performer_index(source.part_index))
            .flatten();
        match player.and_then(|player| units.iter_mut().find(|(key, _)| *key == Some(player))) {
            Some((_, unit)) => unit.push(index),
            None => units.push((player, vec![index])),
        }
    }
    units.into_iter().map(|(_, unit)| unit).collect()
}

/// The performer part active at the start of `measure` on `staff`, if the
/// staff is a performer staff.
pub(super) fn active_part(staff: &FlatStaff, score: &Score, measure: usize) -> Option<usize> {
    let part = *staff.performer_parts.first()?;
    score
        .switching_performer(part)?
        .active_part_at(measure, (0, 1))
        .filter(|active| staff.performer_parts.contains(active))
}

/// Standard engraving practice: when a player switches instruments, the
/// staff restates the incoming instrument's clef if it differs from the clef
/// in force.
pub(super) fn restore_switch_clef(
    part: &mut PartMeasure,
    staff: &FlatStaff,
    score: &Score,
    measure: usize,
) {
    if measure == 0 || part.start_clef().is_some() {
        return;
    }
    let (Some(incoming), Some(outgoing)) = (
        active_part(staff, score, measure),
        active_part(staff, score, measure - 1),
    ) else {
        return;
    };
    if incoming == outgoing {
        return;
    }
    let Some(source) = staff
        .sources
        .iter()
        .find(|source| source.part_index == incoming)
    else {
        return;
    };
    let last_clef =
        |part_index: usize| clef_before_measure(score, part_index, source.staff_number, measure);
    let clef = last_clef(incoming);
    if clef == last_clef(outgoing) {
        return;
    }
    part.clefs.get_or_insert_with(Vec::new).insert(
        0,
        PositionedClef {
            clef,
            position: Some(RhythmicPosition { fraction: (0, 1) }),
            staff: source.staff_number,
        },
    );
}
