use super::super::full_score::{FlatLabel, FlatSource, FlatStaff, GroupRange};
use super::instrument_labels::{label_names, LabelNames};
use crate::model::{LayoutContent, Score};
use std::collections::{HashMap, HashSet};

pub(super) fn build_part_id_map(score: &Score) -> HashMap<String, usize> {
    score
        .parts
        .iter()
        .enumerate()
        .filter_map(|(index, part)| part.id.clone().map(|id| (id, index)))
        .collect()
}

pub(super) fn build_measure_id_map(score: &Score) -> HashMap<String, usize> {
    score
        .global
        .measures
        .iter()
        .enumerate()
        .filter_map(|(index, measure)| measure.id.clone().map(|id| (id, index)))
        .collect()
}

/// Compute the written-pitch transposition for a flat staff's primary part.
pub(super) fn compute_flat_staff_transposition(
    flat_staff: &FlatStaff,
    score: &Score,
    use_written: bool,
) -> (Option<(i32, i32)>, Option<i32>) {
    flat_staff_transposition_at(flat_staff, score, use_written, 0)
}

pub(super) fn flat_staff_transposition_at(
    flat_staff: &FlatStaff,
    score: &Score,
    use_written: bool,
    measure_index: usize,
) -> (Option<(i32, i32)>, Option<i32>) {
    let Some(source) =
        super::source_engraving::notation_source(flat_staff, score, measure_index, use_written)
    else {
        return (None, None);
    };
    score.parts[source.part_index].display_transposition(use_written)
}

/// Flatten a layout-content tree into renderable staves and group ranges.
pub(super) fn flatten_layout(
    content: &[LayoutContent],
    part_id_map: &HashMap<String, usize>,
    score: &Score,
    use_written: bool,
) -> (Vec<FlatStaff>, Vec<GroupRange>) {
    flatten_layout_for_measures(
        content,
        part_id_map,
        score,
        0..score.global.measures.len(),
        use_written,
    )
}

pub(super) fn flatten_layout_for_measures(
    content: &[LayoutContent],
    part_id_map: &HashMap<String, usize>,
    score: &Score,
    measures: std::ops::Range<usize>,
    use_written: bool,
) -> (Vec<FlatStaff>, Vec<GroupRange>) {
    let display_names = label_names(score, measures.start);
    let mut staves = Vec::new();
    let mut groups = Vec::new();
    flatten_content_recursive(
        content,
        part_id_map,
        &display_names,
        score,
        &mut staves,
        &mut groups,
        0,
        &StaffProjection {
            measures,
            use_written,
        },
    );
    let legacy_players = super::staff_players::legacy_players(content, part_id_map, score);
    for staff in &mut staves {
        staff.legacy_players.clone_from(&legacy_players);
        super::staff_players::extend_player_order(staff, score);
        staff.authored_player_count = staff.condensing_players.len();
    }
    resolve_chord_symbol_sources(&mut staves, score);
    let mut visible_part_staves: HashMap<usize, Vec<u32>> = HashMap::new();
    for source in staves.iter().flat_map(|staff| &staff.sources) {
        if let Some(number) = source.staff_number {
            visible_part_staves
                .entry(source.part_index)
                .or_default()
                .push(number);
        }
    }
    for numbers in visible_part_staves.values_mut() {
        numbers.sort_unstable();
        numbers.dedup();
    }
    for source in staves.iter_mut().flat_map(|staff| &mut staff.sources) {
        source.visible_part_staves = visible_part_staves
            .get(&source.part_index)
            .cloned()
            .unwrap_or_default();
    }
    (staves, groups)
}

struct StaffProjection {
    measures: std::ops::Range<usize>,
    use_written: bool,
}

fn flatten_content_recursive(
    content: &[LayoutContent],
    part_id_map: &HashMap<String, usize>,
    display_names: &LabelNames,
    score: &Score,
    staves: &mut Vec<FlatStaff>,
    groups: &mut Vec<GroupRange>,
    bracket_depth: usize,
    projection: &StaffProjection,
) {
    for item in content {
        match item {
            LayoutContent::Group(group) => {
                let first_staff = staves.len();
                let child_depth = if matches!(group.symbol.as_deref(), Some("bracket" | "square")) {
                    bracket_depth + 1
                } else {
                    bracket_depth
                };
                flatten_content_recursive(
                    &group.content,
                    part_id_map,
                    display_names,
                    score,
                    staves,
                    groups,
                    child_depth,
                    projection,
                );
                if staves.len() == first_staff {
                    continue;
                }
                if group.symbol.is_some() || group.label.is_some() || group.label_ref.is_some() {
                    let mut source_parts: Vec<_> = staves[first_staff..]
                        .iter()
                        .flat_map(|staff| &staff.sources)
                        .map(|source| source.part_index)
                        .collect();
                    source_parts.sort_unstable();
                    source_parts.dedup();
                    let default_part = staves[first_staff]
                        .sources
                        .first()
                        .map(|source| source.part_index);
                    let label_components = label_components(
                        group.label.as_deref(),
                        group.label_ref.as_ref(),
                        default_part,
                        false,
                        &LabelTargets {
                            parts: part_id_map,
                            score,
                            performer_parts: &[],
                        },
                    );
                    let labels = super::instrument_labels::resolve_components(
                        &label_components,
                        display_names,
                    );
                    groups.push(GroupRange {
                        first_staff,
                        last_staff: staves.len() - 1,
                        symbol: group.symbol.clone().unwrap_or_else(|| "noSymbol".into()),
                        label: labels.first,
                        short_label: labels.subsequent,
                        resolved_full_label: labels.full,
                        resolved_short_label: labels.short,
                        label_components,
                        depth: bracket_depth,
                        source_parts,
                        show_group_name: group.show_group_name,
                    });
                }
            }
            LayoutContent::Staff(staff) => {
                let sources = staff
                    .sources
                    .iter()
                    .filter_map(|source| {
                        part_id_map.get(&source.part).map(|&part_index| FlatSource {
                            part_index,
                            staff_number: Some(source.staff.unwrap_or(1)),
                            voice_filter: source.voice.clone(),
                            stem_direction: source.stem.clone(),
                            visible_part_staves: Vec::new(),
                        })
                    })
                    .collect();
                let (label_components, condensed_numbers) = staff_labels(staff, part_id_map, score);
                let labels =
                    super::instrument_labels::resolve_components(&label_components, display_names);
                let flat_staff = FlatStaff {
                    layout_staff_id: staff.id.clone(),
                    layout_staff_slot: None,
                    source_spans: Vec::new(),
                    sources,
                    label: labels.first,
                    short_label: labels.subsequent,
                    resolved_full_label: labels.full,
                    resolved_short_label: labels.short,
                    label_components,
                    expansion: staff.expansion,
                    condensed_numbers,
                    chord_symbol_source: None,
                    chord_symbol_transposition: None,
                    tablature: staff.tablature,
                    performer_parts: Vec::new(),
                    condensing_players: Vec::new(),
                    authored_player_count: 0,
                    legacy_players: Vec::new(),
                };
                let mut flat_staff = flat_staff;
                flat_staff.performer_parts =
                    super::performer_staff::performer_parts(&flat_staff.sources, score);
                if sources_cover_distinct_staves_of_one_part(&flat_staff)
                    || super::resolve_condensing::has_incompatible_staff_meters(&flat_staff, score)
                    || super::source_engraving::needs_separate_staves(
                        &flat_staff,
                        score,
                        projection.measures.clone(),
                        projection.use_written,
                    )
                    || super::performer_staff::needs_separate_staves(
                        &flat_staff,
                        score,
                        projection.measures.clone(),
                    )
                {
                    let known: Vec<_> = staff
                        .sources
                        .iter()
                        .filter(|source| part_id_map.contains_key(&source.part))
                        .collect();
                    for unit in super::performer_staff::split_units(&flat_staff, score) {
                        let source_index = unit[0];
                        let mut split_staff = flat_staff.clone();
                        split_staff.layout_staff_slot = Some(source_index);
                        split_staff.sources = unit
                            .iter()
                            .map(|&index| flat_staff.sources[index].clone())
                            .collect();
                        split_staff.performer_parts =
                            super::performer_staff::performer_parts(&split_staff.sources, score);
                        if unit.iter().all(|&index| index < known.len()) {
                            let mut split_layout_staff = staff.clone();
                            split_layout_staff.sources =
                                unit.iter().map(|&index| known[index].clone()).collect();
                            let (components, _) =
                                staff_labels(&split_layout_staff, part_id_map, score);
                            let labels = super::instrument_labels::resolve_components(
                                &components,
                                display_names,
                            );
                            split_staff.label = labels.first;
                            split_staff.short_label = labels.subsequent;
                            split_staff.resolved_full_label = labels.full;
                            split_staff.resolved_short_label = labels.short;
                            split_staff.label_components = components;
                        }
                        split_staff.condensed_numbers = flat_staff
                            .condensed_numbers
                            .get(source_index)
                            .copied()
                            .into_iter()
                            .collect();
                        staves.push(split_staff);
                    }
                } else {
                    staves.push(flat_staff);
                }
            }
        }
    }
}

fn sources_cover_distinct_staves_of_one_part(staff: &FlatStaff) -> bool {
    staff.sources.iter().enumerate().any(|(index, source)| {
        staff.sources[..index].iter().any(|previous| {
            previous.part_index == source.part_index
                && previous.staff_number.unwrap_or(1) != source.staff_number.unwrap_or(1)
        })
    })
}

pub(super) fn resolve_chord_symbol_sources(staves: &mut [FlatStaff], score: &Score) {
    let mut seen_parts = HashSet::new();
    for staff in staves {
        staff.chord_symbol_source = None;
        for source in &staff.sources {
            let first_staff = seen_parts.insert(source.part_index);
            if first_staff
                && score.parts[source.part_index].shows_chord_symbols()
                && staff.chord_symbol_source.is_none()
            {
                staff.chord_symbol_source = Some(source.part_index);
            }
        }
    }
}

/// What a labelRef can name: a part, or a performer by id.
struct LabelTargets<'a> {
    parts: &'a HashMap<String, usize>,
    score: &'a Score,
    /// Parts of a switching performer shared on the labelled staff; their
    /// untargeted labels name the part the performer plays.
    performer_parts: &'a [usize],
}

impl LabelTargets<'_> {
    fn part_label(
        &self,
        part_index: usize,
        reference: Option<crate::raw::LabelRefType>,
        base_name: bool,
    ) -> FlatLabel {
        match self.score.switching_performer_index(part_index) {
            Some(performer_index) if self.performer_parts.contains(&part_index) => {
                FlatLabel::Performer {
                    performer_index,
                    reference,
                    explicit: false,
                }
            }
            _ => FlatLabel::Part {
                part_index,
                reference,
                base_name,
            },
        }
    }

    fn target(
        &self,
        target: &str,
        reference: Option<crate::raw::LabelRefType>,
        base_name: bool,
    ) -> Option<FlatLabel> {
        if let Some(&part_index) = self.parts.get(target) {
            return Some(FlatLabel::Part {
                part_index,
                reference,
                base_name,
            });
        }
        let performer_index = self
            .score
            .performers
            .iter()
            .position(|performer| performer.id.as_deref() == Some(target))?;
        Some(FlatLabel::Performer {
            performer_index,
            reference,
            explicit: true,
        })
    }
}

fn label_components(
    label: Option<&str>,
    reference: Option<&crate::model::layout::LayoutLabelRef>,
    default_part: Option<usize>,
    base_name: bool,
    targets: &LabelTargets<'_>,
) -> Vec<FlatLabel> {
    let mut components = Vec::new();
    if let Some(label) = label {
        components.push(FlatLabel::Literal(label.to_string()));
    }
    if let Some(reference) = reference {
        let kind = Some(
            reference
                .reference
                .unwrap_or(crate::raw::LabelRefType::Auto),
        );
        let component = match reference.target.as_deref() {
            Some(target) => targets.target(target, kind, base_name),
            None => default_part.map(|part_index| targets.part_label(part_index, kind, base_name)),
        };
        components.extend(component);
    }
    components
}

fn staff_labels(
    staff: &crate::model::LayoutStaff,
    part_id_map: &HashMap<String, usize>,
    score: &Score,
) -> (Vec<FlatLabel>, Vec<u32>) {
    let mut players = HashSet::new();
    let flat_sources: Vec<FlatSource> = staff
        .sources
        .iter()
        .filter_map(|source| part_id_map.get(&source.part))
        .map(|&part_index| FlatSource {
            part_index,
            staff_number: None,
            voice_filter: None,
            stem_direction: None,
            visible_part_staves: Vec::new(),
        })
        .collect();
    let performer_parts = super::performer_staff::performer_parts(&flat_sources, score);
    let targets = LabelTargets {
        parts: part_id_map,
        score,
        performer_parts: &performer_parts,
    };
    let default_part = staff
        .sources
        .first()
        .and_then(|source| part_id_map.get(&source.part))
        .copied();
    let mut source_labels = staff
        .sources
        .iter()
        .flat_map(|source| {
            label_components(
                source.label.as_deref(),
                source.label_ref.as_ref(),
                part_id_map.get(&source.part).copied(),
                false,
                &targets,
            )
        })
        .collect::<Vec<_>>();
    source_labels.dedup();
    let condensed = staff.is_condensing()
        && flat_sources
            .iter()
            .map(|source| score.player_of(source.part_index))
            .collect::<HashSet<_>>()
            .len()
            > 1
        && source_labels.is_empty()
        && staff
            .label_ref
            .as_ref()
            .is_none_or(|reference| reference.target.is_none());
    let mut components = label_components(
        staff.label.as_deref(),
        staff.label_ref.as_ref(),
        default_part,
        condensed,
        &targets,
    );
    components.extend(source_labels);
    if components.is_empty() {
        if let Some(part_index) = default_part {
            components.push(targets.part_label(part_index, None, condensed));
        }
    }
    let numbers = if condensed {
        let names = super::super::page::resolve_part_display_names(&score.parts);
        staff
            .sources
            .iter()
            .filter_map(|source| part_id_map.get(&source.part))
            .filter(|&&index| players.insert(score.player_of(index)))
            .filter_map(|&index| names[index].number.map(|number| number as u32))
            .collect()
    } else {
        Vec::new()
    };
    (components, numbers)
}
