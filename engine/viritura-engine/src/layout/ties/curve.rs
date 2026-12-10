use crate::layout::config::LayoutConfig;
use crate::layout::curves::{compute_filled_bezier, filled_bezier_band, FilledBezierParams};
use crate::render::{DisplayList, ElementKind};

pub(super) fn tie_bezier_params(
    start: (f64, f64),
    end: (f64, f64),
    curve_dir: f64,
    height_inf: f64,
    sp: f64,
    config: &LayoutConfig,
) -> FilledBezierParams {
    FilledBezierParams {
        x1: start.0,
        y1: start.1,
        x2: end.0,
        y2: end.1,
        curve_dir,
        height_inf,
        rise_rate: config.tie_rise_rate,
        cp_indent: config.tie_cp_indent,
        thickness: config.tie_thickness * sp,
        min_thickness: config.tie_min_thickness * sp,
        endpoint_thickness: config.tie_endpoint_thickness * sp,
        sp,
        line_style: 0,
    }
}

pub(super) fn emit_tie_curve(
    dl: &mut DisplayList,
    params: &FilledBezierParams,
    id: String,
    system_idx: usize,
) {
    let band = filled_bezier_band(params);
    dl.push_tagged(compute_filled_bezier(params), id.clone());
    dl.push_shape_band(band, id, ElementKind::Tie, Some(system_idx as u32), None);
}
