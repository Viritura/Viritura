//! Per-system measure-layout construction for authored MNX systems.

mod repeat_signatures;

use super::super::cache::LayoutCache;
use super::super::condensing::{
    first_sounding_position, label_for_mode_styled, LabelStyle, MergeMode,
};
use super::super::config::LayoutConfig;
use super::super::full_score::{compute_system_object_staves, FlatStaff, GroupRange};
use super::super::measure::{
    compute_system_spacing, compute_system_start_prefix_extra, fix_cross_staff_note_positions,
    layout_measure_with_shared_spacing,
};
use super::super::resolve::{attach_system_spanning_beams, resolve_all_ottavas};
use super::super::types::MeasureLayout;
use super::cache_hashing::explicit_measure_layout_hash;
use super::resolve_condensing::flat_staff_meter_states;
use super::shared::{append_partial_unison_label, build_virtual_part_measure};
use crate::model::*;
use crate::render::{DisplayList, PageLayout};
use std::collections::{HashMap, HashSet};

type StaffKey = (usize, u32);

/// Inputs shared by every authored system's layout and render pass.
pub(super) struct ExplicitSystemCtx<'a> {
    pub(super) score: &'a Score,
    pub(super) score_def: &'a ScoreDefinition,
    pub(super) config: &'a LayoutConfig,
    pub(super) sp: f64,
    pub(super) staff_height: f64,
    pub(super) barline_w: f64,
    pub(super) base_margin_l: f64,
    pub(super) base_margin_r: f64,
    pub(super) first_label_margin: f64,
    pub(super) subsequent_label_margin: f64,
    /// First-system indent (px) for a single-part layout; full scores use their label gutter.
    pub(super) first_system_indent: f64,
    pub(super) system_count: usize,
    pub(super) common_shortest_beats: f64,
    pub(super) lyric_line_order: Option<&'a [String]>,
    pub(super) all_resolved: &'a [Vec<ResolvedMeasure>],
    pub(super) max_widths: &'a [f64],
    pub(super) mmr_start_map: &'a HashMap<usize, u32>,
    pub(super) mmr_skip_measures: &'a HashSet<usize>,
    pub(super) mmr_label_map: &'a HashMap<usize, String>,
    pub(super) pages: &'a [PageLayout],
}

pub(super) struct ExplicitSystemLayouts<'a> {
    pub(super) layouts: Vec<Vec<MeasureLayout>>,
    pub(super) measure_staves: Vec<HashMap<usize, &'a FlatStaff>>,
}

/// Per-physical-staff state carried across explicit system boundaries.
#[derive(Clone, Default)]
pub(super) struct PersistentStaffState {
    last_clef: HashMap<StaffKey, PositionedClef>,
    active_time: HashMap<StaffKey, TimeSignature>,
    active_key: HashMap<StaffKey, KeySignature>,
    prev_condensing: HashMap<StaffKey, MergeMode>,
    active_staff_lines: HashMap<StaffKey, u32>,
}

pub(super) fn explicit_system_horizontal_geometry(
    ctx: &ExplicitSystemCtx<'_>,
    system_index: usize,
) -> (f64, Option<f64>, f64) {
    let indent = if system_index == 0 {
        ctx.first_system_indent
    } else {
        0.0
    };
    let label_margin = if system_index == 0 {
        ctx.first_label_margin
    } else {
        ctx.subsequent_label_margin
    };
    let margin_left = ctx.base_margin_l + label_margin + indent;
    let content_width = ctx
        .config
        .page_width
        .map(|width| (width - margin_left - ctx.base_margin_r).max(0.0));
    (margin_left, content_width, label_margin)
}

#[allow(clippy::too_many_arguments)] // Authored system geometry and carry state.
pub(super) fn prepare_explicit_system<'a>(
    ctx: &ExplicitSystemCtx<'_>,
    system_index: usize,
    staves: &'a [FlatStaff],
    groups: &[GroupRange],
    start: usize,
    end: usize,
    changes: &'a HashMap<usize, (Vec<FlatStaff>, Vec<GroupRange>)>,
    state: &mut PersistentStaffState,
    cache: Option<&mut LayoutCache>,
) -> ExplicitSystemLayouts<'a> {
    let measures: Vec<_> = (start..end)
        .filter(|index| !ctx.mmr_skip_measures.contains(index))
        .collect();
    let (margin_left, content_width, _) = explicit_system_horizontal_geometry(ctx, system_index);
    build_explicit_system_layouts(
        ctx.score,
        ctx.score_def,
        ctx.config,
        ctx.sp,
        staves,
        groups,
        &measures,
        start,
        changes,
        ctx.all_resolved,
        ctx.max_widths,
        content_width,
        system_index + 1 == ctx.system_count,
        margin_left,
        ctx.common_shortest_beats,
        ctx.mmr_start_map,
        ctx.mmr_label_map,
        state,
        cache,
    )
}

impl PersistentStaffState {
    pub(super) fn staff_lines_for(
        &self,
        staff: &FlatStaff,
        score: &Score,
        before_measure: usize,
    ) -> u32 {
        let key = (
            staff.sources.first().map_or(0, |source| source.part_index),
            staff
                .sources
                .first()
                .and_then(|source| source.staff_number)
                .unwrap_or(1),
        );
        if let Some(&lines) = self.active_staff_lines.get(&key) {
            return lines;
        }
        let mut lines = super::super::staff_lines::DEFAULT_STAFF_LINES;
        for measure_index in 0..before_measure {
            let prior_measure = build_virtual_part_measure(staff, measure_index, score, false).0;
            super::super::staff_lines::resolve_measure_staff_lines(
                &mut lines,
                prior_measure.staff_configs.as_deref(),
            );
        }
        lines
    }

    #[allow(clippy::too_many_arguments)] // Explicit empty-system geometry and persistent state.
    pub(super) fn render_empty_system_staff_lines(
        &self,
        dl: &mut DisplayList,
        flat_staves: &[FlatStaff],
        staff_y_offsets: &[f64],
        x1: f64,
        x2: f64,
        sp: f64,
        line_width: f64,
        score: &Score,
        before_measure: usize,
    ) {
        for (staff, &staff_y) in flat_staves.iter().zip(staff_y_offsets) {
            let recolor_start = dl.commands.len();
            super::super::staff_lines::render_staff_line_run(
                dl,
                x1,
                x2,
                staff_y,
                self.staff_lines_for(staff, score, before_measure),
                sp,
                line_width,
            );
            if staff.expansion {
                dl.recolor_range(recolor_start, super::instrument_labels::EXPANSION_COLOR);
            }
        }
    }
}

/// Build all measure layouts for one explicit system.
#[allow(clippy::too_many_arguments)] // Explicit system construction consumes authored layout, spacing, MMR, and carry state.
#[allow(clippy::too_many_lines)] // One stateful staff-by-measure carry pass; inner policies remain named operations.
pub(super) fn build_explicit_system_layouts<'a>(
    score: &Score,
    score_def: &ScoreDefinition,
    config: &LayoutConfig,
    sp: f64,
    flat_staves: &'a [FlatStaff],
    group_ranges: &[GroupRange],
    sys_measure_indices: &[usize],
    m_start: usize,
    lc_map: &'a HashMap<usize, (Vec<FlatStaff>, Vec<GroupRange>)>,
    all_resolved: &[Vec<ResolvedMeasure>],
    max_widths: &[f64],
    content_width: Option<f64>,
    is_last_system: bool,
    margin_left: f64,
    common_shortest_beats: f64,
    mmr_start_map: &HashMap<usize, u32>,
    mmr_label_map: &HashMap<usize, String>,
    state: &mut PersistentStaffState,
    mut cache: Option<&mut LayoutCache>,
) -> ExplicitSystemLayouts<'a> {
    let mut all_staff_layouts = Vec::new();
    let mut all_measure_staves = Vec::new();
    let system_object_staves = compute_system_object_staves(group_ranges, flat_staves.len());
    let shown_parts: HashSet<usize> = flat_staves
        .iter()
        .flat_map(|staff| staff.sources.iter())
        .map(|source| source.part_index)
        .collect();
    let (merged_spacings, max_prefixes) = compute_system_spacing(
        all_resolved,
        sys_measure_indices,
        sp,
        common_shortest_beats,
        config,
        Some(&shown_parts),
    );
    let mut system_ends: Vec<_> = flat_staves
        .iter()
        .map(|staff| {
            let source = staff.sources.first()?;
            let &last_index = sys_measure_indices.last()?;
            let next_index =
                last_index + mmr_start_map.get(&last_index).copied().unwrap_or(1) as usize;
            let resolved = all_resolved.get(source.part_index)?;
            let mut current = resolved.get(last_index)?.clone();
            let mut next = resolved.get(next_index)?.clone();
            let staff_number = source.staff_number.unwrap_or(1);
            for (index, at_start, measure) in [
                (last_index, false, &mut current),
                (next_index, true, &mut next),
            ] {
                let clef = score.parts[source.part_index]
                    .measures
                    .iter()
                    .take(index + 1)
                    .enumerate()
                    .rev()
                    .find_map(|(mi, pm)| {
                        pm.clefs.as_ref().and_then(|clefs| {
                            clefs
                                .iter()
                                .rev()
                                .find(|pc| {
                                    pc.staff.unwrap_or(1) == staff_number
                                        && (!at_start
                                            || mi != index
                                            || pc
                                                .position
                                                .as_ref()
                                                .is_none_or(|position| position.fraction.0 == 0))
                                })
                                .map(|pc| {
                                    let mut clef = pc.clone();
                                    if mi != index {
                                        clef.position = Some(RhythmicPosition { fraction: (0, 1) });
                                    }
                                    clef
                                })
                        })
                    })
                    .unwrap_or_else(|| {
                        let mut clef = crate::layout::resolve::default_clef_for_staff(staff_number);
                        clef.position = Some(RhythmicPosition { fraction: (0, 1) });
                        clef
                    });
                measure.part.clefs = Some(vec![clef]);
            }
            current.system_end =
                crate::layout::courtesy_signatures::courtesy_for_boundary(&current, &next, config);
            Some(current)
        })
        .collect();
    let boundary_next_index = sys_measure_indices.last().map(|&last_index| {
        last_index + mmr_start_map.get(&last_index).copied().unwrap_or(1) as usize
    });
    let end_barline_kind = boundary_next_index
        .and_then(|next_index| {
            all_resolved
                .iter()
                .find_map(|resolved| resolved.get(next_index))
        })
        .map(crate::layout::render_barlines::leading_barline_kind)
        .or_else(|| {
            sys_measure_indices.last().and_then(|&last_index| {
                all_resolved
                    .iter()
                    .find_map(|resolved| resolved.get(last_index))
                    .map(|last| crate::layout::render_barlines::system_end_barline_kind(last, true))
            })
        })
        .unwrap_or(crate::layout::render_barlines::BarlineKind::Regular);
    let courtesy_reserve = crate::layout::courtesy_signatures::share_system_end(
        system_ends.iter_mut().flatten(),
        config,
        end_barline_kind,
    ) * sp;
    let first_extra_prefix = sys_measure_indices.first().map_or(0.0, |&first_index| {
        compute_system_start_prefix_extra(
            all_resolved
                .iter()
                .enumerate()
                .filter(|(part_index, _)| shown_parts.contains(part_index))
                .filter_map(|(_, resolved)| resolved.get(first_index)),
            max_prefixes.first().copied().unwrap_or_default(),
            sp,
            config,
        )
    });
    let natural_total: f64 = sys_measure_indices
        .iter()
        .map(|&mi| max_widths.get(mi).copied().unwrap_or(10.0))
        .sum();
    let available = content_width.unwrap_or(natural_total);
    let staff_scale = if natural_total > 0.0
        && content_width.is_some()
        && available > 0.0
        && !super::super::system::should_preserve_natural_final_width(
            natural_total,
            available,
            is_last_system,
        ) {
        (available - first_extra_prefix - courtesy_reserve).max(1.0) / natural_total
    } else {
        1.0
    };

    let mut justified_widths: Vec<_> = sys_measure_indices
        .iter()
        .map(|&mi| max_widths.get(mi).copied().unwrap_or(10.0) * staff_scale)
        .collect();
    if let Some((_, resolved)) = all_resolved
        .iter()
        .enumerate()
        .find(|(part_index, _)| shown_parts.contains(part_index))
    {
        let measures: Vec<_> = sys_measure_indices
            .iter()
            .map(|&mi| &resolved[mi])
            .collect();
        super::super::space_requests::reconcile_mmr_annotation_justification(
            &measures,
            mmr_start_map,
            &mut justified_widths,
            config,
            sp,
        );
    }

    for (staff_index, flat_staff) in flat_staves.iter().enumerate() {
        let use_written = score_def.use_written.unwrap_or(false);
        let default_meter_states =
            flat_staff_meter_states(flat_staff, score, score.global.measures.len());
        let staff_key = (
            flat_staff
                .sources
                .first()
                .map_or(0, |source| source.part_index),
            flat_staff
                .sources
                .first()
                .and_then(|source| source.staff_number)
                .unwrap_or(1),
        );
        let mut virtual_resolved = Vec::new();
        let mut measure_staves = HashMap::new();
        let mut active_time = state
            .active_time
            .get(&staff_key)
            .cloned()
            .unwrap_or_else(|| {
                score
                    .global
                    .measures
                    .iter()
                    .take(m_start)
                    .filter_map(|measure| measure.time.clone())
                    .next_back()
                    .unwrap_or_default()
            });
        let mut active_key = state
            .active_key
            .get(&staff_key)
            .cloned()
            .unwrap_or_else(|| {
                score
                    .global
                    .measures
                    .iter()
                    .take(m_start)
                    .filter_map(|measure| measure.key.clone())
                    .next_back()
                    .unwrap_or_default()
            });
        let mut active_layout_staves: Option<&Vec<FlatStaff>> = None;
        let mut last_clef = state.last_clef.get(&staff_key).cloned();
        let mut active_staff_lines = state.staff_lines_for(flat_staff, score, m_start);

        if last_clef.is_none() && m_start > 0 {
            'sources: for source in &flat_staff.sources {
                let Some(part) = score.parts.get(source.part_index) else {
                    continue;
                };
                for measure_index in (0..m_start.min(part.measures.len())).rev() {
                    if let Some(clef) = part.measures[measure_index]
                        .clefs
                        .as_ref()
                        .and_then(|clefs| clefs.last())
                    {
                        last_clef = Some(clef.clone());
                        break 'sources;
                    }
                }
            }
        }
        let mut previous_condensing = state.prev_condensing.get(&staff_key).cloned();
        let prior_transposition = m_start.checked_sub(1).map(|index| {
            super::structure_flattening::flat_staff_transposition_at(
                flat_staff,
                score,
                use_written,
                index,
            )
        });
        let mut previous_display_key =
            prior_transposition.map_or_else(KeySignature::default, |(interval, flip)| {
                crate::layout::resolve::resolve_display_key(&active_key, interval, flip).0
            });

        for &measure_index in sys_measure_indices {
            if let Some((layout_staves, _)) = lc_map.get(&measure_index) {
                active_layout_staves = Some(layout_staves);
            }
            let effective_staff = active_layout_staves
                .and_then(|staves| staves.get(staff_index))
                .unwrap_or(flat_staff);
            measure_staves.insert(measure_index, effective_staff);
            let (transposition, key_fifths_flip_at) =
                super::structure_flattening::flat_staff_transposition_at(
                    effective_staff,
                    score,
                    use_written,
                    measure_index,
                );
            let mut chord_staff = effective_staff.clone();
            chord_staff.chord_symbol_transposition = super::chord_symbols::display_transposition_at(
                score,
                effective_staff,
                use_written,
                measure_index,
            );
            let global =
                score
                    .global
                    .measures
                    .get(measure_index)
                    .cloned()
                    .unwrap_or(GlobalMeasure {
                        caesura: None,
                        id: None,
                        number: None,
                        time: None,
                        key: None,
                        barline: None,
                        repeat_start: None,
                        repeat_end: None,
                        ending: None,
                        tempos: None,
                        segno: None,
                        fine: None,
                        jump: None,
                        coda: None,
                        extensions: None,
                    });
            if let Some(time) = &global.time {
                active_time = time.clone();
            }
            if let Some(key) = &global.key {
                active_key = key.clone();
            }
            let meter_state = if std::ptr::eq(effective_staff, flat_staff) {
                default_meter_states[measure_index].clone()
            } else {
                flat_staff_meter_states(effective_staff, score, score.global.measures.len())
                    .into_iter()
                    .nth(measure_index)
                    .expect("global measure has a staff-meter state")
            };
            let (mut virtual_part, condensing_mode) = build_virtual_part_measure(
                effective_staff,
                measure_index,
                score,
                !meter_state.compatible,
            );
            meter_state.apply_authored_change(&mut virtual_part);
            crate::layout::resolve::project_global_fermatas_on_staff(
                &mut virtual_part,
                &global,
                active_time.measure_beats(),
                meter_state.effective.as_ref(),
            );
            let measure_staff_lines = super::super::staff_lines::resolve_measure_staff_lines(
                &mut active_staff_lines,
                virtual_part.staff_configs.as_deref(),
            );

            let is_condensing_change = if let Some(mode) = &condensing_mode {
                let changed = previous_condensing.as_ref() != Some(mode);
                if changed {
                    let label = label_for_mode_styled(
                        mode,
                        effective_staff.sources.len() as u32,
                        previous_condensing.as_ref(),
                        LabelStyle::Orchestral,
                    );
                    if let Some(text) = label.text() {
                        let ratio = meter_state
                            .effective
                            .as_ref()
                            .map_or(1.0, |meter| meter.ratio_to_global.as_f64());
                        let position = first_sounding_position(&virtual_part, ratio);
                        virtual_part.expressions.get_or_insert_with(Vec::new).push(
                            TextExpression {
                                text: text.into(),
                                id: None,
                                text_type: crate::model::PositionedTextType::Expression,
                                frame: None,
                                position,
                                placement: Some(ExpressionPlacement::Above),
                                staff: None,
                                voice: None,
                                source_part_index: None,
                                source_expression_index: None,
                                instrument_reminder: false,
                                manual_offset: None,
                                avoid_collisions: None,
                            },
                        );
                    }
                }
                changed && previous_condensing.is_some()
            } else {
                false
            };
            previous_condensing = condensing_mode;
            append_partial_unison_label(
                &mut virtual_part,
                previous_condensing.as_ref(),
                effective_staff,
                score,
                measure_index,
                &active_time,
            );

            let has_start_clef = virtual_part.clefs.as_ref().is_some_and(|clefs| {
                clefs.iter().any(|clef| {
                    clef.position
                        .as_ref()
                        .map(|position| position.fraction.0)
                        .unwrap_or(0)
                        == 0
                })
            });
            if !has_start_clef {
                if let Some(inherited) = &last_clef {
                    let mut start_clef = inherited.clone();
                    start_clef.position = Some(RhythmicPosition { fraction: (0, 1) });
                    virtual_part
                        .clefs
                        .get_or_insert_with(Vec::new)
                        .insert(0, start_clef);
                }
            }
            if let Some(clef) = virtual_part.clefs.as_ref().and_then(|clefs| clefs.last()) {
                last_clef = Some(clef.clone());
            }
            let repeat_signature = flat_staff.sources.first().and_then(|source| {
                all_resolved
                    .get(source.part_index)
                    .and_then(|measures| measures.get(measure_index))
            });
            let repeat_clef_restatement =
                repeat_signature.is_some_and(|measure| measure.repeat_clef_restatement);
            if repeat_clef_restatement {
                repeat_signatures::restate_clef(&mut virtual_part);
            }

            let (display_key, diatonic_adjustment) = crate::layout::resolve::resolve_display_key(
                &active_key,
                transposition,
                key_fifths_flip_at,
            );
            let barlines = crate::layout::resolve::measure_barline_context(
                &score.global.measures,
                measure_index,
            );
            virtual_resolved.push(ResolvedMeasure {
                system_end: Default::default(),
                use_beams: super::super::support_flags::engraving_flags(score).0,
                index: measure_index,
                chord_symbols: super::chord_symbols::visible_global_chord_symbols(
                    score,
                    measure_index,
                    &chord_staff,
                ),
                global,
                part: virtual_part,
                measure_repeat_covered: effective_staff.sources.iter().any(|source| {
                    score.parts.get(source.part_index).is_some_and(|part| {
                        crate::layout::resolve::measure_is_covered_by_repeat(
                            &part.measures,
                            measure_index,
                        )
                    })
                }),
                next_has_repeat_start: barlines.next_has_repeat_start,
                next_has_key_change_repeat: barlines.next_has_key_change_repeat,
                trailing_barline_fallback: barlines.trailing_barline_fallback,
                prev_barline_type: barlines.prev_barline_type,
                prev_has_repeat_end: barlines.prev_has_repeat_end,
                active_time: active_time.clone(),
                active_key: display_key.clone(),
                repeat_key_restatement_from: repeat_signature
                    .and_then(|measure| measure.repeat_key_restatement_from.clone()),
                repeat_time_restatement: repeat_signature
                    .and_then(|measure| measure.repeat_time_restatement.clone()),
                repeat_clef_restatement,
                repeat_ending_brackets: repeat_signature
                    .is_some_and(|measure| measure.repeat_ending_brackets),
                prev_key: previous_display_key.clone(),
                tie_continuation_ids: Vec::new(),
                spanning_beams: Vec::new(),
                repeat_glissandos: effective_staff
                    .sources
                    .iter()
                    .flat_map(|source| {
                        super::super::glissando::resolve_repeat_glissandos(
                            score,
                            source.part_index,
                            measure_index,
                        )
                    })
                    .collect(),
                active_staff_lines: measure_staff_lines,
                transposition,
                written_diatonic_adjustment: diatonic_adjustment,
                condensing_change: is_condensing_change,
                kit: effective_staff
                    .sources
                    .first()
                    .and_then(|source| score.parts.get(source.part_index))
                    .and_then(|part| part.kit.clone()),
                staff_has_lyrics: effective_staff.sources.iter().any(|source| {
                    score.parts.get(source.part_index).is_some_and(|part| {
                        crate::layout::resolve::part_staff_has_lyrics(
                            part,
                            source.staff_number.unwrap_or(1),
                        )
                    })
                }),
                effective_staff_meter: meter_state.effective,
            });
            previous_display_key = display_key;
        }

        crate::layout::resolve::mark_next_key_restatement_boundaries(&mut virtual_resolved);
        if let Some(last) = virtual_resolved.last_mut() {
            if let Some(end) = system_ends[staff_index].as_ref() {
                last.system_end = end.system_end.clone();
            }
        }
        attach_system_spanning_beams(&mut virtual_resolved, all_resolved, &flat_staff.sources);
        let staff_ottavas = resolve_all_ottavas(&virtual_resolved);
        let mut system_x = margin_left;
        let mut measure_layouts = Vec::new();
        state.active_time.insert(staff_key, active_time.clone());
        state.active_key.insert(staff_key, active_key.clone());
        state
            .active_staff_lines
            .insert(staff_key, active_staff_lines);
        if let Some(clef) = last_clef {
            state.last_clef.insert(staff_key, clef);
        }
        if let Some(mode) = previous_condensing {
            state.prev_condensing.insert(staff_key, mode);
        }

        for (local_index, measure) in virtual_resolved.iter().enumerate() {
            let measure_index = sys_measure_indices[local_index];
            let forced_width = justified_widths[local_index]
                + if local_index == 0 {
                    first_extra_prefix
                } else {
                    0.0
                }
                + crate::layout::courtesy_signatures::clef_slot_width(measure, sp);
            let forced_prefix = max_prefixes.get(local_index).copied();
            let retention_key = cache.as_ref().and_then(|_| {
                (flat_staff.sources.len() == 1
                    && lc_map.is_empty()
                    && measure.effective_staff_meter.is_none())
                .then(|| {
                    (
                        3_000_000 + measure_index * 1000 + staff_index,
                        explicit_measure_layout_hash(
                            measure,
                            forced_width,
                            &merged_spacings[local_index],
                            forced_prefix.unwrap_or_default(),
                            &staff_ottavas,
                            config.time_signature_settings,
                            common_shortest_beats,
                            local_index == 0,
                        ),
                    )
                })
            });
            let cached = retention_key.and_then(|(key, hash)| {
                cache
                    .as_ref()
                    .and_then(|cache| cache.get_full_layout(key, hash))
            });
            let mut layout = if let Some(cached) = cached {
                MeasureLayout {
                    x: 0.0,
                    width: cached.width,
                    resolved: measure.clone(),
                    voice_layouts: cached.voice_layouts,
                    prefix_width: cached.prefix_width,
                    first_onset_padding: cached.first_onset_padding,
                    time_signature_x_offset: cached.time_signature_x_offset,
                    trailing_barline_extra:
                        super::super::render_barlines::trailing_barline_extra_width(
                            measure, config, sp,
                        ),
                    mid_clef_changes: cached.mid_clef_changes,
                    multimeasure_rest_count: None,
                    multimeasure_rest_label: None,
                    part_index: 0,
                    is_first_on_system: false,
                    show_system_objects: true,
                    is_first_staff: true,
                    is_last_staff: true,
                }
            } else {
                let layout = layout_measure_with_shared_spacing(
                    measure,
                    sp,
                    if retention_key.is_some() {
                        0.0
                    } else {
                        system_x
                    },
                    config,
                    Some(forced_width),
                    &staff_ottavas,
                    common_shortest_beats,
                    &merged_spacings[local_index],
                    forced_prefix,
                    &[],
                    local_index == 0,
                );
                if let (Some(cache), Some((key, hash))) = (cache.as_deref_mut(), retention_key) {
                    cache.set_full_layout(
                        key,
                        hash,
                        layout.width,
                        &layout.voice_layouts,
                        layout.prefix_width,
                        layout.first_onset_padding,
                        layout.time_signature_x_offset,
                        &layout.mid_clef_changes,
                    );
                }
                layout
            };
            if retention_key.is_some() {
                layout.translate_x(system_x);
            }
            system_x += layout.width;
            layout.part_index = measure_staves[&measure_index]
                .sources
                .first()
                .map_or(0, |source| source.part_index);
            layout.is_first_on_system = local_index == 0;
            layout.show_system_objects = system_object_staves.contains(&staff_index);
            layout.is_first_staff = staff_index == 0;
            layout.is_last_staff = staff_index + 1 == flat_staves.len();
            if let Some(&count) = mmr_start_map.get(&measure_index) {
                layout.multimeasure_rest_count = Some(count);
                layout.multimeasure_rest_label = mmr_label_map.get(&measure_index).cloned();
            }
            measure_layouts.push(layout);
        }
        all_staff_layouts.push(measure_layouts);
        all_measure_staves.push(measure_staves);
    }

    let visual_staves = flat_staves
        .iter()
        .map(|staff| {
            let part_index = staff.sources.first().map_or(0, |source| source.part_index);
            let staff_number = staff
                .sources
                .first()
                .and_then(|source| source.staff_number)
                .unwrap_or(1);
            (part_index, staff_number)
        })
        .collect::<Vec<_>>();
    fix_cross_staff_note_positions(&mut all_staff_layouts, &visual_staves, sp, config);
    ExplicitSystemLayouts {
        layouts: all_staff_layouts,
        measure_staves: all_measure_staves,
    }
}
