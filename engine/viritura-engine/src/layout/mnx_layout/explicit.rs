// File-private to the `mnx_layout` folder module.
// Imports mirror the original `mnx_layout.rs` top block, adjusted for the
// extra folder hop (super::super::… to reach the `layout` module).

#![allow(unused_imports)]

use super::super::cache::{self, measure_content_hash};
use super::super::condensing::{
    analyze_merge_mode, find_partial_unison_onset_beat, find_unison_onset_beat,
    label_for_mode_styled, LabelStyle, MergeMode,
};
use super::super::config::LayoutConfig;
use super::super::full_score::{
    compute_system_object_staves, layout_full_score, FlatSource, FlatStaff, GroupRange,
};
use super::super::measure::*;
use super::super::page::*;
use super::super::page::{render_page_numbers, render_title_block, title_block_height};
use super::super::render_barlines::render_barline_connector;
use super::super::resolve::*;
use super::super::spacing::LogSpacing;
use super::super::spacing::*;
use super::super::system::*;
use super::super::types::*;
use super::super::{
    compute_above_staff_extra, compute_below_staff_extra_from_layouts, render_system_contents,
};
use crate::model::*;
use crate::render::*;
use std::collections::hash_map::DefaultHasher;
use std::collections::{HashMap, HashSet};
use std::hash::{Hash, Hasher};
use std::sync::Arc;

use super::super::text_frames::{append_text_frames_by_bounds, layout_full_score_with_frames};
use super::auto_flow::layout_auto_flow_mnx_score;
use super::explicit_pagination::{paginate_explicit_pages, ExplicitPagination};
use super::explicit_staff_retention::{render_system_staves_and_contents, ExplicitStaffRetention};
use super::explicit_system_breaks::{expand_oversized_systems_explicit, SystemLayoutChanges};
use super::explicit_system_layouts::{
    explicit_system_horizontal_geometry, prepare_explicit_system, ExplicitSystemCtx,
    ExplicitSystemLayouts, PersistentStaffState,
};
use super::explicit_system_sizing::ExplicitSystemSize;
use super::explicit_widths::compute_explicit_max_widths;
use super::instrument_labels::{explicit_label_margins, policy_for_system, render_staff_labels};
use super::page_turn_planning::single_source_part_index;
use super::shared::*;
use super::system_connectors::{
    render_system_connectors, render_system_start_barline, SystemConnectorPlacement,
};

/// Render the page-1 title block, the part-score instrument name, and page
/// numbers on pages 2+. No-op when `config.page_width` is `None` (galley mode).
fn render_explicit_chrome(
    dl: &mut DisplayList,
    score: &Score,
    part_score_name: Option<&str>,
    config: &LayoutConfig,
    sp: f64,
    page_w: f64,
    pages: &[PageLayout],
) {
    if config.page_width.is_none() {
        return;
    }
    let title_y = config.page_margin_top * sp;
    let metadata = score.metadata();
    dl.extend_page_furniture(render_title_block(metadata, config, title_y, page_w));

    if let Some(label) = part_score_name {
        render_part_score_name(dl, label, config, page_w);
    }

    render_page_numbers(dl, pages, config, page_w);
    dl.extend_page_furniture(render_first_page_copyright(metadata, config, page_w, pages));
}

/// Capture one system's layout-debug snapshot for the explicit-pages path.
/// Mirrors the auto-flow debug capture in `compute_system_extras`; kept as a
/// separate helper because the explicit path has per-system access to
/// `all_staff_layouts` only inside the main loop.
#[allow(clippy::too_many_arguments)] // pipeline boundary ΓÇö all inputs are required
fn build_explicit_system_debug(
    sys_idx: usize,
    all_staff_layouts: &[Vec<MeasureLayout>],
    staff_y_offsets: &[f64],
    sys_pair_dbg: Vec<crate::render::StaffPairDebug>,
    pages: &[PageLayout],
    max_widths: &[f64],
    margin_left: f64,
    staff_height: f64,
    sp: f64,
    config: &LayoutConfig,
    size: &ExplicitSystemSize,
) -> crate::render::SystemDebug {
    use super::super::debug;
    let top_staff = all_staff_layouts
        .first()
        .map(|s| s.as_slice())
        .unwrap_or(&[]);
    let bottom_staff = all_staff_layouts
        .last()
        .map(|s| s.as_slice())
        .unwrap_or(&[]);
    let above_b = debug::above_breakdown(top_staff, sp, config.stem_length);
    let below_b = debug::below_breakdown(bottom_staff, sp, config.stem_length);
    let above_extra = size.above;
    let below_extra = size.below;
    let staff_top_y = staff_y_offsets[0];
    let bottom_staff_y = *staff_y_offsets.last().unwrap_or(&staff_top_y);
    let staff_bottom_y = bottom_staff_y + staff_height;
    let x_start = top_staff.first().map_or(margin_left, |ml| ml.x);
    let x_end = top_staff.last().map_or(x_start, |ml| ml.x + ml.width);
    crate::render::SystemDebug {
        index: sys_idx,
        page_index: debug::page_for_system(pages, sys_idx),
        bbox_top_y: staff_top_y - above_extra,
        staff_top_y,
        staff_bottom_y,
        bbox_bottom_y: staff_bottom_y + below_extra,
        x_start,
        x_end,
        above_extra,
        above_breakdown: above_b,
        below_extra,
        below_breakdown: below_b,
        measure_extremes: debug::measure_extremes(top_staff, sp, config.stem_length),
        staff_pairs: sys_pair_dbg,
        measure_spacings: debug::measure_spacings(top_staff, |idx| max_widths.get(idx).copied()),
        inter_system_gap_to_next: None,
    }
}

/// Render one system for the explicit-pages path: empty-system fallback,
/// Phase 1 measure layout build, Phase 2 content-aware staff Y placement,
/// debug capture, Phase 3 staff lines + contents + slur capture, inter-staff
/// barlines, system-start barline, group brackets/braces, staff labels.
#[allow(clippy::too_many_arguments)] // pipeline boundary ΓÇö all inputs are required
fn render_explicit_system(
    dl: &mut DisplayList,
    ctx: &ExplicitSystemCtx<'_>,
    sys_idx: usize,
    flat_staves: &[FlatStaff],
    group_ranges: &[GroupRange],
    m_start: usize,
    m_end: usize,
    system_y_base: f64,
    j_gap: f64,
    min_clearance: f64,
    lc_map: &HashMap<usize, (Vec<FlatStaff>, Vec<GroupRange>)>,
    prepared: ExplicitSystemLayouts<'_>,
    size: &ExplicitSystemSize,
    persistent_state: &PersistentStaffState,
    dbg_systems: &mut Vec<crate::render::SystemDebug>,
    slur_bounds: &mut HashMap<(usize, usize, usize), super::super::slurs::SystemSlurBounds>,
    global_slur_events: &mut Vec<super::super::slurs::GlobalSlurEvent>,
    global_tie_notes: &mut Vec<super::super::ties::GlobalTieNote>,
    retention: Option<&mut ExplicitStaffRetention<'_>>,
) {
    let sp = ctx.sp;
    let staff_height = ctx.staff_height;
    let (margin_left, content_width, label_margin) =
        explicit_system_horizontal_geometry(ctx, sys_idx);
    let system_count = ctx.system_count;

    // Initial naive staff Y offsets (overwritten by Phase 2 in the non-empty
    // branch; needed up-front so brackets/labels in this scope see the same
    // positions the staff lines actually render at).
    let mut staff_y_offsets = Vec::new();
    let mut y = system_y_base;
    for (i, _staff) in flat_staves.iter().enumerate() {
        if i > 0 {
            y += j_gap;
        }
        staff_y_offsets.push(y);
        y += staff_height;
    }

    let sys_measure_indices: Vec<usize> = (m_start..m_end)
        .filter(|mi| !ctx.mmr_skip_measures.contains(mi))
        .collect();

    super::cutaways::record_warnings(dl, flat_staves, &prepared.layouts);
    let start_barline_runs = super::cutaways::start_barline_runs(&prepared.layouts);
    let mut staff_extents = Vec::new();
    if sys_measure_indices.is_empty() {
        // No measures ΓÇö draw empty staff lines with default width
        let default_width = content_width.unwrap_or(30.0 * sp);
        let sys_x_end = margin_left + default_width;
        super::system_connectors::render_empty_system_staff_lines(
            persistent_state,
            dl,
            flat_staves,
            &staff_y_offsets,
            margin_left..sys_x_end,
            ctx.config,
            ctx.score,
            m_start,
        );
    } else {
        let ExplicitSystemLayouts {
            layouts: all_staff_layouts,
            measure_staves,
        } = prepared;

        // Clef-change set scoped to the staves shown in THIS system (not the
        // whole score), so an individual-part layout never reserves a leading-
        // clef gap for another part's clef change. Used for both the per-staff
        // contents and the inter-staff connectors below.
        let clef_change_measures =
            super::super::render_measure::clef_change_measure_set_from_layouts(&all_staff_layouts);

        // ΓöÇΓöÇ Phase 2: Compute dynamic staff Y offsets based on content ΓöÇΓöÇ
        // Re-assigns the staff_y_offsets so brackets/labels (which run in
        // the outer scope) match the actual staff-line positions.
        //
        let staff_layout_view: Vec<Vec<&MeasureLayout>> = all_staff_layouts
            .iter()
            .map(|measures| measures.iter().collect())
            .collect();
        let StaffYPlacement {
            offsets: new_offsets,
            pair_debug: sys_pair_dbg,
            number_staff_y: _,
        } = compute_staff_y_offsets_for_system(
            &staff_layout_view,
            flat_staves,
            group_ranges,
            system_y_base,
            j_gap,
            min_clearance,
            sp,
            staff_height,
            ctx.config,
            false,
            ctx.score,
        );
        staff_y_offsets = new_offsets;

        if ctx.config.emit_layout_debug {
            dbg_systems.push(build_explicit_system_debug(
                sys_idx,
                &all_staff_layouts,
                &staff_y_offsets,
                sys_pair_dbg,
                ctx.pages,
                ctx.max_widths,
                margin_left,
                staff_height,
                sp,
                ctx.config,
                size,
            ));
        }

        // ΓöÇΓöÇ Phase 3: render staff lines + per-staff contents + slur capture ΓöÇΓöÇ
        // Next-system courtesy clef per staff. In this layout path the next
        // system starts at measure index `m_end`, so look there directly.
        let next_sys_clef_per_staff =
            super::system_connectors::next_system_clefs(flat_staves, ctx.score, m_end);
        render_system_staves_and_contents(
            dl,
            &all_staff_layouts,
            flat_staves,
            &measure_staves,
            &staff_y_offsets,
            &next_sys_clef_per_staff,
            ctx.score,
            ctx.lyric_line_order,
            margin_left,
            sp,
            ctx.config,
            sys_idx,
            system_count,
            false,
            sys_idx,
            slur_bounds,
            global_slur_events,
            global_tie_notes,
            &clef_change_measures,
            None,
            group_ranges,
            if lc_map.is_empty() { retention } else { None },
        );

        render_system_connectors(
            dl,
            ctx.config,
            &all_staff_layouts,
            group_ranges,
            &staff_y_offsets,
            &clef_change_measures,
            SystemConnectorPlacement {
                sys_idx,
                system_count,
                staff_height,
                sp,
                globals: &ctx.score.global.measures,
            },
        );
        staff_extents = crate::layout::tablature::system_staff_extents(
            &all_staff_layouts,
            &staff_y_offsets,
            staff_height,
            ctx.config,
            ctx.score,
        );
    }

    render_system_start_barline(
        dl,
        start_barline_runs,
        &staff_y_offsets,
        &staff_extents,
        staff_height,
        margin_left,
        ctx.barline_w,
    );

    let active_groups =
        super::instrument_labels::active_groups_at(group_ranges, ctx.score, m_start);
    let active_labels = super::instrument_labels::active_staves_at(flat_staves, ctx.score, m_start);
    let name_policy = policy_for_system(ctx.score_def.instrument_name_display.as_ref(), sys_idx);
    let label_x = ctx.base_margin_l + label_margin - 2.0 * sp;

    // Group brackets, braces, and labels.
    render_group_brackets_and_braces(
        dl,
        &active_labels,
        &active_groups,
        &staff_y_offsets,
        &staff_extents,
        margin_left,
        label_x,
        staff_height,
        sp,
        ctx.config,
        sys_idx == 0,
        name_policy,
    );

    render_staff_labels(
        dl,
        &active_labels,
        &active_groups,
        &staff_y_offsets,
        &staff_extents,
        label_x,
        staff_height,
        sp,
        sys_idx,
        name_policy,
        ctx.config
            .text_styles
            .resolve(crate::layout::text_styles::TextRole::StaffLabel),
    );
}

#[allow(clippy::too_many_lines)] // cached MNX score layout; cohesive pipeline stage
pub(super) fn layout_with_mnx_scores_unrecorded(
    score: &Score,
    config: &LayoutConfig,
    score_index: usize,
    mut cache: Option<&mut cache::LayoutCache>,
) -> DisplayList {
    // P1: consume the patch-side dirty range up-front so the cache invariant
    // "after any cached layout pass `pending_dirty_range` is `None`" holds
    // regardless of which sub-path runs (auto-flow, explicit pages, fallback).
    // The value is then threaded into `layout_auto_flow_mnx_score` below — the
    // explicit-pages branch ignores it (Phase A/B do not scope explicit pages).
    let mut dirty_region = cache
        .as_deref_mut()
        .and_then(|c| c.take_pending_dirty_region());
    let score_changes = cache
        .as_deref_mut()
        .and_then(|c| c.take_pending_score_changes());

    // Apply the document's `_x.viritura` overrides (text styles, placement,
    // time signature style) over the engine defaults. `layout_score_cached`
    // does this for the single-part path; this is the equivalent chokepoint
    // for the MNX multi-part path, and it must happen before the fallbacks
    // below so a score without explicit layouts still picks the overrides up.
    let context = crate::layout::orchestration::mnx_layout_context(score, score_index);
    let merged_config =
        crate::layout::orchestration::config_with_document_overrides(score, config, context);
    let mut merged_config = merged_config;
    if let Some(settings) = score
        .scores
        .get(score_index)
        .and_then(|view| view.bar_numbers.as_ref())
    {
        merged_config
            .get_or_insert_with(|| config.clone())
            .bar_numbers
            .overlay(settings);
    }
    let config = merged_config.as_ref().unwrap_or(config);

    // Fall back to regular layout if no layouts/scores defined
    if score.layouts.is_empty() || score.scores.is_empty() {
        return layout_full_score_with_frames(score, config, score_index);
    }
    let score_def = match score.scores.get(score_index) {
        Some(sd) => sd,
        None => return layout_full_score(score, config),
    };
    let mut effective_score_def = score_def.clone();
    effective_score_def.instrument_name_display =
        score.instrument_name_display_for_score(score_index);
    let score_def = &effective_score_def;

    let sp = config.sp;
    let staff_height = 4.0 * sp;
    let inter_staff_gap = 5.0 * sp;
    let inter_group_gap = 7.0 * sp;
    let barline_w = config.barline_width * sp;

    let (setup, same_identity) = super::score_setup::prepare(
        score,
        score_index,
        config.page_width.is_some(),
        score_changes.as_ref(),
        &mut dirty_region,
        cache.as_deref_mut(),
    );
    let skip_measures = &setup.mmr_skip;
    let mmr_start_map = &setup.mmr_start;
    let mmr_label_map = &setup.mmr_labels;
    let reuse_ottavas = same_identity
        && score_changes
            .as_ref()
            .is_some_and(|changes| !changes.ottavas);
    let reuse_lyrics = same_identity
        && score_changes
            .as_ref()
            .is_some_and(|changes| !changes.lyrics);

    // When no explicit pages/systems or staff-count changes, retain auto-flow.
    if setup.auto_flow {
        let Some(auto) = setup.auto.as_ref() else {
            if let Some(cache) = cache.as_deref_mut() {
                cache.score_setup = Some(Arc::clone(&setup));
            }
            let mut dl = DisplayList::new(0.0, 0.0);
            dl.set_parts(score, 0..score.parts.len());
            return dl.with_raised_text_frames();
        };
        let need_mmr = !score_def.multimeasure_rests.is_empty()
            || (score.parts.len() > 1 && single_source_part_index(&auto.staves).is_some());
        let auto_config = if need_mmr && !config.multimeasure_rests {
            let mut adjusted = config.clone();
            adjusted.multimeasure_rests = true;
            Some(adjusted)
        } else {
            None
        };
        let auto_config = auto_config.as_ref().unwrap_or(config);

        let use_written = score_def.use_written.unwrap_or(false);
        let part_score_name = auto.part_score_name.as_deref();
        let reuse_timeline = same_identity
            && score_changes
                .as_ref()
                .is_some_and(|changes| !changes.instrument_timeline);
        let reuse_repeat = same_identity
            && score_changes
                .as_ref()
                .is_some_and(|changes| !changes.repeat_glissandos);
        if let Some(cache) = cache.as_deref_mut() {
            cache.check_score_config(auto_config, reuse_timeline, reuse_repeat, reuse_ottavas);
            cache.score_setup = Some(Arc::clone(&setup));
            cache.lyric_dependency(score, &setup, reuse_lyrics);
        }
        let mut dl = layout_auto_flow_mnx_score(
            score,
            auto_config,
            &auto.staves,
            &auto.groups,
            mmr_start_map,
            skip_measures,
            mmr_label_map,
            use_written,
            config
                .page_width
                .map_or(&[], |_| score_def.layout_breaks.as_slice()),
            score_def.instrument_name_display.as_ref(),
            part_score_name,
            &score_def.text_frames,
            dirty_region,
            reuse_timeline,
            reuse_repeat,
            cache.as_deref_mut(),
        );

        // Add instrument name header in top-left for part scores
        if config.page_width.is_some() {
            if let Some(label) = part_score_name {
                let w = dl.width;
                // Render into a temporary segment so the same commands can be
                // folded into any pending patch-frame overlay (keeping the
                // delta reconstruction byte-identical to this full layout).
                let mut name_seg = DisplayList::new(w, dl.height);
                render_part_score_name(&mut name_seg, label, config, w);
                if let Some(c) = cache.as_deref_mut() {
                    c.fold_into_pending_overlay(name_seg.clone());
                }
                dl.append(name_seg);
            }
        }

        return dl.with_raised_text_frames();
    }

    // Explicit staff layouts cannot use retained Horizon chunk seams.
    let explicit_config = LayoutConfig {
        horizon_chunk_width: None,
        ..config.clone()
    };
    let config = &explicit_config;
    let mut forced_page_starts = setup.forced_page_starts.clone();
    // Resolve system measure ranges + per-system flat staves + layout-change maps.
    let measure_count = score.global.measures.len();
    let (mut system_measure_ranges, mut system_flat_staves, mut system_layout_changes) =
        if let Some(regions) = setup.instrument_regions.clone() {
            forced_page_starts = regions.page_starts;
            let changes = vec![HashMap::new(); regions.ranges.len()];
            (regions.ranges, regions.staves, changes)
        } else {
            let authored = setup
                .authored
                .as_ref()
                .expect("authored systems have setup");
            (
                authored.ranges.clone(),
                authored.staves.clone(),
                authored.layout_changes.clone(),
            )
        };

    if score_def.instrument_name_display.is_none() && setup.needs_label_fallback() {
        for (staves, groups) in system_flat_staves.iter_mut().chain(
            system_layout_changes
                .iter_mut()
                .flat_map(|changes| changes.values_mut()),
        ) {
            super::instrument_labels::complete_default_labels(staves, groups, score);
        }
    }

    let label_style = config
        .text_styles
        .resolve(crate::layout::text_styles::TextRole::StaffLabel);
    let (first_label_margin, subsequent_label_margin) = explicit_label_margins(
        &system_flat_staves,
        score_def.instrument_name_display.as_ref(),
        sp,
        label_style,
        score,
        &setup.label_change_indices(score),
    );
    // When laid out into pages, use the configured page margins; the
    // editor-only `config.margin_*` values are smaller and intended for
    // the unpaged scrolling view. Without this, the explicit-pages path
    // would clip content beyond the right page edge and ignore the
    // user-visible page margins (the condensed/parts paths already do
    // this via `base_margin_l`/`base_margin_r`).
    let (margin_l_sp, base_margin_r_sp) = config.horizontal_margins_sp();
    let base_margin_l = margin_l_sp * sp;
    let max_margin_left = base_margin_l + first_label_margin.max(subsequent_label_margin);
    let margin_top = if config.page_width.is_some() {
        config.page_margin_top * sp
    } else {
        config.margin_top * sp
    };

    // First-system indent for a single-part paged layout, mirroring the
    // auto-flow path: when system 0 draws every staff from the same part (an
    // extracted part book, not a full score), indent it ~one staff height to
    // signal the start of the music. Full scores get this cue from their
    // instrument-name gutter, so they are not indented. Paged mode only.
    let first_system_indent = super::instrument_labels::first_indent(config, &system_flat_staves);

    // Compute natural measure widths per part
    let all_resolved: Vec<Vec<ResolvedMeasure>> = (0..score.parts.len())
        .map(|i| {
            let mut resolved = resolve_measures(score, i);
            super::cutaways::mark_authored_reentries(&mut resolved, score.parts[i].staves <= 1);
            resolved
        })
        .collect();
    let all_resolved_ottavas: Vec<Vec<ResolvedOttavaRange>> = all_resolved
        .iter()
        .map(|resolved| resolve_all_ottavas(resolved))
        .collect();

    // The set of part indices actually displayed in this score's systems. Width
    // and log-spacing must consider ONLY these parts — a part view (a lone
    // instrument) must be spaced for its own notes, not the cross-part maximum
    // over every instrument in the document. The auto-flow path is implicitly
    // scoped this way (it resolves only the layout's staves); here all parts are
    // resolved up front, so the shown set is filtered explicitly.
    let shown_parts: HashSet<usize> = system_flat_staves
        .iter()
        .flat_map(|(staves, _)| staves.iter())
        .chain(
            system_layout_changes
                .iter()
                .flat_map(|changes| changes.values())
                .flat_map(|(staves, _)| staves.iter()),
        )
        .flat_map(|fs| fs.sources.iter())
        .map(|src| src.part_index)
        .collect();

    // Detect common shortest duration for logarithmic spacing (shown parts only,
    // matching the auto-flow path's per-staff scope).
    let common_shortest_beats = common_shortest_across_staves(
        all_resolved
            .iter()
            .enumerate()
            .filter(|(pi, _)| shown_parts.contains(pi))
            .map(|(_, resolved)| resolved.as_slice()),
    );

    // Compute max width per measure across the SHOWN parts (cache-aware).
    let max_widths = compute_explicit_max_widths(
        config,
        sp,
        measure_count,
        &all_resolved,
        &all_resolved_ottavas,
        common_shortest_beats,
        mmr_start_map,
        skip_measures,
        &shown_parts,
        cache.as_deref_mut(),
    );
    if let Some(cache) = cache.as_deref_mut() {
        cache.score_setup = Some(Arc::clone(&setup));
        cache.lyric_dependency(score, &setup, reuse_lyrics);
    }

    let first_content_width = config
        .page_width
        .map(|pw| pw - base_margin_l - first_label_margin - base_margin_r_sp * sp);
    let subsequent_content_width = config
        .page_width
        .map(|pw| pw - base_margin_l - subsequent_label_margin - base_margin_r_sp * sp);

    // Sub-break systems whose natural width exceeds available content width.
    if let (Some(first_width), Some(subsequent_width)) =
        (first_content_width, subsequent_content_width)
    {
        let expanded_system_starts = expand_oversized_systems_explicit(
            first_width,
            subsequent_width,
            &max_widths,
            skip_measures,
            &mut system_measure_ranges,
            &mut system_flat_staves,
            &mut system_layout_changes,
        );
        forced_page_starts = forced_page_starts
            .into_iter()
            .filter_map(|index| expanded_system_starts.get(index).copied())
            .collect();
    }

    let inter_system_gap = 10.0 * sp;
    if config.page_width.is_some() && !score_def.auto_hide_empty_parts.is_empty() {
        let policy = super::empty_staves::EmptyStaves::new(score, score_def);
        for (index, &(start, end)) in system_measure_ranges.iter().enumerate() {
            let (staves, groups) = &mut system_flat_staves[index];
            policy.prune(
                staves,
                groups,
                &mut system_layout_changes[index],
                start..end,
                index == 0,
            );
        }
    }
    let shown: HashSet<usize> = system_flat_staves
        .iter()
        .flat_map(|(staves, _)| staves.iter())
        .chain(
            system_layout_changes
                .iter()
                .flat_map(|changes| changes.values())
                .flat_map(|(staves, _)| staves.iter()),
        )
        .flat_map(|staff| staff.sources.iter().map(|source| source.part_index))
        .collect();
    let part_score_name = resolve_part_score_name(
        score_def,
        &score.parts,
        &shown.into_iter().collect::<Vec<_>>(),
    );
    let system_count = system_measure_ranges.len();
    let lyric_line_order = score
        .global
        .lyrics
        .as_ref()
        .map(|lyrics| lyrics.line_order.as_slice());
    let sys_ctx = ExplicitSystemCtx {
        score,
        score_def,
        config,
        sp,
        staff_height,
        barline_w,
        base_margin_l,
        base_margin_r: base_margin_r_sp * sp,
        first_label_margin,
        subsequent_label_margin,
        first_system_indent,
        system_count,
        common_shortest_beats,
        lyric_line_order,
        all_resolved: &all_resolved,
        max_widths: &max_widths,
        mmr_start_map,
        mmr_skip_measures: skip_measures,
        mmr_label_map,
        pages: &[],
    };
    let mut persistent_state = PersistentStaffState::default();
    let mut prepared_systems = Vec::with_capacity(system_count);
    let mut system_sizes = Vec::with_capacity(system_count);
    // Prune before measuring system heights, independently of hide-empty's
    // first-system and keep-visible options.
    let collapsed = super::cutaways::collapse_empty_system_rows(
        &mut system_flat_staves,
        &system_measure_ranges,
        system_layout_changes
            .iter()
            .map(|changes| !changes.is_empty()),
        !mmr_start_map.is_empty(),
        config,
        score,
    );
    for (index, ((staves, groups), &(start, end))) in system_flat_staves
        .iter()
        .zip(&system_measure_ranges)
        .enumerate()
    {
        for &key in &collapsed[index] {
            persistent_state.forget(key);
        }
        let prepared = prepare_explicit_system(
            &sys_ctx,
            index,
            staves,
            groups,
            start,
            end,
            &system_layout_changes[index],
            &mut persistent_state,
            cache.as_deref_mut(),
        );
        system_sizes.push(ExplicitSystemSize::measure(
            &prepared.layouts,
            staves,
            groups,
            config,
            score,
        ));
        prepared_systems.push((prepared, persistent_state.clone()));
    }
    let ExplicitPagination {
        page_w,
        total_height,
        pages,
        system_y_positions,
        justified_gaps,
        intra_clearances,
    } = paginate_explicit_pages(
        score,
        config,
        sp,
        staff_height,
        margin_top,
        max_margin_left,
        base_margin_r_sp,
        inter_group_gap,
        inter_staff_gap,
        inter_system_gap,
        &system_measure_ranges,
        &system_flat_staves,
        &system_sizes,
        &forced_page_starts,
        part_score_name.as_deref(),
    );

    let mut dl = DisplayList::new(page_w, total_height);
    dl.set_parts(score, 0..score.parts.len());

    render_explicit_chrome(
        &mut dl,
        score,
        part_score_name.as_deref(),
        config,
        sp,
        page_w,
        &pages,
    );

    // Debug capture for the explicit-pages/systems path. Each entry is built
    // inside the system loop (where we have access to per-system content) and
    // assembled into `LayoutDebugInfo` after the loop.
    let mut dbg_systems: Vec<crate::render::SystemDebug> = Vec::new();

    let mut staff_retention = if config.emit_layout_debug || !config.staff_cutaways.is_empty() {
        None
    } else {
        cache.as_deref_mut().map(|cache| {
            if !reuse_ottavas {
                cache.forget_paged_ottava_dependency();
            }
            ExplicitStaffRetention::new(cache, score, &setup)
        })
    };

    // Accumulators for the cross-system slur post-pass (explicit-pages path).
    let mut global_slur_events: Vec<super::super::slurs::GlobalSlurEvent> = Vec::new();
    let mut global_tie_notes: Vec<super::super::ties::GlobalTieNote> = Vec::new();
    let mut slur_bounds: HashMap<(usize, usize, usize), super::super::slurs::SystemSlurBounds> =
        HashMap::new();

    let sys_ctx = ExplicitSystemCtx {
        pages: &pages,
        ..sys_ctx
    };

    for (sys_idx, (((flat_staves, group_ranges), &(m_start, m_end)), (prepared, state))) in
        system_flat_staves
            .iter()
            .zip(system_measure_ranges.iter())
            .zip(prepared_systems)
            .enumerate()
    {
        render_explicit_system(
            &mut dl,
            &sys_ctx,
            sys_idx,
            flat_staves,
            group_ranges,
            m_start,
            m_end,
            system_y_positions[sys_idx],
            justified_gaps[sys_idx],
            intra_clearances[sys_idx],
            &system_layout_changes[sys_idx],
            prepared,
            &system_sizes[sys_idx],
            &state,
            &mut dbg_systems,
            &mut slur_bounds,
            &mut global_slur_events,
            &mut global_tie_notes,
            staff_retention.as_mut(),
        );
    }
    if let (Some(cache), Some(retention)) = (cache, staff_retention) {
        retention.finish(cache);
    }

    super::super::cross_system::render_cross_system_curves(
        &mut dl,
        &global_tie_notes,
        &global_slur_events,
        &slur_bounds,
        sp,
        config,
        false,
    );
    let staff_routes: Vec<_> = system_flat_staves
        .iter()
        .enumerate()
        .flat_map(|(system_index, (staves, _))| {
            staves
                .iter()
                .enumerate()
                .flat_map(move |(bounds_staff_index, staff)| {
                    staff.sources.iter().map(move |source| {
                        super::super::cross_system::LayoutStaffRoute {
                            system_index,
                            part_index: source.part_index,
                            staff_number: source.staff_number.unwrap_or(1),
                            bounds_staff_index,
                        }
                    })
                })
        })
        .collect();
    super::super::cross_system::render_routed_staff_spanner_continuations(
        &mut dl,
        score,
        &staff_routes,
        sp,
        config,
    );

    dl.pages = pages;

    if config.emit_layout_debug && !dbg_systems.is_empty() {
        super::super::debug::link_inter_system_gaps(&mut dbg_systems, sp);
        dl.layout_debug = Some(crate::render::LayoutDebugInfo {
            pagination: None,
            systems: dbg_systems,
            sp,
            staff_height,
            min_note_spacing: config.min_note_spacing * sp,
            shortest_duration_space: config.shortest_duration_space * sp,
            spacing_increment: config.spacing_increment * sp,
            placement: super::super::debug::build_placement_debug(config, sp),
        });
    }

    // Galley/horizon view: translate stores so above-staff protrusion fits inside
    // the white workspace, then trim width/height to tightly wrap actual content.
    if config.page_width.is_none() {
        fit_unpaged_bounds(&mut dl, margin_top, base_margin_r_sp * sp);
    }
    append_text_frames_by_bounds(&mut dl, score, &score_def.text_frames, config, &shown_parts);

    dl.with_raised_text_frames()
}
