use super::{label_column_layout, label_snapshots};
use crate::layout::cache::LayoutCache;
use crate::layout::config::LayoutConfig;
use crate::layout::full_score::{FlatStaff, GroupRange};
use crate::layout::text_styles::TextRole;
use crate::model::{InstrumentNameDisplaySettings, Score};

// Match the label anchor outside the system's brackets and braces.
const LABEL_GAP_SP: f64 = 2.8;

pub(in crate::layout::mnx_layout) fn auto_label_margins(
    score: &Score,
    config: &LayoutConfig,
    staves: &[FlatStaff],
    groups: &[GroupRange],
    settings: Option<&InstrumentNameDisplaySettings>,
    change_indices: &[usize],
    cache: Option<&mut LayoutCache>,
) -> (f64, f64) {
    let style = config.text_styles.resolve(TextRole::StaffLabel);
    let compute = || {
        let variants = label_snapshots(staves, groups, score, change_indices);
        let margin = |is_first, policy| {
            let extent = variants
                .iter()
                .map(|(staves, groups)| {
                    label_column_layout(staves, groups, is_first, policy, config.sp, style).0
                })
                .fold(0.0_f64, f64::max);
            if extent > 0.0 {
                extent + LABEL_GAP_SP * config.sp
            } else {
                0.0
            }
        };
        (
            margin(true, settings.map(|value| value.first_system)),
            margin(false, settings.map(|value| value.subsequent_systems)),
        )
    };
    match cache {
        Some(cache) => cache.auto_label_margins(settings, config.sp, style, compute),
        None => compute(),
    }
}
