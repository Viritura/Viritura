//! The square system bracket: SMuFL `bracketTop` and `bracketBottom` hooks
//! joined by a filled vertical rule (SMuFL section 4.1).

use crate::render::smufl::smufl;
use crate::render::{DisplayList, RenderCommand};

/// Horizontal step between nested full brackets, in staff spaces: the bracket
/// thickness plus a clear gap.
pub(super) const NESTED_BRACKET_STEP_SP: f64 = smufl::BRACKET_THICKNESS + 0.25;

pub(super) fn render_bracket(dl: &mut DisplayList, x: f64, top_y: f64, bottom_y: f64, sp: f64) {
    let glyph_size = 4.0 * sp;
    dl.push(RenderCommand::DrawGlyph {
        x,
        y: top_y,
        codepoint: smufl::BRACKET_TOP,
        font: "Bravura".into(),
        size: glyph_size,
        color: "#000000".into(),
        rotation: 0.0,
    });
    dl.push(RenderCommand::DrawRect {
        x,
        y: top_y,
        w: smufl::BRACKET_THICKNESS * sp,
        h: bottom_y - top_y,
        color: "#000000".into(),
    });
    dl.push(RenderCommand::DrawGlyph {
        x,
        y: bottom_y,
        codepoint: smufl::BRACKET_BOTTOM,
        font: "Bravura".into(),
        size: glyph_size,
        color: "#000000".into(),
        rotation: 0.0,
    });
}
