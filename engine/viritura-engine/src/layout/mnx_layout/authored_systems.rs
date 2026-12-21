//! Resolution of authored MNX system anchors and their layout inheritance.

use super::super::full_score::{FlatLabel, FlatSource, FlatStaff, GroupRange};
use super::super::page::resolve_part_display_names;
use super::explicit_system_breaks::SystemLayoutChanges;
use super::structure_flattening::flatten_layout_for_measures;
use crate::model::{LayoutBreakKind, LayoutDefinition, Score, ScoreDefinition, SystemDefinition};
use std::collections::{HashMap, HashSet};

type StaffGroupLayout = (Vec<FlatStaff>, Vec<GroupRange>);

pub(super) fn collect_authored_systems(
    score_def: &ScoreDefinition,
    measure_id_map: &HashMap<String, usize>,
    paged: bool,
) -> (Vec<SystemDefinition>, Vec<usize>) {
    let mut all_systems: Vec<SystemDefinition> = Vec::new();
    let mut forced_page_measures = HashSet::new();
    for page in &score_def.pages {
        if paged && !all_systems.is_empty() {
            if let Some(system) = page.systems.first() {
                forced_page_measures.insert(system.measure.clone());
            }
        }
        all_systems.extend(page.systems.iter().cloned().map(|mut system| {
            if system.layout.is_none() {
                system.layout.clone_from(&page.layout);
            }
            system
        }));
    }
    if !all_systems.is_empty() {
        for layout_break in score_def.layout_breaks.iter().filter(|_| paged) {
            if !measure_id_map.contains_key(&layout_break.measure) {
                continue;
            }
            if layout_break.kind == LayoutBreakKind::Page {
                forced_page_measures.insert(layout_break.measure.clone());
            }
            if !all_systems
                .iter()
                .any(|system| system.measure == layout_break.measure)
            {
                let break_index = measure_id_map[&layout_break.measure];
                let preceding = all_systems
                    .iter()
                    .filter_map(|system| {
                        measure_id_map
                            .get(&system.measure)
                            .filter(|&&start| start < break_index)
                            .map(|&start| (start, system))
                    })
                    .max_by_key(|(start, _)| *start)
                    .map(|(_, system)| system);
                all_systems.push(SystemDefinition {
                    layout: preceding.and_then(|system| system.layout.clone()),
                    measure: layout_break.measure.clone(),
                    staff_changes: preceding
                        .map(|system| system.staff_changes.clone())
                        .unwrap_or_default(),
                });
            }
        }
        all_systems.sort_by_key(|system| {
            measure_id_map
                .get(&system.measure)
                .copied()
                .unwrap_or_default()
        });
        all_systems.dedup_by(|left, right| left.measure == right.measure);
    }
    let forced_page_starts = all_systems
        .iter()
        .enumerate()
        .filter(|(_, system)| forced_page_measures.contains(&system.measure))
        .map(|(index, _)| index)
        .collect();
    (all_systems, forced_page_starts)
}

/// Resolve per-system measure ranges, flattened staves, and layout changes.
///
/// A system override applies only to that system; page and score layouts are
/// its fallbacks. Artificial breaks retain their containing authored system.
#[allow(clippy::too_many_arguments)] // Authored-system resolution requires the document lookup maps.
pub(super) fn resolve_explicit_systems_and_layouts(
    score: &Score,
    score_def: &ScoreDefinition,
    all_systems: &[SystemDefinition],
    measure_id_map: &HashMap<String, usize>,
    part_id_map: &HashMap<String, usize>,
    layout_map: &HashMap<String, &LayoutDefinition>,
    paged: bool,
) -> (
    Vec<(usize, usize)>,
    Vec<StaffGroupLayout>,
    SystemLayoutChanges,
) {
    let mut system_measure_ranges: Vec<(usize, usize)> = Vec::new();
    let mut system_flat_staves = Vec::new();
    let mut system_layout_changes = SystemLayoutChanges::new();
    for (index, system) in all_systems.iter().enumerate() {
        let start = measure_id_map.get(&system.measure).copied().unwrap_or(0);
        let end = all_systems
            .get(index + 1)
            .and_then(|next| measure_id_map.get(&next.measure))
            .copied()
            .unwrap_or(score.global.measures.len())
            .max(start);
        let layout_id = system.layout.as_deref().or(score_def.layout.as_deref());
        let base = resolve_layout(
            layout_id,
            score,
            part_id_map,
            layout_map,
            start..end,
            score_def.use_written.unwrap_or(false),
        );
        let changes = super::staff_changes::resolve_changes(
            score,
            system,
            &base,
            part_id_map,
            measure_id_map,
            start..end,
        );
        // Resolve staff changes in their authored ranges before joining compatible rows.
        if let Some(previous) = system_measure_ranges.last_mut().filter(|previous| {
            !paged && previous.1 == start && system_flat_staves.last() == Some(&base)
        }) {
            previous.1 = end;
            system_layout_changes
                .last_mut()
                .expect("preceding system has a layout change map")
                .extend(changes);
            continue;
        }
        system_measure_ranges.push((start, end));
        system_flat_staves.push(base);
        system_layout_changes.push(changes);
    }

    (
        system_measure_ranges,
        system_flat_staves,
        system_layout_changes,
    )
}

fn resolve_layout(
    layout_id: Option<&str>,
    score: &Score,
    part_id_map: &HashMap<String, usize>,
    layout_map: &HashMap<String, &LayoutDefinition>,
    measures: std::ops::Range<usize>,
    use_written: bool,
) -> StaffGroupLayout {
    layout_id.and_then(|id| layout_map.get(id)).map_or_else(
        || default_flat_staves(score),
        |layout| {
            flatten_layout_for_measures(&layout.content, part_id_map, score, measures, use_written)
        },
    )
}

fn default_flat_staves(score: &Score) -> StaffGroupLayout {
    let display_names = resolve_part_display_names(&score.parts);
    let mut staves: Vec<_> = score
        .parts
        .iter()
        .enumerate()
        .map(|(index, _part)| FlatStaff {
            layout_staff_id: None,
            layout_staff_slot: None,
            source_spans: Vec::new(),
            sources: vec![FlatSource::whole_part(index)],
            label: Some(display_names[index].display_name.clone()),
            short_label: Some(display_names[index].display_short_name.clone()),
            resolved_full_label: Some(display_names[index].display_name.clone()),
            resolved_short_label: Some(display_names[index].display_short_name.clone()),
            label_components: vec![FlatLabel::Part {
                part_index: index,
                reference: Some(crate::raw::LabelRefType::Auto),
                base_name: false,
            }],
            expansion: false,
            condensed_numbers: Vec::new(),
            chord_symbol_source: None,
            chord_symbol_transposition: None,
            tablature: None,
            performer_parts: Vec::new(),
            condensing_players: Vec::new(),
            authored_player_count: 0,
            legacy_players: Vec::new(),
        })
        .collect();
    super::structure_flattening::resolve_chord_symbol_sources(&mut staves, score);
    (staves, Vec::new())
}
