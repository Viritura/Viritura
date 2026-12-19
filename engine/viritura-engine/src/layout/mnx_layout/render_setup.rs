#![allow(clippy::too_many_arguments, unused_imports)]

use super::super::page::{render_part_score_name, FirstPageHeader};
use super::super::*;
use super::shared::*;
use crate::model::*;
use crate::render::*;
use std::collections::{hash_map::DefaultHasher, HashMap, HashSet};
use std::hash::{Hash, Hasher};

pub(super) fn render_head(
    dl: &mut DisplayList,
    score: &Score,
    config: &LayoutConfig,
    pages: &[PageLayout],
    page_width: f64,
    dedicated_title_page: bool,
    header: FirstPageHeader,
    part_score_name: Option<&str>,
    intentional_blank_pages: &[usize],
) {
    let _split = crate::timing::split_scope("pass2.render_head");
    if config.page_width.is_none() {
        return;
    }
    if dedicated_title_page {
        dl.extend_page_furniture(super::super::page::render_title_page(
            score.metadata(),
            config,
            0.0,
            config.page_height * config.sp,
            page_width,
        ));
        if let Some(label) = part_score_name {
            render_part_score_name(dl, label, config, page_width);
        }
    } else {
        header.render(dl);
        dl.extend_page_furniture(super::super::page::render_first_page_copyright(
            score.metadata(),
            config,
            page_width,
            pages,
        ));
    }
    super::super::page::render_page_numbers_excluding(
        dl,
        pages,
        config,
        page_width,
        intentional_blank_pages,
    );
}

pub(super) fn prepare_render_retention(
    config: &LayoutConfig,
    lyric_line_order: Option<&[String]>,
    flat_staves: &[FlatStaff],
    group_ranges: &[GroupRange],
    instrument_name_display: Option<&InstrumentNameDisplaySettings>,
    facts: &super::dependency_facts::ScoreDependencyFacts,
    cache: &mut Option<&mut cache::LayoutCache>,
) -> (u64, bool) {
    let _split = crate::timing::split_scope("pass2.retention_salt");
    let context_hash = score_render_context_hash(
        config.sp,
        4.0 * config.sp,
        config.barline_width * config.sp,
        lyric_line_order,
        flat_staves,
        group_ranges,
        instrument_name_display,
    );
    let context_hash =
        super::super::instrument_changes::combine_salt(context_hash, facts.instrument_state);
    let paged = config.page_width.is_some();
    let context_hash = facts.render_context(context_hash, paged);
    if !paged {
        return (context_hash, true);
    }
    let paged_ottavas_stable = cache
        .as_deref_mut()
        .is_some_and(|cache| cache.update_paged_ottava_salt(facts.paged_ottava_salt()));
    (context_hash, paged_ottavas_stable)
}

/// Deterministic, non-cryptographic fingerprint of the rendering context.
pub(super) fn score_render_context_hash(
    sp: f64,
    staff_height: f64,
    barline_width: f64,
    lyric_line_order: Option<&[String]>,
    flat_staves: &[FlatStaff],
    group_ranges: &[GroupRange],
    instrument_name_display: Option<&InstrumentNameDisplaySettings>,
) -> u64 {
    let mut hasher = DefaultHasher::new();
    sp.to_bits().hash(&mut hasher);
    staff_height.to_bits().hash(&mut hasher);
    barline_width.to_bits().hash(&mut hasher);
    lyric_line_order.hash(&mut hasher);
    instrument_name_display.hash(&mut hasher);
    for staff in flat_staves {
        staff.chord_symbol_source.hash(&mut hasher);
        staff.chord_symbol_transposition.hash(&mut hasher);
        staff.label.hash(&mut hasher);
        staff.short_label.hash(&mut hasher);
        staff.resolved_full_label.hash(&mut hasher);
        staff.resolved_short_label.hash(&mut hasher);
        staff.label_components.hash(&mut hasher);
        staff.expansion.hash(&mut hasher);
        staff.condensed_numbers.hash(&mut hasher);
        for source in &staff.sources {
            source.part_index.hash(&mut hasher);
            source.staff_number.hash(&mut hasher);
            source.voice_filter.hash(&mut hasher);
            source.stem_direction.hash(&mut hasher);
        }
    }
    for group in group_ranges {
        group.first_staff.hash(&mut hasher);
        group.last_staff.hash(&mut hasher);
        group.symbol.hash(&mut hasher);
        group.label.hash(&mut hasher);
        group.short_label.hash(&mut hasher);
        group.resolved_full_label.hash(&mut hasher);
        group.resolved_short_label.hash(&mut hasher);
        group.label_components.hash(&mut hasher);
        group.depth.hash(&mut hasher);
        group.source_parts.hash(&mut hasher);
        group.show_group_name.hash(&mut hasher);
    }
    hasher.finish()
}

pub(super) struct HorizonTieAccidentals {
    pub maps: Vec<HashMap<String, bool>>,
    pub changed_targets: Vec<HashSet<String>>,
    pub reused: usize,
    pub prior_valid: bool,
}

pub(super) fn horizon_tie_maps(
    chunked: bool,
    dirty_region: Option<&cache::DirtyRegion>,
    flat_staves: &[FlatStaff],
    precomputed: &[Vec<Vec<MeasureLayout>>],
    mut layout_cache: Option<&mut cache::LayoutCache>,
) -> Option<HorizonTieAccidentals> {
    let _split = crate::timing::split_scope("pass2.horizon_tie_maps");
    if !chunked {
        return None;
    }
    let prior = layout_cache
        .as_mut()
        .map(|layout_cache| layout_cache.take_horizon_tie_maps())
        .unwrap_or_default();
    let prior_valid = prior.len() == flat_staves.len();
    let mut prior: Vec<Option<HashMap<String, bool>>> = prior.into_iter().map(Some).collect();
    let mut reused = 0;
    let mut changed_targets = vec![HashSet::new(); flat_staves.len()];
    let maps = (0..flat_staves.len())
        .map(|staff_index| {
            let affected = dirty_region
                .map(|region| region.affects_flat_staff(staff_index))
                .unwrap_or(true);
            if prior_valid && !affected {
                reused += 1;
                return prior[staff_index].take().expect("validated prior tie map");
            }
            let measures: Vec<&MeasureLayout> = precomputed
                .iter()
                .filter_map(|system| system.get(staff_index))
                .flatten()
                .collect();
            let current = super::super::render_events::compute_tie_accidental_map_refs(&measures);
            if let Some(old) = prior.get(staff_index).and_then(Option::as_ref) {
                changed_targets[staff_index].extend(
                    old.keys()
                        .chain(current.keys())
                        .filter(|id| old.get(*id) != current.get(*id))
                        .cloned(),
                );
            } else {
                changed_targets[staff_index].extend(current.keys().cloned());
            }
            current
        })
        .collect();
    Some(HorizonTieAccidentals {
        maps,
        changed_targets,
        reused,
        prior_valid,
    })
}

impl HorizonTieAccidentals {
    fn note_ids(layouts: &[MeasureLayout]) -> impl Iterator<Item = &str> {
        layouts.iter().flat_map(|measure| {
            measure.voice_layouts.iter().flat_map(|voice| {
                (0..voice.events.len()).flat_map(move |index| {
                    voice
                        .events
                        .event(index)
                        .notes()
                        .iter()
                        .filter_map(|note| note.id.as_deref())
                })
            })
        })
    }

    pub(super) fn retain(
        cache: Option<&mut cache::LayoutCache>,
        ties: Option<HorizonTieAccidentals>,
    ) {
        if let (Some(cache), Some(ties)) = (cache, ties) {
            cache.set_horizon_tie_maps(ties.maps, ties.reused);
        }
    }

    pub(super) fn affects_chunk(&self, layouts: &[Vec<MeasureLayout>]) -> bool {
        layouts
            .iter()
            .zip(&self.changed_targets)
            .any(|(staff, targets)| {
                !targets.is_empty() && Self::note_ids(staff).any(|id| targets.contains(id))
            })
    }

    pub(super) fn chunk_salt(&self, layouts: &[Vec<MeasureLayout>], render_salt: u64) -> u64 {
        let mut hasher = DefaultHasher::new();
        render_salt.hash(&mut hasher);
        for (staff_index, (staff, map)) in layouts.iter().zip(&self.maps).enumerate() {
            if map.is_empty() {
                continue;
            }
            for id in Self::note_ids(staff) {
                if let Some(courtesy) = map.get(id) {
                    (staff_index, id, courtesy).hash(&mut hasher);
                }
            }
        }
        hasher.finish()
    }
}

pub(super) fn system_break_plan_hash(
    render_salt: u64,
    systems: &[Vec<usize>],
    visible_indices: &[usize],
    margins: &[f64],
    chunked: bool,
) -> u64 {
    let _split = crate::timing::split_scope("pass3.setup.break_plan_hash");
    let mut hasher = DefaultHasher::new();
    render_salt.hash(&mut hasher);
    systems.len().hash(&mut hasher);
    for system in systems {
        system.len().hash(&mut hasher);
        for &visible_index in system {
            visible_indices[visible_index].hash(&mut hasher);
        }
    }
    if !chunked {
        for margin in margins {
            margin.to_bits().hash(&mut hasher);
        }
    }
    hasher.finish()
}

pub(super) fn reusable_system_sources(
    systems: &[Vec<usize>],
    visible_indices: &[usize],
    prior_system_indices: &[Option<usize>],
    dirty_range: Option<(usize, usize)>,
    allow_reuse: bool,
) -> Vec<Option<usize>> {
    systems
        .iter()
        .enumerate()
        .map(|(system_index, system)| {
            // System-end courtesy furniture announces the next opening measure.
            let next_opening = systems
                .get(system_index + 1)
                .and_then(|next| next.first())
                .copied();
            let clean = allow_reuse
                && dirty_range.is_some()
                && !system
                    .iter()
                    .copied()
                    .chain(next_opening)
                    .any(|visible_index| {
                        let measure_index = visible_indices[visible_index];
                        matches!(dirty_range, Some((start, end)) if measure_index >= start && measure_index <= end)
                    });
            clean.then(|| prior_system_indices[system_index]).flatten()
        })
        .collect()
}

pub(super) fn dirty_system_flags(
    systems: &[Vec<usize>],
    visible_indices: &[usize],
    dirty_range: Option<(usize, usize)>,
) -> Vec<bool> {
    systems
        .iter()
        .map(|system| {
            system.iter().any(|&visible_index| {
                let measure_index = visible_indices[visible_index];
                matches!(dirty_range, Some((start, end)) if measure_index >= start && measure_index <= end)
            })
        })
        .collect()
}

pub(super) fn clef_change_hash(measures: &HashSet<usize>) -> u64 {
    let mut measures: Vec<_> = measures.iter().copied().collect();
    measures.sort_unstable();
    let mut hasher = DefaultHasher::new();
    measures.hash(&mut hasher);
    hasher.finish()
}
