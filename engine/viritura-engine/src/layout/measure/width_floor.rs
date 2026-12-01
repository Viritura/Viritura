//! Minimum measure widths that system justification must preserve.

use super::super::config::LayoutConfig;
use super::prefix_width::{
    prefix_layout, system_start_prefix_extra_for_measure, AlignedPrefix, PrefixContext,
};
use crate::model::ResolvedMeasure;

pub(crate) fn chord_symbol_content_width(
    rm: &ResolvedMeasure,
    config: &LayoutConfig,
    sp: f64,
) -> f64 {
    super::super::render_annotations::chord_symbols_min_content_width(
        rm.chord_symbols.as_deref(),
        rm.active_time.measure_beats(),
        config.chord_symbol_style,
        sp,
    )
}

/// Narrowest rhythmic content a compressed measure keeps: room for a centred
/// bar rest (or a short anacrusis) and any chord-symbol text.
pub(crate) fn compressed_content_floor(
    rm: &ResolvedMeasure,
    config: &LayoutConfig,
    sp: f64,
) -> f64 {
    let is_pickup = rm.index == 0 && matches!(rm.global.number, Some(0));
    let base = if is_pickup { 1.5 } else { 4.0 } * sp;
    base.max(chord_symbol_content_width(rm, config, sp))
}

/// Narrowest justified width (excluding any courtesy-clef slot) at which the
/// measure's prefix, compressed content, and trailing barline ink do not
/// overlap. Must mirror the fixed overhead in `layout_measure_inner`.
pub(crate) fn justified_width_floor(
    rm: &ResolvedMeasure,
    sp: f64,
    config: &LayoutConfig,
    forced_prefix: Option<AlignedPrefix>,
    is_system_start: bool,
) -> f64 {
    let prefix = prefix_layout(
        rm,
        sp,
        is_system_start,
        forced_prefix,
        None,
        PrefixContext::MeasureLayout,
        config,
    );
    let barline = super::super::render_barlines::trailing_barline_extra_width(rm, config, sp)
        - super::super::courtesy_signatures::clef_slot_width(rm, sp);
    prefix.width
        + super::MEASURE_TRAILING_PADDING_SP * sp
        + barline
        + compressed_content_floor(rm, config, sp)
}

/// Justified width per system-local measure: the scaled natural width, plus
/// the continuation prefix on the system's first measure, floored by every
/// staff's content.
pub(crate) fn justified_system_widths(
    all_resolved: &[Vec<ResolvedMeasure>],
    sys_measures: &[usize],
    prefixes: &[AlignedPrefix],
    scaled_width: impl Fn(usize) -> f64,
    sp: f64,
    config: &LayoutConfig,
) -> Vec<f64> {
    let first_extra = sys_measures.first().map_or(0.0, |&first| {
        system_start_prefix_extra_for_measure(all_resolved, first, prefixes[0], sp, config)
    });
    let mut widths: Vec<f64> = sys_measures
        .iter()
        .enumerate()
        .map(|(smi, &mi)| scaled_width(mi) + if smi == 0 { first_extra } else { 0.0 })
        .collect();
    floor_system_widths(
        &mut widths,
        all_resolved.iter().map(Vec::as_slice),
        sys_measures,
        prefixes,
        sp,
        config,
    );
    widths
}

/// Floor each system-local width by its most demanding staff, preserving the
/// system total. `prefixes` holds the aligned prefix per system-local measure.
pub(crate) fn floor_system_widths<'a>(
    widths: &mut [f64],
    staves: impl Iterator<Item = &'a [ResolvedMeasure]> + Clone,
    sys_measures: &[usize],
    prefixes: &[AlignedPrefix],
    sp: f64,
    config: &LayoutConfig,
) {
    let floors: Vec<f64> = sys_measures
        .iter()
        .enumerate()
        .map(|(smi, &mi)| {
            staves
                .clone()
                .filter_map(|staff| staff.get(mi))
                .map(|rm| {
                    justified_width_floor(rm, sp, config, prefixes.get(smi).copied(), smi == 0)
                })
                .fold(0.0_f64, f64::max)
        })
        .collect();
    redistribute_above_floors(widths, &floors);
}

/// Keep every width at or above its floor while preserving the total: measures
/// above their floor give up width in proportion to their excess. When the
/// floors alone exceed the total, every measure sits at its floor and the
/// system overflows rather than letting barlines cut through content.
pub(crate) fn redistribute_above_floors(widths: &mut [f64], floors: &[f64]) {
    debug_assert_eq!(widths.len(), floors.len());
    if widths
        .iter()
        .zip(floors)
        .all(|(width, floor)| *width >= floor - 1e-6)
    {
        return;
    }
    let total: f64 = widths.iter().sum();
    let fixed: f64 = floors.iter().sum();
    let elastic: f64 = widths
        .iter()
        .zip(floors)
        .map(|(width, floor)| (width - floor).max(0.0))
        .sum();
    let scale = if elastic > 0.0 {
        (total - fixed).max(0.0) / elastic
    } else {
        0.0
    };
    for (width, floor) in widths.iter_mut().zip(floors) {
        *width = floor + (*width - floor).max(0.0) * scale;
    }
}
