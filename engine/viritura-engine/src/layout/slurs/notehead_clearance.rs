use super::participation::obstacles_in_x_range;
use super::render::compute_slur_bezier;
use super::scorer::SlurShapeInput;
use super::tuning;
use crate::render::RenderCommand;

/// Correct the rendered contour when tangent limits flatten the chosen arch.
pub(super) fn endpoint_shift(
    input: &SlurShapeInput<'_>,
    shoulder: f64,
    apex_shift: f64,
    thickness: f64,
    tip_thickness: f64,
    notehead_half_width: f64,
) -> f64 {
    let (command, _) = compute_slur_bezier(
        input.x1,
        input.y1,
        input.x2,
        input.y2,
        input.curve_dir,
        shoulder,
        input.cp_indent,
        apex_shift,
        thickness,
        tip_thickness,
        0,
        None,
    );
    let RenderCommand::DrawFilledBezier {
        ix1,
        iy1,
        icx1,
        icy1,
        icx2,
        icy2,
        ix2,
        iy2,
        ..
    } = command
    else {
        unreachable!()
    };
    let left = ix1.min(ix2);
    let right = ix1.max(ix2);
    let clearance = tuning::ENCOMPASS_CLEARANCE_SP * input.sp;
    let mut deficit: f64 = 0.0;
    for obstacle in obstacles_in_x_range(input.obstacles, left, right) {
        if obstacle.event_id.as_deref() == Some(input.source_event_id)
            || obstacle.event_id.as_deref() == Some(input.target_event_id)
        {
            continue;
        }
        let edge = if input.curve_dir < 0.0 {
            obstacle.notehead_y_top.map(|y| y - clearance)
        } else {
            obstacle.notehead_y_bottom.map(|y| y + clearance)
        };
        let Some(edge) = edge else { continue };
        for offset in [-0.75, 0.0, 0.75] {
            let x = obstacle.x + offset * notehead_half_width;
            if x <= left || x >= right {
                continue;
            }
            let mut lo = 0.0;
            let mut hi = 1.0;
            for _ in 0..32 {
                let t: f64 = (lo + hi) * 0.5;
                let u = 1.0 - t;
                let curve_x = u.powi(3) * ix1
                    + 3.0 * u * u * t * icx1
                    + 3.0 * u * t * t * icx2
                    + t.powi(3) * ix2;
                if (curve_x < x) == (ix1 < ix2) {
                    lo = t;
                } else {
                    hi = t;
                }
            }
            let t: f64 = (lo + hi) * 0.5;
            let u = 1.0 - t;
            let y =
                u.powi(3) * iy1 + 3.0 * u * u * t * icy1 + 3.0 * u * t * t * icy2 + t.powi(3) * iy2;
            deficit = deficit.max(if input.curve_dir < 0.0 {
                y - edge
            } else {
                edge - y
            });
        }
    }
    input.curve_dir * deficit
}
