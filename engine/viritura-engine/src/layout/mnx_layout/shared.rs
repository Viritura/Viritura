// File-private to the `mnx_layout` folder module.
// Imports mirror the original `mnx_layout.rs` top block, adjusted for the
// extra folder hop (super::super::… to reach the `layout` module).

#![allow(unused_imports)]

use super::super::cache::{self, measure_content_hash};
use super::super::condensing::{
    analyze_merge_mode, condensing_label_expression, find_partial_unison_onset_beat,
    find_unison_onset_beat, label_for_mode_styled, preserve_enclosed_and_positioned_content,
    unison_onset_position, LabelStyle, MergeMode,
};
use super::super::config::LayoutConfig;
use super::super::element_id;
use super::super::full_score::{
    compute_system_object_staves, layout_full_score, FlatSource, FlatStaff, GroupRange,
};
use super::super::measure::*;
use super::super::page::*;
use super::super::page::{render_page_numbers, render_title_block, title_block_height};
use super::super::render_barlines::{render_tagged_barline_connector, BarlineGap, BarlineKind};
use super::super::resolve::*;
use super::super::spacing::LogSpacing;
use super::super::spacing::*;
use super::super::system::*;
use super::super::trill_lines::render_trill_lines_for_system;
use super::super::types::*;
use super::super::{
    compute_above_staff_extra, compute_below_staff_extra_from_layouts, render_system_contents,
};
use crate::model::*;
use crate::render::smufl::smufl;
use crate::render::*;
use std::collections::{HashMap, HashSet};

pub(super) use super::super::cache::compound_layout_hash;
pub(super) use super::cache_hashing::{ottava_aware_hash, time_signature_aware_hash};
use super::chord_merging::merge_sequences_as_chords;
pub(super) use super::horizon_bounds::fit_unpaged_bounds;
pub(super) use super::instrument_labels::{
    build_label_lines, label_gutter_extent, split_label_transposition, EXPANSION_COLOR,
};
pub(super) use super::slur_tie_collection::{collect_system_slur_data, system_staff_routes};
pub(super) use super::staff_grouping::staves_share_group;
pub(super) use super::staff_placement::{compute_staff_y_offsets_for_system, StaffYPlacement};
pub(super) use super::structure_flattening::{
    build_measure_id_map, build_part_id_map, compute_flat_staff_transposition, flatten_layout,
};

/// Split a staff label into two lines when it contains a transposition
/// (e.g. "Clarinet in BΓÖ¡ 1" ΓåÆ ("Clarinet", "in BΓÖ¡ 1")).
/// Returns (line1, Option<line2>). When there's no transposition, line2 is None.
/// Build the final label lines for a staff, merging condensed numbers into the text.
///
/// For condensed staves (e.g. "Fl." + [1, 2]):
///   - With transposition ("Cl. in BΓÖ¡" + [1, 2]): ["Cl. 1", "in BΓÖ¡ 2"]
///     (numbers appended to each text line)
///   - Without transposition ("Trumpet" + [1, 2]): ["Trumpet"]
///     (just the name; numbers are rendered as a separate column by the caller)
///
/// For non-condensed staves, returns the label split by transposition as before.
/// Accurate pixel extent of a staff label, measured from its right-hand anchor
/// (`label_x` in `render_staff_labels`) to its leftmost glyph. Mirrors the
/// rendering geometry exactly: serif name lines at 2 sp, plus an optional
/// number column for condensed staves. Used to size the instrument-name gutter
/// so the longest label hugs the left margin instead of relying on a crude
/// character-count estimate that over- or under-reserves space.
/// Filter sequences in a part measure based on layout source constraints.
pub(super) fn filter_sequences_for_source(
    part_measure: &PartMeasure,
    source: &FlatSource,
    voice_index_offset: usize,
) -> Vec<Sequence> {
    let forced_stem = match source.stem_direction.as_deref() {
        Some("up") => Some(true),
        Some("down") => Some(false),
        _ => None,
    };

    let mut result = Vec::new();
    for (seq_idx, seq) in part_measure.sequences.iter().enumerate() {
        // Filter by staff number if specified
        if let Some(staff_num) = source.staff_number {
            if seq.staff.unwrap_or(1) != staff_num {
                continue;
            }
        }
        // Filter by voice name if specified
        if let Some(ref voice_filter) = source.voice_filter {
            if let Some(ref seq_voice) = seq.voice {
                if seq_voice != voice_filter {
                    continue;
                }
            } else {
                continue; // No voice on sequence but filter requires one
            }
        }
        let mut s = seq.clone();
        if forced_stem.is_some() {
            s.forced_stem_up = forced_stem;
        }
        s.source_seq_index = Some(seq_idx);
        result.push(s);
    }
    let _ = voice_index_offset;
    result
}

/// Build a virtual PartMeasure by merging sequences from multiple sources onto one staff.
/// Returns the PartMeasure and the condensing merge mode (if applicable).
/// The caller is responsible for adding player labels (only at mode transitions).
#[allow(clippy::too_many_lines)] // single virtual-measure merge pass; cohesive, splitting would obscure flow
pub(super) fn build_virtual_part_measure(
    flat_staff: &FlatStaff,
    measure_index: usize,
    score: &Score,
    force_divisi: bool,
) -> (PartMeasure, Option<MergeMode>) {
    let (mut part, mode) =
        build_virtual_measure(flat_staff, measure_index, score, force_divisi, None);
    if !force_divisi
        && matches!(mode, Some(MergeMode::Divisi))
        && !super::solo_handoff::merge_solo_handoff(&mut part, flat_staff, score, measure_index)
    {
        super::unison_opening::preserve_unison_opening(&mut part, flat_staff, score, measure_index);
        super::amalgamated_entry::merge_aligned_entry(&mut part, flat_staff, score, measure_index);
    }
    if let Some(MergeMode::Solo(player)) = mode {
        super::solo_handoff::restore_solo_rests(
            &mut part,
            flat_staff,
            score,
            measure_index,
            player,
        );
    }
    super::source_engraving::restore_solo_clef(
        &mut part,
        flat_staff,
        score,
        measure_index,
        mode.as_ref(),
    );
    (part, mode)
}

#[allow(clippy::too_many_lines)] // One virtual-measure merge pass with shared source metadata.
pub(super) fn build_virtual_measure(
    flat_staff: &FlatStaff,
    measure_index: usize,
    score: &Score,
    force_divisi: bool,
    span: Option<&super::StaffSourceSpan>,
) -> (PartMeasure, Option<MergeMode>) {
    let sequences_for = |pm: &PartMeasure, source: &FlatSource, index| {
        let mut sequences = filter_sequences_for_source(pm, source, index);
        if let Some(span) = span {
            sequences.retain_mut(|sequence| span.project_sequence(sequence, measure_index));
        }
        sequences
    };
    let mut all_sequences = Vec::new();
    let mut clefs: Option<Vec<PositionedClef>> = None;
    let mut dynamics: Option<Vec<DynamicGroup>> = None;
    let mut expressions: Option<Vec<TextExpression>> = None;
    let mut pedals: Option<Vec<Pedal>> = None;
    let mut harp_pedals = None;
    let mut ottavas: Option<Vec<Ottava>> = None;
    let mut measure_repeat: Option<MeasureRepeat> = None;
    let mut arpeggios: Option<Vec<MnxArpeggio>> = None;
    let mut non_arpeggios: Option<Vec<NonArpeggio>> = None;
    let mut staff_configs: Option<Vec<PositionedStaffConfig>> = None;
    let mut string_configs = None;
    let mut grouping_display_overrides: Option<Vec<StaffGroupingDisplayOverride>> = None;
    let mut beams = Vec::new();
    let mut instrument_changes = Vec::new();

    // --- Condensing merge mode analysis ---
    // When condensing with multiple sources, analyze parts to determine rendering mode.
    let condensing_mode = if flat_staff.is_condensing() && force_divisi {
        Some(MergeMode::Divisi)
    } else if flat_staff.is_condensing() {
        if super::source_engraving::different_written_states(
            flat_staff
                .sources
                .iter()
                .map(|source| &score.parts[source.part_index]),
            true,
        ) {
            Some(if span.is_none() {
                super::source_engraving::incompatible_mode(flat_staff, score, measure_index)
            } else {
                MergeMode::Divisi
            })
        } else {
            let available: Vec<_> = flat_staff
                .sources
                .iter()
                .enumerate()
                .filter_map(|(index, source)| {
                    let pm = score.parts[source.part_index].measures.get(measure_index)?;
                    Some(if let Some(span) = span {
                        let mut projected = pm.clone();
                        projected.sequences = sequences_for(pm, source, index);
                        span.project_directions(&mut projected);
                        std::borrow::Cow::Owned(projected)
                    } else {
                        std::borrow::Cow::Borrowed(pm)
                    })
                })
                .collect();
            if available.len() > 1 {
                // Check for user-specified condensing override on the first source's part measure
                let user_override =
                    available[0]
                        .condensing_override
                        .as_deref()
                        .and_then(|s| match s {
                            "unison" => Some(MergeMode::Unison),
                            "amalgamate" => Some(MergeMode::Amalgamate),
                            "divisi" => Some(MergeMode::Divisi),
                            "solo1" => Some(MergeMode::Solo(0)),
                            "solo2" => Some(MergeMode::Solo(1)),
                            _ => None,
                        });

                let available_refs: Vec<_> =
                    available.iter().map(std::borrow::Cow::as_ref).collect();
                let analyzed = analyze_merge_mode(&available_refs);
                let mode = user_override.unwrap_or_else(|| analyzed.clone());
                let mode =
                    preserve_enclosed_and_positioned_content(&available_refs, mode, &analyzed);

                // Clef handling: if sources use different clefs at this measure, force divisi.
                // One staff can only display one active clef, so conflicting clefs require
                // separate voices. Ref: docs/plans/condensing-and-doubling.md ┬º8.6
                let mode = match mode {
                    MergeMode::Unison | MergeMode::Amalgamate => {
                        let first_clef = available[0]
                            .clefs
                            .as_ref()
                            .and_then(|c| c.first().map(|pc| &pc.clef));
                        let clefs_match = available.iter().skip(1).all(|pm| {
                            let clef = pm.clefs.as_ref().and_then(|c| c.first().map(|pc| &pc.clef));
                            clef == first_clef
                        });
                        if clefs_match {
                            mode
                        } else {
                            MergeMode::Divisi
                        }
                    }
                    other => other,
                };

                Some(mode)
            } else {
                None
            }
        }
    } else {
        None
    };

    // Determine which sources to include and whether to chord-merge or use stem overrides
    let use_chord_merge = matches!(
        &condensing_mode,
        Some(MergeMode::Unison) | Some(MergeMode::Amalgamate) | Some(MergeMode::AllRest)
    );

    // For condensing divisi: auto-assign stem directions (first up, second down)
    let condensing_stem_overrides: Vec<Option<bool>> = match &condensing_mode {
        Some(MergeMode::Divisi) => {
            flat_staff
                .sources
                .iter()
                .enumerate()
                .map(|(i, _)| {
                    Some(i == 0) // first source stems up, rest stems down
                })
                .collect()
        }
        _ if flat_staff.is_condensing()
            && flat_staff
                .sources
                .iter()
                .all(|s| s.stem_direction.is_none())
            && condensing_mode.is_none() =>
        {
            // Fallback: no merge analysis result (shouldn't happen normally)
            flat_staff
                .sources
                .iter()
                .enumerate()
                .map(|(i, _)| Some(i == 0))
                .collect()
        }
        _ => flat_staff.sources.iter().map(|_| None).collect(),
    };

    // For Solo mode, only include the active source
    let active_sources: Vec<usize> = match &condensing_mode {
        Some(MergeMode::Solo(idx)) => vec![*idx],
        _ => (0..flat_staff.sources.len()).collect(),
    };

    for (src_idx, source) in flat_staff.sources.iter().enumerate() {
        // Skip inactive sources in solo mode
        if !active_sources.contains(&src_idx) {
            continue;
        }

        let part = &score.parts[source.part_index];
        if measure_index >= part.measures.len() {
            continue;
        }
        let pm = &part.measures[measure_index];

        // Take clefs from the first source that has them,
        // filtering by staff number when specified (e.g. grand staff parts)
        if clefs.is_none() {
            if let Some(ref c) = pm.clefs {
                if let Some(staff_num) = source.staff_number {
                    // Filter clefs to only those matching this staff
                    let filtered: Vec<_> = c
                        .iter()
                        .filter(|pc| pc.staff.unwrap_or(1) == staff_num)
                        .cloned()
                        .collect();
                    if !filtered.is_empty() {
                        clefs = Some(filtered);
                    }
                } else {
                    clefs = Some(c.clone());
                }
            }
        }
        if staff_configs.is_none() {
            staff_configs = super::super::staff_lines::configs_for_staff(pm, source.staff_number);
        }
        if string_configs.is_none() && source.staff_number.unwrap_or(1) == 1 {
            string_configs.clone_from(&pm.string_configs);
        }
        if grouping_display_overrides.is_none() && !flat_staff.is_condensing() {
            grouping_display_overrides =
                crate::layout::time_signatures::staff_grouping_override_for_source(
                    pm,
                    source.staff_number.unwrap_or(1),
                );
        }
        if source.staff_number.unwrap_or(1) == 1 {
            let mut instructions = PartMeasure::default();
            super::super::instrument_changes::append_instructions(
                &mut instructions,
                part,
                measure_index,
                source.part_index,
                score,
            );
            if let Some(instructions) = instructions.expressions {
                expressions
                    .get_or_insert_with(Vec::new)
                    .extend(instructions);
            }
        }
        instrument_changes.extend(pm.instrument_changes.iter().flatten().cloned());

        // For Unison/Amalgamate/Solo: only take directions from the first active source
        // (they're identical or we only show one). For Divisi: merge from all.
        let include_directions = match &condensing_mode {
            Some(MergeMode::Unison) | Some(MergeMode::Amalgamate) => src_idx == active_sources[0],
            Some(MergeMode::Solo(_)) => true, // only one source is active
            _ => true,                        // Divisi / AllRest / non-condensing: merge all
        };

        if include_directions {
            // Filter directions to this source's staff. For a grand-staff part
            // (e.g. piano), a `<direction>` authored on staff 2 carries
            // `staff: Some(2)`. Unscoped groups apply to the whole part but
            // have one visual owner, resolved in the same way as direct layout.
            let legacy_staff_matches = |dir_staff: Option<u32>| match source.staff_number {
                None => true,
                Some(n) => dir_staff.unwrap_or(1) == n,
            };
            if let Some(ref d) = pm.dynamics {
                super::super::condensing::append_source_dynamics(
                    dynamics.get_or_insert_with(Vec::new),
                    d.iter()
                        .filter(|group| match source.staff_number {
                            None => true,
                            Some(n) => {
                                dynamic_presentation_staff(
                                    pm,
                                    group,
                                    part.staves,
                                    &source.visible_part_staves,
                                ) == n
                            }
                        })
                        .cloned()
                        .map(|mut group| {
                            group.source_part_index = Some(source.part_index);
                            let staff = source.staff_number.unwrap_or(1);
                            let above = group.resolved_placement_above(part.staves, staff);
                            group.placement_above = above;
                            group.shares_between_gap = source.staff_number.is_some()
                                && shares_between_gap(
                                    pm,
                                    &group,
                                    part.staves,
                                    &source.visible_part_staves,
                                    staff,
                                );
                            group
                        })
                        .collect(),
                );
            }
            if let Some(ref e) = pm.expressions {
                expressions.get_or_insert_with(Vec::new).extend(
                    e.iter()
                        .enumerate()
                        .filter(|(_, expression)| match source.staff_number {
                            None => true,
                            Some(staff) => {
                                expression.staff.unwrap_or_else(|| {
                                    let preferred = preferred_direction_staff(
                                        pm,
                                        expression.voice.as_deref(),
                                        expression.placement,
                                        part.staves,
                                    );
                                    if source.visible_part_staves.contains(&preferred) {
                                        preferred
                                    } else if expression.placement
                                        == Some(MultiStaffPlacement::Below)
                                    {
                                        source
                                            .visible_part_staves
                                            .last()
                                            .copied()
                                            .unwrap_or(preferred)
                                    } else {
                                        source
                                            .visible_part_staves
                                            .first()
                                            .copied()
                                            .unwrap_or(preferred)
                                    }
                                }) == staff
                            }
                        })
                        .map(|(expression_index, expression)| {
                            let mut expression = expression.clone();
                            expression.source_part_index = Some(source.part_index);
                            expression.source_expression_index = Some(expression_index);
                            expression
                        }),
                );
            }
            if let Some(ref p) = pm.pedals {
                pedals
                    .get_or_insert_with(Vec::new)
                    .extend(p.iter().filter(|x| legacy_staff_matches(x.staff)).cloned());
            }
            if let Some(ref settings) = pm.harp_pedals {
                let mut settings: Vec<_> = settings
                    .iter()
                    .filter(|setting| {
                        legacy_staff_matches(Some(setting.presentation_staff(part.staves)))
                    })
                    .cloned()
                    .collect();
                crate::model::annotate_preceding_harp_tunings(
                    &mut settings,
                    &part.measures,
                    measure_index,
                );
                harp_pedals.get_or_insert_with(Vec::new).extend(settings);
            }
            if let Some(ref o) = pm.ottavas {
                ottavas
                    .get_or_insert_with(Vec::new)
                    .extend(o.iter().filter(|x| legacy_staff_matches(x.staff)).cloned());
            }
            if let Some(ref source_arpeggios) = pm.arpeggios {
                arpeggios
                    .get_or_insert_with(Vec::new)
                    .extend(source_arpeggios.iter().cloned());
            }
            if let Some(ref source_non_arpeggios) = pm.non_arpeggios {
                non_arpeggios
                    .get_or_insert_with(Vec::new)
                    .extend(source_non_arpeggios.iter().cloned());
            }
        }

        // Condensed staves share one simile sign; the first source that carries
        // one wins.
        if measure_repeat.is_none() {
            measure_repeat.clone_from(&pm.measure_repeat);
        }
        if let Some(ref source_beams) = pm.beams {
            beams.extend(source_beams.clone());
        }

        let seqs = sequences_for(pm, source, src_idx);
        // Apply condensing stem overrides if no explicit stem direction
        let seqs: Vec<Sequence> = if let Some(forced) = condensing_stem_overrides[src_idx] {
            seqs.into_iter()
                .map(|mut s| {
                    if s.forced_stem_up.is_none() {
                        s.forced_stem_up = Some(forced);
                    }
                    s.source_part_index = Some(source.part_index);
                    s
                })
                .collect()
        } else {
            seqs.into_iter()
                .map(|mut s| {
                    s.source_part_index = Some(source.part_index);
                    s
                })
                .collect()
        };
        all_sequences.extend(seqs);
    }

    // Rest hiding for condensing: in divisi mode, suppress sequences that contain
    // only unmarked rests (no pitched notes). Enclosed rests must stay visible.
    // Ref: docs/plans/condensing-and-doubling.md ┬º8.4
    let all_sequences = if matches!(condensing_mode, Some(MergeMode::Divisi)) {
        all_sequences
            .into_iter()
            .filter(|seq| {
                super::super::enclosures::sequence_has_enclosed_rest(seq)
                    || collect_flat_events(&seq.content, 0.0, 1.0)
                        .iter()
                        .any(|(_, event)| !event.is_rest())
            })
            .collect()
    } else {
        all_sequences
    };

    // Shared unison, amalgamated, and all-rest events render as one visual voice.
    let sequences = if use_chord_merge {
        merge_sequences_as_chords(&all_sequences, measure_index)
    } else {
        all_sequences
    };

    (
        PartMeasure {
            clefs,
            sequences,
            arpeggios,
            non_arpeggios,
            beams: (!beams.is_empty()).then_some(beams),
            dynamics,
            ottavas,
            measure_repeat,
            staff_configs,
            string_configs,
            projected_string_configs: Vec::new(),
            pedals,
            harp_pedals,
            expressions,
            condensing_override: None,
            grouping_display_overrides,
            staff_meters: None,
            instrument_changes: (!instrument_changes.is_empty()).then_some(instrument_changes),
            condensing_labels: None,
        },
        condensing_mode,
    )
}

/// Layout a score using automatic system breaking with a specified layout and optional MMR.
///
/// Used when an MNX score definition has a `layout` reference but no explicit `pages`/`systems`.
/// For an Amalgamate (mid-measure unison entry/exit) or partial-unison Divisi
/// (one source rests then joins) measure, append an "a N" text expression at
/// the onset beat. Returns true when a label was appended.
pub(super) fn append_partial_unison_label(
    virtual_pm: &mut PartMeasure,
    mode: Option<&MergeMode>,
    flat_staff: &FlatStaff,
    score: &Score,
    measure_index: usize,
) -> bool {
    super::solo_handoff::label_split_opening(virtual_pm, mode, flat_staff, score, measure_index);
    let source_count = flat_staff.sources.len() as u32;
    if source_count < 2 {
        return false;
    }
    let cur_pms: Vec<&PartMeasure> = flat_staff
        .sources
        .iter()
        .filter_map(|src| score.parts.get(src.part_index)?.measures.get(measure_index))
        .collect();
    if cur_pms.len() < 2 {
        return false;
    }
    if matches!(mode, Some(MergeMode::Divisi))
        && (virtual_pm.sequences.len() == 1 || virtual_pm.uses_stemmed_solo())
    {
        if let Some((labels, ends_in_unison)) =
            super::solo_handoff::handoff_labels(flat_staff, score, measure_index)
        {
            for (beat, text, owner, slot) in labels {
                if let Some(expression) = super::source_engraving::apply_label_override(
                    condensing_label_expression(text, unison_onset_position(beat)),
                    score,
                    owner,
                    measure_index,
                    slot,
                ) {
                    virtual_pm
                        .expressions
                        .get_or_insert_with(Vec::new)
                        .push(expression);
                }
            }
            return ends_in_unison;
        }
    }
    let onset_beat = match mode {
        Some(MergeMode::Amalgamate) => find_unison_onset_beat(&cur_pms),
        Some(MergeMode::Divisi) => find_partial_unison_onset_beat(&cur_pms),
        _ => return false,
    };
    let Some(onset_beat) = onset_beat else {
        return false;
    };
    // A hidden label still claims the onset so no other "a N" is placed for it.
    if let Some(expression) = super::source_engraving::apply_label_override(
        condensing_label_expression(
            format!("a {source_count}"),
            unison_onset_position(onset_beat),
        ),
        score,
        flat_staff.sources[0].part_index,
        measure_index,
        crate::model::CondensingLabelSlot::Unison,
    ) {
        virtual_pm
            .expressions
            .get_or_insert_with(Vec::new)
            .push(expression);
    }
    true
}

/// Render group brackets and braces in the left margin of a system, including
/// any group labels.
///
/// Pure visual writer: appends to `dl`, reads nothing back. Caller has already
/// resolved `staff_y_offsets` (system Y positions for this system).
#[allow(clippy::too_many_arguments)] // pipeline boundary ΓÇö all inputs are required
pub(super) fn render_group_brackets_and_braces(
    dl: &mut DisplayList,
    flat_staves: &[FlatStaff],
    group_ranges: &[GroupRange],
    staff_y_offsets: &[f64],
    staff_extents: &[crate::layout::tablature::StaffExtent],
    margin_left: f64,
    label_x: f64,
    staff_height: f64,
    sp: f64,
    config: &LayoutConfig,
    is_first_system: bool,
    policy: Option<InstrumentNameDisplayPolicy>,
) {
    super::staff_grouping::render_group_brackets_and_braces(
        dl,
        flat_staves,
        group_ranges,
        staff_y_offsets,
        staff_extents,
        margin_left,
        label_x,
        staff_height,
        sp,
        config,
        is_first_system,
        policy,
    );
}

pub(super) fn render_system_staff_lines(
    dl: &mut DisplayList,
    all_staff_layouts: &[Vec<MeasureLayout>],
    flat_staves: &[FlatStaff],
    staff_y_offsets: &[f64],
    margin_left: f64,
    sp: f64,
    config: &LayoutConfig,
) {
    for (staff_idx, flat_staff) in flat_staves.iter().enumerate() {
        let staff_y = staff_y_offsets[staff_idx];
        let is_expansion = flat_staff.expansion;
        let recolor_start = dl.commands.len();
        super::super::staff_lines::render_staff_lines(
            dl,
            &all_staff_layouts[staff_idx],
            staff_y,
            margin_left,
            sp,
            config.staff_line_width * sp,
        );
        if is_expansion {
            dl.recolor_range(recolor_start, EXPANSION_COLOR);
        }
    }
}

#[allow(clippy::too_many_arguments)] // single-staff pipeline boundary
pub(super) fn render_system_staff_content(
    dl: &mut DisplayList,
    all_staff_layouts: &[Vec<MeasureLayout>],
    flat_staves: &[FlatStaff],
    measure_staves: Option<&HashMap<usize, &FlatStaff>>,
    staff_y_offsets: &[f64],
    score: &Score,
    lyric_line_order: Option<&[String]>,
    sp: f64,
    config: &LayoutConfig,
    sys_idx: usize,
    system_count: usize,
    suppress_final_barline: bool,
    logical_system_index: usize,
    clef_change_measures: &std::collections::HashSet<usize>,
    tie_maps_per_staff: Option<&[HashMap<String, bool>]>,
    staff_idx: usize,
    acc_obstacles: &mut Vec<AccidentalObstacle>,
    number_staff_y: Option<&[super::super::render_annotations::BarNumberRowPositions]>,
    number_groups: &[GroupRange],
    external_fixed_ink_boxes: &[super::super::render_annotations::FixedAboveInkBox],
) {
    let Some(measure_layouts) = all_staff_layouts.get(staff_idx) else {
        return;
    };
    let staff_y = staff_y_offsets[staff_idx];
    let staff_part_idx = flat_staves
        .get(staff_idx)
        .and_then(|fs| fs.sources.first())
        .map_or(staff_idx, |s| s.part_index);
    let shared_lane_staff_y_offsets = super::staff_sources::shared_lane_staff_offsets(
        flat_staves,
        staff_y_offsets,
        staff_part_idx,
        staff_idx,
    );
    let sources = &flat_staves[staff_idx].sources;
    let source_staff_y_offsets = (sources.len() > 1).then(|| {
        sources
            .iter()
            .map(|source| {
                (
                    source.part_index,
                    super::staff_sources::shared_lane_staff_offsets(
                        flat_staves,
                        staff_y_offsets,
                        source.part_index,
                        staff_idx,
                    ),
                )
            })
            .collect::<HashMap<_, _>>()
    });
    let is_expansion = flat_staves.get(staff_idx).is_some_and(|fs| fs.expansion);
    let recolor_start = dl.commands.len();
    let tie_override = tie_maps_per_staff.and_then(|maps| maps.get(staff_idx));
    let bounds_start = dl.measure_bounds.len();
    let number_context = super::super::render_annotations::number_staff_context(
        &config.bar_numbers,
        staff_idx,
        flat_staves,
        number_groups,
        score,
        number_staff_y
            .and_then(|rows| rows.get(staff_idx))
            .copied()
            .unwrap_or_default(),
    );
    render_system_contents(
        dl,
        measure_layouts,
        staff_y,
        sp,
        config,
        score,
        &flat_staves[staff_idx].sources,
        lyric_line_order,
        sys_idx == system_count - 1,
        staff_part_idx,
        Some(staff_y_offsets),
        Some(&shared_lane_staff_y_offsets),
        source_staff_y_offsets.as_ref(),
        Some(staff_idx),
        logical_system_index,
        is_expansion,
        suppress_final_barline,
        clef_change_measures,
        acc_obstacles,
        tie_override,
        Some(&number_context),
        external_fixed_ink_boxes,
    );
    super::staff_sources::assign_measure_sources(
        &mut dl.measure_bounds[bounds_start..],
        score,
        flat_staves.get(staff_idx),
        measure_staves,
    );
    if is_expansion {
        dl.recolor_range(recolor_start, EXPANSION_COLOR);
    }
}

/// Capture the cross-system slur events and per-staff system bounds for one
/// system, without emitting any render commands.
///
/// Split out of `render_system_staves_and_contents` so the retained-segment
/// fast path can reuse a cached rendered segment while still producing the
/// identical `global_slur_events` / `slur_bounds` the post-loop
/// `render_cross_system_slurs` pass depends on.
#[allow(clippy::too_many_arguments)] // pipeline boundary ΓÇö all inputs are required
#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn split_label_no_transposition() {
        let (base, trans) = split_label_transposition("Trumpet");
        assert_eq!(base, "Trumpet");
        assert!(trans.is_none());
    }

    #[test]
    fn split_label_with_transposition() {
        let (base, trans) = split_label_transposition("Clarinet in BΓÖ¡");
        assert_eq!(base, "Clarinet");
        assert_eq!(trans.unwrap(), "in BΓÖ¡");
    }

    #[test]
    fn build_lines_plain_label() {
        assert_eq!(build_label_lines("Flute"), vec!["Flute"]);
    }

    #[test]
    fn build_lines_transposing_label() {
        assert_eq!(
            build_label_lines("Clarinet in B\u{266d}"),
            vec!["Clarinet", "in B\u{266d}"]
        );
    }

    #[test]
    fn label_extent_grows_with_name_length() {
        let sp = 12.0;
        let style = crate::layout::text_styles::TextStylesheet::default()
            .resolve(crate::layout::text_styles::TextRole::StaffLabel)
            .clone();
        // A longer name reserves a wider gutter.
        let short = label_gutter_extent("Fl.", &[], sp, &style);
        let long = label_gutter_extent("Baritone Saxophone", &[], sp, &style);
        assert!(
            long > short,
            "longer label should yield a wider gutter: {long} vs {short}"
        );
        assert!(short > 0.0);
    }

    #[test]
    fn label_extent_adds_number_column() {
        let sp = 12.0;
        let style = crate::layout::text_styles::TextStylesheet::default()
            .resolve(crate::layout::text_styles::TextRole::StaffLabel)
            .clone();
        // A condensed non-transposing label draws a separate number column,
        // widening the extent versus the bare name.
        let bare = label_gutter_extent("Trumpet", &[], sp, &style);
        let numbered = label_gutter_extent("Trumpet", &[1, 2], sp, &style);
        assert!(
            numbered > bare,
            "number column should widen the gutter: {numbered} vs {bare}"
        );
    }

    #[test]
    fn label_extent_follows_the_staff_label_style() {
        let sp = 12.0;
        let mut sheet = crate::layout::text_styles::TextStylesheet::default();
        let base = sheet
            .resolve(crate::layout::text_styles::TextRole::StaffLabel)
            .clone();
        let narrow = label_gutter_extent("Clarinet", &[], sp, &base);

        // Doubling the role's size must widen the reserved gutter, otherwise
        // the drawn glyphs would overrun the space measured for them.
        sheet.merge_json(&serde_json::json!({ "staffLabel": { "size": base.size_sp * 2.0 } }));
        let wide_style = sheet
            .resolve(crate::layout::text_styles::TextRole::StaffLabel)
            .clone();
        let wide = label_gutter_extent("Clarinet", &[], sp, &wide_style);

        assert!(
            wide > narrow * 1.5,
            "gutter should scale with the staffLabel size: {wide} vs {narrow}"
        );
    }
}
