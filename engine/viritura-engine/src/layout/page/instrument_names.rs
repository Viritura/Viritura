//! Instrument identities and automatic player numbering at system boundaries.

use super::{abbreviate_part_name, build_display_name, transposition_key_name};
use crate::model::{Part, Score};
use std::collections::HashMap;

mod required_states;
pub(crate) use required_states::{instrument_change_name, same_instrument};

/// Resolved display info for a part.
#[derive(Clone)]
pub(crate) struct PartDisplayInfo {
    pub display_name: String,
    pub display_short_name: String,
    /// Name without the auto-number suffix (e.g. "Flute" instead of "Flute 1").
    pub base_name: String,
    /// Short name without the auto-number suffix.
    pub base_short_name: String,
    /// Auto-assigned number within the instrument group (None if only one of its kind).
    pub number: Option<usize>,
}

/// Resolve display names for all parts with auto-transposition and auto-numbering.
/// Groups parts by (name, transposition) and numbers duplicates within each group.
pub(crate) fn resolve_part_display_names(parts: &[Part]) -> Vec<PartDisplayInfo> {
    resolve_names(parts, None)
}

/// Display names that list every instrument a player needs: a switching
/// performer's parts, in first-use order, on separate lines.
pub(crate) fn resolve_required_part_display_names(score: &Score) -> Vec<PartDisplayInfo> {
    resolve_names(&score.parts, Some(score))
}

fn resolve_names(parts: &[Part], required: Option<&Score>) -> Vec<PartDisplayInfo> {
    let index_of = |p: &Part| parts.iter().position(|part| std::ptr::eq(part, p));
    let active_names = |p: &Part| {
        if let Some(score) = required {
            let required =
                index_of(p).map_or_else(Vec::new, |index| required_states::names(score, index));
            if required.len() > 1 {
                let lines = |line: fn(&required_states::RequiredName) -> &str| {
                    required.iter().map(line).collect::<Vec<_>>().join("\n")
                };
                return (
                    lines(|name| name.full.as_str()),
                    Some(lines(|name| name.short.as_str())),
                    None,
                    None,
                );
            }
        }
        (
            p.name.clone(),
            p.short_name.clone(),
            p.transposition.as_ref().map(|t| t.interval.half_steps),
            super::name_key(p),
        )
    };
    // Number instruments independently of their derived tuning labels.
    let group_key = |p: &Part| -> (String, String) {
        if required.is_none() {
            let interval = p.transposition.as_ref().map_or((0, 0), |t| {
                (t.interval.half_steps, t.interval.staff_distance)
            });
            return (p.name.clone(), format!("{interval:?}"));
        }
        let (name, _, hs, _) = active_names(p);
        let key = hs.and_then(transposition_key_name).unwrap_or("");
        (name, key.to_string())
    };
    // A doubling player is numbered once, through the part it plays first.
    let representative = |index: usize| {
        required
            .and_then(|score| score.switching_performer(index))
            .and_then(|performer| performer.parts_in_first_use_order().first().copied())
            .unwrap_or(index)
    };
    let mut counts: HashMap<(String, String), usize> = HashMap::new();
    for (index, p) in parts.iter().enumerate() {
        if representative(index) == index {
            *counts.entry(group_key(p)).or_insert(0) += 1;
        }
    }
    let mut indices: HashMap<(String, String), usize> = HashMap::new();
    let mut numbers = vec![None; parts.len()];
    for (index, p) in parts.iter().enumerate() {
        let group = group_key(p);
        if representative(index) != index || counts.get(&group).copied().unwrap_or(1) < 2 {
            continue;
        }
        let next = indices.entry(group).or_insert(0);
        *next += 1;
        numbers[index] = Some(*next);
    }
    parts
        .iter()
        .enumerate()
        .map(|(index, p)| {
            let (name, short_name, _, key) = active_names(p);
            let number = numbers[representative(index)];
            let base_name_str = build_display_name(&name, key, None);
            let short_base = short_name.unwrap_or_else(|| abbreviate_part_name(&name));
            let base_short_name_str = build_display_name(&short_base, key, None);
            let numbered = |label: &str| {
                label
                    .split('\n')
                    .map(|line| build_display_name(line, key, number))
                    .collect::<Vec<_>>()
                    .join("\n")
            };
            let display_name = numbered(&name);
            let display_short_name = numbered(&short_base);
            PartDisplayInfo {
                display_name,
                display_short_name,
                base_name: base_name_str,
                base_short_name: base_short_name_str,
                number,
            }
        })
        .collect()
}
