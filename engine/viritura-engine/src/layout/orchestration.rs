mod collect_measures;
mod grand_staff;
mod render_pipeline;
mod system_layout;

use super::{cache::LayoutCache, layout_score_with_config_cached, lyric_extenders, LayoutConfig};
use crate::model::{LayoutContext, Score};
use crate::render::DisplayList;

pub fn layout_score(score: &Score, part_index: usize, config: &LayoutConfig) -> DisplayList {
    layout_score_cached(score, part_index, config, None)
}

/// Lay out a part with optional caching, applying the document's text style
/// and placement overrides on top of the supplied configuration.
pub fn layout_score_cached(
    score: &Score,
    part_index: usize,
    config: &LayoutConfig,
    cache: Option<&mut LayoutCache>,
) -> DisplayList {
    layout_part(score, part_index, config, cache, false)
}

pub(crate) fn layout_svg_excerpt(score: &Score, config: &LayoutConfig) -> DisplayList {
    layout_part(score, 0, config, None, true)
}

fn layout_part(
    score: &Score,
    part_index: usize,
    config: &LayoutConfig,
    cache: Option<&mut LayoutCache>,
    tag_staff_lines: bool,
) -> DisplayList {
    let merged_config = config_with_document_overrides(score, config, LayoutContext::Score);
    crate::drawing_recorder::layout(score, || {
        let _lyric_presence = lyric_extenders::LyricPresenceScope::enter(score);
        layout_score_with_config_cached(
            score,
            part_index,
            merged_config.as_ref().unwrap_or(config),
            cache,
            tag_staff_lines,
        )
    })
}

pub(super) use collect_measures::*;
pub(super) use grand_staff::*;
pub(super) use render_pipeline::*;
pub(super) use system_layout::*;
