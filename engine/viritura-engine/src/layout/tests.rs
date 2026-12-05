mod test_accidentals;
mod test_amalgamate_unison_repro;
mod test_arpeggios;
mod test_articulations;
mod test_auto_beaming;
mod test_barlines;
mod test_bbox;
mod test_beam_quanting;
mod test_beams;
mod test_bundled_scores;
mod test_caesura;
mod test_chord_displacement;
mod test_color;
mod test_condensing;
mod test_cross_staff;
mod test_dynamics;
mod test_fermatas;
mod test_full_score;
mod test_glissando;
mod test_grace;
mod test_grand_staff;
mod test_hairpins;
mod test_harp_pedals;
mod test_helpers;
mod test_instrument_changes;
mod test_instrument_names;
mod test_layouts;
mod test_ledger_lines;
mod test_lyrics;
mod test_measure_numbers;
mod test_misc;
mod test_mmr;
mod test_multivoice;
mod test_note_preview;
mod test_noteheads;
mod test_ornaments;
mod test_ottava;
mod test_page_system;
mod test_page_turns;
mod test_patch_frame;
mod test_pedals;
mod test_percussion;
mod test_perf_split;
mod test_pipeline;
mod test_placement;
mod test_rehearsal;
mod test_repeats;
mod test_rests;
mod test_segment_retention;
mod test_signatures;
mod test_skyline;
mod test_slurs;
mod test_spacing_invariants;
mod test_spanner_mnx_layout;
mod test_staff_lines;
mod test_staff_text_frames;
mod test_stem_direction;
mod test_support_flags;
mod test_system_text_views;
mod test_tagging;
mod test_tempo_jumps;
mod test_text_directions;
mod test_text_frames;
mod test_ties;
mod test_tremolos;
mod test_trill_lines;
mod test_tuplets;
mod test_vertical_spacing;

// Native v64 rejects layoutChanges. Preserve the older internal-model rendering
// regressions without accepting or migrating that field in the native parser.
fn legacy_layout_model(json: &str) -> Result<crate::model::Score, crate::parse::ParseMnxError> {
    let mut wire: serde_json::Value = serde_json::from_str(json).unwrap();
    let mut changes = Vec::new();
    for (score_index, score) in wire
        .get_mut("scores")
        .and_then(serde_json::Value::as_array_mut)
        .into_iter()
        .flatten()
        .enumerate()
    {
        for (page_index, page) in score
            .get_mut("pages")
            .and_then(serde_json::Value::as_array_mut)
            .into_iter()
            .flatten()
            .enumerate()
        {
            for (system_index, system) in page
                .get_mut("systems")
                .and_then(serde_json::Value::as_array_mut)
                .into_iter()
                .flatten()
                .enumerate()
            {
                if let Some(value) = system.as_object_mut().unwrap().remove("layoutChanges") {
                    let value: Vec<crate::model::LayoutChange> =
                        serde_json::from_value(value).unwrap();
                    changes.push((score_index, page_index, system_index, value));
                }
            }
        }
    }
    if !changes.is_empty() {
        assert!(
            crate::parse::parse_mnx(json).is_err(),
            "native v64 must reject legacy layoutChanges"
        );
    }
    let mut score = crate::parse::parse_mnx(&wire.to_string())?;
    for (score_index, page_index, system_index, value) in changes {
        score.scores[score_index].pages[page_index].systems[system_index].layout_changes = value;
    }
    Ok(score)
}
