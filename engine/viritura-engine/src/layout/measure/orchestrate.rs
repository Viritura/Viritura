#![allow(unused_imports)]

use super::super::arena::EventArena;
use super::super::config::LayoutConfig;
use super::super::element_id;
use super::super::enclosures::{voice_collision, VoiceCollision};
use super::super::resolve::*;
use super::super::skyline::{Skyline, SkylineDirection};
use super::super::spacing::*;
use super::super::types::*;
use super::beam_stems::normalize_beam_group_stem_directions;
use super::cross_staff::*;
use super::helpers::*;
use super::prefix_width::*;
use super::rest_conflicts::resolve_voice_rest_conflicts;
use super::stem_direction::{contesting_voice_count, StemContext};
use super::width_floor::{chord_symbol_content_width, compressed_content_floor};
use crate::model::*;
use crate::render::smufl::smufl;
use crate::render::*;
use std::collections::{HashMap, HashSet};

mod unison_columns;
mod voice_columns;

/// Padding around a mid-measure change clef. The spacing pass combines these
/// with the actual 2/3-size glyph width and raises the existing inter-onset gap
/// only when its rhythmic spring is too narrow.
pub(crate) const MID_CLEF_LEFT_PAD_SP: f64 = 0.75;
pub(crate) const MID_CLEF_RIGHT_PAD_SP: f64 = 0.75;

pub(crate) fn mid_clef_column_width_sp(clef: &Clef) -> f64 {
    MID_CLEF_LEFT_PAD_SP
        + super::super::render_signatures::change_clef_width_sp(clef)
        + MID_CLEF_RIGHT_PAD_SP
}

fn event_right_edge(
    events: &EventArena,
    index: usize,
    sp: f64,
    grace_context: &super::super::grace::GraceSpacingContext<'_>,
    clef_changes: &[(f64, Clef)],
    beamed_ids: &HashSet<String>,
) -> f64 {
    let config = grace_context.config;
    let is_beamed = events.id(index).is_some_and(|id| beamed_ids.contains(id));
    let event = events.event(index);
    let x = events.x(index);
    let codepoint = if event.is_rest() {
        smufl::rest_glyph(&event.duration.base)
    } else {
        smufl::notehead_glyph(&event.duration.base)
    };
    let glyph_right_extent = if event.is_rest() {
        smufl::glyph_bbox(codepoint).2
    } else {
        smufl::notehead_right_extent(codepoint)
    } * sp;
    let displacement = events
        .note_x_offsets(index)
        .iter()
        .copied()
        .fold(0.0_f64, f64::max)
        * config.notehead_rx
        * 2.0
        * sp;
    let mut right = x + displacement + glyph_right_extent;
    if let Some(dots) = event.duration.dots.filter(|dots| *dots > 0) {
        let dot_width = smufl::glyph_bbox(smufl::AUGMENTATION_DOT).2 * sp;
        right = right.max(
            x + displacement
                + glyph_right_extent
                + (0.4 + (dots - 1) as f64 * 0.5) * sp
                + dot_width,
        );
    }
    if !is_beamed && events.stem_up(index) {
        if let Some(flag) = smufl::flag_glyph(event.duration.base.flag_count(), true) {
            let notehead = smufl::notehead_glyph(&event.duration.base);
            let stem_x =
                x + smufl::stem_anchors(notehead).up_se.0 * sp - config.stem_width * sp * 0.5;
            let (bbox_x, _, bbox_w, _) = smufl::glyph_bbox(flag);
            right = right.max(stem_x + (bbox_x + bbox_w) * sp);
        }
    }
    right += super::super::enclosures::event_horizontal_overhang(event) * sp;
    let context = super::super::grace::GraceSpacingContext {
        clef: Some(active_clef_at_beat(
            clef_changes,
            events.beat_position(index),
        )),
        ..*grace_context
    };
    context
        .after_right_edge(events.grace_notes(index), sp)
        .map_or(right, |grace_right| right.max(grace_right))
}

pub(crate) fn layout_total_beats(rm: &ResolvedMeasure) -> f64 {
    let nominal = rm.active_time.measure_beats();
    if rm
        .global
        .time
        .as_ref()
        .is_some_and(|time| matches!(time.display, Some(TimeSignatureDisplay::SenzaMisura)))
    {
        // Standard engraving practice: senza misura has no fixed bar duration;
        // retain count/unit as the following meter but space all written content.
        return rm
            .part
            .sequences
            .iter()
            .filter(|seq| seq.full_measure.is_none())
            .map(|seq| sequence_content_total_beats(&seq.content, 1.0))
            .fold(nominal, f64::max);
    }
    let is_pickup = rm.index == 0 && matches!(rm.global.number, Some(0));
    if !is_pickup {
        return nominal;
    }

    let actual = rm
        .part
        .sequences
        .iter()
        .filter(|seq| seq.full_measure.is_none())
        .map(|seq| sequence_content_total_beats(&seq.content, 1.0))
        .fold(0.0_f64, f64::max);

    if actual > 1e-9 {
        actual.min(nominal)
    } else {
        nominal
    }
}

// ═══════════════════════════════════════════
// Measure layout
// ═══════════════════════════════════════════

pub(crate) fn layout_measure(
    rm: &ResolvedMeasure,
    sp: f64,
    start_x: f64,
    config: &LayoutConfig,
    forced_width: Option<f64>,
    resolved_ottavas: &[ResolvedOttavaRange],
    common_shortest_beats: f64,
) -> MeasureLayout {
    layout_measure_with_prefix(
        rm,
        sp,
        start_x,
        config,
        forced_width,
        resolved_ottavas,
        common_shortest_beats,
        None,
    )
}

#[allow(clippy::too_many_arguments)] // Measure context plus an independently measured system prefix.
pub(crate) fn layout_measure_with_prefix(
    rm: &ResolvedMeasure,
    sp: f64,
    start_x: f64,
    config: &LayoutConfig,
    forced_width: Option<f64>,
    resolved_ottavas: &[ResolvedOttavaRange],
    common_shortest_beats: f64,
    forced_prefix: Option<AlignedPrefix>,
) -> MeasureLayout {
    layout_measure_inner(
        rm,
        sp,
        start_x,
        config,
        forced_width,
        forced_prefix,
        resolved_ottavas,
        common_shortest_beats,
        None,
        &[],
        true,
    )
}

/// Layout a measure with a shared LogSpacing for cross-staff beat alignment.
/// Optionally accepts a forced prefix width to align content origins across staves.
///
/// `part_mid_clef_beats` carries the union of mid-measure clef-change beats from
/// ALL staves of this measure's part (in quarter-note beats, >0). Every staff
/// opens the same gap at each such beat so a clef change on one staff of a grand
/// staff keeps the others vertically aligned (the glyph still renders only on the
/// owning staff). Pass `&[]` for single-staff / uncoordinated callers.
pub(crate) fn layout_measure_with_shared_spacing(
    rm: &ResolvedMeasure,
    sp: f64,
    start_x: f64,
    config: &LayoutConfig,
    forced_width: Option<f64>,
    resolved_ottavas: &[ResolvedOttavaRange],
    common_shortest_beats: f64,
    shared_spacing: &LogSpacing,
    forced_prefix: Option<AlignedPrefix>,
    part_mid_clef_beats: &[f64],
    is_system_start: bool,
) -> MeasureLayout {
    layout_measure_inner(
        rm,
        sp,
        start_x,
        config,
        forced_width,
        forced_prefix,
        resolved_ottavas,
        common_shortest_beats,
        Some(shared_spacing),
        part_mid_clef_beats,
        is_system_start,
    )
}

/// Pre-compute merged LogSpacing and max prefix widths for a system's measures
/// across all staves. This is the single source of truth for cross-staff beat
/// alignment — all layout entry points call this instead of duplicating the logic.
///
/// Returns `(merged_spacings, max_prefix_widths)`, both indexed by position in
/// `sys_measure_indices` (system-local index, not global measure index).
///
/// Standard engraving practice: max-distance principle across staves
/// (shared rhythmic-column positions across all staves of the system).
pub(crate) fn compute_system_spacing<R: AsRef<[ResolvedMeasure]>>(
    all_resolved: &[R],
    sys_measure_indices: &[usize],
    sp: f64,
    common_shortest_beats: f64,
    config: &LayoutConfig,
    // When `Some`, only parts whose index is in the set contribute to the
    // merged rhythmic spacing and prefix widths. Used by the explicit-pages
    // path, where `all_resolved` holds EVERY part in the document but only a
    // subset is shown in this score's systems — a single-part view must be
    // spaced for its own rhythm, not the cross-part onset union of the whole
    // orchestra (otherwise the merged spacing is sized for the busiest part
    // while `forced_width` is sized for the shown part, and notes spill past
    // their barlines). `None` = use every entry (the auto-flow path already
    // passes only the layout's staves).
    shown_parts: Option<&std::collections::HashSet<usize>>,
    // Per-entry forward index of incoming slur and tie targets, parallel to
    // `all_resolved` and shared across one pass's systems. `None` scans the
    // preceding measures for this system alone.
    mut continuations: Option<&mut [super::IncomingContinuations]>,
) -> (Vec<LogSpacing>, Vec<AlignedPrefix>) {
    let opening_continuation_padding = sys_measure_indices.first().map_or(0.0, |&mi| {
        all_resolved
            .iter()
            .enumerate()
            .filter(|(pi, _)| shown_parts.is_none_or(|parts| parts.contains(pi)))
            .map(|(pi, resolved)| match continuations.as_deref_mut() {
                Some(index) => system_start_continuation_padding_indexed(
                    resolved.as_ref(),
                    &mut index[pi],
                    mi,
                    sp,
                    config,
                ),
                None => system_start_continuation_padding(resolved.as_ref(), mi, sp, config),
            })
            .fold(0.0_f64, f64::max)
    });
    compute_system_spacing_with_opening(
        all_resolved,
        sys_measure_indices,
        sp,
        common_shortest_beats,
        config,
        shown_parts,
        opening_continuation_padding,
    )
}

/// [`compute_system_spacing`] with the opening measure's incoming-continuation
/// padding supplied by a caller that already has it (the widest over the
/// shown staves).
pub(crate) fn compute_system_spacing_with_opening<R: AsRef<[ResolvedMeasure]>>(
    all_resolved: &[R],
    sys_measure_indices: &[usize],
    sp: f64,
    common_shortest_beats: f64,
    config: &LayoutConfig,
    shown_parts: Option<&std::collections::HashSet<usize>>,
    opening_continuation_padding: f64,
) -> (Vec<LogSpacing>, Vec<AlignedPrefix>) {
    let part_shown = |pi: usize| -> bool { shown_parts.is_none_or(|s| s.contains(&pi)) };
    let merged_spacings = sys_measure_indices
        .iter()
        .enumerate()
        .map(|(system_measure_index, &mi)| {
            let measures: Vec<&ResolvedMeasure> = all_resolved
                .iter()
                .enumerate()
                .filter(|(pi, _)| part_shown(*pi))
                .filter_map(|(_, resolved)| resolved.as_ref().get(mi))
                .collect();
            let total_beats = all_resolved
                .iter()
                .enumerate()
                .filter(|(pi, _)| part_shown(*pi))
                .filter_map(|(_, resolved)| resolved.as_ref().get(mi))
                .map(layout_total_beats)
                .reduce(f64::max)
                .unwrap_or(4.0);
            build_merged_log_spacing_for_resolved_measures(
                &measures,
                total_beats,
                common_shortest_beats,
                config,
                system_measure_index == 0,
            )
        })
        .collect();

    let max_prefix_widths = sys_measure_indices
        .iter()
        .enumerate()
        .map(|(si, &mi)| {
            let is_system_start = si == 0;
            let mut prefix = compute_max_prefix_width(
                all_resolved
                    .iter()
                    .enumerate()
                    .filter(|(pi, _)| part_shown(*pi))
                    .filter_map(|(_, resolved)| resolved.as_ref().get(mi)),
                sp,
                is_system_start,
                config,
            );
            if is_system_start {
                prefix.reserve_first_onset_padding(opening_continuation_padding);
            }
            prefix
        })
        .collect();

    (merged_spacings, max_prefix_widths)
}

/// Apply horizontal notehead offsets for multi-voice collisions.
///
/// For each pair of voice events that share an x position, compute the minimum
/// staff-position distance between any two notes. Decide whether to share
/// noteheads (pure unison, matching glyph) or shift the down-stem chord
/// (standard engraving practice §16, standard convention). Also handles crossed
/// voices where stems would visually overlap.
///
/// Refs:
///   -
///   -
#[allow(clippy::too_many_lines)] // single coherent collision algorithm; splitting would scatter the snapshot/decision/apply pipeline
pub(super) fn apply_multi_voice_horizontal_offsets(
    voice_layouts: &mut [VoiceLayout],
    config: &LayoutConfig,
    sp: f64,
    kit: Option<&HashMap<String, KitComponent>>,
) {
    if voice_layouts.len() < 2 {
        return;
    }

    // Compare events at their original onset. `visual_staff` is the
    // staff the event actually renders on (`event.staff` override, else the
    // parent sequence's staff) — multi-voice collisions only happen between
    // events sharing a visual staff, never across the staves of a grand staff
    // (their note positions are computed against different clefs and are not
    // comparable, so a cross-staff comparison would falsely displace notes).
    let snapshots = unison_columns::snapshot_voice_events(voice_layouts);

    let mut columns = voice_columns::VoiceColumns::new(voice_layouts);
    let mut share_requests = Vec::new();
    let mut accidental_share_requests = Vec::new();

    for i in 0..voice_layouts.len() {
        for j in (i + 1)..voice_layouts.len() {
            for (ei, (xi, pos_i, stem_i, staff_i)) in snapshots[i].iter().enumerate() {
                if pos_i.is_empty() {
                    continue;
                }
                for (ej, (xj, pos_j, stem_j, staff_j)) in snapshots[j].iter().enumerate() {
                    if pos_j.is_empty() {
                        continue;
                    }
                    // Different visual staves never collide — their staff
                    // positions are clef-relative and not comparable.
                    if staff_i != staff_j {
                        continue;
                    }
                    if (xi - xj).abs() > 0.001 {
                        continue;
                    }

                    let event_i = voice_layouts[i].events.event(ei);
                    let event_j = voice_layouts[j].events.event(ej);
                    let collision =
                        voice_collision((event_i, pos_i, *stem_i), (event_j, pos_j, *stem_j), kit);
                    if matches!(collision, VoiceCollision::Clear) {
                        continue;
                    }

                    // Opposite stems: shift down-stem voice (standard engraving).
                    // Same stems: shift the higher-indexed voice.
                    let mut shift_target_voice = if stem_i != stem_j {
                        if !*stem_i {
                            i
                        } else {
                            j
                        }
                    } else {
                        j
                    };
                    let share_target_ev = if shift_target_voice == i { ei } else { ej };

                    // Pure unison (no second clash) — try to share.
                    if matches!(collision, VoiceCollision::Share) {
                        let target = (shift_target_voice, share_target_ev);
                        let (positions, other_positions, source) = if shift_target_voice == i {
                            (pos_i, pos_j, (j, ej))
                        } else {
                            (pos_j, pos_i, (i, ei))
                        };
                        let source = columns.has_enclosure_at(target).then_some(source);
                        for (ni, &p) in positions.iter().enumerate() {
                            if other_positions.iter().any(|&po| (po - p).abs() < 0.001) {
                                share_requests.push((target, ni, source));
                            }
                        }
                        continue;
                    }

                    if let Some((target_voice, target_event, target_notes)) =
                        unison_columns::separation_target(
                            voice_layouts,
                            i,
                            j,
                            ei,
                            ej,
                            pos_i,
                            pos_j,
                            shift_target_voice,
                        )
                    {
                        shift_target_voice = target_voice;
                        accidental_share_requests.extend(
                            target_notes
                                .into_iter()
                                .map(|note| (target_voice, target_event, note)),
                        );
                    }

                    let shift_target_ev = if shift_target_voice == i { ei } else { ej };

                    // Shift target chord right by one notehead width.
                    let a = &voice_layouts[i].events;
                    let b = &voice_layouts[j].events;
                    let a = (a.event(ei), a.note_x_offsets(ei));
                    let b = (b.event(ej), b.note_x_offsets(ej));
                    let (left, right, source, stem) = if shift_target_voice == i {
                        (b, a, (j, ej), *stem_j)
                    } else {
                        (a, b, (i, ei), *stem_i)
                    };
                    let shift = super::super::enclosures::separate_voice_width(
                        left,
                        right,
                        config.notehead_rx * 2.0,
                        kit,
                    ) * sp;
                    columns.constrain(source, (shift_target_voice, shift_target_ev), stem, shift);
                }
            }
        }
    }

    let x_shifts = columns.resolve();
    for (vi, vl) in voice_layouts.iter_mut().enumerate() {
        // `ei` indexes the parallel `x_shifts[vi]` vec as well as the SoA
        // event accessors; an iterator can't span both.
        #[allow(clippy::needless_range_loop)]
        for ei in 0..vl.events.len() {
            let shift = x_shifts[vi][ei];
            if shift != 0.0 {
                vl.events.set_x(ei, vl.events.x(ei) + shift);
            }
        }
    }

    for ((vi, ei), ni, source) in share_requests {
        if source.is_some_and(|(source_voice, source_event)| {
            (x_shifts[vi][ei] - x_shifts[source_voice][source_event]).abs() > 0.001
        }) {
            continue;
        }
        if let Some(vl) = voice_layouts.get_mut(vi) {
            if ei < vl.events.len() {
                let sh = vl.events.shared_noteheads_mut(ei);
                if ni < sh.len() {
                    sh[ni] = true;
                }
            }
        }
    }
    for (vi, ei, ni) in accidental_share_requests {
        if let Some(vl) = voice_layouts.get_mut(vi) {
            if ei < vl.events.len() {
                let shared = vl.events.shared_accidentals_mut(ei);
                if ni < shared.len() {
                    shared[ni] = true;
                }
            }
        }
    }
}

/// The sequence's sole event when it is a rest filling the whole measure.
fn whole_bar_rest(seq: &Sequence, total_beats: f64) -> Option<&Event> {
    match seq.content.as_slice() {
        [only] => only
            .as_event()
            .filter(|event| event.is_rest() && event.duration.total_beats() >= total_beats - 1e-9),
        _ => None,
    }
}

/// Lay out a single voice (sequence) within a measure, producing a `VoiceLayout`.
/// Handles full-measure rests, single-rest measures, and general sequence content;
/// also positions grace notes and applies stem-direction optical correction.
#[allow(clippy::too_many_arguments)]
pub(super) fn layout_voice_for_measure(
    seq: &Sequence,
    vi: usize,
    rm: &ResolvedMeasure,
    num_voices: usize,
    contesting_voices: usize,
    sp: f64,
    start_x: f64,
    prefix_width: f64,
    content_width: f64,
    measure_width: f64,
    has_visible_prefix: bool,
    total_beats: f64,
    clef_changes: &[(f64, Clef)],
    resolved_ottavas: &[ResolvedOttavaRange],
    log_spacing: &LogSpacing,
    grace_context: &super::super::grace::GraceSpacingContext<'_>,
    measure_acc: &mut HashMap<(String, i32), i32>,
) -> VoiceLayout {
    let mut events = Vec::new();
    let mut tuplet_groups = Vec::new();
    let mut multi_note_tremolo_groups = Vec::new();
    let mut beat_cursor: f64 = 0.0;
    let seq_staff = seq.staff.unwrap_or(1);
    let bar_rest_center_x = if has_visible_prefix {
        start_x + prefix_width + content_width * 0.5
    } else {
        start_x + measure_width * 0.5
    };

    // A measure-repeat sign supersedes bar-rest notation. Preserve any actual
    // notes or shorter rests MNX explicitly places alongside the sign, but hide
    // both forms of a full-bar rest.
    if rm.measure_repeat_covered && seq.full_measure.is_some() {
        // No event layout: render_measure_repeat supplies the visible marking.
    } else if let Some(ref fm) = seq.full_measure {
        let rest_event = Event {
            duration: fm.visual_duration.clone(),
            id: fm.id.clone(),
            notes: None,
            rest: Some(Rest {
                staff_position: fm.staff_position,
                markings: fm.markings.clone(),
            }),
            staff: None,
            slurs: None,
            glissandos: None,
            markings: fm.caesura.as_ref().map(|caesura| Markings {
                caesura: Some(caesura.clone()),
                ..Markings::default()
            }),
            fermata: fm.fermata.clone(),
            lyrics: None,
            stem_direction: None,
        };
        events.push(EventLayout {
            x: bar_rest_center_x,
            event: rest_event,
            note_positions: vec![],
            note_x_offsets: vec![],
            shared_noteheads: vec![],
            shared_rest: false,
            display_pitches: vec![],
            stem_up: !rm.part.uses_stemmed_solo() || seq.forced_stem_up.unwrap_or(true),
            id: fm.id.clone(),
            grace_notes: Vec::new(),
            num_voices,
            sequence_staff: seq_staff,
            beat_position: 0.0,
        });
    } else if rm.measure_repeat_covered && whole_bar_rest(seq, total_beats).is_some() {
        // Explicit whole-bar rest: the repeat sign is the sole visible content.
    } else if let Some(event) = whole_bar_rest(seq, total_beats) {
        // Single rest filling the measure — center it like a fullMeasure rest
        events.push(EventLayout {
            x: bar_rest_center_x,
            event: event.clone(),
            note_positions: vec![],
            note_x_offsets: vec![],
            shared_noteheads: vec![],
            shared_rest: false,
            display_pitches: vec![],
            stem_up: !rm.part.uses_stemmed_solo() || seq.forced_stem_up.unwrap_or(true),
            id: event_layout_id(event, rm.index, vi, events.len()),
            grace_notes: Vec::new(),
            num_voices,
            sequence_staff: seq_staff,
            beat_position: 0.0,
        });
    } else {
        let mut pending_grace: Vec<GraceNoteLayout> = Vec::new();
        let voice_ottavas: Vec<_> = resolved_ottavas
            .iter()
            .filter(|ottava| ottava.voice.is_none() || ottava.voice == seq.voice)
            .cloned()
            .collect();
        layout_sequence_content(
            &seq.content,
            &mut events,
            &mut tuplet_groups,
            &mut multi_note_tremolo_groups,
            &mut beat_cursor,
            &mut pending_grace,
            1.0, // no duration scaling at top level
            total_beats,
            content_width,
            start_x + prefix_width,
            clef_changes,
            num_voices,
            vi,
            rm.index,
            &voice_ottavas,
            log_spacing,
            StemContext::for_sequence(seq, contesting_voices),
            seq_staff,
            rm.display_transposition_for_source(seq.source_part_index),
            rm.kit.as_ref(),
        );

        if !pending_grace.is_empty() {
            if let Some(last_event) = events.last_mut() {
                for grace in &mut pending_grace {
                    grace.after_main = true;
                }
                last_event.grace_notes.append(&mut pending_grace);
            }
        }
    }

    super::super::grace::position_grace_notes(
        &mut events,
        grace_context,
        clef_changes,
        measure_acc,
        sp,
    );

    if let Some(source_index) = seq.source_seq_index {
        for (index, event) in events.iter_mut().enumerate() {
            if event.event.id.is_none() && event.id.is_some() {
                event.id =
                    event_layout_id(&event.event, rm.index, source_index, index).map(
                        |id| match seq.source_part_index {
                            Some(part) => element_id::source_auto_event_id(part, &id),
                            None => id,
                        },
                    );
            }
        }
    }

    VoiceLayout {
        voice_index: vi,
        events: super::super::arena::EventArena::from_events(events),
        tuplet_groups,
        multi_note_tremolo_groups,
        part_index_override: seq.source_part_index,
        seq_index_override: seq.source_seq_index,
    }
}

pub(super) fn layout_measure_inner(
    rm: &ResolvedMeasure,
    sp: f64,
    start_x: f64,
    config: &LayoutConfig,
    forced_width: Option<f64>,
    forced_prefix: Option<AlignedPrefix>,
    resolved_ottavas: &[ResolvedOttavaRange],
    common_shortest_beats: f64,
    shared_log_spacing: Option<&LogSpacing>,
    part_mid_clef_beats: &[f64],
    is_system_start: bool,
) -> MeasureLayout {
    let is_first = rm.index == 0;
    let is_pickup = is_first && matches!(rm.global.number, Some(0));
    let prefix = prefix_layout(
        rm,
        sp,
        is_system_start,
        forced_prefix,
        None,
        PrefixContext::MeasureLayout,
        config,
    );
    let prefix_width = prefix.width;
    let bar_rest_has_visible_prefix =
        has_visible_measure_prefix(rm, is_system_start, is_first, prefix.leading_clef_gap);

    // For pickup bar 0, spacing should reflect only notated anacrusis duration.
    let total_beats = layout_total_beats(rm);
    let mut clef_changes = rm.part.clef_changes();
    if clef_changes.is_empty() {
        clef_changes.push((0.0, Clef::treble()));
    }

    // The shared spacing map already carries the system-wide conditional clef
    // clearance. Keep the beat union here only to place glyphs on owning staves.
    let mut gap_beats: Vec<f64> = clef_changes
        .iter()
        .map(|(b, _)| *b)
        .filter(|b| *b > 0.001)
        .chain(part_mid_clef_beats.iter().copied().filter(|b| *b > 0.001))
        .collect();
    gap_beats.sort_by(f64::total_cmp);
    gap_beats.dedup_by(|a, b| (*a - *b).abs() < 0.001);

    // Layout each voice (sequence)
    let mut voice_layouts = Vec::new();
    let num_voices = rm.part.sequences.len();
    // Stem hints apply only while another sequence engraves visible content;
    // `space`-only and absent sequences do not displace anything.
    let contesting_voices = contesting_voice_count(&rm.part.sequences);

    // Build logarithmic spacing map from all voices in this measure,
    // or use a shared spacing map for cross-staff beat alignment.
    let local_log_spacing;
    let log_spacing = if let Some(shared) = shared_log_spacing {
        shared
    } else {
        local_log_spacing = build_log_spacing_for_resolved_measure(
            rm,
            total_beats,
            common_shortest_beats,
            config,
            is_system_start,
        );
        &local_log_spacing
    };
    let min_content_width = if is_pickup { 1.5 * sp } else { 4.0 * sp };
    let trailing_barline_extra =
        super::super::render_barlines::trailing_barline_extra_width(rm, config, sp);
    let fixed_width =
        prefix_width + super::MEASURE_TRAILING_PADDING_SP * sp + trailing_barline_extra;
    let chord_content_width = chord_symbol_content_width(rm, config, sp);
    let minimum_rhythmic_content_width = (log_spacing.minimum_total * sp)
        .max(min_content_width)
        .max(chord_content_width);
    let rigid_measure_width = fixed_width + minimum_rhythmic_content_width;
    let forced_width = forced_width.map(|width| {
        super::super::space_requests::reconcile_caesura_rigid_width(rm, width, rigid_measure_width)
            .max(fixed_width + chord_content_width)
    });
    let natural_content_width = (log_spacing.total_width * sp)
        .max(minimum_rhythmic_content_width)
        .max(skyline_min_content_width(
            &rm.part.sequences,
            total_beats,
            &rm.active_key,
            config,
            sp,
            common_shortest_beats,
        ));
    let content_width = if let Some(fw) = forced_width {
        // The forced width already includes structural barline overhead from
        // the natural-width and system-justification passes. Justification
        // keeps this floor; should a bar still fall short, it widens so the
        // closing barline follows the content rather than cutting through it.
        (fw - fixed_width).max(compressed_content_floor(rm, config, sp))
    } else {
        natural_content_width
    };
    let measure_width = fixed_width + content_width;

    let suppressed_note_ids = if is_system_start {
        HashSet::new()
    } else {
        rm.tie_continuation_ids.iter().cloned().collect()
    };
    let grace_context = super::super::grace::GraceSpacingContext {
        key: &rm.active_key,
        transposition: rm.display_transposition(),
        clef: None,
        kit: rm.kit.as_ref(),
        suppressed_note_ids: Some(&suppressed_note_ids),
        config,
    };
    let mut measure_acc = HashMap::new();
    for (vi, seq) in rm.part.sequences.iter().enumerate() {
        let vl = layout_voice_for_measure(
            seq,
            vi,
            rm,
            num_voices,
            contesting_voices,
            sp,
            start_x,
            prefix_width,
            content_width,
            measure_width,
            bar_rest_has_visible_prefix,
            total_beats,
            &clef_changes,
            resolved_ottavas,
            log_spacing,
            &grace_context,
            &mut measure_acc,
        );
        voice_layouts.push(vl);
    }

    // Normalize stem direction across beam groups (see helper for rationale).
    let beamed_ids = normalize_beam_group_stem_directions(&mut voice_layouts, rm, config);

    // Apply horizontal notehead offsets for multi-voice collisions.
    // See `apply_multi_voice_horizontal_offsets` for the algorithm details.
    apply_multi_voice_horizontal_offsets(&mut voice_layouts, config, sp, rm.kit.as_ref());

    // Place mid-measure clefs inside the clearance already reserved by the
    // shared spacing map. No post-layout event shift is needed.
    let mut mid_clef_layouts: Vec<MidClefChange> = Vec::new();

    for &beat in &gap_beats {
        // `gap_beats` is the part-level union (all entries > 0.001).
        // Anchor the clef on the actual x of the first event at or after the
        // change's beat, rather than interpolating the beat linearly across the
        // measure. Note spacing is logarithmic and tuplets place onsets at
        // non-integer beats, so a linear beat→x mapping drifts away from the
        // real note positions — most visibly when the change follows a triplet.
        // `beat_position` and `beat` are both in quarter-note beats.
        let target_event = voice_layouts
            .iter()
            .flat_map(|vl| {
                (0..vl.events.len())
                    .filter(|&i| vl.events.beat_position(i) >= beat - 0.001)
                    .map(|i| (vl.events.beat_position(i), vl.events.x(i)))
            })
            .min_by(|left, right| left.1.total_cmp(&right.1));

        // Render the clef glyph only when THIS staff owns a change at this beat;
        // sibling-driven clearance only keeps rhythmic columns aligned.
        if let Some((_, clef)) = clef_changes
            .iter()
            .find(|(b, _)| *b > 0.001 && (*b - beat).abs() < 0.001)
        {
            let target_x = target_event
                .map(|(_, x)| x)
                .unwrap_or(start_x + prefix_width + content_width);
            let column_width = mid_clef_column_width_sp(clef) * sp;
            let fixed_material = target_event
                .map(|(target_beat, _)| rigid_delta_before(log_spacing, target_beat) * sp)
                .unwrap_or(column_width);
            let preceding_right = voice_layouts
                .iter()
                .flat_map(|voice| {
                    (0..voice.events.len())
                        .filter(|&index| voice.events.beat_position(index) < beat - 0.001)
                        .map(|index| {
                            event_right_edge(
                                &voice.events,
                                index,
                                sp,
                                &grace_context,
                                &clef_changes,
                                &beamed_ids,
                            )
                        })
                })
                .max_by(f64::total_cmp);
            let preferred_x = target_x - fixed_material.max(column_width);
            // The column includes its left pad: keep its start after all
            // preceding chord and after-grace ink.
            let x = preceding_right.map_or(preferred_x, |right| preferred_x.max(right));
            mid_clef_layouts.push(MidClefChange {
                clef: clef.clone(),
                x,
            });
        }
    }

    let chord_symbol_offsets = rm
        .chord_symbols
        .iter()
        .flatten()
        .map(|chord| log_spacing.lookup_x(chord.position.beats(), content_width, prefix_width))
        .collect();

    let mut measure = MeasureLayout {
        cutaway: Default::default(),
        x: start_x,
        width: measure_width,
        resolved: rm.clone(),
        voice_layouts,
        prefix_width,
        first_onset_padding: prefix.first_onset_padding,
        time_signature_x_offset: prefix.time_signature_x_offset,
        trailing_barline_extra,
        mid_clef_changes: mid_clef_layouts,
        chord_symbol_offsets,
        multimeasure_rest_count: None,
        multimeasure_rest_label: None,
        multimeasure_rest_trailing_barline: None,
        part_index: 0,
        is_first_on_system: false,
        show_system_objects: true,
        is_first_staff: true,
        is_last_staff: true,
    };
    resolve_voice_rest_conflicts(&mut measure, sp, config);
    measure
}

fn has_visible_measure_prefix(
    measure: &ResolvedMeasure,
    is_system_start: bool,
    is_first: bool,
    leading_clef_gap: f64,
) -> bool {
    is_system_start
        || is_first
        || measure.global.repeat_start.is_some()
        || measure.key_signature_changed()
        || measure.global.time.is_some()
        || leading_clef_gap > 0.0
}
