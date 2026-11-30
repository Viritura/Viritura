use super::super::config::LayoutConfig;
use super::super::render_geometry::snap_to_space;
use super::super::slurs::{SlurRole, SlurSide};

pub(crate) fn articulation_boundary_clearance(
    top_pos: f64,
    slur_role: Option<SlurRole>,
    has_outside_glyph: bool,
    use_slur_side: bool,
) -> f64 {
    let slope_extra = match slur_role {
        Some(role) if role.is_boundary && use_slur_side => {
            role.partner_top_pos.map_or(0.0, |partner_top| {
                if !top_pos.is_finite() {
                    return 0.0;
                }
                let delta = match role.side {
                    SlurSide::Above => partner_top - top_pos,
                    SlurSide::Below => top_pos - partner_top,
                };
                if delta > 0.0 {
                    (delta * 0.10).min(0.5)
                } else {
                    0.0
                }
            })
        }
        _ => 0.0,
    };
    match slur_role {
        Some(role) if role.is_boundary && has_outside_glyph && use_slur_side => 1.0 + slope_extra,
        _ => 0.0,
    }
}

#[allow(clippy::too_many_arguments)] // shared render/bbox rule needs chord, stem, side, and boundary clearance
pub(crate) fn articulation_stack_start(
    top_pos: f64,
    bottom_pos: f64,
    stem_tip_pos: f64,
    has_stem: bool,
    stem_up: bool,
    place_below: bool,
    boundary_extra: f64,
    config: &LayoutConfig,
) -> f64 {
    let head_offset = (config.artic_distance_head + config.notehead_ry) * 2.0;
    if place_below {
        let from_head = bottom_pos + head_offset + boundary_extra;
        let from_stem = if has_stem && !stem_up {
            stem_tip_pos + config.artic_distance_stem * 2.0
        } else {
            from_head
        };
        let start = from_head.max(from_stem);
        if start <= 8.0 {
            snap_to_space(start, true)
        } else {
            start
        }
    } else {
        let from_head = top_pos - head_offset - boundary_extra;
        let from_stem = if has_stem && stem_up {
            stem_tip_pos - config.artic_distance_stem * 2.0
        } else {
            from_head
        };
        let start = from_head.min(from_stem);
        if start >= 0.0 {
            snap_to_space(start, false)
        } else {
            start
        }
    }
}
