//! Glissando rendering — diagonal lines (straight or wavy) between notes.
//!
//! A glissando connects two events at different pitches with a line
//! from the right edge of the source notehead to the left edge of the
//! target notehead. Straight glissandos use a simple diagonal line; wavy
//! glissandos tile the SMuFL `wiggleGlissando` segment along that diagonal.

use super::config::LayoutConfig;
use super::element_id;
use super::types::*;
use crate::model::*;
use crate::render::smufl::smufl;
use crate::render::*;
use std::collections::HashMap;

mod cross_system;
mod repeat_returns;

pub(crate) use cross_system::render_cross_system_glissandos;
pub(crate) use repeat_returns::resolve_repeat_glissandos;
pub(crate) use repeat_returns::state_salt as repeat_glissando_state_salt;
pub(crate) use repeat_returns::APPROACH_LENGTH_SP as REPEAT_APPROACH_LENGTH_SP;

/// Cached position info for a glissando endpoint.
struct GlissEndpoint {
    x: f64,
    /// Representative note Y in half-spaces from top staff line
    y_pos: f64,
    /// Staff top Y the note is drawn against. Differs from the system's staff
    /// Y for a cross-staff event, whose notehead sits on another staff of the
    /// same part (harp/keyboard writing), so the line must follow it there.
    staff_y: f64,
    notehead_w: f64,
    measure_index: usize,
    measure_right: f64,
}

/// One staff's laid-out measures paired with the Y of its top staff line.
pub(crate) type GlissandoStaff<'a> = (&'a [MeasureLayout], f64);

/// Render glissando lines across every staff of a system.
///
/// The pass is system-wide rather than per-staff because a glissando may join
/// two staves of one part — a harp or keyboard gliss climbing from the bass
/// staff to a note written on the treble staff.
pub(crate) fn render_glissandos(
    dl: &mut DisplayList,
    staves: &[GlissandoStaff<'_>],
    sp: f64,
    config: &LayoutConfig,
    staff_y_offsets: Option<&[f64]>,
) {
    let notehead_w = config.notehead_rx * 2.0 * sp;

    // Build event-ID → position map
    let mut event_map: HashMap<String, GlissEndpoint> = HashMap::new();

    for &(measure_layouts, staff_y) in staves {
        for ml in measure_layouts {
            for vl in &ml.voice_layouts {
                for i in 0..vl.events.len() {
                    if let Some(id) = vl.events.id(i) {
                        // Use topmost note position as representative
                        let y_pos = vl
                            .events
                            .note_positions(i)
                            .iter()
                            .cloned()
                            .min_by(|a, b| a.total_cmp(b))
                            .unwrap_or(4.0);
                        let event_staff_y = super::render_measure::cross_staff_y_scalar(
                            vl.events.event(i).staff,
                            vl.events.sequence_staff(i),
                            staff_y,
                            staff_y_offsets,
                        );
                        event_map.insert(
                            id.to_string(),
                            GlissEndpoint {
                                x: vl.events.x(i),
                                y_pos,
                                staff_y: event_staff_y,
                                notehead_w,
                                measure_index: ml.resolved.index,
                                measure_right: ml.x + ml.width - ml.trailing_barline_extra,
                            },
                        );
                    }
                }
            }
        }
    }

    // Emit glissando lines
    for &(measure_layouts, _) in staves {
        for ml in measure_layouts {
            for vl in &ml.voice_layouts {
                for i in 0..vl.events.len() {
                    if let Some(ref glissandos) = vl.events.event(i).glissandos {
                        let src_id = vl.events.id(i).unwrap_or("");
                        if let Some(src) = event_map.get(src_id) {
                            for gliss in glissandos {
                                if ml.resolved.repeat_glissandos.iter().any(|route| {
                                    route.source == src_id && route.glissando.target == gliss.target
                                }) {
                                    continue;
                                }
                                if let Some(tgt) = event_map.get(&gliss.target) {
                                    let eid = element_id::glissando(src_id, &gliss.target);
                                    let cmd_idx = dl.commands.len();
                                    emit_glissando(dl, src, tgt, gliss, sp, config);
                                    let cmd_end = dl.commands.len();
                                    for ci in cmd_idx..cmd_end {
                                        dl.tag_command(ci, eid.clone());
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }
    repeat_returns::render(dl, staves, &event_map, sp, config);
}

/// Emit a single glissando line between source and target events.
fn emit_glissando(
    dl: &mut DisplayList,
    src: &GlissEndpoint,
    tgt: &GlissEndpoint,
    gliss: &Glissando,
    sp: f64,
    config: &LayoutConfig,
) {
    let start = line_start(src.x, src.notehead_w, src.staff_y, src.y_pos, sp);
    let end = line_end(tgt.x, tgt.staff_y, tgt.y_pos, sp);
    emit_glissando_segment(dl, start, end, gliss, sp, config);
}

const NOTEHEAD_PAD_SP: f64 = 0.3;

/// Point just right of the source notehead where a glissando line begins.
fn line_start(x: f64, notehead_w: f64, staff_y: f64, y_pos: f64, sp: f64) -> (f64, f64) {
    let pad = NOTEHEAD_PAD_SP * sp;
    (x + notehead_w + pad, staff_y + y_pos * sp * 0.5)
}

/// Point just left of the target notehead where a glissando line ends.
fn line_end(x: f64, staff_y: f64, y_pos: f64, sp: f64) -> (f64, f64) {
    let pad = NOTEHEAD_PAD_SP * sp;
    (x - pad, staff_y + y_pos * sp * 0.5)
}

fn emit_glissando_segment(
    dl: &mut DisplayList,
    (x1, y1): (f64, f64),
    (x2, y2): (f64, f64),
    gliss: &Glissando,
    sp: f64,
    config: &LayoutConfig,
) {
    let line_width = config.glissando_line_width * sp;
    match gliss.style {
        GlissandoStyle::Straight => {
            dl.push(RenderCommand::DrawLine {
                x1,
                y1,
                x2,
                y2,
                width: line_width,
                color: "#000000".to_string(),
            });
        }
        GlissandoStyle::Wavy => {
            emit_wiggle_line(dl, x1, y1, x2, y2, sp);
        }
    }

    // Render optional text label (e.g. "gliss.") along the line
    if let Some(ref text) = gliss.text {
        let mut angle = (y2 - y1).atan2(x2 - x1);
        // Keep lettering upright even when a cross-staff connection points left.
        if angle > std::f64::consts::FRAC_PI_2 {
            angle -= std::f64::consts::PI;
        } else if angle < -std::f64::consts::FRAC_PI_2 {
            angle += std::f64::consts::PI;
        }
        let (sin, cos) = angle.sin_cos();
        let size = 3.2 * sp;
        let font = "serif italic";
        let ink = crate::render::text_fonts::ink_bounds(text, font, size, &TextAlign::Center)
            .expect("bundled glissando label font must have metrics");
        let line_half_height = match gliss.style {
            GlissandoStyle::Straight => line_width * 0.5,
            GlissandoStyle::Wavy => smufl::WIGGLE_GLISSANDO_HEIGHT * sp * 0.5,
        };
        let clearance = line_half_height + 0.4 * sp;
        let normal_offset = clearance + ink.y + ink.height;
        let along_offset = -ink.x - ink.width * 0.5;
        dl.push(RenderCommand::DrawRotatedText {
            x: (x1 + x2) * 0.5 + cos * along_offset + sin * normal_offset,
            y: (y1 + y2) * 0.5 + sin * along_offset - cos * normal_offset,
            text: text.clone(),
            font: font.to_string(),
            size,
            color: "#000000".to_string(),
            align: TextAlign::Center,
            baseline: TextBaseline::Alphabetic,
            rotation: angle,
        });
    }
}

/// Emit a wavy glissando from (x1,y1) to (x2,y2) by tiling the SMuFL
/// `wiggleGlissando` (U+EAAF) segment.
///
/// Per SMuFL, multi-segment lines are assembled by repeating the segment glyph
/// at its `repeatOffset` — consecutive origins one advance width apart join
/// seamlessly, so the spacing is fixed and the segment count is rounded to the
/// nearest whole wave. The leftover (under half a segment) is split evenly at
/// both ends so the wave stays centered between the two noteheads.
///
/// The glyph is horizontal, so it is rotated by the line's angle. Its ink sits
/// entirely above the baseline, so the origin drops by half the ink height to
/// center the wave on the line joining the two notes.
fn emit_wiggle_line(dl: &mut DisplayList, x1: f64, y1: f64, x2: f64, y2: f64, sp: f64) {
    let dx = x2 - x1;
    let dy = y2 - y1;
    let length = dx.hypot(dy);
    if length < 0.01 {
        return;
    }

    let angle = dy.atan2(dx);
    let (sin, cos) = angle.sin_cos();
    let font_size = 4.0 * sp;
    let advance = smufl::WIGGLE_GLISSANDO_SEGMENT_WIDTH * sp;
    let count = ((length / advance).round() as usize).max(1);
    let lead = (length - count as f64 * advance) * 0.5;

    // Drop the origin perpendicular to the line by half the ink height, in the
    // glyph's own (rotated) frame.
    let half_ink = smufl::WIGGLE_GLISSANDO_HEIGHT * 0.5 * sp;
    let off_x = -half_ink * sin;
    let off_y = half_ink * cos;

    for i in 0..count {
        let along = lead + i as f64 * advance;
        dl.glyph_rotated(
            x1 + cos * along + off_x,
            y1 + sin * along + off_y,
            smufl::WIGGLE_GLISSANDO,
            "Bravura",
            font_size,
            "#000000",
            angle,
        );
    }
}
