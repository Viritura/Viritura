use super::InkRect;
use crate::model::{Event, NoteValueBase};
use crate::render::smufl::smufl;

pub(super) fn ink(event: &Event) -> Vec<InkRect> {
    let codepoint = smufl::rest_glyph(&event.duration.base);
    let (bbox_x, bbox_y, bbox_width, bbox_height) = smufl::glyph_bbox(codepoint);
    let rest_y = event
        .rest
        .as_ref()
        .and_then(|rest| rest.staff_position)
        .map_or_else(
            || {
                if event.duration.base == NoteValueBase::Whole {
                    1.0
                } else {
                    2.0
                }
            },
            |position| (4.0 - f64::from(position)) * 0.5,
        );
    let glyph_x = 0.2;
    let mut ink = vec![InkRect {
        left: glyph_x + bbox_x,
        right: glyph_x + bbox_x + bbox_width,
        top: rest_y + bbox_y,
        bottom: rest_y + bbox_y + bbox_height,
    }];
    if let Some(dots) = event.duration.dots.filter(|dots| *dots > 0) {
        let (dot_x, dot_y, dot_width, dot_height) = smufl::glyph_bbox(smufl::AUGMENTATION_DOT);
        for index in 0..dots {
            let x = glyph_x + bbox_x + bbox_width + 0.3 + f64::from(index) * 0.35;
            ink.push(InkRect {
                left: x + dot_x,
                right: x + dot_x + dot_width,
                top: rest_y - 0.5 + dot_y,
                bottom: rest_y - 0.5 + dot_y + dot_height,
            });
        }
    }
    ink
}
