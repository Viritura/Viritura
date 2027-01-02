// Auto-generated from tests.rs — test_tempo_jumps
// 5 test(s)

use crate::layout::config::LayoutConfig;
use crate::layout::layout_score;
use crate::model::*;
use crate::render::smufl::smufl;
use crate::render::*;

#[test]
fn automatic_tempo_fits_margin_without_leaving_its_bar() {
    let note = serde_json::json!({
        "duration": {"base": "eighth"},
        "notes": [{"pitch": {"step": "G", "octave": 5}}]
    });
    let mut globals = vec![serde_json::json!({}); 8];
    for (index, global) in globals.iter_mut().enumerate() {
        global["id"] = serde_json::json!(format!("m{index}"));
    }
    globals[0]["time"] = serde_json::json!({"count": 4, "unit": 4});
    globals[6]["key"] = serde_json::json!({"fifths": 2});
    globals[6]["tempos"] = serde_json::json!([{
        "bpm": 135, "value": {"base": "quarter"},
        "_x": {"viritura": {"showMetronomeMark": false,
            "text": [{"text": "Brisk and lively"}]}}
    }]);
    let measures = vec![
        serde_json::json!({
            "sequences": [{"content": vec![note; 8]}]
        });
        8
    ];
    let mut score = crate::parse::parse_mnx(&serde_json::json!({
        "mnx": {"version": 1}, "global": {"measures": globals},
        "parts": [{"id": "P1", "measures": measures}],
        "layouts": [{"id": "part", "content": [{"type": "staff", "sources": [{"part": "P1"}]}]}],
        "scores": [{"name": "Part", "layout": "part"}]
    }).to_string()).unwrap();

    let mut nudged = false;
    let mut reflowed = false;
    for fraction in [[0, 1], [3, 4]] {
        score.global.measures[6].tempos.as_mut().unwrap()[0].location =
            Some(serde_json::from_value(serde_json::json!({"fraction": fraction})).unwrap());
        for width in (350..=850).step_by(25) {
            let config = LayoutConfig {
                sp: 6.0,
                page_width: Some(f64::from(width)),
                ..Default::default()
            };
            let dl = crate::layout::layout_with_mnx_scores(&score, &config, 0);
            let bar = dl.measure_bounds.iter().find(|m| m.index == 6).unwrap();
            let tempo = &dl
                .element_bboxes
                .iter()
                .find(|b| b.element_id == "m6/tempo0")
                .unwrap()
                .bbox;
            let anchor = bar
                .beat_anchors
                .iter()
                .find(|(beat, _)| {
                    (*beat - f64::from(fraction[0]) / f64::from(fraction[1]) * 4.0).abs() < 1e-6
                })
                .unwrap()
                .1;
            let limit = f64::from(width) - config.page_margin_right * config.sp;
            assert!(
                tempo.x >= bar.x - 1e-6,
                "width {width}: tempo left {} before bar {}",
                tempo.x,
                bar.x
            );
            assert!(
                (tempo.x - anchor).abs() <= bar.width * 2.0 / 3.0 + 1e-6,
                "width {width}: tempo {} anchor {anchor} bar {bar:?}",
                tempo.x
            );
            assert!(
                tempo.x + tempo.width <= limit + 1e-6,
                "width {width}: tempo right {} past margin {limit}; bar {bar:?}",
                tempo.x + tempo.width
            );
            nudged |= tempo.x < anchor - 1e-6
                && dl
                    .measure_bounds
                    .iter()
                    .any(|m| m.index < 6 && m.system_index == bar.system_index);
            reflowed |= dl
                .measure_bounds
                .iter()
                .all(|m| m.index >= 6 || m.system_index != bar.system_index);
        }
    }
    assert!(nudged, "expected a tempo to fit by nudging within its bar");
    assert!(reflowed, "expected a tempo to move onto a fresh system");
}

fn late_tempo_before_key_change() -> Score {
    let quarter = serde_json::json!({
        "duration": {"base": "quarter"},
        "notes": [{"pitch": {"step": "C", "octave": 5}}]
    });
    let mut globals = vec![serde_json::json!({}); 10];
    for (index, global) in globals.iter_mut().enumerate() {
        global["id"] = serde_json::json!(format!("m{index}"));
    }
    globals[0]["time"] = serde_json::json!({"count": 4, "unit": 4});
    globals[8]["tempos"] = serde_json::json!([{
        "bpm": 100, "value": {"base": "quarter"}, "location": {"fraction": [3, 4]},
        "_x": {"viritura": {"text": [{"text": "Love Letter"}]}}
    }]);
    globals[9]["key"] = serde_json::json!({"fifths": 2});
    let mut measures = vec![
        serde_json::json!({
            "sequences": [{"content": vec![quarter.clone(); 4]}]
        });
        10
    ];
    for measure in &mut measures[6..8] {
        *measure = serde_json::json!({
            "sequences": [{"content": [{"duration": {"base": "whole"}, "rest": {}}]}]
        });
    }
    measures[8] = serde_json::json!({"sequences": [{"content": [
        {"duration": {"base": "half", "dots": 1}, "rest": {}}, quarter
    ]}]});
    crate::parse::parse_mnx(&serde_json::json!({
        "mnx": {"version": 1}, "global": {"measures": globals},
        "parts": [{"id": "P1", "measures": measures}],
        "layouts": [{"id": "part", "content": [{"type": "staff", "sources": [{"part": "P1"}]}]}],
        "scores": [{"name": "Flute 2", "layout": "part",
            "multimeasureRests": [{"start": "m6", "duration": 2}]}]
    }).to_string()).unwrap()
}

fn assert_late_tempo_attachment(dl: &DisplayList) {
    let bar = dl.measure_bounds.iter().find(|m| m.index == 8).unwrap();
    let left = dl
        .commands
        .iter()
        .enumerate()
        .find_map(|(i, command)| match command {
            RenderCommand::DrawText { x, text, .. }
                if dl.element_ids[i].as_deref() == Some("m8/tempo0")
                    && text.starts_with("Love Letter") =>
            {
                Some(*x)
            }
            _ => None,
        })
        .unwrap();
    let anchor = bar
        .beat_anchors
        .iter()
        .find(|(beat, _)| (*beat - 3.0).abs() < 1e-6)
        .unwrap()
        .1;
    assert!(
        left >= bar.x - 1e-6,
        "tempo left {left} must stay in its bar, starting at {}",
        bar.x
    );
    assert!(
        (left - anchor).abs() <= bar.width * 2.0 / 3.0 + 1e-6,
        "tempo displacement {} exceeds two thirds of its {}px bar",
        left - anchor,
        bar.width
    );
}

#[test]
fn late_tempo_stays_in_its_bar_when_authored_system_cannot_fit_it() {
    let mut score = late_tempo_before_key_change();
    score.scores[0].pages = serde_json::from_value(serde_json::json!([{"systems": [
        {"measure": "m0", "layout": "part"}, {"measure": "m9", "layout": "part"}
    ]}]))
    .unwrap();
    let config = LayoutConfig {
        sp: 4.0,
        page_width: Some(700.0),
        ..Default::default()
    };
    for text in ["Love Letter".to_owned(), "Love Letter ".repeat(30)] {
        score.global.measures[8].tempos.as_mut().unwrap()[0].text =
            Some(TextContent(vec![TextContentChunk::Text(TextRun {
                text,
                style: None,
            })]));
        let dl = crate::layout::layout_with_mnx_scores(&score, &config, 0);
        assert_late_tempo_attachment(&dl);
        assert_eq!(
            dl.measure_bounds
                .iter()
                .find(|m| m.index == 8)
                .unwrap()
                .system_index,
            0,
            "authored system membership must not be overridden"
        );
    }
    let tempo_left = |dl: &DisplayList| {
        dl.element_bboxes
            .iter()
            .find(|b| b.element_id == "m8/tempo0")
            .unwrap()
            .bbox
            .x
    };
    let automatic = crate::layout::layout_with_mnx_scores(&score, &config, 0);
    score.global.measures[8].tempos.as_mut().unwrap()[0].manual_offset = Some([-3.0, 0.0]);
    let manual = crate::layout::layout_with_mnx_scores(&score, &config, 0);
    assert!(
        (tempo_left(&manual) - tempo_left(&automatic) + 3.0 * config.sp).abs() < 1e-6,
        "authored offsets remain authoritative"
    );
    let tempo = &mut score.global.measures[8].tempos.as_mut().unwrap()[0];
    tempo.manual_offset = None;
    tempo.avoid_collisions = Some(false);
    let unadjusted = crate::layout::layout_with_mnx_scores(&score, &config, 0);
    let bar = unadjusted
        .measure_bounds
        .iter()
        .find(|m| m.index == 8)
        .unwrap();
    let anchor = bar
        .beat_anchors
        .iter()
        .find(|(beat, _)| (*beat - 3.0).abs() < 1e-6)
        .unwrap()
        .1;
    assert!((tempo_left(&unadjusted) - anchor).abs() < 1e-6);
}

#[test]
fn late_tempo_after_multimeasure_rest_reflows_instead_of_crossing_bars() {
    let mut score = late_tempo_before_key_change();
    score.scores[0].layout_breaks = vec![LayoutBreak {
        measure: "m9".into(),
        kind: LayoutBreakKind::System,
    }];
    for (width, page_turns) in [
        (650.0, false),
        (750.0, false),
        (850.0, false),
        (750.0, true),
    ] {
        let mut config = LayoutConfig {
            sp: 4.0,
            page_width: Some(width),
            ..Default::default()
        };
        config.page_turns.enabled = page_turns;
        let mut cache = crate::layout::cache::LayoutCache::default();
        for _ in 0..2 {
            let dl =
                crate::layout::layout_with_mnx_scores_cached(&score, &config, 0, Some(&mut cache));
            assert_late_tempo_attachment(&dl);
            let bar = dl.measure_bounds.iter().find(|m| m.index == 8).unwrap();
            assert!(dl
                .element_bboxes
                .iter()
                .any(|b| b.element_id == "m6/mmrcount"));
            assert!(
                !dl.measure_bounds
                    .iter()
                    .any(|m| m.system_index == bar.system_index && m.index < 8),
                "late tempo should start a fresh system at width {width}"
            );
            let bbox = &dl
                .element_bboxes
                .iter()
                .find(|b| b.element_id == "m8/tempo0")
                .unwrap()
                .bbox;
            assert!(bbox.x + bbox.width <= width - config.page_margin_right * config.sp + 1e-6);
        }
    }
    score.scores[0].layout_breaks.clear();
    for (width, page_turns) in [
        (650.0, false),
        (750.0, false),
        (850.0, false),
        (750.0, true),
    ] {
        let mut config = LayoutConfig {
            sp: 4.0,
            page_width: Some(width),
            ..Default::default()
        };
        config.page_turns.enabled = page_turns;
        let dl = crate::layout::layout_with_mnx_scores(&score, &config, 0);
        assert_late_tempo_attachment(&dl);
        let system = |index| {
            dl.measure_bounds
                .iter()
                .find(|m| m.index == index)
                .unwrap()
                .system_index
        };
        assert_eq!(
            system(8),
            system(9),
            "reflow should make use of the following system's space"
        );
    }
}

#[test]
fn swing_only_tempo_without_authored_text_has_selectable_generated_label() {
    let json = r#"{
        "mnx": {"version": 1},
        "global": {"measures": [{"time": {"count": 4, "unit": 4},
            "_x": {"viritura": {"tempos": [{"swing": {"mode": "swing", "subdivision": "16th", "ratio": [3, 2]}}]}}}]},
        "parts": [{"measures": [{"sequences": [{"content": [{"duration": {"base": "whole"}, "rest": {}}]}]}]}]
    }"#;
    let score = crate::parse::parse_mnx(json).unwrap();
    let dl = layout_score(&score, 0, &LayoutConfig::default());
    assert!(dl.commands.iter().enumerate().any(|(index, command)| {
        matches!(command, RenderCommand::DrawText { text, .. } if text == "Swing")
            && dl.element_ids.get(index).and_then(Option::as_deref) == Some("m0/tempo0")
    }));
    assert!(score.global.measures[0].tempos.as_ref().unwrap()[0]
        .text
        .is_none());
    let mut empty_text_score = score.clone();
    empty_text_score.global.measures[0].tempos.as_mut().unwrap()[0].text = Some(Default::default());
    let empty_text_dl = layout_score(&empty_text_score, 0, &LayoutConfig::default());
    assert_eq!(tagged_texts(&empty_text_dl, "m0/tempo0"), vec!["Swing"]);
}

#[test]
fn test_tempo_markings_render() {
    // Load tempo-markings.mnx: quarter = 200 in measure 1
    let json = std::fs::read_to_string(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../mnx/fixtures/notation/tempo-markings.mnx"
    ))
    .expect("Failed to read tempo-markings.mnx");
    let score = crate::parse::parse_mnx(&json).expect("Failed to parse tempo-markings.mnx");

    // Verify the tempo was parsed into the global measure
    assert!(
        score.global.measures[0].tempos.is_some(),
        "First measure should have tempos"
    );
    let tempos = score.global.measures[0].tempos.as_ref().unwrap();
    assert_eq!(tempos.len(), 1, "Expected 1 tempo marking");
    assert_eq!(tempos[0].bpm, Some(200.0));

    let config = LayoutConfig::default();
    let dl = layout_score(&score, 0, &config);
    let sp = config.sp;
    let staff_y = config.margin_top * sp;

    // The metronome mark now renders the note value as a real Bravura SMuFL
    // glyph (metNoteQuarterUp) plus a "= 200" text run, rather than a single
    // text string with a Unicode note char.
    let tempo_texts: Vec<_> = dl
        .commands
        .iter()
        .filter(|cmd| matches!(cmd, RenderCommand::DrawText { text, .. } if text.contains("= 200")))
        .collect();
    assert_eq!(
        tempo_texts.len(),
        1,
        "Expected 1 tempo text containing '= 200', got {}",
        tempo_texts.len()
    );

    // Tempo text should be above the staff
    if let RenderCommand::DrawText { y, .. } = tempo_texts[0] {
        assert!(
            *y < staff_y,
            "Tempo text at y={} should be above staff at y={}",
            y,
            staff_y
        );
    }

    // The note value renders as the Bravura metNoteQuarterUp glyph.
    let note_glyphs: Vec<_> = dl
        .commands
        .iter()
        .filter(|cmd| matches!(cmd, RenderCommand::DrawGlyph { codepoint, .. } if *codepoint == smufl::MET_NOTE_QUARTER_UP))
        .collect();
    assert_eq!(
        note_glyphs.len(),
        1,
        "Expected 1 metNoteQuarterUp glyph, got {}",
        note_glyphs.len()
    );
}

#[test]
fn test_jumps_dal_segno_render() {
    let json = std::fs::read_to_string(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../mnx/fixtures/notation/jumps-dal-segno.mnx"
    ))
    .expect("Failed to read jumps-dal-segno.mnx");
    let score = crate::parse::parse_mnx(&json).expect("Failed to parse jumps-dal-segno.mnx");

    // Verify segno parsed on measure index 1
    assert!(
        score.global.measures[1].segno.is_some(),
        "Measure 1 should have segno"
    );

    // Verify jump parsed on last measure (index 4)
    let jump = score.global.measures[4]
        .jump
        .as_ref()
        .expect("Measure 4 should have jump");
    assert_eq!(jump.jump_type, JumpType::Segno);

    let config = LayoutConfig::default();
    let dl = layout_score(&score, 0, &config);
    let sp = config.sp;
    let staff_y = config.margin_top * sp;

    // Should have a segno glyph (U+E047) above the staff
    let segno_glyphs: Vec<_> = dl.commands.iter().filter(|cmd| {
        matches!(cmd, RenderCommand::DrawGlyph { codepoint, .. } if *codepoint == smufl::SEGNO)
    }).collect();
    assert_eq!(segno_glyphs.len(), 1, "Expected 1 segno glyph");
    if let RenderCommand::DrawGlyph { y, .. } = segno_glyphs[0] {
        assert!(*y < staff_y, "Segno glyph should be above staff");
    }

    // Should have "D.S." text right-aligned above the staff
    let ds_texts: Vec<_> = dl
        .commands
        .iter()
        .filter(|cmd| matches!(cmd, RenderCommand::DrawText { text, .. } if text == "D.S."))
        .collect();
    assert_eq!(ds_texts.len(), 1, "Expected 1 'D.S.' text");
    if let RenderCommand::DrawText { y, align, .. } = ds_texts[0] {
        assert!(*y < staff_y, "D.S. text should be above staff");
        assert!(
            matches!(align, TextAlign::Right),
            "D.S. text should be right-aligned"
        );
    }
}

fn layout_with_marker_text(
    fixture: &str,
    measure: usize,
    marker_text: serde_json::Value,
) -> (DisplayList, f64) {
    let path = format!(
        "{}/../../mnx/fixtures/notation/{fixture}",
        env!("CARGO_MANIFEST_DIR")
    );
    let json = std::fs::read_to_string(&path).expect("Failed to read marker fixture");
    let mut source: serde_json::Value =
        serde_json::from_str(&json).expect("Fixture must contain valid JSON");
    source["global"]["measures"][measure]["_x"]["viritura"]["markerText"] = marker_text;
    let source = serde_json::to_string(&source).expect("Fixture JSON must serialize");
    let score = crate::parse::parse_mnx(&source).expect("Failed to parse marker-text fixture");
    let config = LayoutConfig::default();
    (layout_score(&score, 0, &config), config.sp)
}

fn tagged_texts<'a>(dl: &'a DisplayList, element_id: &str) -> Vec<&'a str> {
    dl.commands
        .iter()
        .enumerate()
        .filter_map(|(index, command)| match command {
            RenderCommand::DrawText { text, .. }
                if dl.element_ids.get(index).and_then(Option::as_deref) == Some(element_id) =>
            {
                Some(text.as_str())
            }
            _ => None,
        })
        .collect()
}

fn authored(text: &str, placement: &str) -> serde_json::Value {
    serde_json::json!({ "content": [{ "text": text }], "placement": placement })
}

#[test]
fn test_authored_jump_text_places_before_after_or_replaces_generated_label() {
    for (placement, expected) in [
        ("replace", vec!["Return to the segno"]),
        ("before", vec!["Return to the segno", " ", "D.S. al Fine"]),
        ("after", vec!["D.S. al Fine", " ", "Return to the segno"]),
    ] {
        let (dl, _) = layout_with_marker_text(
            "jumps-ds-al-fine.mnx",
            4,
            serde_json::json!({ "jump": authored("Return to the segno", placement) }),
        );
        let element_id = crate::layout::element_id::jump(4);
        assert_eq!(tagged_texts(&dl, &element_id), expected, "{placement}");
    }

    let (dl, _) = layout_with_marker_text(
        "jumps-ds-al-fine.mnx",
        4,
        serde_json::json!({ "jump": authored("", "replace") }),
    );
    assert_eq!(
        tagged_texts(&dl, &crate::layout::element_id::jump(4)),
        ["D.S. al Fine"],
        "blank authored text must not erase the generated label"
    );
}

#[test]
fn test_authored_fine_and_segno_text_stay_owned_by_their_markers() {
    let (dl, _) = layout_with_marker_text(
        "jumps-ds-al-fine.mnx",
        2,
        serde_json::json!({ "fine": authored("last time", "after") }),
    );
    assert_eq!(
        tagged_texts(&dl, &crate::layout::element_id::fine(2)),
        ["fine", " ", "last time"]
    );

    let (dl, _) = layout_with_marker_text(
        "jumps-ds-al-fine.mnx",
        1,
        serde_json::json!({ "segno": authored("from here", "after") }),
    );
    let segno_id = crate::layout::element_id::segno(1);
    assert_eq!(tagged_texts(&dl, &segno_id), ["from here"]);
    // Bravura segno ink: bBoxSW (0.016, -0.108), bBoxNE (2.2, 3.036).
    let (glyph_right, glyph_center_y) = dl
        .commands
        .iter()
        .find_map(|command| match command {
            RenderCommand::DrawGlyph {
                x,
                y,
                codepoint,
                size,
                ..
            } if *codepoint == smufl::SEGNO => {
                let glyph_sp = size / 4.0;
                Some((x + 2.2 * glyph_sp, y - (3.036 - 0.108) / 2.0 * glyph_sp))
            }
            _ => None,
        })
        .expect("Segno glyph must still render beside its text");
    let (text_x, baseline_y, text_size) = dl
        .commands
        .iter()
        .find_map(|command| match command {
            RenderCommand::DrawText {
                x, y, text, size, ..
            } if text == "from here" => Some((*x, *y, *size)),
            _ => None,
        })
        .expect("Segno text must render");
    assert!(
        text_x > glyph_right,
        "after-text must clear the segno's ink, not overlap it"
    );
    let cap_center_y = baseline_y
        - crate::layout::text_styles::cap_center_offset_from_baseline(
            crate::layout::text_styles::FontFamily::Serif,
            text_size,
        );
    assert!(
        (cap_center_y - glyph_center_y).abs() < 0.05 * text_size,
        "text must be optically centred on the segno: cap centre {cap_center_y}, glyph centre {glyph_center_y}"
    );
}

#[test]
fn test_authored_marker_text_can_opt_out_of_italic() {
    let (dl, _) = layout_with_marker_text(
        "jumps-ds-al-fine.mnx",
        1,
        serde_json::json!({ "segno": {
            "content": [{ "text": "Have fun!", "style": { "fontStyle": "normal" } }],
            "placement": "after",
        } }),
    );
    let font = dl
        .commands
        .iter()
        .find_map(|command| match command {
            RenderCommand::DrawText { text, font, .. } if text == "Have fun!" => {
                Some(font.as_str())
            }
            _ => None,
        })
        .expect("Segno text must render");
    assert_eq!(
        font, "serif",
        "an explicit upright run overrides the italic default"
    );
}

#[test]
fn test_authored_coda_text_before_glyph_keeps_destination_row_at_location() {
    let (dl, sp) = layout_with_marker_text(
        "jumps-coda.mnx",
        3,
        serde_json::json!({ "coda": authored("To Coda", "before") }),
    );
    let coda_id = crate::layout::element_id::coda(3);
    assert_eq!(tagged_texts(&dl, &coda_id), ["To Coda"]);
    let (text_x, text_size) = dl
        .commands
        .iter()
        .find_map(|command| match command {
            RenderCommand::DrawText { x, text, size, .. } if text == "To Coda" => Some((*x, *size)),
            _ => None,
        })
        .expect("Coda text must render");
    let glyph_x = dl
        .commands
        .iter()
        .find_map(|command| match command {
            RenderCommand::DrawGlyph { x, codepoint, .. } if *codepoint == smufl::CODA => Some(*x),
            _ => None,
        })
        .expect("Coda glyph must still render");
    let (bx, _, _, _) = smufl::glyph_bbox(smufl::CODA);
    let text_w = crate::layout::text_styles::text_width(
        "To Coda",
        text_size,
        crate::layout::text_styles::FontFamily::Serif,
        false,
    );
    assert!(
        text_x + text_w < glyph_x + bx * sp,
        "text must precede the glyph"
    );
    let plain = std::fs::read_to_string(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../mnx/fixtures/notation/jumps-coda.mnx"
    ))
    .expect("Failed to read jumps-coda.mnx");
    let plain = crate::parse::parse_mnx(&plain).expect("Failed to parse jumps-coda.mnx");
    let plain = layout_score(&plain, 0, &LayoutConfig::default());
    let plain_glyph_x = plain
        .commands
        .iter()
        .find_map(|command| match command {
            RenderCommand::DrawGlyph { x, codepoint, .. } if *codepoint == smufl::CODA => Some(*x),
            _ => None,
        })
        .expect("Plain coda glyph must render");
    assert!(
        glyph_x > plain_glyph_x,
        "before-text grows rightward from the destination's rhythmic anchor"
    );
}

fn native_navigation_score(global: serde_json::Value) -> Score {
    let source = serde_json::json!({
        "mnx": { "version": 1 },
        "global": { "measures": [global] },
        "parts": [{ "measures": [{ "sequences": [{ "content": (0..4).map(|index| {
            serde_json::json!({
                "type": "event", "id": format!("event-{index}"),
                "duration": { "base": "quarter" },
                "notes": [{ "pitch": { "step": "C", "octave": 5 } }]
            })
        }).collect::<Vec<_>>() }] }] }]
    });
    crate::parse::parse_mnx(&source.to_string()).expect("Native navigation score should parse")
}

#[test]
fn test_all_native_navigation_instructions_render_with_owned_bounds() {
    for (kind, label) in [
        ("dc", "D.C."),
        ("dcAlCoda", "D.C. al Coda"),
        ("dcAlFine", "D.C. al Fine"),
        ("dsAlCoda", "D.S. al Coda"),
        ("dsAlFine", "D.S. al Fine"),
        ("segno", "D.S."),
        ("toCoda", "To"),
    ] {
        let score = native_navigation_score(serde_json::json!({
            "time": { "count": 4, "unit": 4 },
            "jump": { "type": kind, "location": { "fraction": [3, 4] } }
        }));
        let dl = layout_score(&score, 0, &LayoutConfig::default());
        assert!(tagged_texts(&dl, "m0/jump").contains(&label), "{kind}");
        assert!(
            dl.element_bboxes
                .iter()
                .any(|bbox| bbox.element_id == "m0/jump"
                    && bbox.bbox.width > 0.0
                    && bbox.bbox.height > 0.0),
            "{kind}"
        );
        if kind == "toCoda" {
            assert!(dl
                .commands
                .iter()
                .enumerate()
                .any(|(index, command)| matches!(command,
                RenderCommand::DrawGlyph { codepoint, .. } if *codepoint == smufl::CODA)
                    && dl.element_ids[index].as_deref() == Some("m0/jump")));
            let bounds = &dl
                .element_bboxes
                .iter()
                .find(|bbox| bbox.element_id == "m0/jump")
                .unwrap()
                .bbox;
            for (index, command) in dl.commands.iter().enumerate() {
                if dl.element_ids[index].as_deref() != Some("m0/jump") {
                    continue;
                }
                if let RenderCommand::DrawGlyph {
                    x,
                    y,
                    codepoint,
                    size,
                    ..
                } = command
                {
                    let (bx, by, bw, bh) = smufl::glyph_bbox(*codepoint);
                    let scale = size / 4.0;
                    assert!(bounds.x <= x + bx * scale + 1e-8);
                    assert!(bounds.y <= y + by * scale + 1e-8);
                    assert!(bounds.x + bounds.width + 1e-8 >= x + (bx + bw) * scale);
                    assert!(bounds.y + bounds.height + 1e-8 >= y + (by + bh) * scale);
                }
            }
        }
    }
}

#[test]
fn test_native_navigation_positions_glyphs_colors_and_collision_bounds() {
    let score = native_navigation_score(serde_json::json!({
        "time": { "count": 4, "unit": 4 },
        "segno": { "location": { "fraction": [1, 2] }, "glyph": "segnoSerpent1", "color": "#008800" },
        "coda": { "location": { "fraction": [1, 2] }, "glyph": "codaSquare", "color": "#cc0000" },
        "fine": { "location": { "fraction": [1, 2] }, "color": "#0044bb" },
        "jump": { "type": "dcAlFine", "location": { "fraction": [1, 2] } }
    }));
    let dl = layout_score(&score, 0, &LayoutConfig::default());
    for (code, expected) in [
        (smufl::SEGNO_SERPENT_1, "#008800"),
        (smufl::CODA_SQUARE, "#cc0000"),
    ] {
        assert!(dl.commands.iter().any(|command| matches!(command,
            RenderCommand::DrawGlyph { codepoint, color, .. } if *codepoint == code && color == expected)));
    }
    assert!(dl.commands.iter().any(|command| matches!(command,
        RenderCommand::DrawText { text, color, .. } if text == "fine" && color == "#0044bb")));
    let boxes: Vec<_> = dl
        .element_bboxes
        .iter()
        .filter(|bbox| {
            matches!(
                bbox.element_id.as_str(),
                "m0/segno" | "m0/coda" | "m0/fine" | "m0/jump"
            )
        })
        .collect();
    assert_eq!(boxes.len(), 4);
    for (index, a) in boxes.iter().enumerate() {
        for b in boxes.iter().skip(index + 1) {
            let a = &a.bbox;
            let b = &b.bbox;
            assert!(
                a.x + a.width <= b.x
                    || b.x + b.width <= a.x
                    || a.y + a.height <= b.y
                    || b.y + b.height <= a.y,
                "coincident navigation instructions must not overlap"
            );
        }
    }
    let mut earlier = score.clone();
    earlier.global.measures[0]
        .coda
        .as_mut()
        .unwrap()
        .location
        .fraction = (1, 4);
    let earlier = layout_score(&earlier, 0, &LayoutConfig::default());
    let coda_x = |list: &DisplayList| {
        list.element_bboxes
            .iter()
            .find(|bbox| bbox.element_id == "m0/coda")
            .unwrap()
            .bbox
            .x
    };
    assert!(
        coda_x(&earlier) < coda_x(&dl),
        "native coda must use its nonzero beat, not a fixed barline"
    );
}

#[test]
fn test_marker_text_without_owner_is_rejected() {
    let json = std::fs::read_to_string(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../mnx/fixtures/notation/jumps-ds-al-fine.mnx"
    ))
    .expect("Failed to read jumps-ds-al-fine.mnx");
    let mut source: serde_json::Value =
        serde_json::from_str(&json).expect("Fixture must contain valid JSON");
    source["global"]["measures"][0]["_x"]["viritura"]["markerText"] =
        serde_json::json!({ "coda": authored("To Coda", "before") });
    let source = serde_json::to_string(&source).expect("Fixture JSON must serialize");
    assert!(crate::parse::parse_mnx(&source).is_err());
}

#[test]
fn test_jumps_ds_al_fine_render() {
    let json = std::fs::read_to_string(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../mnx/fixtures/notation/jumps-ds-al-fine.mnx"
    ))
    .expect("Failed to read jumps-ds-al-fine.mnx");
    let score = crate::parse::parse_mnx(&json).expect("Failed to parse jumps-ds-al-fine.mnx");

    // Verify segno on measure 1, fine on measure 2, jump on measure 4
    assert!(
        score.global.measures[1].segno.is_some(),
        "Measure 1 should have segno"
    );
    assert!(
        score.global.measures[2].fine.is_some(),
        "Measure 2 should have fine"
    );
    let jump = score.global.measures[4]
        .jump
        .as_ref()
        .expect("Measure 4 should have jump");
    assert_eq!(jump.jump_type, JumpType::DsAlFine);

    let config = LayoutConfig::default();
    let dl = layout_score(&score, 0, &config);
    let sp = config.sp;
    let staff_y = config.margin_top * sp;

    // Should have segno glyph
    let segno_count = dl.commands.iter().filter(|cmd| {
        matches!(cmd, RenderCommand::DrawGlyph { codepoint, .. } if *codepoint == smufl::SEGNO)
    }).count();
    assert_eq!(segno_count, 1, "Expected 1 segno glyph");

    // Should have "fine" text
    let fine_texts: Vec<_> = dl
        .commands
        .iter()
        .filter(|cmd| matches!(cmd, RenderCommand::DrawText { text, .. } if text == "fine"))
        .collect();
    assert_eq!(fine_texts.len(), 1, "Expected 1 'fine' text");
    if let RenderCommand::DrawText { y, align, .. } = fine_texts[0] {
        assert!(*y < staff_y, "fine text should be above staff");
        assert!(
            matches!(align, TextAlign::Right),
            "fine text should be right-aligned"
        );
    }

    // Should have "D.S. al Fine" text
    let dsf_texts: Vec<_> = dl
        .commands
        .iter()
        .filter(|cmd| matches!(cmd, RenderCommand::DrawText { text, .. } if text == "D.S. al Fine"))
        .collect();
    assert_eq!(dsf_texts.len(), 1, "Expected 1 'D.S. al Fine' text");
    if let RenderCommand::DrawText { y, align, .. } = dsf_texts[0] {
        assert!(*y < staff_y, "D.S. al Fine text should be above staff");
        assert!(
            matches!(align, TextAlign::Right),
            "D.S. al Fine text should be right-aligned"
        );
    }
}

#[test]
fn test_jump_marker_sizes_proportional() {
    let json = std::fs::read_to_string(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../mnx/fixtures/notation/jumps-ds-al-fine.mnx"
    ))
    .expect("Failed to read jumps-ds-al-fine.mnx");
    let score = crate::parse::parse_mnx(&json).expect("Failed to parse jumps-ds-al-fine.mnx");

    let config = LayoutConfig::default();
    let dl = layout_score(&score, 0, &config);
    let sp = config.sp;
    let staff_y = config.margin_top * sp;

    // Segno glyph should use standard 1× staff size (4.0 * sp)
    let segno_glyphs: Vec<_> = dl.commands.iter().filter(|cmd| {
        matches!(cmd, RenderCommand::DrawGlyph { codepoint, .. } if *codepoint == smufl::SEGNO)
    }).collect();
    assert_eq!(segno_glyphs.len(), 1);
    if let RenderCommand::DrawGlyph { size, y, .. } = segno_glyphs[0] {
        assert!(
            (*size - 3.0 * sp).abs() < 0.01,
            "Segno glyph should be 3.0×sp, got {}",
            size
        );
        // Segno should be ~2.0sp above the top staff line
        let expected_y = staff_y - 2.0 * sp;
        assert!(
            (*y - expected_y).abs() < 0.5 * sp,
            "Segno Y should be ~2sp above staff"
        );
    }

    // "fine" text should use proportional size (~1.2 * sp, not 2.2 * sp)
    let fine_texts: Vec<_> = dl
        .commands
        .iter()
        .filter(|cmd| matches!(cmd, RenderCommand::DrawText { text, .. } if text == "fine"))
        .collect();
    assert_eq!(fine_texts.len(), 1);
    if let RenderCommand::DrawText { size, y, .. } = fine_texts[0] {
        assert!(
            *size <= 2.0 * sp,
            "fine text size should be ≤2.0sp, got {}",
            size
        );
        assert!(
            *size >= 0.5 * sp,
            "fine text size should be ≥0.5sp, got {}",
            size
        );
        // Text now renders on its alphabetic baseline (TextBaseline::Alphabetic)
        // at `text_y + baseline_offset` where the Middle->baseline offset is
        // ~0.36 em (0.72sp at the 2.0sp text size). The visual position is
        // unchanged from the old Middle anchor; only the registration point
        // moved down to the real baseline. So the baseline sits ~0.78sp above
        // the staff (1.5sp Middle anchor + 0.72sp down to the baseline).
        let expected_y = staff_y - 1.5 * sp + 2.0 * sp * 0.36;
        assert!(
            (*y - expected_y).abs() < 0.5 * sp,
            "fine text baseline Y should be ~0.78sp above staff, got {}",
            y
        );
    }

    // "D.S. al Fine" text should use same proportional size
    let dsf_texts: Vec<_> = dl
        .commands
        .iter()
        .filter(|cmd| matches!(cmd, RenderCommand::DrawText { text, .. } if text == "D.S. al Fine"))
        .collect();
    assert_eq!(dsf_texts.len(), 1);
    if let RenderCommand::DrawText { size, .. } = dsf_texts[0] {
        assert!(
            *size <= 2.0 * sp,
            "D.S. al Fine text size should be ≤2.0sp, got {}",
            size
        );
        assert!(
            *size >= 0.5 * sp,
            "D.S. al Fine text size should be ≥0.5sp, got {}",
            size
        );
    }
}

#[test]
fn test_jumps_coda_render() {
    let json = std::fs::read_to_string(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../mnx/fixtures/notation/jumps-coda.mnx"
    ))
    .expect("Failed to read jumps-coda.mnx");
    let score = crate::parse::parse_mnx(&json).expect("Failed to parse jumps-coda.mnx");

    // Verify segno on measure 1, coda on measure 3, jump on measure 4
    assert!(
        score.global.measures[1].segno.is_some(),
        "Measure 1 should have segno"
    );
    assert!(
        score.global.measures[3].coda.is_some(),
        "Measure 3 should have coda"
    );
    let jump = score.global.measures[4]
        .jump
        .as_ref()
        .expect("Measure 4 should have jump");
    assert_eq!(jump.jump_type, JumpType::DsAlCoda);

    let config = LayoutConfig::default();
    let dl = layout_score(&score, 0, &config);
    let sp = config.sp;
    let staff_y = config.margin_top * sp;

    // Should have a coda glyph (U+E048) above the staff
    let coda_glyphs: Vec<_> = dl.commands.iter().filter(|cmd| {
        matches!(cmd, RenderCommand::DrawGlyph { codepoint, .. } if *codepoint == smufl::CODA)
    }).collect();
    assert_eq!(coda_glyphs.len(), 1, "Expected 1 coda glyph");
    if let RenderCommand::DrawGlyph { y, size, .. } = coda_glyphs[0] {
        assert!(*y < staff_y, "Coda glyph should be above staff");
        assert!(
            (*size - 3.0 * sp).abs() < 0.01,
            "Coda glyph should be 3.0×sp"
        );
    }

    // Should have segno glyph too
    let segno_count = dl.commands.iter().filter(|cmd| {
        matches!(cmd, RenderCommand::DrawGlyph { codepoint, .. } if *codepoint == smufl::SEGNO)
    }).count();
    assert_eq!(segno_count, 1, "Expected 1 segno glyph");

    // Should have "D.S. al Coda" text right-aligned above the staff
    let dsc_texts: Vec<_> = dl
        .commands
        .iter()
        .filter(|cmd| matches!(cmd, RenderCommand::DrawText { text, .. } if text == "D.S. al Coda"))
        .collect();
    assert_eq!(dsc_texts.len(), 1, "Expected 1 'D.S. al Coda' text");
    if let RenderCommand::DrawText { y, align, .. } = dsc_texts[0] {
        assert!(*y < staff_y, "D.S. al Coda text should be above staff");
        assert!(
            matches!(align, TextAlign::Right),
            "D.S. al Coda text should be right-aligned"
        );
    }

    // A native coda destination opens content at its authored rhythmic instant.
    let coda_bounds = dl
        .measure_bounds
        .iter()
        .find(|mb| mb.index == 3)
        .expect("Measure 3 bounds should exist");
    let measure_start = coda_bounds.x;
    let measure_end = coda_bounds.x + coda_bounds.width;
    if let RenderCommand::DrawGlyph { x, size, .. } = coda_glyphs[0] {
        let (bx, _, _, _) = smufl::glyph_bbox(smufl::CODA);
        let coda_ink_left = x + bx * size / 4.0;
        assert!(
            (coda_ink_left - measure_start).abs() < (coda_ink_left - measure_end).abs(),
            "Coda destination at beat zero should open its measure, not conclude it"
        );
    }
}

#[test]
fn test_jump_text_sits_left_of_coda_on_shared_barline() {
    let json = std::fs::read_to_string(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../mnx/fixtures/notation/jumps-coda.mnx"
    ))
    .expect("Failed to read jumps-coda.mnx");
    let mut score = crate::parse::parse_mnx(&json).expect("Failed to parse jumps-coda.mnx");
    let mut coda = score.global.measures[3]
        .coda
        .take()
        .expect("Measure 3 should have coda");
    coda.location.fraction = (1, 1);
    score.global.measures[4].coda = Some(coda);

    let config = LayoutConfig::default();
    let dl = layout_score(&score, 0, &config);
    let sp = config.sp;
    let (jump_x, jump_w, jump_align) = dl
        .commands
        .iter()
        .find_map(|cmd| match cmd {
            RenderCommand::DrawText {
                x,
                text,
                size,
                align,
                ..
            } if text == "D.S. al Coda" => Some((
                *x,
                crate::layout::text_styles::text_width(
                    text,
                    *size,
                    crate::layout::text_styles::FontFamily::Serif,
                    false,
                ),
                align,
            )),
            _ => None,
        })
        .expect("Expected D.S. al Coda text");
    let coda_x = dl
        .commands
        .iter()
        .find_map(|cmd| match cmd {
            RenderCommand::DrawGlyph { x, codepoint, .. } if *codepoint == smufl::CODA => Some(*x),
            _ => None,
        })
        .expect("Expected coda glyph");
    let (coda_bbox_x, _, _, _) = smufl::glyph_bbox(smufl::CODA);
    let coda_ink_left = coda_x + coda_bbox_x * sp;

    assert!(matches!(jump_align, TextAlign::Left));
    assert!(
        jump_x + jump_w < coda_ink_left,
        "Jump text must end before the coda glyph starts: text right {:.1}, coda left {:.1}",
        jump_x + jump_w,
        coda_ink_left,
    );
}

#[test]
fn test_dc_al_coda_lifts_clear_of_overlapping_ink() {
    let json = r#"{
        "mnx": {"version": 1},
        "global": {"measures": [{
            "time": {"count": 4, "unit": 4},
            "jump": {"type": "dcAlCoda", "location": {"fraction": [1, 1]}},
            "coda": {"location": {"fraction": [1, 1]}}
        }]},
        "parts": [{"id": "P1", "name": "Flute", "measures": [{
            "clefs": [{"clef": {"sign": "G", "staffPosition": -2}}],
            "sequences": [{"content": [
                {"id": "low-1", "duration": {"base": "quarter"}, "notes": [{"pitch": {"step": "C", "octave": 5}}]},
                {"id": "low-2", "duration": {"base": "quarter"}, "notes": [{"pitch": {"step": "D", "octave": 5}}]},
                {"id": "low-3", "duration": {"base": "quarter"}, "notes": [{"pitch": {"step": "E", "octave": 5}}]},
                {"id": "high", "duration": {"base": "quarter"},
                 "notes": [{"pitch": {"step": "G", "octave": 6, "alter": 1}, "accidentalDisplay": {"show": true}}],
                 "markings": {"accent": {}}}
            ]}]
        }]}],
        "layouts": [{"id": "full", "content": [{"type": "staff", "sources": [{"part": "P1"}]}]}],
        "scores": [{"name": "Full Score", "layout": "full"}]
    }"#;
    let score = crate::parse::parse_mnx(json).expect("parse paired jump fixture");
    let config = LayoutConfig::default();
    let dl = layout_score(&score, 0, &config);
    let jump_box = &dl
        .element_bboxes
        .iter()
        .find(|entry| entry.element_id == "m0/jump")
        .expect("jump bbox")
        .bbox;
    let jump_bottom = jump_box.y + jump_box.height;

    let overlapping_event_ink: Vec<_> = dl
        .commands
        .iter()
        .enumerate()
        .filter_map(|(index, command)| {
            let id = dl.element_ids.get(index)?.as_deref()?;
            if !id.starts_with("p0/m0/s0/high") {
                return None;
            }
            let bbox = command.bbox()?;
            let overlaps_x =
                bbox.x + bbox.width >= jump_box.x && bbox.x <= jump_box.x + jump_box.width;
            overlaps_x.then_some(bbox)
        })
        .collect();
    assert!(
        !overlapping_event_ink.is_empty(),
        "fixture must place ink under jump text"
    );
    for ink in overlapping_event_ink {
        assert!(
            jump_bottom <= ink.y - 0.01,
            "D.C. al Coda must clear overlapping ink: jump={jump_box:?}, ink={ink:?}"
        );
    }
}

#[test]
fn test_tempo_marking_element_ids_tagged() {
    let json = std::fs::read_to_string(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../mnx/fixtures/notation/tempo-markings.mnx"
    ))
    .expect("Failed to read tempo-markings.mnx");
    let score = crate::parse::parse_mnx(&json).expect("Failed to parse tempo-markings.mnx");

    let config = LayoutConfig::default();
    let dl = layout_score(&score, 0, &config);

    assert!(
        !dl.element_ids.is_empty(),
        "element_ids should be populated"
    );

    // Find element IDs matching "tempo"
    let tempo_ids: Vec<&String> = dl
        .element_ids
        .iter()
        .filter_map(|id| id.as_ref())
        .filter(|id| id.contains("/tempo"))
        .collect();
    assert!(
        !tempo_ids.is_empty(),
        "Expected at least 1 tempo element ID, got 0"
    );

    // Tempo is global, format: m{measure}/tempo{index}
    assert!(
        tempo_ids[0].starts_with("m0/tempo"),
        "First tempo ID should start with m0/tempo, got {}",
        tempo_ids[0]
    );
}

#[test]
fn test_jump_marker_element_ids_tagged() {
    let json = std::fs::read_to_string(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../mnx/fixtures/notation/jumps-ds-al-fine.mnx"
    ))
    .expect("Failed to read jumps-ds-al-fine.mnx");
    let score = crate::parse::parse_mnx(&json).expect("Failed to parse jumps-ds-al-fine.mnx");

    let config = LayoutConfig::default();
    let dl = layout_score(&score, 0, &config);

    assert!(
        !dl.element_ids.is_empty(),
        "element_ids should be populated"
    );

    // Should have segno element ID
    let segno_ids: Vec<&String> = dl
        .element_ids
        .iter()
        .filter_map(|id| id.as_ref())
        .filter(|id| id.contains("/segno"))
        .collect();
    assert_eq!(
        segno_ids.len(),
        1,
        "Expected 1 segno element ID, got {:?}",
        segno_ids
    );

    // Should have fine element ID
    let fine_ids: Vec<&String> = dl
        .element_ids
        .iter()
        .filter_map(|id| id.as_ref())
        .filter(|id| id.contains("/fine"))
        .collect();
    assert_eq!(
        fine_ids.len(),
        1,
        "Expected 1 fine element ID, got {:?}",
        fine_ids
    );

    // Should have jump element ID
    let jump_ids: Vec<&String> = dl
        .element_ids
        .iter()
        .filter_map(|id| id.as_ref())
        .filter(|id| id.contains("/jump"))
        .collect();
    assert_eq!(
        jump_ids.len(),
        1,
        "Expected 1 jump element ID, got {:?}",
        jump_ids
    );
}

/// Returns the x of the left-aligned tempo DrawText whose text contains the
/// given fragment, or panics.
fn tempo_text_x(dl: &DisplayList, fragment: &str) -> f64 {
    dl.commands
        .iter()
        .find_map(|cmd| match cmd {
            RenderCommand::DrawText { x, text, .. } if text.contains(fragment) => Some(*x),
            _ => None,
        })
        .expect("tempo text not found")
}

#[test]
fn test_tempo_flows_right_of_rehearsal_mark() {
    // A measure-start tempo and a rehearsal mark both anchor at the bar start.
    // When they share a bar the tempo text must flow to the right of the mark
    // instead of stacking on top of it. Use a mid-system measure (no clef/key/
    // time prefix) so the barline-anchored mark box sits directly over the
    // content start and the tempo is forced rightward.
    let with_mark = r#"{
        "mnx": {"version": 1},
        "global": {"measures": [
            {"time": {"count": 4, "unit": 4}},
            {
                "tempos": [{"bpm": 132, "value": {"base": "quarter"}, "text": "Allegro"}],
                "_x": {"viritura": {"rehearsalMark": {"text": [{"text": "A"}]}}}
            }
        ]},
        "parts": [{"measures": [
            {"clefs": [{"clef": {"sign": "G", "staffPosition": -2}}],
             "sequences": [{"content": [{"duration": {"base": "whole"}, "notes": [{"pitch": {"step": "C", "octave": 5}}]}]}]},
            {"sequences": [{"content": [{"duration": {"base": "whole"}, "notes": [{"pitch": {"step": "D", "octave": 5}}]}]}]}
        ]}]
    }"#;
    let without_mark = r#"{
        "mnx": {"version": 1},
        "global": {"measures": [
            {"time": {"count": 4, "unit": 4}},
            {"tempos": [{"bpm": 132, "value": {"base": "quarter"}, "text": "Allegro"}]}
        ]},
        "parts": [{"measures": [
            {"clefs": [{"clef": {"sign": "G", "staffPosition": -2}}],
             "sequences": [{"content": [{"duration": {"base": "whole"}, "notes": [{"pitch": {"step": "C", "octave": 5}}]}]}]},
            {"sequences": [{"content": [{"duration": {"base": "whole"}, "notes": [{"pitch": {"step": "D", "octave": 5}}]}]}]}
        ]}]
    }"#;

    let config = LayoutConfig::default();
    let dl_with = layout_score(
        &crate::parse::parse_mnx(with_mark).expect("parse with-mark"),
        0,
        &config,
    );
    let dl_without = layout_score(
        &crate::parse::parse_mnx(without_mark).expect("parse without-mark"),
        0,
        &config,
    );

    let x_with = tempo_text_x(&dl_with, "= 132");
    let x_without = tempo_text_x(&dl_without, "= 132");

    // The rehearsal mark pushes the tempo text rightward.
    assert!(
        x_with > x_without,
        "tempo text should flow right of the rehearsal mark: with={x_with}, without={x_without}"
    );

    // And it must clear the rehearsal mark's right edge entirely.
    let rehearsal_right = dl_with
        .commands
        .iter()
        .filter_map(|cmd| match cmd {
            RenderCommand::DrawText { x, text, font, .. }
                if text == "A" && font.contains("bold") =>
            {
                Some(*x)
            }
            _ => None,
        })
        .next()
        .expect("rehearsal mark text");
    assert!(
        x_with > rehearsal_right,
        "tempo x={x_with} should be right of rehearsal mark center x={rehearsal_right}"
    );
}

#[test]
fn test_wide_tempo_at_system_start_clears_rehearsal_mark() {
    // Regression: a wide tempo ("Scherzando (commodo)") co-located with a
    // rehearsal mark at the start of a system. On a narrow page the marking is
    // too wide to fit between the mark and the right page margin, so the
    // right-margin clamp nudges it left — but it must stop at the mark's right
    // border, never slide over the mark. (Rhapsody in Blue, m24.)
    let json = r#"{
        "mnx": {"version": 1},
        "global": {"measures": [
            {"time": {"count": 4, "unit": 4}, "key": {"fifths": 3},
             "tempos": [{"bpm": 110, "value": {"base": "quarter"}, "_x": {"viritura": {"text": [{"text": "Scherzando (commodo)"}], "showMetronomeMark": false}}}],
             "_x": {"viritura": {"rehearsalMark": {"text": [{"text": "4"}]}}}}
        ]},
        "parts": [{"measures": [
            {"clefs": [{"clef": {"sign": "F", "staffPosition": 2}}],
             "sequences": [{"content": [{"duration": {"base": "whole"}, "notes": [{"pitch": {"step": "A", "octave": 3}}]}]}]}
        ]}]
    }"#;

    // Narrow page width forces the right-margin clamp to engage.
    let config = LayoutConfig {
        page_width: Some(650.0),
        ..Default::default()
    };
    let dl = layout_score(&crate::parse::parse_mnx(json).expect("parse"), 0, &config);

    let tempo_left = dl
        .element_bboxes
        .iter()
        .find(|eb| eb.element_id.contains("tempo"))
        .expect("tempo bbox")
        .bbox
        .x;

    let mark = dl
        .element_bboxes
        .iter()
        .find(|eb| eb.element_id.contains("rehears"))
        .expect("rehearsal mark bbox");
    let mark_right = mark.bbox.x + mark.bbox.width;

    assert!(
        tempo_left >= mark_right,
        "wide system-start tempo (left={tempo_left}) must not slide over the \
         rehearsal mark (right={mark_right})"
    );
}

#[test]
fn test_beat0_tempo_anchors_to_bar_start_regardless_of_rest() {
    // A beat-0 tempo must anchor to the measure start exactly like a rehearsal
    // mark, never to the first event. An empty bar's only "event" is a centered
    // whole-measure rest, which previously dragged the tempo text to the middle
    // of the bar — inconsistent with bars that carry notes. Both layouts below
    // must place the tempo text at the same (bar-start) x.
    let empty_bar = r#"{
        "mnx": {"version": 1},
        "global": {"measures": [{
            "time": {"count": 4, "unit": 4},
            "tempos": [{"bpm": 110, "value": {"base": "quarter"}, "text": "Scherzando"}]
        }]},
        "parts": [{"measures": [{
            "clefs": [{"clef": {"sign": "G", "staffPosition": -2}}],
            "sequences": [{"content": [{"type": "rest", "duration": {"base": "whole"}}]}]
        }]}]
    }"#;
    let noted_bar = r#"{
        "mnx": {"version": 1},
        "global": {"measures": [{
            "time": {"count": 4, "unit": 4},
            "tempos": [{"bpm": 110, "value": {"base": "quarter"}, "text": "Scherzando"}]
        }]},
        "parts": [{"measures": [{
            "clefs": [{"clef": {"sign": "G", "staffPosition": -2}}],
            "sequences": [{"content": [{"duration": {"base": "whole"}, "notes": [{"pitch": {"step": "C", "octave": 5}}]}]}]
        }]}]
    }"#;

    let config = LayoutConfig::default();
    let dl_empty = layout_score(
        &crate::parse::parse_mnx(empty_bar).expect("parse empty-bar"),
        0,
        &config,
    );
    let dl_noted = layout_score(
        &crate::parse::parse_mnx(noted_bar).expect("parse noted-bar"),
        0,
        &config,
    );

    let x_empty = tempo_text_x(&dl_empty, "= 110");
    let x_noted = tempo_text_x(&dl_noted, "= 110");

    // Both anchor to the same bar-start x — the centered rest must NOT shift it.
    assert!(
        (x_empty - x_noted).abs() < 0.01,
        "beat-0 tempo should anchor to bar start in both bars: empty={x_empty}, noted={x_noted}"
    );

    // And it should sit at the measure content origin, well left of bar center.
    // The marking's left edge is the metronome note glyph, which anchors at the
    // bar-start origin; the "= bpm" text run flows to its right.
    let ml = &dl_empty.measure_bounds[0];
    let x_origin = ml.x + ml.prefix_width;
    let glyph_x = dl_empty
        .commands
        .iter()
        .find_map(|cmd| match cmd {
            RenderCommand::DrawGlyph { x, codepoint, .. }
                if *codepoint == smufl::MET_NOTE_QUARTER_UP =>
            {
                Some(*x)
            }
            _ => None,
        })
        .expect("metronome note glyph");
    assert!(
        (glyph_x - x_origin).abs() < 0.5 * config.sp,
        "tempo glyph x={glyph_x} should be at the bar-start origin x={x_origin}"
    );
}

/// Collect (x, text) for every bold tempo line. With `showMetronomeMark:
/// false` and no rehearsal mark in the bar these are exactly the wrapped
/// tempo-text lines (the only bold text drawn).
fn tempo_lines(dl: &DisplayList) -> Vec<(f64, String)> {
    dl.commands
        .iter()
        .filter_map(|cmd| match cmd {
            RenderCommand::DrawText { x, text, font, .. } if font.contains("bold") => {
                Some((*x, text.clone()))
            }
            _ => None,
        })
        .collect()
}

#[test]
fn test_long_tempo_text_stays_on_one_line() {
    // A long tempo string is never word-wrapped: it always renders on a single
    // line. When it would not fit the remaining system width the layout forces
    // a system break (see `enforce_tempo_system_breaks`) rather than cramming
    // the marking into the limited space above the bar.
    let json = r#"{
        "mnx": {"version": 1},
        "global": {"measures": [{
            "time": {"count": 4, "unit": 4},
            "tempos": [{"bpm": 132, "value": {"base": "quarter"},
                "_x": {"viritura": {"showMetronomeMark": false,
                    "text": [{"text": "Allegro molto vivace ma non troppo con brio"}]}}}]
        }]},
        "parts": [{"measures": [{
            "clefs": [{"clef": {"sign": "G", "staffPosition": -2}}],
            "sequences": [{"content": [{"duration": {"base": "whole"}, "notes": [{"pitch": {"step": "C", "octave": 5}}]}]}]
        }]}]
    }"#;
    let score = crate::parse::parse_mnx(json).expect("parse long tempo");

    // Galley mode: single line.
    let galley = LayoutConfig::default();
    let dl_galley = layout_score(&score, 0, &galley);
    assert_eq!(
        tempo_lines(&dl_galley).len(),
        1,
        "un-paged tempo text should stay on one line"
    );

    // Page mode: still a single line — no word-wrapping into the cramped space.
    let paged = LayoutConfig {
        page_width: Some(700.0),
        ..Default::default()
    };
    let dl_paged = layout_score(&score, 0, &paged);
    assert_eq!(
        tempo_lines(&dl_paged).len(),
        1,
        "paged tempo text should stay on one line (no word-wrap)"
    );
}

/// Issue 2 regression: a lone tempo marking (no rehearsal mark) must NOT
/// stretch its own bar. The bar keeps its natural width and the tempo is
/// allowed to overhang the following bars per standard engraving practice.
#[test]
fn test_lone_tempo_does_not_stretch_its_bar() {
    // Two-bar score; the second (last) bar is the one we measure. Galley mode
    // (no page_width) means no justification, so the rendered measure width
    // equals its reserved natural width.
    let plain = r#"{
        "mnx": {"version": 1},
        "global": {"measures": [
            {"time": {"count": 4, "unit": 4}},
            {}
        ]},
        "parts": [{"measures": [
            {"clefs": [{"clef": {"sign": "G", "staffPosition": -2}}],
             "sequences": [{"content": [{"duration": {"base": "whole"}, "notes": [{"pitch": {"step": "C", "octave": 5}}]}]}]},
            {"sequences": [{"content": [{"duration": {"base": "whole"}, "notes": [{"pitch": {"step": "C", "octave": 5}}]}]}]}
        ]}]
    }"#;
    // Same, but the last bar carries a very long lone tempo (no rehearsal mark).
    let with_tempo = r#"{
        "mnx": {"version": 1},
        "global": {"measures": [
            {"time": {"count": 4, "unit": 4}},
            {"tempos": [{"bpm": 132, "value": {"base": "quarter"},
                "_x": {"viritura": {"showMetronomeMark": false,
                    "text": [{"text": "Allegro molto vivace ma non troppo con assai brio e fuoco"}]}}}]}
        ]},
        "parts": [{"measures": [
            {"clefs": [{"clef": {"sign": "G", "staffPosition": -2}}],
             "sequences": [{"content": [{"duration": {"base": "whole"}, "notes": [{"pitch": {"step": "C", "octave": 5}}]}]}]},
            {"sequences": [{"content": [{"duration": {"base": "whole"}, "notes": [{"pitch": {"step": "C", "octave": 5}}]}]}]}
        ]}]
    }"#;

    let config = LayoutConfig::default(); // galley: no page_width, no justification
    let dl_plain = crate::layout::layout_score(
        &crate::parse::parse_mnx(plain).expect("parse plain"),
        0,
        &config,
    );
    let dl_tempo = crate::layout::layout_score(
        &crate::parse::parse_mnx(with_tempo).expect("parse with_tempo"),
        0,
        &config,
    );

    let natural = dl_plain.measure_bounds[1].width;
    let with = dl_tempo.measure_bounds[1].width;

    // The lone tempo must leave the bar's natural width untouched.
    assert!(
        (with - natural).abs() < 0.5 * config.sp,
        "lone tempo must not stretch its bar: natural={natural}, with_tempo={with}"
    );
}

/// Issue 2 regression: a tempo marking on the last bar of a justified page
/// system must not spill past the right page margin — it is nudged left to fit.
#[test]
fn test_tempo_on_last_bar_stays_inside_right_margin() {
    // A single 4/4 system with a lone tempo on the final bar. With a narrow
    // page the justified last bar ends at the right margin; the tempo text
    // anchored inside it would overhang the margin unless nudged left.
    let json = r#"{
        "mnx": {"version": 1},
        "global": {"measures": [
            {"time": {"count": 4, "unit": 4}},
            {},
            {"tempos": [{"bpm": 132, "value": {"base": "quarter"},
                "_x": {"viritura": {"showMetronomeMark": false, "text": [{"text": "poco rit."}]}}}]}
        ]},
        "parts": [{"measures": [
            {"clefs": [{"clef": {"sign": "G", "staffPosition": -2}}],
             "sequences": [{"content": [{"duration": {"base": "whole"}, "notes": [{"pitch": {"step": "C", "octave": 5}}]}]}]},
            {"sequences": [{"content": [{"duration": {"base": "whole"}, "notes": [{"pitch": {"step": "C", "octave": 5}}]}]}]},
            {"sequences": [{"content": [{"duration": {"base": "whole"}, "notes": [{"pitch": {"step": "C", "octave": 5}}]}]}]}
        ]}]
    }"#;
    let score = crate::parse::parse_mnx(json).expect("parse last-bar tempo");
    let config = LayoutConfig {
        page_width: Some(600.0),
        ..Default::default()
    };
    let sp = config.sp;
    let right_limit = 600.0 - config.page_margin_right * sp;

    let dl = layout_score(&score, 0, &config);

    // The tempo text run's right edge must stay inside the right page margin.
    let text_size = config
        .text_styles
        .resolve(crate::layout::text_styles::TextRole::Tempo)
        .size_px(sp);
    let (tx, ttext) = dl
        .commands
        .iter()
        .find_map(|c| match c {
            RenderCommand::DrawText { x, text, .. } if text.contains("poco rit") => {
                Some((*x, text.clone()))
            }
            _ => None,
        })
        .expect("expected tempo text");
    let est_width = ttext.chars().count() as f64 * 0.6 * text_size;
    assert!(
        tx + est_width <= right_limit + 0.01,
        "tempo right edge {} must stay within right margin {}",
        tx + est_width,
        right_limit
    );
}

#[test]
fn test_system_start_tempo_lifts_over_articulation_without_shifting_left() {
    // A high note with an accent (the accent sits above the notehead because
    // the note is above the middle line and the stem points down). The tempo
    // text at the bar start must rise above the accents without shifting over
    // the clef and time signature.
    let json = r#"{
        "mnx": {"version": 1},
        "global": {"measures": [{
            "time": {"count": 4, "unit": 4},
            "tempos": [{"bpm": 132, "value": {"base": "quarter"},
                "_x": {"viritura": {"showMetronomeMark": false, "text": [{"text": "Allegro"}]}}}]
        }]},
        "parts": [{"measures": [{
            "clefs": [{"clef": {"sign": "G", "staffPosition": -2}}],
            "sequences": [{"content": [
                {"duration": {"base": "quarter"}, "notes": [{"pitch": {"step": "A", "octave": 5}}], "markings": {"accent": {}}},
                {"duration": {"base": "quarter"}, "notes": [{"pitch": {"step": "B", "octave": 5}}], "markings": {"accent": {}}},
                {"duration": {"base": "quarter"}, "notes": [{"pitch": {"step": "C", "octave": 6}}], "markings": {"accent": {}}},
                {"duration": {"base": "quarter"}, "notes": [{"pitch": {"step": "D", "octave": 6}}], "markings": {"accent": {}}}
            ]}]
        }]}]
    }"#;
    let mut score = crate::parse::parse_mnx(json).expect("parse tempo+accent");
    let config = LayoutConfig::default();
    let dl = layout_score(&score, 0, &config);
    let sp = config.sp;

    // Bounding boxes of every accent glyph (articulation supplement block).
    let accent_boxes: Vec<(f64, f64, f64)> = dl
        .commands
        .iter()
        .filter_map(|c| match c {
            RenderCommand::DrawGlyph {
                x,
                y,
                codepoint,
                size,
                ..
            } if (0xE4A0..=0xE4BF).contains(codepoint) => {
                let glyph_sp = size / 4.0;
                let (bx, by, bw, _) = smufl::glyph_bbox(*codepoint);
                let left = x + bx * glyph_sp;
                let top = y + by * glyph_sp;
                Some((left, left + bw * glyph_sp, top))
            }
            _ => None,
        })
        .collect();
    let text_size = config
        .text_styles
        .resolve(crate::layout::text_styles::TextRole::Tempo)
        .size_px(sp);
    let tempo_position = |display: &DisplayList| {
        display
            .commands
            .iter()
            .find_map(|c| match c {
                RenderCommand::DrawText { x, y, text, .. } if text == "Allegro" => Some((*x, *y)),
                _ => None,
            })
            .expect("expected tempo text")
    };
    let (tempo_x, tempo_y) = tempo_position(&dl);
    score.global.measures[0].tempos.as_mut().unwrap()[0].avoid_collisions = Some(false);
    let (anchor_x, _) = tempo_position(&layout_score(&score, 0, &config));
    assert!(
        (tempo_x - anchor_x).abs() < 1e-6,
        "tempo x={tempo_x:.2} should stay at its beat anchor x={anchor_x:.2}"
    );
    let tempo_right = tempo_x
        + crate::layout::text_styles::text_width(
            "Allegro",
            text_size,
            crate::layout::text_styles::FontFamily::Serif,
            true,
        );
    let accent_top = accent_boxes
        .into_iter()
        .filter(|&(left, right, _)| tempo_x < right && tempo_right > left)
        .map(|(_, _, top)| top)
        .min_by(f64::total_cmp)
        .expect("fixture must put at least one accent under the tempo");
    assert!(
        tempo_y < accent_top - 0.1 * sp,
        "tempo baseline y={tempo_y:.2} must clear the highest overlapping accent y={accent_top:.2}"
    );
}

#[test]
fn test_tempo_aligns_to_rehearsal_mark_height() {
    // A tempo sharing a bar with a rehearsal mark flows to the right of the
    // mark's box and sits on a COMMON BASELINE with the mark's text — standard
    // engraving practice keeps co-located system objects on one line. Both the
    // tempo and the mark anchor their text baseline `attach_gap` (2sp) above the
    // staff, so the tempo's baseline lands exactly on the mark's text baseline
    // (ignoring the mark box's internal padding).
    let with_mark = r#"{
        "mnx": {"version": 1},
        "global": {"measures": [
            {"time": {"count": 4, "unit": 4}},
            {
                "tempos": [{"bpm": 132, "value": {"base": "quarter"}, "text": "Allegro"}],
                "_x": {"viritura": {"rehearsalMark": {"text": [{"text": "A"}]}}}
            }
        ]},
        "parts": [{"measures": [
            {"clefs": [{"clef": {"sign": "G", "staffPosition": -2}}],
             "sequences": [{"content": [{"duration": {"base": "whole"}, "notes": [{"pitch": {"step": "C", "octave": 5}}]}]}]},
            {"sequences": [{"content": [{"duration": {"base": "whole"}, "notes": [{"pitch": {"step": "D", "octave": 5}}]}]}]}
        ]}]
    }"#;
    let without_mark = r#"{
        "mnx": {"version": 1},
        "global": {"measures": [
            {"time": {"count": 4, "unit": 4}},
            {"tempos": [{"bpm": 132, "value": {"base": "quarter"}, "text": "Allegro"}]}
        ]},
        "parts": [{"measures": [
            {"clefs": [{"clef": {"sign": "G", "staffPosition": -2}}],
             "sequences": [{"content": [{"duration": {"base": "whole"}, "notes": [{"pitch": {"step": "C", "octave": 5}}]}]}]},
            {"sequences": [{"content": [{"duration": {"base": "whole"}, "notes": [{"pitch": {"step": "D", "octave": 5}}]}]}]}
        ]}]
    }"#;

    let config = LayoutConfig::default();
    let dl_with = layout_score(
        &crate::parse::parse_mnx(with_mark).expect("parse with-mark"),
        0,
        &config,
    );
    let _ = without_mark;

    // The tempo text renders on its alphabetic baseline (the DrawText `y` IS the
    // baseline). Find the tempo ("132") and the rehearsal-mark glyph ("A"), and
    // assert they share one line. The mark matches EXACTLY ("A"), not via
    // `contains`, so it doesn't pick up the tempo label "Allegro".
    let tempo_baseline_anchor = dl_with
        .commands
        .iter()
        .find_map(|c| match c {
            RenderCommand::DrawText { y, text, .. } if text.contains("132") => Some(*y),
            _ => None,
        })
        .expect("tempo '132' text not found");
    let mark_baseline = dl_with
        .commands
        .iter()
        .find_map(|c| match c {
            RenderCommand::DrawText { y, text, .. } if text == "A" => Some(*y),
            _ => None,
        })
        .expect("rehearsal mark 'A' text not found");

    // Both the metronome "132" text and the mark "A" render on their alphabetic
    // baseline (the DrawText `y` IS the baseline), so they compare directly: the
    // two baselines coincide (the mark box's internal padding is ignored for
    // alignment — only the text baselines are matched).
    let tempo_baseline = tempo_baseline_anchor;
    assert!(
        (tempo_baseline - mark_baseline).abs() < 0.01,
        "tempo baseline {tempo_baseline:.2} should sit on the rehearsal mark's text baseline {mark_baseline:.2}"
    );
}

#[test]
fn test_tempo_lifts_over_above_direction() {
    // A text tempo ("a tempo") sharing the measure start with an above-staff
    // performance direction ("arco") must rise clear of it. The tempo is the
    // topmost system object; standard engraving practice stacks it above other
    // directions rather than overlapping them.
    let json = r#"{
        "mnx": {"version": 1},
        "global": {"measures": [{
            "time": {"count": 4, "unit": 4},
            "tempos": [{"bpm": 80, "value": {"base": "quarter"},
                "_x": {"viritura": {"text": [{"text": "a tempo"}], "showMetronomeMark": false}}}]
        }]},
        "parts": [{"measures": [{
            "clefs": [{"clef": {"sign": "G", "staffPosition": -2}}],
            "sequences": [{"content": [
                {"duration": {"base": "whole"}, "notes": [{"pitch": {"step": "C", "octave": 5}}]}
            ]}],
            "text": [{"type": "expression", "text": [{"text": "arco"}], "position": {"fraction": [0, 1]}, "placement": "above"}]
        }]}]
    }"#;
    let score = crate::parse::parse_mnx(json).expect("parse a tempo + arco");
    let config = LayoutConfig::default();
    let dl = layout_score(&score, 0, &config);

    let text_cmd = |needle: &str| -> (f64, f64, TextBaseline) {
        dl.commands
            .iter()
            .find_map(|c| match c {
                RenderCommand::DrawText {
                    y,
                    size,
                    text,
                    baseline,
                    ..
                } if text == needle => Some((*y, *size, baseline.clone())),
                _ => None,
            })
            .unwrap_or_else(|| panic!("expected '{needle}' text"))
    };

    let (tempo_y, _tempo_size, tempo_baseline) = text_cmd("a tempo");
    let (arco_y, arco_size, arco_baseline) = text_cmd("arco");
    assert!(matches!(tempo_baseline, TextBaseline::Alphabetic));
    assert!(matches!(arco_baseline, TextBaseline::Alphabetic));

    // Both render on the alphabetic baseline (the DrawText `y` IS the baseline,
    // the box bottom). arco's ink top is `0.82 em` above its baseline (the
    // ascender band the bbox spans). The tempo's baseline must clear that top.
    let tempo_bottom = tempo_y;
    let arco_top = arco_y - 0.82 * arco_size;
    assert!(
        tempo_bottom <= arco_top + 0.01,
        "tempo bottom {tempo_bottom:.2} should clear arco top {arco_top:.2}"
    );
}

#[test]
fn tempo_layer_markings_on_the_same_beat_stack() {
    let layout = |measure: serde_json::Value| {
        let score = crate::parse::parse_mnx(
            &serde_json::json!({
                "mnx": {"version": 1},
                "global": {"measures": [measure]},
                "parts": [{"measures": [{"sequences": [{"content": [
                    {"duration": {"base": "whole"}, "rest": {}}
                ]}]}]}]
            })
            .to_string(),
        )
        .unwrap();
        layout_score(&score, 0, &LayoutConfig::default())
    };
    let assert_stacked = |dl: &DisplayList, inner: &str, outer: &str| {
        let bbox = |id: &str| {
            dl.element_bboxes
                .iter()
                .find(|bbox| bbox.element_id == id)
                .map(|element| &element.bbox)
                .unwrap_or_else(|| panic!("missing {id}"))
        };
        assert!(
            bbox(outer).y + bbox(outer).height <= bbox(inner).y + 0.01,
            "{outer} should sit above {inner}"
        );
    };
    let time = serde_json::json!({"count": 4, "unit": 4});
    let quarter_140 = serde_json::json!({"bpm": 140, "value": {"base": "quarter"}});

    let with_system_text = layout(serde_json::json!({
        "time": time,
        "tempos": [quarter_140],
        "_x": {"viritura": {"systemText": [{
            "id": "swing",
            "text": [{"text": "Swing"}],
            "position": {"fraction": [0, 1]},
            "placement": "above"
        }]}}
    }));
    assert_stacked(&with_system_text, "m0/systemText/swing", "m0/tempo0");

    let with_swing_tempo = layout(serde_json::json!({
        "time": time,
        "_x": {"viritura": {"tempos": [quarter_140, {"swing": {"mode": "straight"}}]}}
    }));
    assert_stacked(&with_swing_tempo, "m0/tempo0", "m0/tempo1");
}
