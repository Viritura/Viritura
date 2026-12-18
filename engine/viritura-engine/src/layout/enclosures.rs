use crate::layout::render_events::{compute_dot_y_offsets, notehead_for_note};
use crate::model::{
    BracketEnclosureSymbol, Event, KitComponent, Note, PartMeasure, Pitch, Sequence,
    SequenceContent,
};
use crate::render::smufl::smufl;
use crate::render::{BoundingBox, DisplayList, ElementKind, HitPolicy, RenderCommand};
use std::collections::HashMap;
use std::hash::Hash;

pub(crate) struct VoiceClearance<K> {
    pub left: K,
    pub right: K,
    pub left_order: (bool, usize),
    pub gap: f64,
}

pub(crate) fn pack_voice_clearances<K: Copy + Eq + Hash>(
    mut clearances: Vec<VoiceClearance<K>>,
) -> HashMap<K, f64> {
    // Up-stems precede down-stems, then voices follow sequence order.
    // Every edge points right, so the left voice is settled before its edges run.
    clearances.sort_unstable_by_key(|edge| edge.left_order);
    let mut shifts = HashMap::<K, f64>::new();
    for edge in clearances {
        let target = shifts.get(&edge.left).copied().unwrap_or_default() + edge.gap;
        let right = shifts.entry(edge.right).or_default();
        *right = right.max(target);
    }
    shifts
}

pub(crate) enum VoiceCollision {
    Clear,
    Share,
    Separate,
}

pub(crate) fn voice_collision(
    (a, a_positions, a_up): (&Event, &[f64], bool),
    (b, b_positions, b_up): (&Event, &[f64], bool),
    kit: Option<&HashMap<String, KitComponent>>,
) -> VoiceCollision {
    let mut unison = false;
    let mut second = false;
    for a in a_positions {
        for b in b_positions {
            let distance = (a - b).abs();
            unison |= distance < 0.001;
            second |= (0.001..=1.001).contains(&distance);
        }
    }
    if unison
        && !second
        && smufl::notehead_glyph(&a.duration.base) == smufl::notehead_glyph(&b.duration.base)
        && a.duration.base.has_stem() == b.duration.base.has_stem()
        && shareable_unison((a, a_positions), (b, b_positions), kit)
    {
        return VoiceCollision::Share;
    }
    if unison || second || voices_have_enclosure_collision((a, a_positions), (b, b_positions), kit)
    {
        return VoiceCollision::Separate;
    }
    if a_up != b_up {
        let (up, down) = if a_up {
            (a_positions, b_positions)
        } else {
            (b_positions, a_positions)
        };
        let up_bottom = up.iter().copied().fold(f64::NEG_INFINITY, f64::max);
        let down_top = down.iter().copied().fold(f64::INFINITY, f64::min);
        if (-0.001..=7.001).contains(&(up_bottom - down_top)) {
            return VoiceCollision::Separate;
        }
    }
    VoiceCollision::Clear
}

pub(crate) fn same_displayed_accidental(
    a: &Event,
    a_display_pitches: &[Pitch],
    a_index: usize,
    b: &Event,
    b_display_pitches: &[Pitch],
    b_index: usize,
) -> bool {
    a.notes()
        .get(a_index)
        .zip(b.notes().get(b_index))
        .is_some_and(|(a_note, b_note)| {
            a_note.accidental_display == b_note.accidental_display
                && a_display_pitches.get(a_index).unwrap_or(&a_note.pitch)
                    == b_display_pitches.get(b_index).unwrap_or(&b_note.pitch)
        })
}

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

fn shareable_unison(
    (a, a_positions): (&Event, &[f64]),
    (b, b_positions): (&Event, &[f64]),
    kit: Option<&HashMap<String, KitComponent>>,
) -> bool {
    a.notes().iter().zip(a_positions).all(|(na, pa)| {
        b.notes().iter().zip(b_positions).all(|(nb, pb)| {
            if (pa - pb).abs() >= 0.001 {
                return true;
            }
            let symbol = note_symbol(na);
            symbol == note_symbol(nb)
                && notehead_for_note(Some(na), &a.duration.base, kit)
                    == notehead_for_note(Some(nb), &b.duration.base, kit)
                && a.duration.dots.unwrap_or_default() == b.duration.dots.unwrap_or_default()
                && na.pitch.alter == nb.pitch.alter
                && na.accidental_display == nb.accidental_display
        })
    })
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

fn dot_right_overhang(event: &Event) -> f64 {
    let Some(dots) = event.duration.dots.filter(|dots| *dots > 0) else {
        return 0.0;
    };
    let (x, _, width, _) = smufl::glyph_bbox(smufl::AUGMENTATION_DOT);
    0.4 + f64::from(dots - 1) * 0.5 + x + width
}

pub(crate) fn separate_voice_width(
    (left, left_offsets): (&Event, &[f64]),
    (right, right_offsets): (&Event, &[f64]),
    notehead_width: f64,
    kit: Option<&HashMap<String, KitComponent>>,
) -> f64 {
    let overhang = event_horizontal_overhang(left) + event_horizontal_overhang(right);
    if overhang == 0.0 {
        return notehead_width;
    }
    let right_extent = left
        .notes()
        .iter()
        .zip(left_offsets)
        .map(|(note, offset)| {
            let cp = notehead_for_note(Some(note), &left.duration.base, kit);
            offset * notehead_width + smufl::notehead_right_extent(cp)
        })
        .fold(notehead_width, f64::max);
    let left_extent = right
        .notes()
        .iter()
        .zip(right_offsets)
        .map(|(note, offset)| {
            let cp = notehead_for_note(Some(note), &right.duration.base, kit);
            offset * notehead_width + smufl::glyph_bbox(cp).0 - smufl::notehead_origin(cp)
        })
        .fold(0.0, f64::min);
    let accidentals: f64 = right
        .notes()
        .iter()
        .map(|note| potential_accidental_width(note, &note.pitch))
        .sum();
    right_extent - left_extent + overhang + dot_right_overhang(left) + accidentals + 0.2
}

fn voices_have_enclosure_collision(
    (a, a_positions): (&Event, &[f64]),
    (b, b_positions): (&Event, &[f64]),
    kit: Option<&HashMap<String, KitComponent>>,
) -> bool {
    if !a
        .notes()
        .iter()
        .chain(b.notes())
        .any(|note| note_symbol(note).is_some())
    {
        return false;
    }
    let a_dots = compute_dot_y_offsets(a_positions, 1.0);
    let b_dots = compute_dot_y_offsets(b_positions, 1.0);
    a.notes()
        .iter()
        .zip(a_positions)
        .zip(a_dots)
        .any(|((note, &position), dot)| {
            let a = chord_note_ink(a, note, &note.pitch, position, dot, kit);
            b.notes()
                .iter()
                .zip(b_positions)
                .zip(&b_dots)
                .any(|((note, &position), &dot)| {
                    let b = chord_note_ink(b, note, &note.pitch, position, dot, kit);
                    (a.enclosed || b.enclosed) && a.top < b.bottom && b.top < a.bottom
                })
        })
}

fn potential_accidental_width(note: &Note, pitch: &crate::model::Pitch) -> f64 {
    let display = note.accidental_display.as_ref();
    if note.kit_component.is_some() || display.is_some_and(|display| !display.show) {
        return 0.0;
    }
    let alter = match pitch.alter {
        Some(alter) => alter,
        None if display.is_some_and(|display| display.show) => 0,
        None => return 0.0,
    };
    let enclosure = display
        .and_then(|display| display.enclosure.as_ref())
        .map_or(0.0, |enclosure| {
            2.0 * smufl::accidental_enclosure_width(
                enclosure.symbol == BracketEnclosureSymbol::Parentheses,
            ) + 0.12
        });
    smufl::accidental_width(alter) + enclosure + 0.2
}

pub(crate) fn has_note_enclosure(event: &Event) -> bool {
    event.notes().iter().any(|note| note_symbol(note).is_some())
}

pub(crate) fn has_enclosed_chord(event: &Event) -> bool {
    event.notes().len() > 1 && has_note_enclosure(event)
}

struct ChordNoteInk {
    left: f64,
    right: f64,
    top: f64,
    bottom: f64,
    accidental_width: f64,
    enclosed: bool,
}

/// Keep the stem-side note anchored and place conflicting notes in separate columns.
#[allow(clippy::too_many_arguments)] // Positions and written pitches come from the same engraving pass.
pub(crate) fn widen_chord_columns(
    event: &Event,
    positions: &[f64],
    pitches: &[crate::model::Pitch],
    offsets: &mut [f64],
    stem_up: bool,
    notehead_width: f64,
    kit: Option<&HashMap<String, KitComponent>>,
) {
    if !has_enclosed_chord(event) {
        return;
    }
    let dot_offsets = compute_dot_y_offsets(positions, 1.0);
    let ink: Vec<_> = event
        .notes()
        .iter()
        .zip(positions)
        .enumerate()
        .map(|(i, (note, pos))| {
            chord_note_ink(
                event,
                note,
                pitches.get(i).unwrap_or(&note.pitch),
                *pos,
                dot_offsets[i],
                kit,
            )
        })
        .collect();
    let mut order: Vec<_> = (0..ink.len()).collect();
    order.sort_by(|&a, &b| {
        if stem_up {
            positions[b].total_cmp(&positions[a])
        } else {
            positions[a].total_cmp(&positions[b])
        }
    });
    let mut columns: Vec<Vec<usize>> = Vec::new();
    for i in order {
        let preferred = usize::from(offsets[i] != 0.0);
        let fits = |column: &[usize]| {
            column.iter().all(|&j| {
                let (a, b) = (&ink[i], &ink[j]);
                if a.enclosed || b.enclosed {
                    a.bottom <= b.top || b.bottom <= a.top
                } else {
                    (positions[i] - positions[j]).abs() >= 2.0
                }
            })
        };
        let column = if columns.get(preferred).is_some_and(|column| fits(column)) {
            preferred
        } else {
            columns
                .iter()
                .position(|column| fits(column))
                .unwrap_or(columns.len())
        };
        if column == columns.len() {
            columns.push(Vec::new());
        }
        columns[column].push(i);
    }

    let mut previous: Option<(f64, f64)> = None;
    let mut origin = 0.0;
    for column in columns {
        let left = column.iter().map(|&i| ink[i].left).fold(0.0, f64::min)
            - column.iter().map(|&i| ink[i].accidental_width).sum::<f64>();
        let right = column.iter().map(|&i| ink[i].right).fold(0.0, f64::max);
        if let Some((prev_left, prev_right)) = previous {
            if stem_up {
                origin += (prev_right - left + 0.4).max(notehead_width);
            } else {
                origin -= (right - prev_left + 0.4).max(notehead_width);
            }
        }
        for i in column {
            offsets[i] = origin / notehead_width;
        }
        previous = Some((left, right));
    }
}

fn chord_note_ink(
    event: &Event,
    note: &Note,
    pitch: &crate::model::Pitch,
    position: f64,
    dot_offset: f64,
    kit: Option<&HashMap<String, KitComponent>>,
) -> ChordNoteInk {
    let cp = notehead_for_note(Some(note), &event.duration.base, kit);
    let (x, y, _, height) = smufl::glyph_bbox(cp);
    let symbol = note_symbol(note);
    let overhang = symbol.map_or(0.0, horizontal_overhang);
    let accidental_width = potential_accidental_width(note, pitch);
    let (mut top, mut bottom) = (y, y + height);
    if event.duration.dots.unwrap_or_default() > 0 {
        let (_, y, _, height) = smufl::glyph_bbox(smufl::AUGMENTATION_DOT);
        top = top.min(y + dot_offset);
        bottom = bottom.max(y + dot_offset + height);
    }
    if accidental_width > 0.0 {
        if let Some(glyph) = smufl::accidental_glyph(pitch.alter.unwrap_or_default()) {
            let (_, y, _, height) = smufl::glyph_bbox(glyph);
            top = top.min(y);
            bottom = bottom.max(y + height);
        }
        if let Some(enclosure) = note
            .accidental_display
            .as_ref()
            .and_then(|d| d.enclosure.as_ref())
        {
            let (left, right) = match enclosure.symbol {
                BracketEnclosureSymbol::Parentheses => (
                    smufl::ACCIDENTAL_PARENS_LEFT,
                    smufl::ACCIDENTAL_PARENS_RIGHT,
                ),
                BracketEnclosureSymbol::Brackets => glyphs(enclosure.symbol),
            };
            for glyph in [left, right] {
                let (_, y, _, height) = smufl::glyph_bbox(glyph);
                top = top.min(y);
                bottom = bottom.max(y + height);
            }
        }
    }
    if let Some(symbol) = symbol {
        let min_height = smufl::glyph_bbox(glyphs(symbol).0).3;
        let pad = GAP_SP.max((min_height - (bottom - top)) * 0.5);
        top -= pad;
        bottom += pad;
    }
    ChordNoteInk {
        left: x - smufl::notehead_origin(cp) - overhang,
        right: smufl::notehead_right_extent(cp) + dot_right_overhang(event) + overhang,
        top: position * 0.5 + top,
        bottom: position * 0.5 + bottom,
        accidental_width,
        enclosed: symbol.is_some(),
    }
}

pub(crate) fn separated_chord_columns(event: &Event, offsets: &[f64]) -> bool {
    offsets.iter().any(|offset| *offset != 0.0) && has_enclosed_chord(event)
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
