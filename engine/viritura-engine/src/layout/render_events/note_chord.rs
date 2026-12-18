//! Note/chord ink shared by ordinary events and entry previews.

use super::*;
use crate::layout::enclosures;
use crate::layout::grace::render_grace_slash;

/// Borrowed resolved geometry; written pitches never replace source pitches.
pub(crate) struct NoteChordInput<'a> {
    pub event: &'a Event,
    pub x: f64,
    pub stem_up: bool,
    pub note_positions: &'a [f64],
    pub note_x_offsets: &'a [f64],
    pub shared_noteheads: &'a [bool],
    pub shared_accidentals: &'a [bool],
    pub display_pitches: &'a [Pitch],
    pub id: Option<&'a str>,
}

impl<'a> NoteChordInput<'a> {
    pub fn from_arena(events: &'a EventArena, ei: usize) -> Self {
        Self {
            event: events.event(ei),
            x: events.x(ei),
            stem_up: events.stem_up(ei),
            note_positions: events.note_positions(ei),
            note_x_offsets: events.note_x_offsets(ei),
            shared_noteheads: events.shared_noteheads(ei),
            shared_accidentals: events.shared_accidentals(ei),
            display_pitches: events.display_pitches(ei),
            id: events.id(ei),
        }
    }
}

#[derive(Clone, Copy)]
pub(crate) struct NoteChordStyle {
    pub scale: f64,
    pub slash: bool,
}

impl Default for NoteChordStyle {
    fn default() -> Self {
        Self {
            scale: 1.0,
            slash: false,
        }
    }
}

pub(crate) fn notehead_for_note(
    note: Option<&Note>,
    duration: &NoteValueBase,
    kit: Option<&HashMap<String, KitComponent>>,
) -> u32 {
    let Some(note) = note else {
        return smufl::notehead_glyph(duration);
    };
    let (shape, wire) = match &note.kit_component {
        Some(id) if note.notehead.is_none() => {
            kit.and_then(|kit| kit.get(id))
                .map_or((None, None), |component| {
                    (
                        component.notehead.as_ref(),
                        component.notehead_wire.as_ref(),
                    )
                })
        }
        _ => (note.notehead.as_ref(), note.notehead_wire.as_ref()),
    };
    if let Some(glyph) = wire
        .and_then(|notehead| notehead.get("glyph"))
        .and_then(serde_json::Value::as_str)
        .and_then(smufl::smufl_name_to_codepoint)
    {
        return glyph;
    }
    smufl::shaped_notehead_glyph(shape, duration)
}

#[allow(clippy::too_many_arguments, clippy::too_many_lines)] // one chord's heads, dots, accidental skyline and stem share per-note metrics
pub(crate) fn render_note_chord(
    dl: &mut DisplayList,
    chord: NoteChordInput<'_>,
    staff_y: f64,
    staff_sp: f64,
    config: &LayoutConfig,
    style: NoteChordStyle,
    beamed_ids: &HashSet<String>,
    active_key: &KeySignature,
    measure_acc: &mut HashMap<(String, i32), i32>,
    use_accidental_display: bool,
    element_id: &str,
    ledger_left_ext: f64,
    ledger_right_ext: f64,
    kit: Option<&HashMap<String, KitComponent>>,
    tie_accidentals: Option<&HashMap<String, bool>>,
    sibling_noteheads: &[(f64, f64, f64)],
    sibling_accidentals: &[(f64, f64, f64, f64, Option<i32>)],
) {
    let event = chord.event;
    let notes = event.notes();
    let x = chord.x;
    let stem_up = chord.stem_up;
    let note_positions = chord.note_positions;
    let note_x_offsets = chord.note_x_offsets;
    let shared_noteheads = chord.shared_noteheads;
    let shared_accidentals = chord.shared_accidentals;
    let display_pitches = chord.display_pitches;
    let sp = staff_sp * style.scale;
    let notehead_w = config.notehead_rx * 2.0 * sp;
    let glyph_size = 4.0 * sp;
    let mut acc_infos = Vec::new();
    let mut note_ink = vec![None; notes.len()];

    let per_note_cp = |i: usize| {
        if event.is_free_slash() {
            smufl::NOTEHEAD_SLASH_BLACK
        } else {
            notehead_for_note(notes.get(i), &event.duration.base, kit)
        }
    };
    let separated = enclosures::separated_chord_columns(event, note_x_offsets);
    let mut branch_obstacles = Vec::new();
    let mut displaced_heads = Vec::new();

    let dots = ChordDots::new(
        event,
        note_positions,
        note_x_offsets,
        config.notehead_rx * 2.0,
        kit,
    );

    for (i, &pos) in note_positions.iter().enumerate() {
        if shared_noteheads.get(i).copied().unwrap_or(false) {
            let _ = collect_one_note_accidental_info(
                &notes[i],
                i,
                pos,
                staff_y + pos * staff_sp * 0.5,
                display_pitches.get(i),
                active_key,
                use_accidental_display,
                measure_acc,
                tie_accidentals,
            );
            continue;
        }
        let cp = per_note_cp(i);
        let note_y = staff_y + pos * staff_sp * 0.5;
        let note_x = x + note_x_offsets.get(i).copied().unwrap_or(0.0) * notehead_w;
        let (ink_left, _, ink_width, _) = smufl::glyph_bbox(cp);
        draw_ledger_lines_for_note(
            dl,
            pos,
            note_x + (ink_left - smufl::notehead_origin(cp)) * sp,
            staff_y,
            staff_sp,
            ink_width * sp,
            ledger_left_ext * style.scale,
            ledger_right_ext * style.scale,
            config.ledger_line_width,
        );
        // The breve's SMuFL origin aligns its body with the rhythmic column.
        let nh_x = note_x - smufl::notehead_origin(cp) * sp;
        let notehead_cmd_idx = dl.commands.len();
        dl.push(RenderCommand::DrawGlyph {
            x: nh_x,
            y: note_y,
            codepoint: cp,
            font: "Bravura".into(),
            size: glyph_size,
            color: "#000000".into(),
            rotation: 0.0,
        });
        let nh_eid = element_id::source_notehead(element_id, notes.get(i), i);
        dl.tag_command(notehead_cmd_idx, nh_eid.clone());
        dl.push_shape_cmd(notehead_cmd_idx, nh_eid, ElementKind::Notehead, None, None);
        note_ink[i] = dl.commands[notehead_cmd_idx].bbox();
        if separated && note_x_offsets[i] != 0.0 {
            if let Some(head) = &note_ink[i] {
                displaced_heads.push((i, head.clone()));
            }
        }

        for (d, (dot_x, dot_y)) in dots.offsets_for_note(i).enumerate() {
            let dot_idx = dl.commands.len();
            dl.push(RenderCommand::DrawGlyph {
                x: x + dot_x * sp,
                y: note_y + dot_y * staff_sp,
                codepoint: smufl::AUGMENTATION_DOT,
                font: "Bravura".into(),
                size: glyph_size,
                color: "#000000".into(),
                rotation: 0.0,
            });
            dl.push_shape_cmd(
                dot_idx,
                format!("{element_id}/dot/{i}/{d}"),
                ElementKind::AugmentationDot,
                None,
                None,
            );
            if let Some(dot) = dl.commands[dot_idx].bbox() {
                note_ink[i] = note_ink[i].as_ref().map(|head| head.union(&dot));
                if separated {
                    branch_obstacles.push(dot);
                }
            }
        }
        if let Some(info) = collect_one_note_accidental_info(
            &notes[i],
            i,
            pos,
            note_y,
            display_pitches.get(i),
            active_key,
            use_accidental_display,
            measure_acc,
            tie_accidentals,
        ) {
            if !shared_accidentals.get(i).copied().unwrap_or(false) {
                acc_infos.push(info);
            }
        }
    }
    let accidental_start = dl.commands.len();
    let mut columns = Vec::new();
    if separated {
        columns.extend(note_x_offsets.iter().copied());
        columns.sort_unstable_by(f64::total_cmp);
        columns.dedup();
    }
    let columns = columns
        .into_iter()
        .map(Some)
        .chain((!separated).then_some(None));
    for column in columns {
        render_accidentals_stacked(
            dl,
            &chord,
            x,
            sp,
            staff_sp,
            notehead_w,
            ledger_left_ext,
            glyph_size,
            &acc_infos,
            column,
            element_id,
            sibling_noteheads,
            sibling_accidentals,
        );
    }
    let accidental_end = dl.commands.len();
    if separated {
        branch_obstacles.extend(
            dl.commands[accidental_start..accidental_end]
                .iter()
                .filter_map(RenderCommand::bbox),
        );
    }
    for (i, note) in notes.iter().enumerate() {
        let Some(symbol) = enclosures::note_symbol(note) else {
            continue;
        };
        let Some(mut ink) = note_ink[i].clone() else {
            continue;
        };
        let accidental_id = element_id::accidental(element_id, i);
        for index in accidental_start..accidental_end {
            if dl.element_ids[index].as_deref() == Some(accidental_id.as_str()) {
                if let Some(bounds) = dl.commands[index].bbox() {
                    ink = ink.union(&bounds);
                }
            }
        }
        let note_id = element_id::source_notehead(element_id, Some(note), i);
        enclosures::render(dl, &ink, sp, symbol, &note_id, ElementKind::Notehead);
    }

    let is_beamed = chord.id.is_some_and(|id| beamed_ids.contains(id));
    if separated && event.has_stem() {
        let anchors = extreme_stem_anchor(note_positions, stem_up, per_note_cp);
        let stem_w = config.stem_width * staff_sp;
        let stem_x = if stem_up {
            x + anchors.up_se.0 * sp - stem_w * 0.5
        } else {
            x + anchors.down_nw.0 * sp + stem_w * 0.5
        };
        for (i, (&offset, &pos)) in note_x_offsets.iter().zip(note_positions).enumerate() {
            if offset == 0.0 || shared_noteheads.get(i).copied().unwrap_or(false) {
                continue;
            }
            let (left, _, width, _) = smufl::glyph_bbox(per_note_cp(i));
            let edge = if stem_up { left } else { left + width };
            let head_x =
                x + offset * notehead_w + (edge - smufl::notehead_origin(per_note_cp(i))) * sp;
            let y = staff_y + pos * staff_sp * 0.5;
            let head_x = head_x + if stem_up { 0.15 } else { -0.15 } * sp;
            let obstacles = branch_obstacles.iter().chain(
                displaced_heads
                    .iter()
                    .filter(|(index, _)| *index != i)
                    .map(|(_, head)| head),
            );
            render_stem_branch(dl, stem_x, head_x, y, stem_w, obstacles);
        }
    }
    if event.has_stem() && !note_positions.is_empty() && !is_beamed {
        let (top_pos, bottom_pos) = staff_position_span(note_positions);
        let a = extreme_stem_anchor(note_positions, stem_up, per_note_cp);
        render_chord_stem(
            dl,
            x,
            top_pos,
            bottom_pos,
            stem_up,
            a,
            &event.duration.base,
            staff_y,
            staff_sp,
            config,
            style,
        );
    }

    for (i, note) in notes.iter().enumerate() {
        let note_y = staff_y + note_positions.get(i).copied().unwrap_or(0.0) * staff_sp * 0.5;
        let note_x = x + note_x_offsets.get(i).copied().unwrap_or(0.0) * notehead_w;
        let cp = per_note_cp(i);
        let origin = smufl::notehead_origin(cp);
        let (left, _, width, _) = smufl::glyph_bbox(cp);
        let note_edges = (
            note_x + (left - origin) * sp,
            note_x + (left + width - origin) * sp,
        );
        super::note_markings::render_note_markings(dl, element_id, note, i, note_edges, note_y, sp);
    }
}

fn render_stem_branch<'a>(
    dl: &mut DisplayList,
    stem_x: f64,
    head_x: f64,
    y: f64,
    width: f64,
    obstacles: impl Iterator<Item = &'a BoundingBox>,
) {
    let (mut left, right) = (stem_x.min(head_x), stem_x.max(head_x));
    let mut gaps: Vec<_> = obstacles
        .filter(|bbox| bbox.y - width < y && y < bbox.y + bbox.height + width)
        .map(|bbox| (bbox.x - width, bbox.x + bbox.width + width))
        .filter(|&(start, end)| start < right && end > left)
        .collect();
    gaps.sort_unstable_by(|a, b| a.0.total_cmp(&b.0));
    // Like a ledger line, a connecting stroke yields to an accidental or dot.
    for (start, end) in gaps.into_iter().chain([(right, right)]) {
        if start > left {
            let index = dl.commands.len();
            dl.push(RenderCommand::DrawLine {
                x1: left,
                y1: y,
                x2: start,
                y2: y,
                width,
                color: "#000000".into(),
            });
            dl.push_shape_cmd(index, String::new(), ElementKind::Stem, None, None);
        }
        left = left.max(end);
    }
}

#[allow(clippy::too_many_arguments)] // stem metrics distinguish full staff coordinates from grace-sized ink
fn render_chord_stem(
    dl: &mut DisplayList,
    x: f64,
    top_pos: f64,
    bottom_pos: f64,
    stem_up: bool,
    anchors: smufl::StemAnchors,
    duration: &NoteValueBase,
    staff_y: f64,
    staff_sp: f64,
    config: &LayoutConfig,
    style: NoteChordStyle,
) {
    let sp = staff_sp * style.scale;
    // Grace stems retain the staff's stroke weight, as do grace ledger lines.
    let stem_w = config.stem_width * staff_sp;
    let flag_count = duration.flag_count();
    let stem_length = if flag_count > 0 {
        config
            .stem_length
            .max(smufl::flag_inward_extent(flag_count, stem_up) + config.notehead_ry + 0.25)
    } else {
        config.stem_length
    };
    let edge = if stem_up { top_pos } else { bottom_pos };
    let flag_y = if style.scale == 1.0 {
        stem_tip_y(edge, stem_up, staff_y, staff_sp, stem_length)
    } else {
        // Grace stems are short even on ledger notes; they do not reach
        // back to the middle line like ordinary-size ledger-note stems.
        staff_y + edge * staff_sp * 0.5 + if stem_up { -1.0 } else { 1.0 } * stem_length * sp
    };
    let ext = smufl::flag_stem_extension(flag_count, stem_up) * sp;
    let (stem_x, stem_top, stem_bottom) = if stem_up {
        (
            x + anchors.up_se.0 * sp - stem_w * 0.5,
            flag_y - ext,
            staff_y + bottom_pos * staff_sp * 0.5 + anchors.up_se.1 * sp,
        )
    } else {
        (
            x + anchors.down_nw.0 * sp + stem_w * 0.5,
            staff_y + top_pos * staff_sp * 0.5 + anchors.down_nw.1 * sp,
            flag_y + ext,
        )
    };
    dl.stem(stem_x, stem_top, stem_bottom, stem_w);
    render_flags(dl, stem_x, flag_y, sp, duration, stem_up);
    if style.slash && flag_count > 0 {
        let center_y = if stem_up {
            stem_top + stem_length * sp * 0.35
        } else {
            stem_bottom - stem_length * sp * 0.35
        };
        render_grace_slash(
            dl,
            stem_x,
            center_y,
            staff_sp,
            style.scale,
            config.stem_width,
            "#000000",
        );
    }
}
