use super::{InkRect, TimedEvent};
use crate::layout::config::LayoutConfig;
use crate::layout::render_events::ChordDots;
use crate::model::KitComponent;
use crate::render::smufl::smufl;
use std::collections::HashMap;

pub(super) fn add_event_ink(
    obstacles: &mut Vec<InkRect>,
    event: &TimedEvent<'_>,
    kit: Option<&HashMap<String, KitComponent>>,
    config: &LayoutConfig,
) -> ChordDots {
    let dots = ChordDots::new(
        event.event,
        &event.positions,
        &event.offsets,
        config.notehead_rx * 2.0,
        kit,
    );
    obstacles.extend(
        event
            .positions
            .iter()
            .enumerate()
            .flat_map(|(i, &pos)| ink(&dots, i, pos, event.shift)),
    );
    dots
}

pub(super) fn ink(
    dots: &ChordDots,
    note_index: usize,
    position: f64,
    shift: f64,
) -> impl Iterator<Item = InkRect> + '_ {
    dots.offsets_for_note(note_index).map(move |(x, y)| {
        let (glyph_x, glyph_y, width, height) = smufl::glyph_bbox(smufl::AUGMENTATION_DOT);
        let left = shift + x + glyph_x;
        let top = position * 0.5 + y + glyph_y;
        InkRect {
            left,
            right: left + width,
            top,
            bottom: top + height,
        }
    })
}
