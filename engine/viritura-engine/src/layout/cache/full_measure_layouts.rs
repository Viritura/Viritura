//! Retained full measure layouts. Entries are stored at x = 0 so an unchanged
//! measure can be placed anywhere on its system without being laid out again.

use super::config::LayoutConfig;
use super::spacing::LogSpacing;
use super::storage::{CachedMeasureLayout, LayoutCache, RetainedMeasure};
use super::types::MeasureLayout;
use crate::layout::measure::AlignedPrefix;
use crate::model::measure::ResolvedMeasure;
use std::collections::hash_map::DefaultHasher;
use std::hash::{Hash, Hasher};

/// Retention hash for a measure laid out against shared system spacing:
/// content, forced width, aligned prefix, spacing columns, and any mid-measure
/// clef beats contributed by other staves of the part.
pub(crate) fn compound_layout_hash(
    content_hash: u64,
    forced_width: f64,
    spacing: &LogSpacing,
    prefix: AlignedPrefix,
    part_mid_clef_beats: &[f64],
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
    // Compressed systems place onsets from the rigid and minimum widths, which
    // can change while the elastic mapping stays the same.
    for widths in [&spacing.rigid_widths, &spacing.minimum_widths] {
        widths.len().hash(&mut hasher);
        for width in widths {
            width.to_bits().hash(&mut hasher);
        }
    }
    spacing.rigid_total.to_bits().hash(&mut hasher);
    spacing.minimum_total.to_bits().hash(&mut hasher);
    spacing.base_sp.to_bits().hash(&mut hasher);
    for &beat in part_mid_clef_beats {
        beat.to_bits().hash(&mut hasher);
    }
    hasher.finish()
}

impl CachedMeasureLayout {
    /// Rebuild the measure layout at x = 0. System placement flags start at
    /// their defaults; the caller assigns them for the measure's position.
    pub(crate) fn into_measure_layout(
        self,
        resolved: &ResolvedMeasure,
        config: &LayoutConfig,
        sp: f64,
    ) -> MeasureLayout {
        MeasureLayout {
            cutaway: Default::default(),
            x: 0.0,
            width: self.width,
            resolved: resolved.clone(),
            voice_layouts: self.voice_layouts,
            prefix_width: self.prefix_width,
            first_onset_padding: self.first_onset_padding,
            time_signature_x_offset: self.time_signature_x_offset,
            trailing_barline_extra: crate::layout::render_barlines::trailing_barline_extra_width(
                resolved, config, sp,
            ),
            mid_clef_changes: self.mid_clef_changes,
            chord_symbol_offsets: self.chord_symbol_offsets,
            multimeasure_rest_count: None,
            multimeasure_rest_label: None,
            multimeasure_rest_trailing_barline: None,
            part_index: 0,
            is_first_on_system: false,
            show_system_objects: true,
            is_first_staff: true,
            is_last_staff: true,
        }
    }
}

impl RetainedMeasure {
    /// Keep a measure, laid out at its final x, for reuse in the next pass.
    pub(crate) fn retain(ml: MeasureLayout, compound_hash: u64) -> Self {
        Self {
            compound_hash,
            x: ml.x,
            width: ml.width,
            prefix_width: ml.prefix_width,
            first_onset_padding: ml.first_onset_padding,
            time_signature_x_offset: ml.time_signature_x_offset,
            resolved: ml.resolved,
            voice_layouts: ml.voice_layouts,
            mid_clef_changes: ml.mid_clef_changes,
            chord_symbol_offsets: ml.chord_symbol_offsets,
        }
    }
}

impl LayoutCache {
    /// Retain a measure layout computed at x = 0.
    pub(crate) fn store_full_layout(
        &mut self,
        cache_key: usize,
        hash: u64,
        layout: &MeasureLayout,
    ) {
        self.set_full_layout(
            cache_key,
            hash,
            layout.width,
            &layout.voice_layouts,
            layout.prefix_width,
            layout.first_onset_padding,
            layout.time_signature_x_offset,
            &layout.mid_clef_changes,
            &layout.chord_symbol_offsets,
        );
    }
}

/// Reuse the retained layout when the `(cache_key, hash)` entry matches,
/// otherwise lay the measure out at x = 0 and retain it. Either way the
/// result is placed at `x`.
pub(crate) fn place_full_measure_layout(
    cache: Option<&mut LayoutCache>,
    (cache_key, hash): (usize, u64),
    resolved: &ResolvedMeasure,
    config: &LayoutConfig,
    sp: f64,
    x: f64,
    layout_at_origin: impl FnOnce() -> MeasureLayout,
) -> MeasureLayout {
    let cached = cache
        .as_deref()
        .and_then(|cache| cache.get_full_layout(cache_key, hash));
    let mut layout = if let Some(cached) = cached {
        cached.into_measure_layout(resolved, config, sp)
    } else {
        let layout = layout_at_origin();
        if let Some(cache) = cache {
            cache.store_full_layout(cache_key, hash, &layout);
        }
        layout
    };
    layout.translate_x(x);
    layout
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn compound_hash_covers_compression_floors() {
        let spacing = LogSpacing {
            mapping: vec![(0.0, 0.0), (1.0, 4.0)],
            total_width: 8.0,
            rigid_widths: vec![0.0, 1.0],
            rigid_total: 2.0,
            minimum_widths: vec![0.0, 2.0],
            minimum_total: 4.0,
            base_sp: 10.0,
        };
        let hash = |spacing: &LogSpacing| {
            compound_layout_hash(1, 100.0, spacing, AlignedPrefix::default(), &[])
        };
        let original = hash(&spacing);
        let variants: [fn(&mut LogSpacing); 5] = [
            |s| s.rigid_widths[1] = 1.5,
            |s| s.rigid_total = 2.5,
            |s| s.minimum_widths[1] = 2.5,
            |s| s.minimum_total = 4.5,
            |s| s.base_sp = 12.0,
        ];
        for change in variants {
            let mut changed = spacing.clone();
            change(&mut changed);
            assert_ne!(original, hash(&changed));
        }
    }
}
