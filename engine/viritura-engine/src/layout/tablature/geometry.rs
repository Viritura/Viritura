use crate::layout::config::LayoutConfig;
use crate::layout::types::MeasureLayout;
use crate::model::Score;

use super::tuning::config_changes;

pub(in crate::layout) const STRING_SPACING: f64 = 1.5;
pub(super) const FRET_SIZE: f64 = 1.3;
/// Clear space between the lowest string and a TAB rhythm stem.
pub(super) const RHYTHM_STEM_GAP: f64 = 1.0;
pub(super) const RHYTHM_STEM_LENGTH: f64 = 2.5;

pub(super) struct StaffGeometry {
    pub top: f64,
    /// The lowest string line.
    pub last_string: f64,
    pub bottom: f64,
    /// Whether the TAB sits below a notation staff rather than replacing it.
    pub paired: bool,
}

pub(super) fn system_geometry<'a>(
    layouts: impl IntoIterator<Item = &'a MeasureLayout>,
    staff_y: f64,
    config: &LayoutConfig,
    score: &Score,
) -> Option<StaffGeometry> {
    let layouts: Vec<_> = layouts.into_iter().collect();
    if !layouts
        .iter()
        .any(|layout| layout.resolved.staff_has_tablature)
    {
        return None;
    }
    let lines = layouts
        .iter()
        .flat_map(|layout| config_changes(&layout.resolved.part))
        .filter_map(|setting| setting.config.map(|config| config.strings.len()))
        .max()?;
    let strings_height = lines.saturating_sub(1) as f64 * STRING_SPACING * config.sp;
    if layouts
        .iter()
        .any(|layout| layout.resolved.staff_tablature_only)
    {
        // Standard engraving practice: standalone TAB replaces the notation
        // staff and hangs its rhythm stems below the lowest string.
        return Some(StaffGeometry {
            top: staff_y,
            last_string: staff_y + strings_height,
            bottom: staff_y + strings_height + (RHYTHM_STEM_GAP + RHYTHM_STEM_LENGTH) * config.sp,
            paired: false,
        });
    }
    // Measure notation ink with the same annotation placement as rendering.
    // Removing the companion from the probe also prevents recursive measurement.
    let notation: Vec<_> = layouts
        .iter()
        .map(|layout| {
            let mut notation = (*layout).clone();
            notation.resolved.part.string_configs = None;
            notation.resolved.part.projected_string_configs.clear();
            notation
        })
        .collect();
    let part_index = notation[0]
        .voice_layouts
        .first()
        .and_then(|voice| voice.part_index_override)
        .unwrap_or(notation[0].part_index);
    let ink = crate::layout::system_spacing::render_staff_ink(&notation, score, part_index, config);
    let lowest = ink
        .commands
        .iter()
        .filter_map(|command| {
            crate::layout::render_annotations::substrate_obstacles::text_command_bbox(command)
                .or_else(|| command.bbox())
        })
        .map(|bbox| bbox.y + bbox.height)
        .fold(4.0 * config.sp, f64::max);
    let top = staff_y + (10.0 * config.sp).max(lowest + 2.0 * config.sp);
    Some(StaffGeometry {
        top,
        last_string: top + strings_height,
        bottom: top + strings_height + FRET_SIZE * 0.5 * config.sp,
        paired: true,
    })
}

pub(in crate::layout) fn system_bottom<'a>(
    layouts: impl IntoIterator<Item = &'a MeasureLayout>,
    staff_y: f64,
    config: &LayoutConfig,
    score: &Score,
) -> Option<f64> {
    system_geometry(layouts, staff_y, config, score).map(|geometry| geometry.bottom)
}

/// The lowest drawn staff line of one system staff, and whether a paired TAB
/// staff hangs below its notation.
#[derive(Clone, Copy, Debug, PartialEq)]
pub(in crate::layout) struct StaffExtent {
    pub last_line: f64,
    pub paired_tab: bool,
}

/// Measure each system staff's lowest line so system-start furniture spans
/// TAB staves as well as notation.
pub(in crate::layout) fn system_staff_extents(
    all_staff_layouts: &[Vec<MeasureLayout>],
    staff_y_offsets: &[f64],
    staff_height: f64,
    config: &LayoutConfig,
    score: &Score,
) -> Vec<StaffExtent> {
    staff_y_offsets
        .iter()
        .enumerate()
        .map(|(index, &staff_y)| {
            all_staff_layouts
                .get(index)
                .and_then(|layouts| system_geometry(layouts, staff_y, config, score))
                .map_or(
                    StaffExtent {
                        last_line: staff_y + staff_height,
                        paired_tab: false,
                    },
                    |geometry| StaffExtent {
                        last_line: geometry.last_string,
                        paired_tab: geometry.paired,
                    },
                )
        })
        .collect()
}
