use super::super::{config::LayoutConfig, slurs::tuning as slur_tuning};

const TIE_STAFF_LINE_CLEARANCE_SP: f64 = 0.05;
const TIE_STAFF_LINE_SNAP_TOLERANCE_SP: f64 = 0.01;
/// A symmetric cubic with control points at equal height peaks at 0.75 of it.
const TIE_BEZIER_APEX_FACTOR: f64 = 0.75;

/// Keep tie tips and apexes clear of staff lines by fitting them within a staff space.
pub(super) fn tie_curve_clearance(y_pos: f64, curve_dir: f64, config: &LayoutConfig) -> (f64, f64) {
    let position_sp = y_pos * 0.5;
    let on_staff_line =
        (position_sp - position_sp.round()).abs() < TIE_STAFF_LINE_SNAP_TOLERANCE_SP;
    let next_line_distance = if on_staff_line {
        1.0
    } else if curve_dir > 0.0 {
        position_sp.ceil() - position_sp
    } else {
        position_sp - position_sp.floor()
    };
    let endpoint_clearance = (config.staff_line_width + config.tie_endpoint_thickness) * 0.5
        + TIE_STAFF_LINE_CLEARANCE_SP;
    let standoff =
        slur_tuning::TIE_NOTEHEAD_STANDOFF_SP.max(next_line_distance + endpoint_clearance);
    let endpoint_sp = position_sp + curve_dir * standoff;
    let next_staff_line = if curve_dir > 0.0 {
        endpoint_sp.floor() + 1.0
    } else {
        endpoint_sp.ceil() - 1.0
    };
    let apex_clearance =
        (config.staff_line_width + config.tie_thickness) * 0.5 + TIE_STAFF_LINE_CLEARANCE_SP;
    let available_apex = ((next_staff_line - endpoint_sp).abs() - apex_clearance).max(0.0);
    let height_limit = available_apex / TIE_BEZIER_APEX_FACTOR;
    (standoff, config.tie_height_inf.min(height_limit))
}
