// Extracted from render_measure.rs — render_signatures

use super::config::LayoutConfig;
use super::element_id;
use super::render_barlines::leading_barline_advance;
use super::types::MeasureLayout;
use crate::layout::time_signatures::{render_time_signature_layout, time_signature_layout};
use crate::model::clef::Clef;
use crate::model::time::{GroupingDisplay, TimeSignatureSettings};
use crate::model::*;
use crate::render::smufl::smufl;
use crate::render::*;

mod cutaway_entry;
pub(crate) use cutaway_entry::{cutaway_entry_prefix, render_entry_signatures};

pub(crate) fn render_clef(dl: &mut DisplayList, x: f64, staff_y: f64, sp: f64, clef: &Clef) {
    if clef.is_hidden() {
        return;
    }
    let (codepoint, y_offset) = clef_glyph_and_offset(clef);

    dl.push(RenderCommand::DrawGlyph {
        x,
        y: staff_y + y_offset * sp,
        codepoint,
        font: "Bravura".into(),
        size: 4.0 * sp,
        color: clef.color.as_deref().unwrap_or("#000000").into(),
        rotation: 0.0,
    });
}

/// Horizontal prefix advance for a full-size clef.
///
/// The advance ends at the clef's actual right ink edge plus the standard
/// inter-signature clearance, rather than at a fixed slot width. A hidden
/// clef (`hide: true`) reserves no space at all, per MNX semantics.
pub(crate) fn clef_prefix_advance_sp(clef: &Clef) -> f64 {
    if clef.is_hidden() {
        return 0.0;
    }
    let (codepoint, _y_offset) = clef_glyph_and_offset(clef);
    let (bbox_x, _bbox_y, bbox_width, _bbox_height) = smufl::glyph_bbox(codepoint);
    (0.5 + bbox_x + bbox_width + 0.8).max(0.0)
}

/// Resolve a clef's SMuFL codepoint and vertical origin offset (in staff
/// spaces, +Y down from the top staff line). Single source of truth for clef
/// placement, shared by [`render_clef`], [`render_change_clef`], and
/// [`clef_bottom_y`].
fn clef_glyph_and_offset(clef: &Clef) -> (u32, f64) {
    let eff_glyph = clef.effective_glyph();
    let glyph = eff_glyph.as_deref().or(clef.glyph.as_deref());
    if let Some(name) = glyph {
        // Custom or ottava SMuFL glyph — use the named glyph and derive y
        // from staffPosition (half-spaces from center line).
        let cp = smufl::smufl_name_to_codepoint(name).unwrap_or(smufl::G_CLEF);
        (cp, 2.0 - clef.staff_position as f64 * 0.5)
    } else {
        match clef.sign {
            ClefSign::G => (smufl::G_CLEF, 3.0), // G clef baseline on line 2 from bottom
            ClefSign::F => (smufl::F_CLEF, 1.0), // F clef baseline on line 4 from bottom
            // C clef: staffPosition is in half-spaces from center line.
            // Alto (0) → y=2.0, Tenor (2) → y=1.0
            ClefSign::C => (smufl::C_CLEF, 2.0 - clef.staff_position as f64 * 0.5),
            // Percussion clef (two thick vertical bars): symmetric glyph
            // centered on the staff middle line.
            ClefSign::P => (smufl::UNPITCHED_PERCUSSION_CLEF_1, 2.0),
        }
    }
}

/// Lowest point (largest Y, +Y down) of a clef glyph, in pixels. Combines the
/// glyph's origin offset with its Bravura glyphBBox southern extent, so
/// below-staff annotations (e.g. system bar numbers) can be placed clear of a
/// descending clef such as the treble clef's tail. A hidden clef reserves no
/// vertical extent, so this returns the neutral staff baseline.
pub(crate) fn clef_bottom_y(clef: &Clef, staff_y: f64, sp: f64) -> f64 {
    if clef.is_hidden() {
        return staff_y;
    }
    let (codepoint, y_offset) = clef_glyph_and_offset(clef);
    // glyph_bbox returns (x, y_top, width, height) in staff spaces, where y_top
    // is signed (+Y down) from the origin; the southern edge is y_top + height.
    let (_x, bbox_top, _w, bbox_height) = smufl::glyph_bbox(codepoint);
    staff_y + (y_offset + bbox_top + bbox_height) * sp
}

/// Highest point (smallest Y, +Y down) of a clef glyph, in pixels. Combines the
/// glyph's origin offset with its Bravura glyphBBox northern extent, so the
/// system bounding box can reserve for a clef whose top rises above the top
/// staff line (the treble clef's upper curl reaches ~1sp above line 5). A
/// hidden clef reserves no vertical extent, so this returns the neutral staff
/// baseline.
pub(crate) fn clef_top_y(clef: &Clef, staff_y: f64, sp: f64) -> f64 {
    if clef.is_hidden() {
        return staff_y;
    }
    let (codepoint, y_offset) = clef_glyph_and_offset(clef);
    let (_x, bbox_top, _w, _h) = smufl::glyph_bbox(codepoint);
    staff_y + (y_offset + bbox_top) * sp
}

/// Render a mid-measure clef change at 2/3 of normal size.
/// Uses the same regular clef glyphs as initial clefs, uniformly scaled down.
/// This avoids needing separate SMuFL "change" glyph variants and works for
/// all clef types including ottava, percussion, and tab clefs.
/// Horizontal ink width (in pixels) of the 2/3-size change clef glyph, taken
/// from its Bravura glyphBBox. Used to right-align a mid-system change clef
/// against the preceding barline so wide barlines (double/final) clear the
/// clef instead of overhanging it.
pub(crate) fn change_clef_width(clef: &Clef, sp: f64) -> f64 {
    change_clef_width_sp(clef) * sp
}

/// Horizontal ink width of a 2/3-size change clef in staff spaces. A hidden
/// clef reserves no width, per MNX semantics.
pub(crate) fn change_clef_width_sp(clef: &Clef) -> f64 {
    if clef.is_hidden() {
        return 0.0;
    }
    let (codepoint, _y_offset) = clef_glyph_and_offset(clef);
    // glyph_bbox width is in staff spaces; the change clef renders at 2/3 size.
    let (_x, _top, bbox_w, _h) = smufl::glyph_bbox(codepoint);
    bbox_w * (2.0 / 3.0)
}

pub(crate) fn render_change_clef(dl: &mut DisplayList, x: f64, staff_y: f64, sp: f64, clef: &Clef) {
    if clef.is_hidden() {
        return;
    }
    let (codepoint, y_offset) = clef_glyph_and_offset(clef);

    // 2/3 of normal staff size per SMuFL clef change convention
    let change_size = 4.0 * sp * 2.0 / 3.0;
    let (bbox_x, _, _, _) = smufl::glyph_bbox(codepoint);
    let glyph_scale = change_size / 4.0;

    dl.push(RenderCommand::DrawGlyph {
        // `x` denotes the ink column. Normalize each clef's SMuFL side bearing
        // so tenor and bass changes share the same left edge.
        x: x - bbox_x * glyph_scale,
        y: staff_y + y_offset * sp,
        codepoint,
        font: "Bravura".into(),
        size: change_size,
        color: clef.color.as_deref().unwrap_or("#000000").into(),
        rotation: 0.0,
    });
}

/// One accidental glyph of a key signature, in pixel coordinates.
pub(crate) struct KeySignatureGlyph {
    pub x: f64,
    pub y: f64,
    pub codepoint: u32,
}

/// Every glyph a key signature engraves, plus the x cursor it leaves behind.
///
/// Single source of truth for key-signature placement: the renderer draws these
/// glyphs and the geometry pass unions their ink into the selection hitbox, so
/// the clickable region can never drift from the engraved accidentals.
pub(crate) struct KeySignatureLayout {
    pub glyphs: Vec<KeySignatureGlyph>,
    /// X cursor just past the signature's actual ink.
    pub advance: f64,
    /// Font size the glyphs are drawn at.
    pub glyph_size: f64,
}

/// Place a key signature's accidentals (cancellation naturals first, then the
/// new signature's sharps or flats) starting at `x`.
pub(crate) fn key_signature_layout(
    x: f64,
    staff_y: f64,
    sp: f64,
    key: &KeySignature,
    clef: &Clef,
    cancel_prev: Option<&KeySignature>,
) -> KeySignatureLayout {
    if clef.sign == ClefSign::P {
        return KeySignatureLayout {
            glyphs: Vec::new(),
            advance: x,
            glyph_size: 4.0 * sp,
        };
    }
    let count = key.accidental_count();
    let (sharp_positions, flat_positions) = key_signature_staff_positions(clef);

    let mut glyphs = Vec::new();
    let mut x_cur = x;

    // Cancellation naturals: a key change shows naturals for the outgoing key's
    // accidentals that the new signature drops. They precede the new key's
    // accidentals (standard engraving practice).
    if let Some(prev) = cancel_prev {
        let cancel_n = prev.cancellation_count(key) as usize;
        if cancel_n > 0 {
            let prev_count = prev.accidental_count() as usize;
            let prev_positions = if prev.is_sharps() {
                &sharp_positions[..]
            } else {
                &flat_positions[..]
            };
            // Cancel the dropped accidentals: the trailing ones when the new key
            // keeps a prefix of the same kind, otherwise the whole old set.
            let start = prev_count.saturating_sub(cancel_n);
            for &pos in &prev_positions[start..prev_count.min(7)] {
                glyphs.push(KeySignatureGlyph {
                    x: x_cur,
                    y: staff_y + pos * sp * 0.5,
                    codepoint: smufl::ACCIDENTAL_NATURAL,
                });
                x_cur += 1.1 * sp;
            }
        }
    }

    let positions = if key.is_sharps() {
        &sharp_positions[..]
    } else {
        &flat_positions[..]
    };

    let sharp_steps = ["F", "C", "G", "D", "A", "E", "B"];
    let flat_steps = ["B", "E", "A", "D", "G", "C", "F"];
    let signature_steps = if key.is_sharps() {
        &sharp_steps
    } else {
        &flat_steps
    };
    for i in 0..count.min(7) {
        let alteration = key.alteration_for_step(signature_steps[i as usize]);
        let codepoint = smufl::accidental_glyph(alteration).unwrap_or_else(|| {
            if key.is_sharps() {
                smufl::ACCIDENTAL_DOUBLE_SHARP
            } else {
                smufl::ACCIDENTAL_DOUBLE_FLAT
            }
        });
        glyphs.push(KeySignatureGlyph {
            x: x_cur,
            y: staff_y + positions[i as usize] * sp * 0.5,
            codepoint,
        });
        x_cur += (smufl::glyph_bbox(codepoint).2 + 0.1).max(1.1) * sp;
    }

    // Make `x` the actual left ink edge. This keeps the signature's clearance
    // independent of the accidental glyph's side bearing.
    if let Some(ink_left) = glyphs
        .iter()
        .map(|glyph| {
            let (bbox_x, _bbox_y, _bbox_width, _bbox_height) = smufl::glyph_bbox(glyph.codepoint);
            glyph.x + bbox_x * sp
        })
        .min_by(f64::total_cmp)
    {
        let shift = x - ink_left;
        for glyph in &mut glyphs {
            glyph.x += shift;
        }
    }
    let ink_right = glyphs
        .iter()
        .map(|glyph| {
            let (bbox_x, _bbox_y, bbox_width, _bbox_height) = smufl::glyph_bbox(glyph.codepoint);
            glyph.x + (bbox_x + bbox_width) * sp
        })
        .max_by(f64::total_cmp)
        .unwrap_or(x);

    KeySignatureLayout {
        glyphs,
        advance: ink_right,
        glyph_size: 4.0 * sp,
    }
}

type AccidentalPositions = [f64; 7];

const TREBLE_KEY_POSITIONS: (AccidentalPositions, AccidentalPositions) = (
    [0.0, 3.0, -1.0, 2.0, 5.0, 1.0, 4.0],
    [4.0, 1.0, 5.0, 2.0, 6.0, 3.0, 7.0],
);
const BASS_KEY_POSITIONS: (AccidentalPositions, AccidentalPositions) = (
    [2.0, 5.0, 1.0, 4.0, 7.0, 3.0, 6.0],
    [6.0, 3.0, 7.0, 4.0, 8.0, 5.0, 2.0],
);
const ALTO_KEY_POSITIONS: (AccidentalPositions, AccidentalPositions) = (
    [1.0, 4.0, 0.0, 3.0, 6.0, 2.0, 5.0],
    [5.0, 2.0, 6.0, 3.0, 7.0, 4.0, 8.0],
);
// Standard engraving practice: tenor-clef sharps start low (F♯ on the second
// line) rather than above the staff, giving a pattern distinct from alto.
const TENOR_KEY_POSITIONS: (AccidentalPositions, AccidentalPositions) = (
    [6.0, 2.0, 5.0, 1.0, 4.0, 0.0, 3.0],
    [3.0, 0.0, 4.0, 1.0, 5.0, 2.0, 6.0],
);

/// Sharp and flat positions, in signature order, as half-spaces below the top
/// staff line. The clef's line matters, not just its sign: a tenor clef reads
/// a third lower than an alto clef.
///
/// Rarer clef lines (soprano, mezzo-soprano, baritone, French violin,
/// sub-bass) move their sign's standard pattern with the clef, folding any
/// accidental that leaves the staff back by an octave.
fn key_signature_staff_positions(clef: &Clef) -> (AccidentalPositions, AccidentalPositions) {
    let (standard_position, (sharps, flats)) = match (clef.sign, clef.staff_position) {
        (ClefSign::C, 2) => return TENOR_KEY_POSITIONS,
        (ClefSign::G, _) => (-2, TREBLE_KEY_POSITIONS),
        (ClefSign::F, _) => (2, BASS_KEY_POSITIONS),
        (ClefSign::C | ClefSign::P, _) => (0, ALTO_KEY_POSITIONS),
    };
    // A clef one half-space higher reads every pitch one half-space lower.
    let shift = f64::from(standard_position) - f64::from(clef.staff_position);
    if shift == 0.0 {
        return (sharps, flats);
    }
    let fold = |position: f64| {
        let moved = position + shift;
        if moved < -1.0 {
            -1.0 + (moved + 1.0).rem_euclid(7.0)
        } else if moved > 8.0 {
            8.0 - (8.0 - moved).rem_euclid(7.0)
        } else {
            moved
        }
    };
    (sharps.map(fold), flats.map(fold))
}

/// Staff-space offsets for a key signature on a sign's standard clef, without
/// change-of-key naturals.
pub fn compute_key_signature_positions(fifths: i32, clef_sign: ClefSign) -> Vec<f64> {
    let clef = Clef::standard(clef_sign);
    compute_key_signature_positions_for_clef(fifths, clef_sign, clef.staff_position)
}

/// Staff-space offsets for a key signature on a clef at the given staff position.
pub fn compute_key_signature_positions_for_clef(
    fifths: i32,
    clef_sign: ClefSign,
    staff_position: i32,
) -> Vec<f64> {
    let key = KeySignature {
        fifths,
        ..Default::default()
    };
    let clef = Clef {
        staff_position,
        ..Clef::standard(clef_sign)
    };
    key_signature_layout(0.0, 0.0, 1.0, &key, &clef, None)
        .glyphs
        .into_iter()
        .map(|glyph| glyph.y)
        .collect()
}

/// Whether this measure engraves a key signature in its prefix — on a key
/// change, at the start of the score, and as a continuation restatement at the
/// start of every system.
pub(crate) fn key_signature_is_rendered(ml: &MeasureLayout) -> bool {
    let rm = &ml.resolved;
    if !staff_has_key_signature(rm) {
        return false;
    }
    let is_key_change = rm.key_signature_changed() || rm.repeat_key_restatement_from.is_some();
    let cancel_from = rm
        .repeat_key_restatement_from
        .as_ref()
        .unwrap_or(&rm.prev_key);
    let cancel_count = if is_key_change {
        cancel_from.cancellation_count(&rm.active_key)
    } else {
        0
    };
    (is_key_change || rm.cutaway_entry || rm.index == 0 || ml.is_first_on_system)
        && (rm.active_key.accidental_count() != 0 || cancel_count > 0)
}

pub(crate) fn staff_has_key_signature(rm: &ResolvedMeasure) -> bool {
    rm.kit.is_none()
        && rm
            .part
            .clefs
            .as_ref()
            .is_none_or(|clefs| clefs.first().is_none_or(|pc| pc.clef.sign != ClefSign::P))
}

/// X where this measure's key signature starts — the prefix cursor after the
/// start barline and any restated clef, shared with the geometry pass so the
/// hitbox follows the engraved glyphs.
pub(crate) fn key_signature_prefix_x(
    ml: &MeasureLayout,
    sp: f64,
    leading_clef_gap: f64,
    config: &LayoutConfig,
) -> f64 {
    if let Some(entry) = cutaway_entry_prefix(ml, sp, config) {
        return entry.key_x;
    }
    let rm = &ml.resolved;
    let at_start = rm.index == 0 || ml.is_first_on_system;
    let is_mmr = ml.multimeasure_rest_count.is_some();
    let mut x = ml.x;

    if !at_start {
        // The cursor clears the mid-system change clef's leading gap and the
        // start barline. A repeat-start reserves a wider slot than a plain bar.
        if !is_mmr {
            x += leading_clef_gap;
        }
        x += if is_mmr {
            super::render_measure::multimeasure_rest_prefix(ml, sp, config).barline_advance
        } else {
            leading_barline_advance(rm, ml.is_first_on_system, config, sp)
        };
        if rm.prev_has_repeat_end
            && rm.part.clefs.as_ref().is_some_and(|clefs| {
                clefs
                    .iter()
                    .any(|clef| clef.position.is_none() && !clef.clef.is_hidden())
            })
        {
            x += super::render_measure::CLEF_CHANGE_LEADING_GAP_SP * sp;
        }
    }

    if rm.repeat_ending_brackets {
        x += super::render_measure::REPEAT_SIGNATURE_BRACKET_SP * sp;
    }
    if at_start {
        if let Some(clef) = prefix_clef(ml, is_mmr) {
            x += clef_prefix_advance_sp(clef) * sp;
        }
    }
    x
}

/// Resolve the full-size clef that precedes the key signature in the prefix.
fn prefix_clef(ml: &MeasureLayout, is_mmr: bool) -> Option<&Clef> {
    let part = &ml.resolved.part;
    if is_mmr {
        return part.clefs.as_deref()?.first().map(|pc| &pc.clef);
    }
    part.start_clef().map(|pc| &pc.clef)
}

pub(crate) fn render_key_signature(
    dl: &mut DisplayList,
    x: f64,
    staff_y: f64,
    sp: f64,
    key: &KeySignature,
    clef: &Clef,
    cancel_prev: Option<&KeySignature>,
) -> f64 {
    let color: &str = key.color.as_deref().unwrap_or("#000000");
    let layout = key_signature_layout(x, staff_y, sp, key, clef, cancel_prev);

    for glyph in &layout.glyphs {
        dl.push(RenderCommand::DrawGlyph {
            x: glyph.x,
            y: glyph.y,
            codepoint: glyph.codepoint,
            font: "Bravura".into(),
            size: layout.glyph_size,
            color: color.into(),
            rotation: 0.0,
        });
    }

    layout.advance - x
}

pub(crate) fn render_tagged_key_signature(
    dl: &mut DisplayList,
    x: f64,
    staff_y: f64,
    sp: f64,
    ml: &MeasureLayout,
    cancel_prev: Option<&KeySignature>,
) -> f64 {
    let start = dl.commands.len();
    let advance = render_key_signature(
        dl,
        x,
        staff_y,
        sp,
        &ml.resolved.active_key,
        &ml.resolved.part.first_clef_or_treble(),
        cancel_prev,
    );
    // Highlighting needs every accidental tagged, not just the first.
    for ci in start..dl.commands.len() {
        dl.tag_command(ci, element_id::key_sig(ml.part_index, ml.resolved.index));
    }
    advance
}

/// Engrave a measure's time signature in the document's style, with the
/// meter's left ink edge at `x`.
///
/// Styles that engrave outside the staff draw nothing in the staff:
/// `aboveStaff` places its glyphs over the top staff line from the same `x`,
/// and `spanning` is drawn once per bracket group by the system pass.
pub(crate) fn render_time_signature(
    dl: &mut DisplayList,
    x: f64,
    staff_y: f64,
    sp: f64,
    ts: &TimeSignature,
    settings: TimeSignatureSettings,
    staff_override: Option<GroupingDisplay>,
) {
    let layout = time_signature_layout(
        settings,
        ts,
        x,
        staff_y,
        staff_y + 4.0 * sp,
        sp,
        staff_override,
    );
    render_time_signature_layout(dl, &layout);
}
