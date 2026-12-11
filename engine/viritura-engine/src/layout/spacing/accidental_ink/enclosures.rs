use super::{dots, AccidentalInkRect, InkRect, TimedEvent};
use crate::layout::config::LayoutConfig;
use crate::layout::enclosures::{self, has_note_enclosure};
use crate::layout::render_events::{notehead_for_note, ChordDots};
use crate::model::{Event, KitComponent};
use crate::render::smufl::smufl;
use crate::render::BoundingBox;
use std::collections::HashMap;

pub(super) fn reserve_simultaneous_voice_shifts(
    events: &mut [TimedEvent<'_>],
    config: &LayoutConfig,
    kit: Option<&HashMap<String, KitComponent>>,
) {
    if !events.iter().any(|event| has_note_enclosure(event.event)) {
        return;
    }
    let mut onsets: HashMap<_, Vec<usize>> = HashMap::new();
    for (i, event) in events.iter().enumerate() {
        onsets
            .entry((event.beat_key, event.staff))
            .or_default()
            .push(i);
    }
    for onset in onsets.values() {
        if !onset.iter().any(|&i| has_note_enclosure(events[i].event)) {
            continue;
        }
        let mut clearances = Vec::new();
        for (i, &a) in onset.iter().enumerate() {
            for &b in &onset[i + 1..] {
                let (left, right) = if (events[a].stem_up, std::cmp::Reverse(events[a].voice))
                    > (events[b].stem_up, std::cmp::Reverse(events[b].voice))
                {
                    (a, b)
                } else {
                    (b, a)
                };
                let (a, b) = (&events[left], &events[right]);
                if a.voice == b.voice
                    || !matches!(
                        enclosures::voice_collision(
                            (a.event, &a.positions, a.stem_up),
                            (b.event, &b.positions, b.stem_up),
                            kit,
                        ),
                        enclosures::VoiceCollision::Separate
                    )
                {
                    continue;
                }
                let shift = enclosures::separate_voice_width(
                    (a.event, &a.offsets),
                    (b.event, &b.offsets),
                    config.notehead_rx * 2.0,
                    kit,
                );
                clearances.push(enclosures::VoiceClearance {
                    left,
                    right,
                    left_order: (!a.stem_up, a.voice),
                    gap: shift,
                });
            }
        }
        for (index, shift) in enclosures::pack_voice_clearances(clearances) {
            events[index].shift = shift;
        }
    }
}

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

pub(super) fn note_enclosure_ink(
    event: &TimedEvent<'_>,
    accidentals: &[AccidentalInkRect],
    dots: &ChordDots,
    kit: Option<&HashMap<String, KitComponent>>,
    config: &LayoutConfig,
) -> Vec<InkRect> {
    if !has_note_enclosure(event.event) {
        return Vec::new();
    }
    let notes = event.event.notes();
    let base = &event.event.duration.base;
    let notehead_width = config.notehead_rx * 2.0;
    let mut result = Vec::new();
    for (index, note) in notes.iter().enumerate() {
        let Some(symbol) = enclosures::note_symbol(note) else {
            continue;
        };
        let Some(&position) = event.positions.get(index) else {
            continue;
        };
        let codepoint = notehead_for_note(Some(note), base, kit);
        let (x, y, width, height) = smufl::glyph_bbox(codepoint);
        let head_x = event.offsets.get(index).copied().unwrap_or(0.0) * notehead_width
            - smufl::notehead_origin(codepoint);
        let mut content =
            BoundingBox::new(event.shift + head_x + x, position * 0.5 + y, width, height);
        for dot in dots::ink(dots, index, position, event.shift) {
            content = content.union(&bounds(dot));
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
