//! Measurement contract for a measure's prefix furniture.
//!
//! The prefix is everything engraved before the first note: a repeat-start
//! barline, a restated or changed clef, the key signature, the time
//! signature, and the clearance the first event's accidental needs. Two
//! Measurement, alignment, and rendering all consume [`PrefixLayout`], so the
//! glyph sequence and its reserved width cannot drift into separate rules.

#![allow(unused_imports)]

use super::super::config::LayoutConfig;
use super::super::measure::helpers::collect_flat_events;
use super::super::render_barlines::{
    barline_right_extent, defers_repeat_start, leading_barline_advance, measure_start_barline_kind,
};
use super::super::render_signatures::{clef_prefix_advance_sp, key_signature_layout};
use super::super::resolve::*;
use super::super::spacing::{
    accidental_padding_sp, event_accidental_extent_sp, notes_contain_second,
};
use super::incoming_continuations::IncomingContinuations;
use crate::model::*;
use crate::render::smufl::smufl;
use std::borrow::Borrow;
use std::collections::{HashMap, HashSet};

/// Ink-to-ink clearance between a key signature and a following time signature.
pub(crate) const KEY_TO_TIME_GAP_SP: f64 = 0.3;
pub(crate) const PREFIX_TO_ONSET_GAP_SP: f64 = 1.2;

#[derive(Clone, Copy, Debug, Default)]
pub(crate) struct AlignedPrefix {
    pub(crate) width: f64,
    pub(crate) first_onset_padding: f64,
    pub(crate) time_signature_reserve: f64,
}

impl AlignedPrefix {
    pub(crate) fn reserve_first_onset_padding(&mut self, padding: f64) {
        let extra = (padding - self.first_onset_padding).max(0.0);
        self.width += extra;
        self.first_onset_padding += extra;
    }
}

#[derive(Clone, Copy, Debug)]
pub(crate) struct PrefixLayout {
    pub(crate) width: f64,
    pub(crate) leading_clef_gap: f64,
    pub(crate) barline_advance: f64,
    pub(crate) first_onset_padding: f64,
    pub(crate) defer_repeat_start: bool,
    pub(crate) time_signature_x_offset: Option<f64>,
    pub(crate) time_signature_reserve: Option<f64>,
}

fn first_onset_ink_padding_sp(
    rm: &ResolvedMeasure,
    config: &LayoutConfig,
    is_system_start: bool,
) -> f64 {
    const APPROACH_CLEARANCE_SP: f64 = 0.5;

    let mut notes = Vec::new();
    let mut max_notehead_left_extent = 0.0_f64;
    let mut enclosure_overhang = 0.0_f64;
    let suppressed_note_ids: HashSet<_> = if is_system_start {
        HashSet::new()
    } else {
        rm.tie_continuation_ids.iter().cloned().collect()
    };
    for sequence in &rm.part.sequences {
        for (beat, event) in collect_flat_events(&sequence.content, 0.0, 1.0) {
            if beat > 0.001 {
                break;
            }
            let notehead = smufl::notehead_glyph(&event.duration.base);
            let (head_x, _, head_width, _) = smufl::glyph_bbox(notehead);
            max_notehead_left_extent = max_notehead_left_extent.max((head_width - head_x).max(0.0));
            enclosure_overhang =
                enclosure_overhang.max(super::super::enclosures::event_horizontal_overhang(event));
            notes.extend(event.notes().iter().cloned());
        }
    }
    if notes.is_empty() && enclosure_overhang == 0.0 {
        return 0.0;
    }

    // Prefix geometry starts at the barline anchor, while the clearance rule
    // starts at its rightmost ink edge.
    let has_leading_barline =
        (rm.index != 0 && !is_system_start) || rm.global.repeat_start.is_some();
    let barline_right_ink = if has_leading_barline && !is_system_start {
        barline_right_extent(&measure_start_barline_kind(rm), config, 1.0)
    } else {
        0.0
    };
    let active_clef = if has_leading_barline {
        rm.part.clefs.as_ref().and_then(|clefs| {
            clefs
                .iter()
                .rfind(|positioned| {
                    positioned
                        .position
                        .as_ref()
                        .is_none_or(|position| position.beats() <= 0.001)
                })
                .map(|positioned| &positioned.clef)
        })
    } else {
        None
    };
    let accidental_extent = event_accidental_extent_sp(
        &notes,
        &rm.active_key,
        &mut HashMap::new(),
        active_clef,
        config.ledger_extension,
        Some(&suppressed_note_ids),
    );
    let accidental_padding = if accidental_extent > 0.0 {
        accidental_padding_sp(accidental_extent) + enclosure_overhang + barline_right_ink
    } else if enclosure_overhang > 0.0 {
        enclosure_overhang + APPROACH_CLEARANCE_SP + barline_right_ink
    } else {
        0.0
    };
    let cluster_padding = if notes_contain_second(&notes) {
        max_notehead_left_extent + enclosure_overhang + APPROACH_CLEARANCE_SP + barline_right_ink
    } else {
        0.0
    };
    let repeat_approach = if rm.repeat_glissandos.iter().any(|route| {
        route.start_measure == rm.index
            && rm.part.sequences.iter().any(|sequence| {
                collect_flat_events(&sequence.content, 0.0, 1.0)
                    .iter()
                    .any(|(_, event)| event.id.as_deref() == Some(route.glissando.target.as_str()))
            })
    }) {
        super::super::glissando::REPEAT_APPROACH_LENGTH_SP + 0.6
    } else {
        0.0
    };
    accidental_padding.max(cluster_padding) + repeat_approach
}

#[derive(Clone, Copy)]
pub(crate) enum PrefixContext {
    Alignment,
    MeasureLayout,
}

pub(crate) fn key_signature_prefix_width(rm: &ResolvedMeasure, sp: f64, restates_key: bool) -> f64 {
    let is_key_change = rm.key_signature_changed() || rm.repeat_key_restatement_from.is_some();
    if !(is_key_change || restates_key && rm.active_key.accidental_count() != 0) {
        return 0.0;
    }
    let cancel_from = rm
        .repeat_key_restatement_from
        .as_ref()
        .unwrap_or(&rm.prev_key);
    let cancel_count = if is_key_change {
        cancel_from.cancellation_count(&rm.active_key)
    } else {
        0
    };
    let clef = rm.part.first_clef_or_treble();
    let cancel_prev = (cancel_count > 0).then_some(cancel_from);
    key_signature_layout(0.0, 0.0, sp, &rm.active_key, &clef, cancel_prev).advance
}

/// Compute the canonical prefix geometry used by measurement and rendering.
pub(crate) fn prefix_layout(
    rm: &ResolvedMeasure,
    sp: f64,
    is_system_start: bool,
    forced_prefix: Option<AlignedPrefix>,
    forced_leading_clef_gap: Option<f64>,
    context: PrefixContext,
    config: &LayoutConfig,
) -> PrefixLayout {
    let is_first = rm.index == 0;
    let outboard_entry = rm.cutaway_entry && !is_first && !is_system_start;
    let displayed_time = (!outboard_entry)
        .then(|| rm.displayed_time_signature())
        .flatten();
    let mut prefix_width = 0.0;
    let barline_advance = leading_barline_advance(rm, is_system_start, config, sp);
    let defer_repeat_start = defers_repeat_start(rm, is_system_start);

    if defer_repeat_start {
        prefix_width += 1.5 * sp;
    }
    if rm.repeat_ending_brackets {
        prefix_width += 2.0 * crate::layout::render_measure::REPEAT_SIGNATURE_BRACKET_SP * sp;
        if rm.repeat_clef_restatement && (is_first || is_system_start || rm.prev_has_repeat_end) {
            prefix_width += crate::layout::render_measure::REPEAT_SIGNATURE_CLEF_GAP_SP * sp;
        }
    }

    let start_clef = rm.part.clefs.as_ref().and_then(|clefs| {
        clefs.iter().find(|pc| {
            pc.position
                .as_ref()
                .is_none_or(|position| position.fraction.0 == 0)
        })
    });
    let explicit_start_clef = rm
        .part
        .clefs
        .as_ref()
        .and_then(|clefs| clefs.iter().find(|pc| pc.position.is_none()));
    let leading_clef_gap = forced_leading_clef_gap.unwrap_or_else(|| {
        if !is_first
            && !rm.prev_has_repeat_end
            && explicit_start_clef.is_some_and(|pc| !pc.clef.is_hidden())
            && (matches!(context, PrefixContext::MeasureLayout) || !is_system_start)
        {
            crate::layout::render_measure::CLEF_CHANGE_LEADING_GAP_SP * sp
        } else {
            0.0
        }
    });
    match context {
        PrefixContext::Alignment if (is_first || is_system_start) => {
            if let Some(clef) = start_clef {
                let barline_advance = if is_first { 0.0 } else { 0.5 };
                prefix_width += (barline_advance + clef_prefix_advance_sp(&clef.clef)) * sp;
            }
        }
        PrefixContext::MeasureLayout if is_first => {
            if let Some(clef) = explicit_start_clef {
                prefix_width += clef_prefix_advance_sp(&clef.clef) * sp;
            }
        }
        _ => prefix_width += leading_clef_gap,
    }
    if !is_first
        && !is_system_start
        && rm.prev_has_repeat_end
        && explicit_start_clef.is_some_and(|pc| !pc.clef.is_hidden())
    {
        prefix_width += crate::layout::render_measure::CLEF_CHANGE_LEADING_GAP_SP * sp;
    }

    let restates_key = match context {
        PrefixContext::Alignment => is_first || is_system_start,
        PrefixContext::MeasureLayout => is_first,
    };
    let key_width =
        if !outboard_entry && crate::layout::render_signatures::staff_has_key_signature(rm) {
            key_signature_prefix_width(rm, sp, restates_key)
        } else {
            0.0
        };
    if key_width > 0.0 {
        prefix_width += key_width;
        if rm.global.time.is_some() || rm.repeat_time_restatement.is_some() {
            prefix_width += KEY_TO_TIME_GAP_SP * sp;
        }
    }

    if let Some(time) = displayed_time {
        let staff_override = crate::layout::time_signatures::staff_grouping_override(&rm.part);
        prefix_width += crate::layout::time_signatures::prefix_reserve(
            config.time_signature_settings,
            time,
            sp,
            staff_override,
        );
    }

    let has_prefix_furniture = prefix_width > 0.0;
    if has_prefix_furniture {
        prefix_width += PREFIX_TO_ONSET_GAP_SP * sp;
        prefix_width += barline_advance;
    } else {
        prefix_width = barline_advance;
    }

    // Reserve all left-extending first-onset ink in the prefix itself. The
    // shared onset map keeps beat columns aligned but must not advance beat
    // zero a second time.
    let first_onset_padding_sp = first_onset_ink_padding_sp(rm, config, is_system_start);
    let first_onset_padding = first_onset_padding_sp * sp;
    if has_prefix_furniture {
        prefix_width += first_onset_padding;
    } else {
        prefix_width = prefix_width.max(first_onset_padding);
    }

    let first_onset_padding = forced_prefix.map_or(first_onset_padding, |forced| {
        first_onset_padding.max(forced.first_onset_padding)
    });
    if let Some(forced) = forced_prefix {
        prefix_width = prefix_width.max(forced.width);
    }

    let has_first_onset_ink_padding = first_onset_padding > 0.0;
    let min_clearance = if (!is_first || prefix_width > 0.0) && !has_first_onset_ink_padding {
        1.5 * sp
    } else {
        0.0
    };
    prefix_width = prefix_width.max(min_clearance);
    let time_reserve = displayed_time.map(|time| {
        let staff_override = crate::layout::time_signatures::staff_grouping_override(&rm.part);
        crate::layout::time_signatures::prefix_reserve(
            config.time_signature_settings,
            time,
            sp,
            staff_override,
        )
    });
    let repeat_reserve = if defer_repeat_start { 1.5 * sp } else { 0.0 };
    let aligned_time_reserve = forced_prefix
        .map(|forced| forced.time_signature_reserve)
        .unwrap_or(0.0)
        .max(time_reserve.unwrap_or(0.0));

    PrefixLayout {
        width: prefix_width,
        leading_clef_gap,
        barline_advance,
        first_onset_padding,
        defer_repeat_start,
        time_signature_x_offset: time_reserve.map(|reserve| {
            prefix_width - first_onset_padding - repeat_reserve - aligned_time_reserve - 1.2 * sp
                + (aligned_time_reserve - reserve) * 0.5
        }),
        time_signature_reserve: time_reserve,
    }
}

/// Compose the system-wide prefix from independently aligned regions.
///
/// A clef change before the barline and first-onset ink after the barline may
/// occur on different staves. Taking one max over their totals would discard
/// one region; take each max separately so every staff retains one onset x.
pub(crate) fn compute_max_prefix_width<'a>(
    measures: impl IntoIterator<Item = &'a ResolvedMeasure>,
    sp: f64,
    is_system_start: bool,
    config: &LayoutConfig,
) -> AlignedPrefix {
    let (leading_gap, furniture_width, first_onset_padding, time_signature_reserve) = measures
        .into_iter()
        .map(|measure| {
            prefix_layout(
                measure,
                sp,
                is_system_start,
                None,
                None,
                PrefixContext::Alignment,
                config,
            )
        })
        .fold(
            (0.0_f64, 0.0_f64, 0.0_f64, 0.0_f64),
            |(max_leading, max_furniture, max_onset, max_time), layout| {
                (
                    max_leading.max(layout.leading_clef_gap),
                    max_furniture.max(
                        (layout.width - layout.leading_clef_gap - layout.first_onset_padding)
                            .max(0.0),
                    ),
                    max_onset.max(layout.first_onset_padding),
                    max_time.max(layout.time_signature_reserve.unwrap_or(0.0)),
                )
            },
        );
    AlignedPrefix {
        width: leading_gap + furniture_width + first_onset_padding,
        first_onset_padding,
        time_signature_reserve,
    }
}

/// First-onset padding a system opening on `measure_index` reserves for an
/// incoming slur or tie, found by scanning every earlier measure of the staff.
/// [`indexed_system_start_continuation_padding`] gives the same answer from
/// the staff's retained index.
pub(crate) fn system_start_continuation_padding<R: Borrow<ResolvedMeasure>>(
    resolved: &[R],
    measure_index: usize,
    sp: f64,
    config: &LayoutConfig,
) -> f64 {
    continuation_padding(
        resolved,
        measure_index,
        sp,
        config,
        |event_ids, note_ids| {
            resolved[..measure_index].iter().any(|previous| {
                #[cfg(test)]
                super::incoming_continuations::record_continuation_measure_scan();
                previous.borrow().part.sequences.iter().any(|sequence| {
                    collect_flat_events(&sequence.content, 0.0, 1.0)
                        .iter()
                        .any(|(_, event)| {
                            event
                                .slurs
                                .iter()
                                .flatten()
                                .any(|slur| event_ids.contains(slur.target.as_str()))
                                || event.notes().iter().any(|note| {
                                    note.ties.iter().flatten().any(|tie| {
                                        tie.target
                                            .as_deref()
                                            .is_some_and(|target| note_ids.contains(target))
                                    })
                                })
                        })
                })
            })
        },
    )
}

/// [`system_start_continuation_padding`] answered from the staff's retained
/// [`IncomingContinuations`], visiting only the opening measure. An index
/// built for a different staff length falls back to the scan.
pub(crate) fn indexed_system_start_continuation_padding(
    resolved: &[ResolvedMeasure],
    index: &IncomingContinuations,
    measure_index: usize,
    sp: f64,
    config: &LayoutConfig,
) -> f64 {
    if index.len() != resolved.len() {
        return system_start_continuation_padding(resolved, measure_index, sp, config);
    }
    continuation_padding(
        resolved,
        measure_index,
        sp,
        config,
        |event_ids, note_ids| index.sourced_before(measure_index, event_ids, note_ids),
    )
}

/// Read from a pass-local index, extending it only as systems advance.
pub(crate) fn system_start_continuation_padding_indexed<R: Borrow<ResolvedMeasure>>(
    resolved: &[R],
    index: &mut IncomingContinuations,
    measure_index: usize,
    sp: f64,
    config: &LayoutConfig,
) -> f64 {
    continuation_padding(
        resolved,
        measure_index,
        sp,
        config,
        |event_ids, note_ids| {
            index.extend_to(resolved, measure_index);
            index.sourced_before(measure_index, event_ids, note_ids)
        },
    )
}

fn continuation_padding<R: Borrow<ResolvedMeasure>>(
    resolved: &[R],
    measure_index: usize,
    sp: f64,
    config: &LayoutConfig,
    has_continuation: impl FnOnce(&HashSet<&str>, &HashSet<&str>) -> bool,
) -> f64 {
    if measure_index == 0 || (config.page_width.is_none() && config.horizon_chunk_width.is_some()) {
        return 0.0;
    }
    let Some(measure) = resolved.get(measure_index) else {
        return 0.0;
    };
    let measure = measure.borrow();
    let first_events: Vec<_> = measure
        .part
        .sequences
        .iter()
        .flat_map(|sequence| collect_flat_events(&sequence.content, 0.0, 1.0))
        .filter(|(beat, event)| *beat <= 0.001 && !event.notes().is_empty())
        .map(|(_, event)| event)
        .collect();
    let event_ids: HashSet<_> = first_events
        .iter()
        .filter_map(|event| event.id.as_deref())
        .collect();
    let note_ids: HashSet<_> = first_events
        .iter()
        .flat_map(|event| event.notes())
        .filter_map(|note| note.id.as_deref())
        .collect();
    if event_ids.is_empty() && note_ids.is_empty() {
        return 0.0;
    }
    if !has_continuation(&event_ids, &note_ids) {
        return 0.0;
    }
    // Standard engraving practice: reserve space for the broken curve rather
    // than shortening it into the repeated signature. Allow for a stem-side
    // tie endpoint tucked left of the first note.
    let approach = super::super::ties::INCOMING_CONTINUATION_REACH_SP
        + 0.5
        + super::super::ties::TIE_STEM_INWARD_TUCK_SP
        - PREFIX_TO_ONSET_GAP_SP;
    (first_onset_ink_padding_sp(measure, config, true) + approach) * sp
}

/// Fixed system-start furniture beyond the prefix in the natural measure budget.
pub(crate) fn compute_system_start_prefix_extra<'a>(
    measures: impl IntoIterator<Item = &'a ResolvedMeasure>,
    system_prefix: AlignedPrefix,
    sp: f64,
    config: &LayoutConfig,
) -> f64 {
    let natural_prefix = compute_max_prefix_width(measures, sp, false, config);
    (system_prefix.width - natural_prefix.width).max(0.0)
}

pub(crate) fn system_start_prefix_extra_for_measure(
    all_resolved: &[Vec<ResolvedMeasure>],
    measure_index: usize,
    system_prefix: AlignedPrefix,
    sp: f64,
    config: &LayoutConfig,
) -> f64 {
    compute_system_start_prefix_extra(
        all_resolved
            .iter()
            .filter_map(|resolved| resolved.get(measure_index)),
        system_prefix,
        sp,
        config,
    )
}

pub(crate) fn scale_for_system_prefix(
    natural_width: f64,
    prefix_extra: f64,
    available_width: f64,
    has_page_width: bool,
    is_last_system: bool,
    system_count: usize,
) -> f64 {
    if natural_width <= 0.0 || !has_page_width {
        return 1.0;
    }
    if is_last_system && natural_width + prefix_extra < available_width * 0.65 && system_count > 1 {
        1.0
    } else {
        ((available_width - prefix_extra) / natural_width).max(0.0)
    }
}

/// Preserve rhythmic width when independently aligned prefix regions make the
/// shared prefix wider than the largest staff-local prefix already budgeted.
pub(crate) fn natural_width_with_aligned_prefix(
    natural_width: f64,
    included_prefix_width: f64,
    aligned_prefix: AlignedPrefix,
) -> f64 {
    natural_width + (aligned_prefix.width - included_prefix_width).max(0.0)
}

/// Widen a measure's natural width for the prefix aligned across `measures`,
/// returning the widened width and the aligned prefix.
pub(crate) fn widen_for_aligned_prefix<'a, I>(
    natural_width: f64,
    measures: I,
    sp: f64,
    is_system_start: bool,
    config: &LayoutConfig,
) -> (f64, AlignedPrefix)
where
    I: IntoIterator<Item = &'a ResolvedMeasure>,
    I::IntoIter: Clone,
{
    let measures = measures.into_iter();
    let included_prefix = measures
        .clone()
        .map(|measure| compute_prefix_width(measure, sp, is_system_start, config))
        .fold(0.0_f64, f64::max);
    let aligned_prefix = compute_max_prefix_width(measures, sp, is_system_start, config);
    (
        natural_width_with_aligned_prefix(natural_width, included_prefix, aligned_prefix),
        aligned_prefix,
    )
}

/// Per-measure width shared by staves laid out against one system grid: the
/// widest staff-local natural width, widened for the aligned prefix.
pub(crate) fn aligned_staff_max_widths(
    natural_widths: &[Vec<f64>],
    all_resolved: &[Vec<ResolvedMeasure>],
    measure_count: usize,
    sp: f64,
    config: &LayoutConfig,
) -> Vec<f64> {
    (0..measure_count)
        .map(|mi| {
            let natural_width = natural_widths
                .iter()
                .filter_map(|widths| widths.get(mi))
                .copied()
                .fold(0.0_f64, f64::max);
            widen_for_aligned_prefix(
                natural_width,
                all_resolved.iter().filter_map(|resolved| resolved.get(mi)),
                sp,
                false,
                config,
            )
            .0
        })
        .collect()
}

pub(crate) fn compute_prefix_width(
    rm: &ResolvedMeasure,
    sp: f64,
    is_system_start: bool,
    config: &LayoutConfig,
) -> f64 {
    prefix_layout(
        rm,
        sp,
        is_system_start,
        None,
        None,
        PrefixContext::Alignment,
        config,
    )
    .width
}
