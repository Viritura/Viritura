use crate::model::{BracketEnclosureSymbol, Event, Note, PartMeasure, Sequence, SequenceContent};
use crate::render::smufl::smufl;
use crate::render::{BoundingBox, DisplayList, ElementKind, HitPolicy, RenderCommand};

const GAP_SP: f64 = 0.12;

fn glyphs(symbol: BracketEnclosureSymbol) -> (u32, u32) {
    match symbol {
        BracketEnclosureSymbol::Parentheses => (
            smufl::NOTEHEAD_PARENTHESIS_LEFT,
            smufl::NOTEHEAD_PARENTHESIS_RIGHT,
        ),
        BracketEnclosureSymbol::Brackets => (
            smufl::ACCIDENTAL_BRACKET_LEFT,
            smufl::ACCIDENTAL_BRACKET_RIGHT,
        ),
    }
}

pub(crate) fn horizontal_overhang(symbol: BracketEnclosureSymbol) -> f64 {
    let (left, right) = glyphs(symbol);
    GAP_SP + smufl::glyph_bbox(left).2.max(smufl::glyph_bbox(right).2)
}

pub(crate) fn note_symbol(note: &Note) -> Option<BracketEnclosureSymbol> {
    note.markings
        .as_ref()
        .and_then(|markings| markings.enclosure.as_ref())
        .map(|enclosure| enclosure.symbol)
}

pub(crate) fn rest_symbol(event: &Event) -> Option<BracketEnclosureSymbol> {
    event
        .rest
        .as_ref()
        .and_then(|rest| rest.markings.as_ref())
        .and_then(|markings| markings.enclosure.as_ref())
        .map(|enclosure| enclosure.symbol)
}

fn any_event(content: &[SequenceContent], predicate: fn(&Event) -> bool) -> bool {
    content.iter().any(|item| match item {
        SequenceContent::Event(event) => predicate(event),
        SequenceContent::Tuplet(tuplet) => any_event(&tuplet.content, predicate),
        SequenceContent::Grace(grace) => grace.content.iter().any(predicate),
        SequenceContent::MultiNoteTremolo(tremolo) => tremolo.content.iter().any(predicate),
        SequenceContent::Space(_) | SequenceContent::Other(_) => false,
    })
}

pub(crate) fn sequence_has_enclosed_rest(sequence: &Sequence) -> bool {
    sequence
        .full_measure
        .as_ref()
        .and_then(|rest| rest.markings.as_ref())
        .is_some_and(|markings| markings.enclosure.is_some())
        || any_event(&sequence.content, |event| rest_symbol(event).is_some())
}

pub(crate) fn measure_has_enclosure(measure: &PartMeasure) -> bool {
    measure.sequences.iter().any(|sequence| {
        sequence_has_enclosed_rest(sequence)
            || any_event(&sequence.content, |event| {
                event.notes().iter().any(|note| note_symbol(note).is_some())
            })
    })
}

pub(crate) fn event_horizontal_overhang(event: &Event) -> f64 {
    event
        .notes()
        .iter()
        .filter_map(note_symbol)
        .chain(rest_symbol(event))
        .map(horizontal_overhang)
        .fold(0.0, f64::max)
}

pub(crate) fn commands(
    content: &BoundingBox,
    sp: f64,
    symbol: BracketEnclosureSymbol,
) -> [RenderCommand; 2] {
    let (left, right) = glyphs(symbol);
    [left, right].map(|codepoint| {
        let (bx, by, width, height) = smufl::glyph_bbox(codepoint);
        let vertical_scale = ((content.height + 2.0 * GAP_SP * sp) / (height * sp)).max(1.0);
        let ink_x = if codepoint == left {
            content.x - GAP_SP * sp - width * sp
        } else {
            content.x + content.width + GAP_SP * sp
        };
        RenderCommand::DrawStretchedGlyph {
            x: ink_x - bx * sp,
            y: content.y + content.height * 0.5 - (by + height * 0.5) * sp * vertical_scale,
            codepoint,
            font: "Bravura".into(),
            size: 4.0 * sp * vertical_scale,
            scale_x: 1.0 / vertical_scale,
            color: "#000000".into(),
        }
    })
}

pub(crate) fn render(
    dl: &mut DisplayList,
    content: &BoundingBox,
    sp: f64,
    symbol: BracketEnclosureSymbol,
    element_id: &str,
    kind: ElementKind,
) {
    for command in commands(content, sp, symbol) {
        dl.push_selectable_command(command, element_id.to_string(), kind, HitPolicy::Ink);
    }
}
