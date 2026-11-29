//! Glissandos whose endpoints are laid out in different systems.
//!
//! The per-system pass only sees one system's events, so a glissando into the
//! next system is resolved here after every system has been laid out. In
//! stitched horizon mode the "systems" are retention chunks on one continuous
//! row, so the line is drawn whole. Across a real system or page break,
//! standard engraving practice draws the line toward the right margin, then
//! resumes it shortly before the target on the following system; both pieces
//! keep the contour of the unbroken line.

use super::{emit_glissando_segment, line_end, line_start};
use crate::layout::config::LayoutConfig;
use crate::layout::cross_system::prefer_target;
use crate::layout::element_id;
use crate::layout::slurs::{GlobalSlurEvent, SystemSlurBounds};
use crate::model::Glissando;
use crate::render::DisplayList;
use std::collections::{HashMap, HashSet};

const MARGIN_INSET_SP: f64 = 0.5;
const MIN_SOURCE_PIECE_SP: f64 = 2.0;
const CONTINUATION_REACH_SP: f64 = 3.0;
const MIN_CONTINUATION_SP: f64 = 1.0;
const MAX_BROKEN_SLOPE: f64 = 1.0;

pub(crate) fn render_cross_system_glissandos(
    dl: &mut DisplayList,
    events: &[GlobalSlurEvent],
    bounds: &HashMap<(usize, usize, usize), SystemSlurBounds>,
    sp: f64,
    config: &LayoutConfig,
    stitched_horizon: bool,
) {
    let referenced: HashSet<&str> = events
        .iter()
        .flat_map(|event| event.glissandos.iter().map(|g| g.target.as_str()))
        .collect();
    if referenced.is_empty() {
        return;
    }
    let mut candidates: HashMap<&str, Vec<usize>> = HashMap::new();
    for (index, event) in events.iter().enumerate() {
        let id = event.event_id.as_ref();
        // Grace notes are not glissando endpoints in the per-system pass either.
        if event.mag >= 1.0 && referenced.contains(id) {
            candidates.entry(id).or_default().push(index);
        }
    }

    let mut emitted = HashSet::new();
    for src in events {
        for glissando in &src.glissandos {
            let Some(targets) = candidates.get(glissando.target.as_str()) else {
                continue;
            };
            if targets
                .iter()
                .any(|&index| events[index].system_idx == src.system_idx)
            {
                continue;
            }
            let Some(target_index) = prefer_target(
                targets,
                src.part_index,
                src.staff_idx,
                |index| events[index].part_index,
                |index| events[index].staff_idx,
            ) else {
                continue;
            };
            let tgt = &events[target_index];
            let id = element_id::glissando(&src.event_id, &glissando.target);
            if !emitted.insert(id.clone()) {
                continue;
            }
            let begin = dl.commands.len();
            let start = line_start(src.x, src.notehead_w, src.eff_staff_y, src.y_pos, sp);
            let end = line_end(tgt.x, tgt.eff_staff_y, tgt.y_pos, sp);
            if stitched_horizon {
                emit_glissando_segment(dl, start, end, glissando, sp, config);
            } else if tgt.system_idx > src.system_idx {
                emit_broken(
                    dl,
                    BrokenLine {
                        start,
                        end,
                        // Rebase the target onto the source system's staves so the
                        // vertical gap between systems never enters the slope.
                        end_in_source: end.1 - tgt.part_top_staff_y + src.part_top_staff_y,
                        source_bounds: bounds.get(&(src.system_idx, src.part_index, src.staff_idx)),
                        target_bounds: bounds.get(&(tgt.system_idx, tgt.part_index, tgt.staff_idx)),
                    },
                    glissando,
                    sp,
                    config,
                );
            }
            for index in begin..dl.commands.len() {
                dl.tag_command(index, id.clone());
            }
        }
    }
}

struct BrokenLine<'a> {
    start: (f64, f64),
    end: (f64, f64),
    end_in_source: f64,
    source_bounds: Option<&'a SystemSlurBounds>,
    target_bounds: Option<&'a SystemSlurBounds>,
}

fn emit_broken(
    dl: &mut DisplayList,
    line: BrokenLine<'_>,
    glissando: &Glissando,
    sp: f64,
    config: &LayoutConfig,
) {
    let (Some(source_bounds), Some(target_bounds)) = (line.source_bounds, line.target_bounds)
    else {
        return;
    };
    // Unwrap the systems onto one row to find the unbroken line's slope. Both
    // pieces share it, capped so short pieces beside the break stay legible
    // as diagonals rather than near-vertical strokes.
    let span = line.end.0 + source_bounds.right_x - target_bounds.left_x - line.start.0;
    let slope = if span > f64::EPSILON {
        ((line.end_in_source - line.start.1) / span).clamp(-MAX_BROKEN_SLOPE, MAX_BROKEN_SLOPE)
    } else {
        (line.end_in_source - line.start.1).signum() * MAX_BROKEN_SLOPE
    };

    let source_edge =
        (source_bounds.right_x - MARGIN_INSET_SP * sp).max(line.start.0 + MIN_SOURCE_PIECE_SP * sp);
    emit_glissando_segment(
        dl,
        line.start,
        (
            source_edge,
            line.start.1 + slope * (source_edge - line.start.0),
        ),
        glissando,
        sp,
        config,
    );

    let target_edge = (line.end.0 - CONTINUATION_REACH_SP * sp)
        .max(target_bounds.left_x + MARGIN_INSET_SP * sp)
        .min(line.end.0 - MIN_CONTINUATION_SP * sp);
    let mut continuation = glissando.clone();
    continuation.text = None;
    emit_glissando_segment(
        dl,
        (target_edge, line.end.1 - slope * (line.end.0 - target_edge)),
        line.end,
        &continuation,
        sp,
        config,
    );
}
