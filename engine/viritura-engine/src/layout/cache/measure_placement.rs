use super::LayoutCache;
use crate::layout::config::LayoutConfig;
use crate::layout::measure::AlignedPrefix;
use crate::layout::spacing::LogSpacing;
use crate::layout::types::MeasureLayout;
use crate::model::ResolvedMeasure;
use std::collections::hash_map::DefaultHasher;
use std::hash::{Hash, Hasher};

pub(in crate::layout) fn compound_layout_hash(
    content_hash: u64,
    forced_width: f64,
    spacing: &LogSpacing,
    prefix: AlignedPrefix,
) -> u64 {
    let mut hasher = DefaultHasher::new();
    content_hash.hash(&mut hasher);
    forced_width.to_bits().hash(&mut hasher);
    prefix.width.to_bits().hash(&mut hasher);
    prefix.first_onset_padding.to_bits().hash(&mut hasher);
    for &(beat, x) in &spacing.mapping {
        beat.to_bits().hash(&mut hasher);
        x.to_bits().hash(&mut hasher);
    }
    spacing.total_width.to_bits().hash(&mut hasher);
    hasher.finish()
}

pub(in crate::layout) fn place_full_measure_layout(
    cache: Option<&mut LayoutCache>,
    key: (usize, u64),
    measure: &ResolvedMeasure,
    config: &LayoutConfig,
    sp: f64,
    x: f64,
    layout: impl FnOnce() -> MeasureLayout,
) -> MeasureLayout {
    let cached = cache
        .as_ref()
        .and_then(|cache| cache.get_full_layout(key.0, key.1));
    let mut result = if let Some(cached) = cached {
        MeasureLayout {
            x: 0.0,
            width: cached.width,
            resolved: measure.clone(),
            voice_layouts: cached.voice_layouts,
            prefix_width: cached.prefix_width,
            first_onset_padding: cached.first_onset_padding,
            time_signature_x_offset: cached.time_signature_x_offset,
            trailing_barline_extra: crate::layout::render_barlines::trailing_barline_extra_width(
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
        let result = layout();
        if let Some(cache) = cache {
            cache.set_full_layout(
                key.0,
                key.1,
                result.width,
                &result.voice_layouts,
                result.prefix_width,
                result.first_onset_padding,
                result.time_signature_x_offset,
                &result.mid_clef_changes,
            );
        }
        result
    };
    result.translate_x(x);
    result
}
