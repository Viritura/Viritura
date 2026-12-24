//! Resolve instrument labels at an absolute measure, independent of pagination.

use super::super::super::full_score::{FlatLabel, FlatStaff, GroupRange};
use super::super::super::page::{resolve_part_display_names, PartDisplayInfo};
use crate::model::Score;
use crate::raw::LabelRefType;

pub(in crate::layout::mnx_layout) struct ResolvedLabels {
    pub first: Option<String>,
    pub subsequent: Option<String>,
    pub full: Option<String>,
    pub short: Option<String>,
}

/// Part and performer names in force at one measure.
pub(in crate::layout::mnx_layout) struct LabelNames {
    pub parts: Vec<PartDisplayInfo>,
    /// Per performer: (explicit name, short name), then the active part.
    performers: Vec<((String, String), Option<usize>)>,
}

/// Names at `measure`: a performer label names the performer, or the part it
/// plays at that measure when it has no name of its own.
pub(in crate::layout::mnx_layout) fn label_names(score: &Score, measure: usize) -> LabelNames {
    let parts = resolve_part_display_names(&score.parts);
    let performers = score
        .performers
        .iter()
        .map(|performer| {
            let active = performer
                .active_part_at(measure, (0, 1))
                .or_else(|| performer.parts.first().copied());
            let fallback = active.and_then(|part| parts.get(part));
            let name = performer
                .name
                .clone()
                .or_else(|| fallback.map(|info| info.display_name.clone()))
                .unwrap_or_default();
            let short = performer
                .short_name
                .clone()
                .or_else(|| performer.name.clone())
                .or_else(|| fallback.map(|info| info.display_short_name.clone()))
                .unwrap_or_default();
            ((name, short), active)
        })
        .collect();
    LabelNames { parts, performers }
}

pub(in crate::layout::mnx_layout) fn resolve_components(
    components: &[FlatLabel],
    names: &LabelNames,
) -> ResolvedLabels {
    let mut first = Vec::new();
    let mut subsequent = Vec::new();
    let mut full = Vec::new();
    let mut short = Vec::new();
    for component in components {
        let (name, abbreviation, reference) = match component {
            FlatLabel::Literal(text) => {
                first.push(text.as_str());
                subsequent.push(text.as_str());
                full.push(text.as_str());
                short.push(text.as_str());
                continue;
            }
            FlatLabel::Part {
                part_index,
                reference,
                base_name,
            } => {
                let display = &names.parts[*part_index];
                if *base_name {
                    (&display.base_name, &display.base_short_name, reference)
                } else {
                    (
                        &display.display_name,
                        &display.display_short_name,
                        reference,
                    )
                }
            }
            FlatLabel::Performer {
                performer_index,
                reference,
                explicit,
            } => {
                let ((name, short), active) = &names.performers[*performer_index];
                match active.and_then(|part| names.parts.get(part)) {
                    Some(display) if !explicit => (
                        &display.display_name,
                        &display.display_short_name,
                        reference,
                    ),
                    _ => (name, short, reference),
                }
            }
        };
        full.push(name.as_str());
        short.push(abbreviation.as_str());
        match reference {
            Some(LabelRefType::Auto) => {
                first.push(name.as_str());
                subsequent.push(abbreviation.as_str());
            }
            Some(LabelRefType::Name) => {
                first.push(name.as_str());
                subsequent.push(name.as_str());
            }
            Some(LabelRefType::ShortName) => {
                first.push(abbreviation.as_str());
                subsequent.push(abbreviation.as_str());
            }
            None => {}
        }
    }
    let joined = |lines: Vec<&str>| (!lines.is_empty()).then(|| lines.join("\n"));
    ResolvedLabels {
        first: joined(first),
        subsequent: joined(subsequent),
        full: joined(full),
        short: joined(short),
    }
}
pub(in crate::layout::mnx_layout) fn staves_at(
    staves: &[FlatStaff],
    score: &Score,
    measure_index: usize,
) -> Vec<FlatStaff> {
    let active = resolve_active_names(score, measure_index);
    staves
        .iter()
        .map(|staff| {
            let mut result = staff.clone();
            let labels = resolve_components(&staff.label_components, &active);
            result.label = labels.first;
            result.short_label = labels.subsequent;
            result.resolved_full_label = labels.full;
            result.resolved_short_label = labels.short;
            result
        })
        .collect()
}

pub(in crate::layout::mnx_layout) fn groups_at(
    groups: &[GroupRange],
    score: &Score,
    measure_index: usize,
) -> Vec<GroupRange> {
    let names = resolve_active_names(score, measure_index);
    groups
        .iter()
        .map(|group| {
            let mut result = group.clone();
            let labels = resolve_components(&group.label_components, &names);
            result.label = labels.first;
            result.short_label = labels.subsequent;
            result.resolved_full_label = labels.full;
            result.resolved_short_label = labels.short;
            result
        })
        .collect()
}

pub(in crate::layout::mnx_layout) fn change_indices(score: &Score) -> Vec<usize> {
    let mut indices = vec![0];
    for change in score
        .performers
        .iter()
        .flat_map(|performer| &performer.changes)
    {
        indices.push(change.measure);
        if change.measure + 1 < score.global.measures.len() {
            indices.push(change.measure + 1);
        }
    }
    indices.sort_unstable();
    indices.dedup();
    indices
}

/// Label dependency hash over precomputed instrument-change indices, seeded
/// with the caller's context hash.
pub(in crate::layout::mnx_layout) fn dependency_hash_at(
    score: &Score,
    staves: &[FlatStaff],
    groups: &[GroupRange],
    indices: &[usize],
    context: u64,
) -> u64 {
    super::LabelEpochs::resolve(score, staves, groups, indices.into()).dependency_hash(context)
}

#[cfg(test)]
thread_local! {
    static RESOLUTIONS: std::cell::Cell<usize> = const { std::cell::Cell::new(0) };
}

/// Active-name resolutions on this thread, each a scan of every part.
#[cfg(test)]
pub(in crate::layout) fn resolution_count() -> usize {
    RESOLUTIONS.with(std::cell::Cell::get)
}

fn resolve_active_names(score: &Score, measure_index: usize) -> LabelNames {
    #[cfg(test)]
    RESOLUTIONS.with(|count| count.set(count.get() + 1));
    label_names(score, measure_index)
}
