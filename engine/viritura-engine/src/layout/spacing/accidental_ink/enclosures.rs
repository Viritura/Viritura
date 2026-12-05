use super::{AccidentalInkRect, InkRect, TimedEvent};
use crate::layout::config::LayoutConfig;
use crate::layout::enclosures;
use crate::layout::render_events::{compute_dot_y_offsets, notehead_for_note};
use crate::model::{Event, KitComponent};
use crate::render::smufl::smufl;
use crate::render::BoundingBox;
use std::collections::HashMap;

fn bounds(rect: InkRect) -> BoundingBox {
    BoundingBox::new(
        rect.left,
        rect.top,
        rect.right - rect.left,
        rect.bottom - rect.top,
    )
}

fn sides(content: &BoundingBox, symbol: crate::model::BracketEnclosureSymbol) -> Vec<InkRect> {
    enclosures::commands(content, 1.0, symbol)
        .into_iter()
        .filter_map(|command| command.bbox())
        .map(|bbox| InkRect {
            left: bbox.x,
            right: bbox.x + bbox.width,
            top: bbox.y,
            bottom: bbox.y + bbox.height,
        })
        .collect()
}

pub(super) fn rest_sides(event: &Event, ink: &[InkRect]) -> Vec<InkRect> {
    let Some(symbol) = enclosures::rest_symbol(event) else {
        return Vec::new();
    };
    let Some(content) = ink.iter().copied().map(bounds).reduce(|a, b| a.union(&b)) else {
        return Vec::new();
    };
    sides(&content, symbol)
}

pub(super) fn note_sides(
    event: &TimedEvent<'_>,
    accidentals: &[AccidentalInkRect],
    kit: Option<&HashMap<String, KitComponent>>,
    config: &LayoutConfig,
) -> Vec<InkRect> {
    let notes = event.event.notes();
    let base = &event.event.duration.base;
    let notehead_width = config.notehead_rx * 2.0;
    let notehead_at = |index: usize| notehead_for_note(notes.get(index), base, kit);
    let dot_align = event
        .positions
        .iter()
        .enumerate()
        .map(|(index, _)| {
            event.offsets.get(index).copied().unwrap_or(0.0) * notehead_width
                + smufl::notehead_right_extent(notehead_at(index))
        })
        .fold(
            smufl::notehead_right_extent(smufl::notehead_glyph(base)),
            f64::max,
        );
    let dot_offsets = compute_dot_y_offsets(&event.positions, 1.0);
    let mut result = Vec::new();
    for (index, note) in notes.iter().enumerate() {
        let Some(symbol) = enclosures::note_symbol(note) else {
            continue;
        };
        let Some(&position) = event.positions.get(index) else {
            continue;
        };
        let codepoint = notehead_at(index);
        let (x, y, width, height) = smufl::glyph_bbox(codepoint);
        let head_x = event.offsets.get(index).copied().unwrap_or(0.0) * notehead_width
            - smufl::notehead_origin(codepoint);
        let mut content = BoundingBox::new(head_x + x, position * 0.5 + y, width, height);
        let (dot_x, dot_y, dot_width, dot_height) = smufl::glyph_bbox(smufl::AUGMENTATION_DOT);
        for dot in 0..event.event.duration.dots.unwrap_or(0) {
            content = content.union(&BoundingBox::new(
                dot_align + 0.4 + f64::from(dot) * 0.5 + dot_x,
                position * 0.5 + dot_offsets[index] + dot_y,
                dot_width,
                dot_height,
            ));
        }
        for accidental in accidentals
            .iter()
            .filter(|accidental| accidental.note_index == index)
        {
            content = content.union(&bounds(accidental.rect));
        }
        result.extend(sides(&content, symbol));
    }
    result
}
