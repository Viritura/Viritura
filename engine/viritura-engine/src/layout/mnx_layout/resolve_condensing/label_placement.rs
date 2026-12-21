use super::super::{source_engraving::EntryLabel, staff_players::staff_players};
use super::FlatStaff;
use crate::layout::condensing::{find_unison_onset_beat, unison_onset_position, LabelStyle};
use crate::model::{ResolvedMeasure, Score};
use std::collections::HashSet;

pub(super) fn label_style(staff: &FlatStaff, score: &Score) -> LabelStyle {
    let is_string_section = staff.sources.len() >= 2
        && staff.sources.iter().all(|source| {
            let name = score
                .parts
                .get(source.part_index)
                .map_or("", |part| part.name.as_str())
                .to_lowercase();
            name.contains("violin")
                || name.contains("viola")
                || name.contains("violoncello")
                || name.contains("cello")
                || name.contains("contrabass")
                || name.contains("double bass")
        });
    if is_string_section {
        LabelStyle::StringSection
    } else {
        LabelStyle::Orchestral
    }
}

pub(super) fn place_early_unison(
    resolved: &mut [ResolvedMeasure],
    staff: &FlatStaff,
    score: &Score,
    measure: usize,
    label: &EntryLabel,
    placed: &mut HashSet<usize>,
) -> bool {
    let previous = measure - 1;
    let participants = staff_players(staff, score, previous, (0, 1));
    let available: Vec<_> = participants
        .iter()
        .filter(|source| source.active)
        .filter_map(|source| score.parts[source.part].measures.get(previous))
        .collect();
    if available.len() < 2 {
        return false;
    }
    if placed.contains(&previous) {
        return true;
    }
    let Some(beat) = find_unison_onset_beat(&available) else {
        return false;
    };
    // Keyed to the bar whose unison decision it marks, not the placement bar.
    if let Some(expression) =
        label
            .clone()
            .into_expression(score, measure, unison_onset_position(beat))
    {
        resolved[previous]
            .part
            .expressions
            .get_or_insert_with(Vec::new)
            .push(expression);
    }
    placed.insert(previous);
    true
}
