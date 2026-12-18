//! Per-staff measure splitting for grand-staff/multi-staff parts.
//!
//! A part with more than one staff (piano, organ, condensed grand staff)
//! authors its sequences, clefs, dynamics, and staff-local
//! meter declarations across all its staves in one flat `PartMeasure`. This
//! module derives the single-staff view the layout engine actually lays
//! out: filtering every staff-taggable field down to one staff number, and
//! resolving clef inheritance across measures for that staff.

use crate::model::*;

pub(crate) fn dynamic_presentation_staff(
    pm: &PartMeasure,
    group: &DynamicGroup,
    staff_count: u32,
    visible_staves: &[u32],
) -> u32 {
    if let Some(staff) = group.staff {
        return staff;
    }
    let preferred =
        preferred_direction_staff(pm, group.voice.as_deref(), group.placement, staff_count);
    if visible_staves.is_empty() || visible_staves.contains(&preferred) || group.voice.is_some() {
        return preferred;
    }
    if group.placement == Some(MultiStaffPlacement::Below) {
        visible_staves.last().copied().unwrap_or(preferred)
    } else {
        visible_staves.first().copied().unwrap_or(preferred)
    }
}

/// Whether a between-staff dynamic shares its gap with a different dynamic
/// owned by the neighbouring staff at the same moment, so each must sit in
/// the half of the gap nearest its own staff.
pub(crate) fn shares_between_gap(
    pm: &PartMeasure,
    group: &DynamicGroup,
    staff_count: u32,
    visible_staves: &[u32],
    staff_num: u32,
) -> bool {
    let between_gap = |group: &DynamicGroup| {
        (staff_count > 1 && group.has_printed_marking() && group.requests_between_lane()).then(
            || {
                // A bottom-staff between dynamic uses the gap above it.
                dynamic_presentation_staff(pm, group, staff_count, visible_staves)
                    .min(staff_count - 1)
            },
        )
    };
    let Some(gap) = between_gap(group) else {
        return false;
    };
    pm.dynamics.iter().flatten().any(|other| {
        other.position.fraction == group.position.fraction
            && (other.display_value() != group.display_value()
                || other.glyphs != group.glyphs
                || other.prefix != group.prefix
                || other.suffix != group.suffix)
            && dynamic_presentation_staff(pm, other, staff_count, visible_staves) != staff_num
            && between_gap(other) == Some(gap)
    })
}

pub(crate) fn preferred_direction_staff(
    pm: &PartMeasure,
    voice: Option<&str>,
    placement: Option<MultiStaffPlacement>,
    staff_count: u32,
) -> u32 {
    if let Some(voice) = voice {
        let sequence = pm
            .sequences
            .iter()
            .find(|sequence| sequence.voice.as_deref() == Some(voice))
            .or_else(|| {
                voice
                    .strip_prefix('v')
                    .and_then(|number| number.parse::<usize>().ok())
                    .and_then(|number| number.checked_sub(1))
                    .and_then(|index| pm.sequences.get(index))
            });
        if let Some(sequence) = sequence {
            return sequence.staff.unwrap_or(1);
        }
    }

    match placement {
        Some(MultiStaffPlacement::Below) => staff_count,
        // Standard engraving practice: an unscoped keyboard dynamic belongs
        // in the uppermost available inter-staff lane, not on every staff.
        Some(MultiStaffPlacement::Above)
        | Some(MultiStaffPlacement::Between)
        | Some(MultiStaffPlacement::Auto)
        | None => 1,
    }
}

/// Split a PartMeasure's sequences and clefs by staff number.
/// Returns a new PartMeasure containing only sequences and clefs for the given staff.
/// When no clefs match the target staff but the original had clefs, a conventional
/// default is provided: G clef for staff 1, F clef for staff 2+.
#[allow(dead_code)] // Prepared for per-staff incremental resolution; current callers still use the whole-part path.
pub(crate) fn split_part_measure_by_staff(pm: &PartMeasure, staff_num: u32) -> PartMeasure {
    let staff_count = pm
        .sequences
        .iter()
        .filter_map(|sequence| sequence.staff)
        .chain(pm.clefs.iter().flatten().filter_map(|clef| clef.staff))
        .max()
        .unwrap_or(1)
        .max(staff_num);
    split_part_measure_by_staff_count(pm, staff_num, staff_count)
}

pub(super) fn split_part_measure_by_staff_count(
    pm: &PartMeasure,
    staff_num: u32,
    staff_count: u32,
) -> PartMeasure {
    let sequences: Vec<_> = pm
        .sequences
        .iter()
        .enumerate()
        .filter(|(_, sequence)| sequence.staff.unwrap_or(1) == staff_num)
        .map(|(index, sequence)| {
            let mut sequence = sequence.clone();
            sequence.source_seq_index = Some(sequence.source_seq_index.unwrap_or(index));
            sequence
        })
        .collect();
    let clefs = pm.clefs.as_ref().map(|clefs| {
        clefs
            .iter()
            .filter(|c| c.staff.unwrap_or(1) == staff_num)
            .cloned()
            .collect()
    });
    PartMeasure {
        clefs,
        sequences,
        arpeggios: if staff_num == 1 {
            pm.arpeggios.clone()
        } else {
            None
        },
        non_arpeggios: if staff_num == 1 {
            pm.non_arpeggios.clone()
        } else {
            None
        },
        beams: pm.beams.clone(),
        dynamics: pm.dynamics.as_ref().map(|groups| {
            groups
                .iter()
                .filter(|group| {
                    dynamic_presentation_staff(pm, group, staff_count, &[]) == staff_num
                })
                .cloned()
                .map(|mut group| {
                    group.placement_above = group.resolved_placement_above(staff_count, staff_num);
                    group.shares_between_gap =
                        shares_between_gap(pm, &group, staff_count, &[], staff_num);
                    group
                })
                .collect()
        }),
        ottavas: pm.ottavas.as_ref().and_then(|ottavas| {
            let filtered: Vec<_> = ottavas
                .iter()
                .filter(|ottava| ottava.staff.unwrap_or(1) == staff_num)
                .cloned()
                .collect();
            (!filtered.is_empty()).then_some(filtered)
        }),
        // A simile sign is engraved on every staff of the part, like a
        // whole-measure rest.
        measure_repeat: pm.measure_repeat.clone(),
        string_configs: (staff_num == 1)
            .then(|| pm.string_configs.clone())
            .flatten(),
        projected_string_configs: if staff_num == 1 {
            pm.projected_string_configs.clone()
        } else {
            Vec::new()
        },
        staff_configs: pm.staff_configs.as_ref().and_then(|configs| {
            let filtered: Vec<_> = configs
                .iter()
                .filter(|config| config.staff.unwrap_or(1) == staff_num)
                .cloned()
                .collect();
            (!filtered.is_empty()).then_some(filtered)
        }),
        pedals: pm.pedals.as_ref().and_then(|pedals| {
            let filtered: Vec<_> = pedals
                .iter()
                .filter(|pedal| pedal.staff.unwrap_or(1) == staff_num)
                .cloned()
                .collect();
            (!filtered.is_empty()).then_some(filtered)
        }),
        harp_pedals: pm.harp_pedals.as_ref().and_then(|settings| {
            let filtered: Vec<_> = settings
                .iter()
                .filter(|setting| setting.presentation_staff(staff_count) == staff_num)
                .cloned()
                .collect();
            (!filtered.is_empty()).then_some(filtered)
        }),
        expressions: pm.expressions.as_ref().and_then(|expressions| {
            let filtered: Vec<_> = expressions
                .iter()
                .filter(|expression| {
                    expression.staff.unwrap_or_else(|| {
                        preferred_direction_staff(
                            pm,
                            expression.voice.as_deref(),
                            expression.placement,
                            staff_count,
                        )
                    }) == staff_num
                })
                .cloned()
                .collect();
            (!filtered.is_empty()).then_some(filtered)
        }),
        condensing_override: pm.condensing_override.clone(),
        grouping_display_overrides: pm
            .grouping_display_overrides
            .as_ref()
            .and_then(|overrides| {
                let filtered: Vec<_> = overrides
                    .iter()
                    .filter(|o| o.staff == staff_num)
                    .cloned()
                    .collect();
                (!filtered.is_empty()).then_some(filtered)
            }),
        staff_meters: pm.staff_meters.as_ref().and_then(|changes| {
            let filtered: Vec<_> = changes
                .iter()
                .filter(|change| change.staff() == staff_num)
                .cloned()
                .collect();
            (!filtered.is_empty()).then_some(filtered)
        }),
        instrument_changes: pm.instrument_changes.clone(),
        condensing_labels: pm.condensing_labels.clone(),
    }
}

/// Returns a conventional default clef for a given staff number.
/// Staff 1: G clef (treble). Staff 2+: F clef (bass).
pub(crate) fn default_clef_for_staff(staff_num: u32) -> PositionedClef {
    if staff_num <= 1 {
        PositionedClef {
            clef: Clef::treble(),
            position: None,
            staff: Some(staff_num),
        }
    } else {
        PositionedClef {
            clef: Clef {
                sign: ClefSign::F,
                staff_position: 2,
                color: None,
                glyph: None,
                octave: None,
                show_octave: None,
                hide: None,
            },
            position: None,
            staff: Some(staff_num),
        }
    }
}

/// Resolve measures for a specific staff of a grand staff part.
/// Inherits clefs across measures: if a measure has no clef for this staff,
/// the last active clef from a previous measure is carried forward.
pub(crate) fn resolve_measures_for_staff(
    score: &Score,
    part_index: usize,
    staff_num: u32,
) -> Vec<ResolvedMeasure> {
    let base = super::resolve_measures(score, part_index);
    let staff_count = score.parts.get(part_index).map_or(1, |part| part.staves);
    let mut last_clef: Option<PositionedClef> = None;
    let mut active_staff_lines = super::super::staff_lines::DEFAULT_STAFF_LINES;

    // Resolve this staff's effective staff-local meter at every measure
    // index up front (declarations inherit until changed/reset — see
    // `crate::model::staff_meter`), from the *unfiltered* part measures so
    // every staff's declarations are visible regardless of resolution order.
    let global_time_at = crate::model::effective_time_signature_table(&score.global.measures);
    let (staff_meter_table, _issues) = score
        .parts
        .get(part_index)
        .map(|part| {
            crate::model::staff_meter::resolve_staff_meter_table(&part.measures, &global_time_at)
        })
        .unwrap_or_else(|| (Vec::new(), Vec::new()));
    let staff_has_lyrics = score
        .parts
        .get(part_index)
        .is_some_and(|part| super::part_staff_has_lyrics(part, staff_num));

    let mut resolved: Vec<_> = base
        .into_iter()
        .map(|rm| {
            let mut split = split_part_measure_by_staff_count(&rm.part, staff_num, staff_count);

            let mut measure_clefs = split.clefs.take().unwrap_or_default();
            measure_clefs.sort_by(|a, b| {
                let (an, ad) = a.position.as_ref().map(|p| p.fraction).unwrap_or((0, 1));
                let (bn, bd) = b.position.as_ref().map(|p| p.fraction).unwrap_or((0, 1));
                let left = an as i64 * bd as i64;
                let right = bn as i64 * ad as i64;
                left.cmp(&right)
            });

            // Ensure each measure has a beat-0 clef context for pitch mapping.
            // Carried/default clefs are represented with position (0,1) so they
            // participate in active-clef resolution without rendering a start change.
            let has_start_clef = measure_clefs.iter().any(|c| {
                let (n, _) = c.position.as_ref().map(|p| p.fraction).unwrap_or((0, 1));
                n == 0
            });

            if !has_start_clef {
                let mut start_clef = if let Some(ref inherited) = last_clef {
                    inherited.clone()
                } else {
                    default_clef_for_staff(staff_num)
                };
                start_clef.position = Some(RhythmicPosition { fraction: (0, 1) });
                measure_clefs.insert(0, start_clef);
            }

            if let Some(c) = measure_clefs.last() {
                last_clef = Some(c.clone());
            }

            split.clefs = Some(measure_clefs);
            let measure_staff_lines = super::super::staff_lines::resolve_measure_staff_lines(
                &mut active_staff_lines,
                split.staff_configs.as_deref(),
            );

            ResolvedMeasure {
                index: rm.index,
                use_beams: rm.use_beams,
                global: rm.global,
                part: split,
                chord_symbols: if staff_num == 1 {
                    rm.chord_symbols
                } else {
                    None
                },
                tie_continuation_ids: rm.tie_continuation_ids.clone(),
                spanning_beams: Vec::new(),
                repeat_glissandos: rm.repeat_glissandos,
                measure_repeat_covered: rm.measure_repeat_covered,
                trailing_barline_kind: rm.trailing_barline_kind,
                prev_barline_type: rm.prev_barline_type,
                prev_has_repeat_end: rm.prev_has_repeat_end,
                active_time: rm.active_time,
                active_key: rm.active_key,
                repeat_key_restatement_from: rm.repeat_key_restatement_from,
                repeat_time_restatement: rm.repeat_time_restatement,
                repeat_clef_restatement: rm.repeat_clef_restatement,
                repeat_ending_brackets: rm.repeat_ending_brackets,
                cutaway_entry: rm.cutaway_entry,
                prev_key: rm.prev_key,
                system_end: Default::default(),
                active_staff_lines: measure_staff_lines,
                transposition: None,
                written_diatonic_adjustment: 0,
                source_transpositions: Default::default(),
                condensing_change: rm.condensing_change,
                kit: rm.kit.clone(),
                staff_has_lyrics,
                staff_has_tablature: rm.staff_has_tablature,
                staff_tablature_only: rm.staff_tablature_only,
                effective_staff_meter: staff_meter_table
                    .get(rm.index)
                    .and_then(|staves| staves.get(&staff_num))
                    .cloned(),
            }
        })
        .collect();
    super::apply_repeat_signature_restatements(&mut resolved, &score.global.measures);
    super::attach_spanning_beams(&mut resolved);
    resolved
}
