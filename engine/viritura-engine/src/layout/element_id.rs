//! Canonical element ID construction for the selection/hit-testing system.
//!
//! All element IDs are **internal-only** — they exist only in the DisplayList
//! and never persist to MNX. The format is an implementation detail.
//!
//! ## Format overview
//!
//! Part-scoped:  `p{part}/m{measure}/...`
//! Global:       `m{measure}/...`
//! Sub-event:    `{event_id}/suffix`
//!
//! ## Rules
//!
//! 1. IDs use `/` as a path separator — MNX IDs are sanitized to prevent confusion.
//! 2. Every element type has exactly one canonical constructor in this module.
//! 3. Both command tags and bboxes MUST use the same ID for a given element.

/// Sanitize an MNX-provided ID for safe use in internal element paths.
/// Replaces `/` to prevent path-segment confusion from vendor IDs.
fn sanitize(mnx_id: &str) -> String {
    mnx_id.replace('/', "_")
}

/// Shared owner of all staff and voice projections of one global hold.
pub fn global_fermata(measure: usize, id: &str) -> String {
    format!("m{measure}/fermata/{}", sanitize(id))
}

/// Event ID suffix — uses the MNX `id` if present, otherwise `e{index}`.
pub fn event_suffix(mnx_id: Option<&str>, index: usize) -> String {
    mnx_id
        .map(sanitize)
        .unwrap_or_else(|| format!("e{}", index))
}

const AUTO_EVENT_PREFIX: &str = "__auto_";

/// Layout-internal ID for an anonymous event of one source on a shared staff.
///
/// Several sources can share a staff measure while each numbers its own
/// sequences from zero, so `__auto_m{m}_v{s}_e{e}` alone collides between
/// them. Qualifying it with the source part keeps beam, flag, and stem lookups
/// on the right voice. [`event`] strips the qualifier again because the full
/// element path already names the part.
pub fn source_auto_event_id(part: usize, auto_id: &str) -> String {
    match auto_id.strip_prefix(AUTO_EVENT_PREFIX) {
        Some(rest) => format!("{AUTO_EVENT_PREFIX}p{part}_{rest}"),
        None => auto_id.to_string(),
    }
}

/// The editor-facing suffix for a layout event ID; see [`source_auto_event_id`].
fn public_event_suffix(suffix: &str) -> std::borrow::Cow<'_, str> {
    let Some(rest) = suffix.strip_prefix("__auto_p") else {
        return suffix.into();
    };
    let digits = rest.bytes().take_while(u8::is_ascii_digit).count();
    match rest[digits..].strip_prefix('_') {
        Some(tail) if digits > 0 && tail.starts_with('m') => {
            format!("{AUTO_EVENT_PREFIX}{tail}").into()
        }
        _ => suffix.into(),
    }
}

// ── Events & sub-events ─────────────────────────────────────────────

/// Full event ID: `p{part}/m{measure}/s{seq}/{suffix}`
pub fn event(part: usize, measure: usize, seq: usize, suffix: &str) -> String {
    format!(
        "p{}/m{}/s{}/{}",
        part,
        measure,
        seq,
        public_event_suffix(suffix)
    )
}

/// Grace note: `p{part}/m{measure}/s{seq}/{event_suffix}/grace/{grace_suffix}`
pub fn grace(
    part: usize,
    measure: usize,
    seq: usize,
    event_suffix: &str,
    grace_suffix: &str,
) -> String {
    format!(
        "p{}/m{}/s{}/{}/grace/{}",
        part,
        measure,
        seq,
        public_event_suffix(event_suffix),
        grace_suffix
    )
}

/// Individual notehead within a chord: `{event_id}/n{index}`
pub fn notehead(event_id: &str, note_index: usize) -> String {
    format!("{}/n{}", event_id, note_index)
}

/// Note-scoped slide marking: `{notehead_id}/{slideIn|slideOut}`.
pub fn note_marking(notehead_id: &str, marking: &str) -> String {
    format!("{notehead_id}/{marking}")
}

/// Individual notehead routed to its source event after condensing.
pub fn source_notehead(
    fallback_event_id: &str,
    note: Option<&crate::model::Note>,
    fallback_note_index: usize,
) -> String {
    let source_event_id = note.and_then(|note| note.source_event_id.as_deref());
    let source_note_index = note.and_then(|note| note.source_note_index);
    notehead(
        source_event_id.unwrap_or(fallback_event_id),
        source_note_index.unwrap_or(fallback_note_index),
    )
}

/// Accidental qualifying one note of a chord: `{event_id}/acc{index}`,
/// where `index` is the note's index within the chord.
///
/// Deliberately a sibling of the notehead rather than a child of it
/// (`{event_id}/n{index}/acc`): selection resolves descendant ids, so the
/// nested spelling would sweep the accidental back into note selection, and
/// an accidental has to be selectable on its own to be deletable on its own.
pub fn accidental(event_id: &str, note_index: usize) -> String {
    format!("{}/acc{}", event_id, note_index)
}

/// Articulation: `{event_id}/art-{name}`, where `name` is the MNX `markings`
/// field the glyph draws (combos name both, joined by `.`).
///
/// Named rather than indexed because the render order is not stable: a glyph's
/// placement pass depends on slur participation, so adding a slur can renumber
/// an event's articulations. An id that changes meaning under an unrelated
/// edit cannot safely carry a selection or address a delete.
pub fn articulation(event_id: &str, name: &str) -> String {
    format!("{}/art-{}", event_id, name)
}

/// Tremolo: `{event_id}/trem`
pub fn tremolo(event_id: &str) -> String {
    format!("{}/trem", event_id)
}

/// Fermata: `{event_id}/ferm`
pub fn fermata(event_id: &str) -> String {
    format!("{}/ferm", event_id)
}

/// Caesura: `{event_id}/caesura`
pub fn caesura(event_id: &str) -> String {
    format!("{}/caesura", event_id)
}

/// Lyric syllable for one line: `{event_id}/lyric-{utf8_hex_line_id}`.
///
/// Hex encoding keeps arbitrary MNX line IDs reversible without allowing `/`
/// or other punctuation to alter the internal path hierarchy.
pub fn lyric(event_id: &str, line_id: &str) -> String {
    let encoded = line_id
        .as_bytes()
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect::<String>();
    format!("{event_id}/lyric-{encoded}")
}

// ── Part-scoped measure elements ────────────────────────────────────

/// Clef: `p{part}/m{measure}/clef`
pub fn clef(part: usize, measure: usize) -> String {
    format!("p{}/m{}/clef", part, measure)
}

/// Key signature: `p{part}/m{measure}/key`
pub fn key_sig(part: usize, measure: usize) -> String {
    format!("p{}/m{}/key", part, measure)
}

/// Dynamic: `p{part}/m{measure}/dyn{group_id}`
pub fn dynamic(part: usize, measure: usize, group_id: &str) -> String {
    format!("p{}/m{}/dyn{}", part, measure, group_id)
}

/// Hairpin: `p{part}/m{measure}/hairpin{group_id}`
pub fn hairpin(part: usize, measure: usize, group_id: &str) -> String {
    format!("p{}/m{}/hairpin{}", part, measure, group_id)
}

/// Pedal: `p{part}/m{measure}/pedal{index}`
pub fn pedal(part: usize, measure: usize, index: usize) -> String {
    format!("p{}/m{}/pedal{}", part, measure, index)
}

/// Ottava: `p{part}/m{measure}/ottava{index}`
pub fn ottava(part: usize, measure: usize, index: usize) -> String {
    format!("p{}/m{}/ottava{}", part, measure, index)
}

/// Expression: `p{part}/m{measure}/expr{index}`
pub fn expression(part: usize, measure: usize, index: usize) -> String {
    format!("p{}/m{}/expr{}", part, measure, index)
}

/// Selection address of score text, or the render ID of a generated label.
pub fn text_expression(
    expression: &crate::model::TextExpression,
    part: usize,
    measure: usize,
    index: usize,
) -> String {
    // Generated instrument labels know their part but have no source text item.
    if let (Some(_), None, Some(id)) = (
        expression.source_part_index,
        expression.source_expression_index,
        &expression.id,
    ) {
        return id.clone();
    }
    self::expression(
        expression.source_part_index.unwrap_or(part),
        measure,
        expression.source_expression_index.unwrap_or(index),
    )
}

/// Instrument-change label: `p{part}/m{measure}/expr-instchange{index}`.
/// The `/expr` infix keeps the label in expression stacking passes.
pub fn instrument_change(part: usize, measure: usize, index: usize) -> String {
    format!("p{}/m{}/expr-instchange{}", part, measure, index)
}

/// Advance reminder for the change in `measure`: `p{part}/m{measure}/expr-instreminder{index}`.
pub fn instrument_change_reminder(part: usize, measure: usize, index: usize) -> String {
    format!("p{}/m{}/expr-instreminder{}", part, measure, index)
}

/// Generated shared-staff label owned by `part`:
/// `p{part}/m{measure}/expr-condlabel-{slot}`.
pub fn condensing_label(
    part: usize,
    measure: usize,
    slot: crate::model::CondensingLabelSlot,
) -> String {
    format!("p{}/m{}/expr-condlabel-{}", part, measure, slot.as_str())
}

/// Starting-instrument label: `p{part}/m0/expr-instinitial`.
pub fn initial_instrument_label(part: usize) -> String {
    format!("p{}/m0/expr-instinitial", part)
}

/// Global harmony event: `m{measure}/chord{index}`.
pub fn global_chord_symbol(measure: usize, index: usize) -> String {
    format!("m{}/chord{}", measure, index)
}

/// Whether `id` was produced by [`global_chord_symbol`].
pub fn is_global_chord_symbol(id: &str) -> bool {
    let is_index = |digits: &str| !digits.is_empty() && digits.bytes().all(|b| b.is_ascii_digit());
    id.split_once('/').is_some_and(|(measure, chord)| {
        measure.strip_prefix('m').is_some_and(is_index)
            && chord.strip_prefix("chord").is_some_and(is_index)
    })
}

/// Globally owned system text: `m{measure}/systemText/{id}`.
pub fn system_text(measure: usize, id: &str) -> String {
    format!("m{}/systemText/{}", measure, id)
}

// ── Global measure elements ────────────────────────────────────────

/// Time signature: `m{measure}/time`
pub fn time_sig(measure: usize) -> String {
    format!("m{}/time", measure)
}

/// Barline: `m{measure}/barline`
pub fn barline(measure: usize) -> String {
    format!("m{}/barline", measure)
}

/// Tempo marking: `m{measure}/tempo{index}`
pub fn tempo(measure: usize, index: usize) -> String {
    format!("m{}/tempo{}", measure, index)
}

/// Segno: `m{measure}/segno`
pub fn segno(measure: usize) -> String {
    format!("m{}/segno", measure)
}

/// Coda: `m{measure}/coda`
pub fn coda(measure: usize) -> String {
    format!("m{}/coda", measure)
}

/// Fine: `m{measure}/fine`
pub fn fine(measure: usize) -> String {
    format!("m{}/fine", measure)
}

/// Jump (D.S., D.C., etc.): `m{measure}/jump`
pub fn jump(measure: usize) -> String {
    format!("m{}/jump", measure)
}

/// Rehearsal mark: `m{measure}/rehearsal`
pub fn rehearsal(measure: usize) -> String {
    format!("m{}/rehearsal", measure)
}

/// Volta bracket: `m{measure}/volta`
pub fn volta(measure: usize) -> String {
    format!("m{}/volta", measure)
}

/// Measure number: `m{measure}/mnum`
pub fn measure_number(measure: usize) -> String {
    format!("m{}/mnum", measure)
}

/// Multimeasure-rest count number (the large digits above the staff):
/// `m{measure}/mmrcount`
pub fn multimeasure_count(measure: usize) -> String {
    format!("m{}/mmrcount", measure)
}

/// Measure-repeat (simile) sign: `p{part}/m{measure}/measurerepeat`
pub fn measure_repeat(part: usize, measure: usize) -> String {
    format!("p{}/m{}/measurerepeat", part, measure)
}

// ── Spanners (rootless — not anchored to part/measure hierarchy) ────

/// Beam group: `p{part}/m{measure}/beam{index}`
pub fn beam(part: usize, measure: usize, index: usize) -> String {
    format!("p{}/m{}/beam{}", part, measure, index)
}

/// Grace note beam: `p{part}/m{measure}/gracebeam{index}`
pub fn grace_beam(part: usize, measure: usize, index: usize) -> String {
    format!("p{}/m{}/gracebeam{}", part, measure, index)
}

/// Tuplet: `p{part}/m{measure}/s{seq}/tuplet{index}`
pub fn tuplet(part: usize, measure: usize, seq: usize, index: usize) -> String {
    format!("p{}/m{}/s{}/tuplet{}", part, measure, seq, index)
}

/// Cross-barline tuplet: `p{part}/tuplet-span-{id}`.
pub fn tuplet_span(part: usize, id: &str) -> String {
    format!("p{}/tuplet-span-{}", part, sanitize(id))
}

/// Slur: `slur/{source}/{target}`
pub fn slur(source: &str, target: &str) -> String {
    format!("slur/{}/{}", sanitize(source), sanitize(target))
}

/// Tie: `tie/{source}/{target}`
pub fn tie(source: &str, target: &str) -> String {
    format!("tie/{}/{}", sanitize(source), sanitize(target))
}

/// Laissez vibrer tie: `tie/{source}/lv`
pub fn tie_lv(source: &str) -> String {
    format!("tie/{}/lv", sanitize(source))
}

/// Glissando: `gliss/{source}/{target}`
pub fn glissando(source: &str, target: &str) -> String {
    format!("gliss/{}/{}", sanitize(source), sanitize(target))
}

/// Trill extension: `trill-line/{source}/{target}`
pub fn trill_line(source: &str, target: &str) -> String {
    format!("trill-line/{}/{}", sanitize(source), sanitize(target))
}

/// Page text frame: `text-frame/{frame_id}`. Selects the whole frame; every
/// line and border command carries the same ID.
///
/// Frame IDs are authored and unique only as raw strings, so they are
/// percent-encoded injectively (`%` → `%25`, then `/` → `%2F`) rather than
/// sanitized: distinct frame IDs always yield distinct element IDs.
pub fn text_frame(frame_id: &str) -> String {
    format!(
        "text-frame/{}",
        frame_id.replace('%', "%25").replace('/', "%2F")
    )
}

// ── Bbox helpers ────────────────────────────────────────────────────

/// Articulation bbox (combined): `{base_id}/artic`
pub fn artic_bbox(base_id: &str) -> String {
    format!("{}/artic", base_id)
}

/// Breath mark: `{base_id}/breath`
pub fn breath(base_id: &str) -> String {
    format!("{}/breath", base_id)
}

/// Fingering: `{base_id}/fing{index}`
pub fn fingering(base_id: &str, index: usize) -> String {
    format!("{}/fing{}", base_id, index)
}

/// Arpeggio or non-arpeggio: `{base_id}/arp`
pub fn arpeggio(base_id: &str) -> String {
    format!("{}/arp", base_id)
}

/// Ornament bbox: `{base_id}/ornament`
pub fn ornament_bbox(base_id: &str) -> String {
    format!("{}/ornament", base_id)
}

/// Trill bbox: `{base_id}/trill`
pub fn trill_bbox(base_id: &str) -> String {
    format!("{}/trill", base_id)
}

#[cfg(test)]
mod text_frame_tests {
    #[test]
    fn text_frame_ids_are_injective() {
        let ids = ["a/b", "a_b", "a%2Fb", "a%b", "%"];
        let encoded: Vec<String> = ids.iter().map(|id| super::text_frame(id)).collect();
        assert_eq!(
            encoded,
            [
                "text-frame/a%2Fb",
                "text-frame/a_b",
                "text-frame/a%252Fb",
                "text-frame/a%25b",
                "text-frame/%25",
            ]
        );
        assert!(encoded.iter().all(|id| id.matches('/').count() == 1));
    }
}
