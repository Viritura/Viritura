use crate::layout::config::LayoutConfig;
use crate::layout::system_bracket::render_bracket;
use crate::render::{DisplayList, RenderCommand};

use super::StaffExtent;

/// Standard engraving practice: notation and its TAB form one instrument
/// system, joined by a bracket and a system-start line like a grand staff.
pub(in crate::layout) fn render_pair_brackets(
    dl: &mut DisplayList,
    staff_y_offsets: &[f64],
    staff_extents: &[StaffExtent],
    margin_left: f64,
    config: &LayoutConfig,
) {
    let sp = config.sp;
    for (&top_y, extent) in staff_y_offsets.iter().zip(staff_extents) {
        if !extent.paired_tab {
            continue;
        }
        dl.push(RenderCommand::DrawLine {
            x1: margin_left,
            y1: top_y,
            x2: margin_left,
            y2: extent.last_line,
            width: config.barline_width * sp * 1.5,
            color: "#000000".into(),
        });
        render_bracket(dl, margin_left - 0.7 * sp, top_y, extent.last_line, sp);
    }
}
