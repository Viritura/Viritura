// Auto-generated from tests.rs — test_glissando
// 6 test(s)

use crate::layout::config::LayoutConfig;
use crate::layout::layout_score;
use crate::parse::parse_mnx;
use crate::render::*;

fn repeat_glissando_fixture() -> serde_json::Value {
    serde_json::from_str(include_str!(
        "../../../../../packages/format/fixtures/mnx/glissando-repeat-return.mnx"
    ))
    .unwrap()
}

fn tagged_glissando_commands<'a>(dl: &'a DisplayList, id: &str) -> Vec<&'a RenderCommand> {
    dl.commands
        .iter()
        .enumerate()
        .filter_map(|(index, command)| {
            (dl.element_ids.get(index).and_then(Option::as_deref) == Some(id)).then_some(command)
        })
        .collect()
}

#[test]
fn test_glissando_repeat_return_reaches_barline_and_shares_first_entry() {
    for explicit in [false, true] {
        let mut fixture = repeat_glissando_fixture();
        if explicit {
            fixture["scores"][0]["pages"] = serde_json::json!([{"systems": [
                {"measure": "entry"}, {"measure": "repeat-end"}
            ]}]);
        }
        for measure in [0, 2] {
            let index = if measure == 0 { 0 } else { 1 };
            fixture["parts"][0]["measures"][measure]["sequences"][0]["content"][index]["_x"]
                ["viritura"]["glissandos"][0]["style"] = serde_json::json!("straight");
        }
        let mut source = fixture["parts"][0]["measures"][2]["sequences"][0]["content"][1].clone();
        source["duration"] = serde_json::json!({"base": "whole"});
        fixture["parts"][0]["measures"][2]["sequences"][0]["content"] = serde_json::json!([source]);
        let score = parse_mnx(&fixture.to_string()).unwrap();
        let config = LayoutConfig {
            page_width: Some(1000.0),
            ..LayoutConfig::default()
        };
        let display = crate::layout::layout_with_mnx_scores(&score, &config, 0);
        assert_eq!(
            tagged_glissando_commands(&display, "gliss/entry-source/downbeat")
                .iter()
                .filter(|command| matches!(command, RenderCommand::DrawLine { .. }))
                .count(),
            1
        );
        let lines: Vec<_> = tagged_glissando_commands(&display, "gliss/return-source/downbeat")
            .into_iter()
            .filter_map(|command| match command {
                RenderCommand::DrawLine { x1, y1, x2, y2, .. } => Some((*x1, *y1, *x2, *y2)),
                _ => None,
            })
            .collect();
        assert_eq!(
            lines.len(),
            1,
            "the existing forward glissando replaces the incoming repeat fragment"
        );
        let bound = display
            .measure_bounds
            .iter()
            .find(|bound| bound.index == 2)
            .unwrap();
        let (x1, y1, x2, y2) = lines[0];
        assert!(x1 > bound.x);
        assert!(
            x1 < x2 && y1 > y2,
            "outgoing fragment must rise left-to-right"
        );
        assert!(x2 - x1 > 3.0 * config.sp);
        assert!(
            x2 > bound.x + bound.width - 2.0 * config.sp && x2 < bound.x + bound.width,
            "outgoing fragment must reach just before the repeat barline"
        );
        assert!(
            (y1 - y2 - 11.0 * config.sp * 0.5).abs() < 1e-6,
            "project C4 to G5 at the barline"
        );
    }
}

#[test]
fn test_glissando_repeat_return_without_first_entry_keeps_incoming_fragment() {
    let mut fixture = repeat_glissando_fixture();
    fixture["parts"][0]["measures"][0]["sequences"][0]["content"][0]["_x"] = serde_json::json!({});
    let source = &mut fixture["parts"][0]["measures"][2]["sequences"][0]["content"][1];
    source["notes"][0]["pitch"]["octave"] = serde_json::json!(6);
    source["_x"]["viritura"]["glissandos"][0]["style"] = serde_json::json!("straight");
    source["duration"] = serde_json::json!({"base": "whole"});
    let source = source.clone();
    fixture["parts"][0]["measures"][2]["sequences"][0]["content"] = serde_json::json!([source]);
    let score = parse_mnx(&fixture.to_string()).unwrap();
    let config = LayoutConfig::default();
    let display = layout_score(&score, 0, &config);
    let lines: Vec<_> = tagged_glissando_commands(&display, "gliss/return-source/downbeat")
        .into_iter()
        .filter_map(|command| match command {
            RenderCommand::DrawLine { x1, y1, x2, y2, .. } => Some((*x1, *y1, *x2, *y2)),
            _ => None,
        })
        .collect();
    assert_eq!(lines.len(), 2);
    assert!(lines.iter().all(|(x1, y1, x2, y2)| x1 < x2 && y1 < y2));
    let outgoing = lines
        .iter()
        .find(|(x1, _, x2, _)| x2 - x1 > 3.0 * config.sp)
        .unwrap();
    assert!((outgoing.3 - outgoing.1 - 3.0 * config.sp * 0.5).abs() < 1e-6);
}

#[test]
fn test_glissando_repeat_return_within_one_measure_and_implicit_start() {
    let mut fixture = repeat_glissando_fixture();
    fixture["global"]["measures"] = serde_json::json!([{
        "id": "single", "time": {"count": 4, "unit": 4}, "repeatEnd": {}
    }]);
    let mut target = fixture["parts"][0]["measures"][1]["sequences"][0]["content"][0].clone();
    target["duration"] = serde_json::json!({"base": "half"});
    let mut source = fixture["parts"][0]["measures"][2]["sequences"][0]["content"][1].clone();
    source["duration"] = serde_json::json!({"base": "half"});
    source["_x"]["viritura"]["glissandos"][0]["style"] = serde_json::json!("straight");
    fixture["parts"][0]["measures"] = serde_json::json!([{
        "sequences": [{"content": [target, source]}]
    }]);
    let score = parse_mnx(&fixture.to_string()).unwrap();
    let display = layout_score(&score, 0, &LayoutConfig::default());
    let lines: Vec<_> = tagged_glissando_commands(&display, "gliss/return-source/downbeat")
        .into_iter()
        .filter_map(|command| match command {
            RenderCommand::DrawLine { x1, x2, .. } => Some((*x1, *x2)),
            _ => None,
        })
        .collect();
    assert_eq!(lines.len(), 2);
    assert!(lines.iter().all(|(x1, x2)| x1 < x2));
}

#[test]
fn test_glissando_repeat_return_survives_cached_edits() {
    use super::test_helpers::{
        assert_cached_mnx_matches_fresh, set_classified_measure_edit, setup_cache_with_scoped_reuse,
    };

    for page_width in [None, Some(360.0)] {
        let fixture = repeat_glissando_fixture();
        let mut score = parse_mnx(&fixture.to_string()).unwrap();
        let config = LayoutConfig {
            page_width,
            horizon_chunk_width: page_width.is_none().then_some(200.0),
            ..LayoutConfig::default()
        };
        let mut cache = setup_cache_with_scoped_reuse();
        assert_cached_mnx_matches_fresh(&score, &config, &mut cache);
        let previous_salt = cache.repeat_glissandos().unwrap();
        let previous = score.parts[0].measures[2].clone();
        let crate::model::SequenceContent::Event(event) =
            &mut score.parts[0].measures[2].sequences[0].content[1]
        else {
            panic!("expected return source")
        };
        event.notes.as_mut().unwrap()[0].pitch.octave = 6;
        let changes = set_classified_measure_edit(&mut cache, &score, 0, 2, &previous);
        assert!(changes.repeat_glissandos);
        let cached = assert_cached_mnx_matches_fresh(&score, &config, &mut cache);
        assert_ne!(previous_salt, cache.repeat_glissandos().unwrap());
        let id = "gliss/return-source/downbeat";
        assert!(!tagged_glissando_commands(&cached, id).is_empty());

        let previous = score.parts[0].measures[2].clone();
        let crate::model::SequenceContent::Event(event) =
            &mut score.parts[0].measures[2].sequences[0].content[1]
        else {
            panic!("expected return source")
        };
        event.glissandos = None;
        let changes = set_classified_measure_edit(&mut cache, &score, 0, 2, &previous);
        assert!(changes.repeat_glissandos);
        let removed = assert_cached_mnx_matches_fresh(&score, &config, &mut cache);
        assert!(tagged_glissando_commands(&removed, id).is_empty());
    }
}

#[test]
fn repeat_glissando_salt_is_computed_only_when_needed() {
    let mut cache = crate::layout::cache::LayoutCache::new();
    let mut calls = 0;
    assert_eq!(
        cache.repeat_glissando_state(true, || {
            calls += 1;
            1
        }),
        (1, false)
    );
    assert_eq!(
        cache.repeat_glissando_state(true, || {
            calls += 1;
            2
        }),
        (1, false)
    );
    assert_eq!(
        cache.repeat_glissando_state(false, || {
            calls += 1;
            2
        }),
        (2, true)
    );
    assert_eq!(calls, 2);
}

#[test]
fn classified_edits_track_glissando_sources_before_repeat_boundaries() {
    use super::test_helpers::{
        assert_cached_mnx_matches_fresh, set_classified_measure_edit, setup_cache_with_scoped_reuse,
    };
    use serde_json::json;

    for page_width in [None, Some(360.0)] {
        let mut fixture = repeat_glissando_fixture();
        for (index, id) in [(1, "gap-a"), (2, "gap-b")] {
            fixture["global"]["measures"]
                .as_array_mut()
                .unwrap()
                .insert(index, json!({"id":id}));
            fixture["parts"][0]["measures"]
                .as_array_mut()
                .unwrap()
                .insert(
                    index,
                    json!({"sequences":[{"content":[{
                        "duration":{"base":"whole"},"rest":{}
                    }]}]}),
                );
        }
        let config = LayoutConfig {
            page_width,
            horizon_chunk_width: page_width.is_none().then_some(200.0),
            ..LayoutConfig::default()
        };
        let mut score = parse_mnx(&fixture.to_string()).unwrap();
        let mut cache = setup_cache_with_scoped_reuse();
        assert_cached_mnx_matches_fresh(&score, &config, &mut cache);
        let previous_salt = cache.repeat_glissandos().unwrap();

        let previous = score.parts[0].measures[1].clone();
        fixture["parts"][0]["measures"][1]["sequences"][0]["content"][0] = json!({
            "duration":{"base":"whole"},
            "notes":[{"pitch":{"step":"D","octave":4}}]
        });
        score = parse_mnx(&fixture.to_string()).unwrap();
        let changes = set_classified_measure_edit(&mut cache, &score, 0, 1, &previous);
        assert!(!changes.repeat_glissandos);
        assert_cached_mnx_matches_fresh(&score, &config, &mut cache);
        assert_eq!(previous_salt, cache.repeat_glissandos().unwrap());

        let previous = score.parts[0].measures[0].clone();
        let crate::model::SequenceContent::Event(event) =
            &mut score.parts[0].measures[0].sequences[0].content[0]
        else {
            panic!("expected first-entry source")
        };
        event.glissandos = None;
        let changes = set_classified_measure_edit(&mut cache, &score, 0, 0, &previous);
        assert!(changes.repeat_glissandos);
        let display = assert_cached_mnx_matches_fresh(&score, &config, &mut cache);
        assert_ne!(previous_salt, cache.repeat_glissandos().unwrap());
        assert!(!tagged_glissando_commands(&display, "gliss/return-source/downbeat").is_empty());
    }
}

// ═══════════════════════════════════════════
// Glissando tests
// ═══════════════════════════════════════════
#[test]
fn test_glissando_mnx_file_produces_lines() {
    let json = include_str!("../../../../../packages/format/fixtures/mnx/glissando.mnx");
    let score = parse_mnx(json).unwrap();
    let config = LayoutConfig::default();
    let dl = layout_score(&score, 0, &config);

    // Should have diagonal DrawLine commands for glissando connections
    // Straight glissando: 1 DrawLine, Wavy glissando: multiple DrawLine segments
    // Count non-staff, non-barline, non-stem diagonal lines
    let diagonal_lines: Vec<&RenderCommand> = dl
        .commands
        .iter()
        .filter(|c| {
            if let RenderCommand::DrawLine { x1, y1, x2, y2, .. } = c {
                // Diagonal: both x and y change significantly
                let dx = (x2 - x1).abs();
                let dy = (y2 - y1).abs();
                dx > 1.0 && dy > 1.0
            } else {
                false
            }
        })
        .collect();
    assert!(
        diagonal_lines.len() >= 2,
        "Expected at least 2 diagonal lines for glissandos, got {}",
        diagonal_lines.len()
    );
}

#[test]
fn test_glissando_straight_produces_single_line() {
    let json = r#"{
        "mnx": {"version": 1},
        "global": {"measures": [{"time": {"count": 4, "unit": 4}}]},
        "parts": [{"measures": [{
            "clefs": [{"clef": {"sign": "G", "staffPosition": -2}}],
            "sequences": [{"content": [
                {"id": "g1", "duration": {"base": "half"}, "notes": [{"pitch": {"step": "C", "octave": 4}}], "_x": {"viritura": {"glissandos": [{"target": "g2", "style": "straight"}]}}},
                {"id": "g2", "duration": {"base": "half"}, "notes": [{"pitch": {"step": "A", "octave": 5}}]}
            ]}]
        }]}]
    }"#;

    let score = parse_mnx(json).unwrap();
    let config = LayoutConfig::default();
    let dl = layout_score(&score, 0, &config);

    // Find diagonal lines (glissando)
    let diagonal_lines: Vec<&RenderCommand> = dl
        .commands
        .iter()
        .filter(|c| {
            if let RenderCommand::DrawLine { x1, y1, x2, y2, .. } = c {
                let dx = (x2 - x1).abs();
                let dy = (y2 - y1).abs();
                dx > 1.0 && dy > 1.0
            } else {
                false
            }
        })
        .collect();
    assert_eq!(
        diagonal_lines.len(),
        1,
        "Straight glissando should produce exactly 1 diagonal line, got {}",
        diagonal_lines.len()
    );
}

#[test]
fn test_glissando_wavy_tiles_smufl_wiggle_segments() {
    let json = r#"{
        "mnx": {"version": 1},
        "global": {"measures": [{"time": {"count": 4, "unit": 4}}]},
        "parts": [{"measures": [{
            "clefs": [{"clef": {"sign": "G", "staffPosition": -2}}],
            "sequences": [{"content": [
                {"id": "w1", "duration": {"base": "half"}, "notes": [{"pitch": {"step": "C", "octave": 4}}], "_x": {"viritura": {"glissandos": [{"target": "w2", "style": "wavy"}]}}},
                {"id": "w2", "duration": {"base": "half"}, "notes": [{"pitch": {"step": "A", "octave": 5}}]}
            ]}]
        }]}]
    }"#;

    let score = parse_mnx(json).unwrap();
    let config = LayoutConfig::default();
    let dl = layout_score(&score, 0, &config);

    // The wave is assembled from repeats of wiggleGlissando (U+EAAF), all
    // rotated by the same angle and spaced one repeat offset apart.
    let wiggles: Vec<(f64, f64, f64)> = dl
        .commands
        .iter()
        .filter_map(|command| match command {
            RenderCommand::DrawGlyph {
                codepoint,
                x,
                y,
                rotation,
                ..
            } if *codepoint == 0xEAAF => Some((*x, *y, *rotation)),
            _ => None,
        })
        .collect();
    assert!(
        wiggles.len() >= 3,
        "wavy glissando should tile several wiggle segments, got {}",
        wiggles.len()
    );

    let angle = wiggles[0].2;
    assert!(
        angle < 0.0,
        "segments should be rotated along an upward line, got {angle:.3} rad"
    );
    assert!(
        wiggles.iter().all(|&(_, _, r)| (r - angle).abs() < 1e-9),
        "every segment shares the line's angle"
    );

    // Consecutive origins sit exactly one repeat offset apart along the line.
    let advance = 0.96 * config.sp;
    for pair in wiggles.windows(2) {
        let step = (pair[1].0 - pair[0].0).hypot(pair[1].1 - pair[0].1);
        assert!(
            (step - advance).abs() < 1e-6,
            "segments must be spaced by the glyph repeat offset ({advance:.3}), got {step:.3}"
        );
    }
}

#[test]
fn test_glissando_with_text_produces_draw_text() {
    let json = r#"{
        "mnx": {"version": 1},
        "global": {"measures": [{"time": {"count": 4, "unit": 4}}]},
        "parts": [{"measures": [{
            "clefs": [{"clef": {"sign": "G", "staffPosition": -2}}],
            "sequences": [{"content": [
                {"id": "t1", "duration": {"base": "half"}, "notes": [{"pitch": {"step": "C", "octave": 4}}], "_x": {"viritura": {"glissandos": [{"target": "t2", "style": "straight", "text": "gliss."}]}}},
                {"id": "t2", "duration": {"base": "half"}, "notes": [{"pitch": {"step": "A", "octave": 5}}]}
            ]}]
        }]}]
    }"#;

    let score = parse_mnx(json).unwrap();
    let config = LayoutConfig::default();
    let dl = layout_score(&score, 0, &config);

    // Should have a DrawText with "gliss."
    let text_cmds: Vec<&RenderCommand> = dl
        .commands
        .iter()
        .filter(|c| {
            if let RenderCommand::DrawRotatedText { text, .. } = c {
                text == "gliss."
            } else {
                false
            }
        })
        .collect();
    assert_eq!(
        text_cmds.len(),
        1,
        "Expected 1 'gliss.' DrawText command, got {}",
        text_cmds.len()
    );
}

#[test]
fn test_glissando_hidden_text_omits_draw_text() {
    let json = r#"{
        "mnx": {"version": 1},
        "global": {"measures": [{"time": {"count": 4, "unit": 4}}]},
        "parts": [{"measures": [{
            "clefs": [{"clef": {"sign": "G", "staffPosition": -2}}],
            "sequences": [{"content": [
                {"id": "t1", "duration": {"base": "half"}, "notes": [{"pitch": {"step": "C", "octave": 4}}], "_x": {"viritura": {"glissandos": [{"target": "t2", "text": "port.", "showText": false}]}}},
                {"id": "t2", "duration": {"base": "half"}, "notes": [{"pitch": {"step": "A", "octave": 5}}]}
            ]}]
        }]}]
    }"#;

    let score = parse_mnx(json).unwrap();
    let dl = layout_score(&score, 0, &LayoutConfig::default());
    assert!(!dl.commands.iter().any(|command| matches!(command,
            RenderCommand::DrawText { text, .. } | RenderCommand::DrawRotatedText { text, .. }
            if text == "port.")));
}

#[test]
fn glissando_labels_follow_both_slopes_and_clear_straight_and_wavy_ink() {
    let data = include_bytes!("../../../../../assets/fonts/LibertinusSerif-Italic.otf");
    let face = ttf_parser::Face::parse(data, 0).unwrap();
    for style in ["straight", "wavy"] {
        for (start, end) in [("C", "A"), ("A", "C"), ("C", "C")] {
            let json = serde_json::json!({
                "mnx": {"version": 1},
                "global": {"measures": [{"time": {"count": 4, "unit": 4}}]},
                "parts": [{"measures": [{"sequences": [{"content": [
                    {"id": "a", "duration": {"base": "half"},
                     "notes": [{"pitch": {"step": start, "octave": 5}}],
                     "_x": {"viritura": {"glissandos": [{"target": "b", "style": style, "text": "gliss."}]}}},
                    {"id": "b", "duration": {"base": "half"},
                     "notes": [{"pitch": {"step": end, "octave": 5}}]}
                ]}]}]}]
            });
            let score = parse_mnx(&json.to_string()).unwrap();
            let config = LayoutConfig::default();
            let dl = layout_score(&score, 0, &config);
            let commands: Vec<_> = dl
                .commands
                .iter()
                .zip(&dl.element_ids)
                .filter_map(|(command, id)| (id.as_deref() == Some("gliss/a/b")).then_some(command))
                .collect();
            let label = commands
                .iter()
                .find(|c| matches!(c, RenderCommand::DrawRotatedText { .. }))
                .unwrap();
            let RenderCommand::DrawRotatedText {
                x,
                y,
                size,
                rotation,
                text,
                ..
            } = label
            else {
                unreachable!()
            };
            let (line_x, line_y, angle, half_ink) = match commands[0] {
                RenderCommand::DrawLine {
                    x1,
                    y1,
                    x2,
                    y2,
                    width,
                    ..
                } => (*x1, *y1, (y2 - y1).atan2(x2 - x1), width * 0.5),
                RenderCommand::DrawGlyph { x, y, rotation, .. } => {
                    let half =
                        crate::render::smufl::smufl::WIGGLE_GLISSANDO_HEIGHT * config.sp * 0.5;
                    (
                        x + rotation.sin() * half,
                        y - rotation.cos() * half,
                        *rotation,
                        half,
                    )
                }
                _ => panic!("glissando line must precede its label"),
            };
            assert!(
                (rotation - angle).abs() < 1e-9,
                "{style} {start}-{end}: label must follow line"
            );
            let descent = text
                .chars()
                .map(|ch| {
                    let glyph = face.glyph_index(ch).unwrap();
                    -f64::from(face.glyph_bounding_box(glyph).unwrap().y_min) * size
                        / f64::from(face.units_per_em())
                })
                .fold(f64::NEG_INFINITY, f64::max);
            let bottom = -(x - line_x) * angle.sin() + (y - line_y) * angle.cos() + descent;
            assert!(
                bottom <= -half_ink - 0.4 * config.sp + 1e-6,
                "{style} {start}-{end}: label descenders must clear line ink"
            );
            let bounds = label.bbox().expect("rotated label must expose bounds");
            let moved = (*label).clone().offset_y(30.0);
            assert!((moved.bbox().unwrap().y - bounds.y - 30.0).abs() < 1e-6);
        }
    }
}

#[test]
fn test_glissando_default_style_is_straight() {
    // No style specified should default to straight
    let json = r#"{
        "mnx": {"version": 1},
        "global": {"measures": [{"time": {"count": 4, "unit": 4}}]},
        "parts": [{"measures": [{
            "clefs": [{"clef": {"sign": "G", "staffPosition": -2}}],
            "sequences": [{"content": [
                {"id": "d1", "duration": {"base": "half"}, "notes": [{"pitch": {"step": "C", "octave": 4}}], "_x": {"viritura": {"glissandos": [{"target": "d2"}]}}},
                {"id": "d2", "duration": {"base": "half"}, "notes": [{"pitch": {"step": "E", "octave": 5}}]}
            ]}]
        }]}]
    }"#;

    let score = parse_mnx(json).unwrap();
    let config = LayoutConfig::default();
    let dl = layout_score(&score, 0, &config);

    // Default (straight) should produce exactly 1 diagonal line
    let diagonal_lines: Vec<&RenderCommand> = dl
        .commands
        .iter()
        .filter(|c| {
            if let RenderCommand::DrawLine { x1, y1, x2, y2, .. } = c {
                let dx = (x2 - x1).abs();
                let dy = (y2 - y1).abs();
                dx > 1.0 && dy > 1.0
            } else {
                false
            }
        })
        .collect();
    assert_eq!(
        diagonal_lines.len(),
        1,
        "Default straight glissando should produce 1 diagonal line, got {}",
        diagonal_lines.len()
    );
}

#[test]
fn test_glissando_line_connects_correct_notes() {
    let json = r#"{
        "mnx": {"version": 1},
        "global": {"measures": [{"time": {"count": 4, "unit": 4}}]},
        "parts": [{"measures": [{
            "clefs": [{"clef": {"sign": "G", "staffPosition": -2}}],
            "sequences": [{"content": [
                {"id": "c1", "duration": {"base": "half"}, "notes": [{"pitch": {"step": "C", "octave": 4}}], "_x": {"viritura": {"glissandos": [{"target": "c2", "style": "straight"}]}}},
                {"id": "c2", "duration": {"base": "half"}, "notes": [{"pitch": {"step": "G", "octave": 5}}]}
            ]}]
        }]}]
    }"#;

    let score = parse_mnx(json).unwrap();
    let config = LayoutConfig::default();
    let dl = layout_score(&score, 0, &config);

    // The glissando line should go from lower-left (C4) to upper-right (G5)
    let diagonal: Vec<&RenderCommand> = dl
        .commands
        .iter()
        .filter(|c| {
            if let RenderCommand::DrawLine { x1, y1, x2, y2, .. } = c {
                let dx = (x2 - x1).abs();
                let dy = (y2 - y1).abs();
                dx > 1.0 && dy > 1.0
            } else {
                false
            }
        })
        .collect();
    assert_eq!(diagonal.len(), 1);

    if let RenderCommand::DrawLine { x1, y1, x2, y2, .. } = diagonal[0] {
        // Source note (C4) is lower on staff → larger y value
        // Target note (G5) is higher on staff → smaller y value
        assert!(
            *x1 < *x2,
            "Glissando x1 ({:.2}) should be left of x2 ({:.2})",
            x1,
            x2
        );
        assert!(
            *y1 > *y2,
            "C4 (y1={:.2}) should be below G5 (y2={:.2})",
            y1,
            y2
        );
    }
}

// ---- Cross-staff glissando ----

/// Harp writing: the gliss climbs from a bass-staff note to a note written in
/// the treble staff's own sequence, so the line must be resolved across the
/// two staves of the part rather than within one staff.
#[test]
fn test_cross_staff_glissando_ends_on_target_staff() {
    let json = r#"{
        "mnx": {"version": 1},
        "global": {"measures": [{"id": "m1", "time": {"count": 4, "unit": 4}}, {"id": "m2"}]},
        "parts": [{
            "id": "P1",
            "name": "Harp",
            "staves": 2,
            "measures": [
                {
                    "clefs": [
                        {"clef": {"sign": "G", "staffPosition": -2}, "staff": 1},
                        {"clef": {"sign": "F", "staffPosition": 2}, "staff": 2}
                    ],
                    "sequences": [
                        {"staff": 1, "content": [{"duration": {"base": "whole"}, "rest": {}}]},
                        {"staff": 2, "content": [
                            {"id": "gs", "duration": {"base": "whole"}, "notes": [{"pitch": {"step": "C", "octave": 3}}],
                             "_x": {"viritura": {"glissandos": [{"target": "ge", "style": "straight"}]}}}
                        ]}
                    ]
                },
                {
                    "sequences": [
                        {"staff": 1, "content": [
                            {"id": "ge", "duration": {"base": "quarter"}, "notes": [{"pitch": {"step": "C", "octave": 5}}]},
                            {"duration": {"base": "quarter"}, "rest": {}},
                            {"duration": {"base": "half"}, "rest": {}}
                        ]},
                        {"staff": 2, "content": [{"duration": {"base": "whole"}, "rest": {}}]}
                    ]
                }
            ]
        }]
    }"#;

    let score = parse_mnx(json).unwrap();
    let config = LayoutConfig::default();
    let dl = layout_score(&score, 0, &config);

    let gliss: Vec<(f64, f64)> = dl
        .commands
        .iter()
        .enumerate()
        .filter_map(|(index, command)| {
            let tagged = dl
                .element_ids
                .get(index)
                .and_then(Option::as_deref)
                .is_some_and(|id| id == "gliss/gs/ge");
            match command {
                RenderCommand::DrawLine { y1, y2, .. } if tagged => Some((*y1, *y2)),
                _ => None,
            }
        })
        .collect();
    assert_eq!(
        gliss.len(),
        1,
        "expected exactly one cross-staff glissando line"
    );

    let (start_y, end_y) = gliss[0];
    // The bass staff spans 4 spaces; reaching the treble staff means rising by
    // more than a staff height above the C3 notehead.
    assert!(
        start_y - end_y > 4.0 * config.sp,
        "glissando should climb from the bass staff onto the treble staff: \
         start_y={start_y:.2}, end_y={end_y:.2}"
    );
}

#[test]
fn test_glissando_element_id_tagged() {
    // Glissandos should be tagged with element IDs in the format "gliss/{src_event_id}/{target_event_id}"
    let json = r#"{
        "mnx": {"version": 1},
        "global": {"measures": [{"time": {"count": 4, "unit": 4}}]},
        "parts": [{"measures": [{
            "clefs": [{"clef": {"sign": "G", "staffPosition": -2}}],
            "sequences": [{"content": [
                {"id": "g1", "duration": {"base": "half"}, "notes": [{"pitch": {"step": "C", "octave": 4}}], "_x": {"viritura": {"glissandos": [{"target": "g2", "style": "straight"}]}}},
                {"id": "g2", "duration": {"base": "half"}, "notes": [{"pitch": {"step": "A", "octave": 5}}]}
            ]}]
        }]}]
    }"#;

    let score = parse_mnx(json).unwrap();
    let config = LayoutConfig::default();
    let dl = layout_score(&score, 0, &config);

    // Find diagonal line commands (glissando)
    let gliss_indices: Vec<usize> = dl
        .commands
        .iter()
        .enumerate()
        .filter(|(_, c)| {
            if let RenderCommand::DrawLine { x1, y1, x2, y2, .. } = c {
                let dx = (x2 - x1).abs();
                let dy = (y2 - y1).abs();
                dx > 1.0 && dy > 1.0
            } else {
                false
            }
        })
        .map(|(i, _)| i)
        .collect();
    assert_eq!(gliss_indices.len(), 1, "Expected 1 glissando line");

    let idx = gliss_indices[0];
    assert!(
        idx < dl.element_ids.len(),
        "element_ids should cover glissando command"
    );
    let id = dl.element_ids[idx]
        .as_deref()
        .expect("Glissando should have element ID");
    assert_eq!(
        id, "gliss/g1/g2",
        "Glissando element ID should be gliss/{{src}}/{{tgt}}"
    );
}

#[test]
fn test_glissando_wavy_all_segments_tagged() {
    // Wavy glissandos tile several wiggle glyphs; all share one element ID
    let json = r#"{
        "mnx": {"version": 1},
        "global": {"measures": [{"time": {"count": 4, "unit": 4}}]},
        "parts": [{"measures": [{
            "clefs": [{"clef": {"sign": "G", "staffPosition": -2}}],
            "sequences": [{"content": [
                {"id": "w1", "duration": {"base": "half"}, "notes": [{"pitch": {"step": "C", "octave": 4}}], "_x": {"viritura": {"glissandos": [{"target": "w2", "style": "wavy"}]}}},
                {"id": "w2", "duration": {"base": "half"}, "notes": [{"pitch": {"step": "A", "octave": 5}}]}
            ]}]
        }]}]
    }"#;

    let score = parse_mnx(json).unwrap();
    let config = LayoutConfig::default();
    let dl = layout_score(&score, 0, &config);

    // Collect all commands tagged with the glissando element ID
    let tagged: Vec<usize> = dl
        .element_ids
        .iter()
        .enumerate()
        .filter(|(_, id)| id.as_deref() == Some("gliss/w1/w2"))
        .map(|(i, _)| i)
        .collect();
    assert!(
        tagged.len() >= 2,
        "Wavy glissando should tag multiple segments, got {}",
        tagged.len()
    );

    // All tagged commands should be wiggleGlissando glyphs
    for &i in &tagged {
        assert!(
            matches!(
                dl.commands[i],
                RenderCommand::DrawGlyph {
                    codepoint: 0xEAAF,
                    ..
                }
            ),
            "All wavy glissando segments should be wiggleGlissando glyphs"
        );
    }
}

fn system_break_glissando_score() -> crate::model::Score {
    let filler =
        r#"{"duration": {"base": "quarter"}, "notes": [{"pitch": {"step": "E", "octave": 4}}]}"#;
    let staff_one_fill = [filler; 3].join(",");
    let json = format!(
        r#"{{
        "mnx": {{"version": 1}},
        "global": {{"measures": [{{"time": {{"count": 4, "unit": 4}}}}, {{}}]}},
        "parts": [{{
            "id": "P1",
            "name": "Harp",
            "staves": 2,
            "measures": [
                {{
                    "clefs": [
                        {{"clef": {{"sign": "G", "staffPosition": -2}}, "staff": 1}},
                        {{"clef": {{"sign": "F", "staffPosition": 2}}, "staff": 2}}
                    ],
                    "sequences": [
                        {{"staff": 1, "content": [{staff_one_fill},
                            {{"id": "high", "duration": {{"base": "quarter"}}, "notes": [{{"pitch": {{"step": "A", "octave": 5}}}}],
                             "_x": {{"viritura": {{"glissandos": [{{"target": "low", "style": "straight", "text": "gliss."}}]}}}}}}
                        ]}},
                        {{"staff": 2, "content": [{{"duration": {{"base": "whole"}}, "rest": {{}}}}]}}
                    ]
                }},
                {{
                    "sequences": [
                        {{"staff": 1, "content": [{{"duration": {{"base": "whole"}}, "rest": {{}}}}]}},
                        {{"staff": 2, "content": [
                            {{"id": "low", "duration": {{"base": "quarter"}}, "notes": [{{"pitch": {{"step": "A", "octave": 2}}}}]}},
                            {{"duration": {{"base": "quarter"}}, "rest": {{}}}},
                            {{"duration": {{"base": "half"}}, "rest": {{}}}}
                        ]}}
                    ]
                }}
            ]
        }}]
    }}"#
    );
    parse_mnx(&json).unwrap()
}

fn glissando_lines(dl: &DisplayList, id: &str) -> Vec<(f64, f64, f64, f64)> {
    tagged_glissando_commands(dl, id)
        .into_iter()
        .filter_map(|command| match command {
            RenderCommand::DrawLine { x1, y1, x2, y2, .. } => Some((*x1, *y1, *x2, *y2)),
            _ => None,
        })
        .collect()
}

#[test]
fn glissando_into_next_horizon_chunk_matches_unchunked_line() {
    let score = system_break_glissando_score();
    let galley = crate::layout::layout_with_mnx_scores(&score, &LayoutConfig::default(), 0);
    let chunked = crate::layout::layout_with_mnx_scores(
        &score,
        &LayoutConfig {
            horizon_chunk_width: Some(1.0),
            ..LayoutConfig::default()
        },
        0,
    );
    let expected = glissando_lines(&galley, "gliss/high/low");
    assert_eq!(expected.len(), 1);
    assert_eq!(glissando_lines(&chunked, "gliss/high/low"), expected);
}

#[test]
fn glissando_across_system_break_continues_on_next_system() {
    let score = system_break_glissando_score();
    let config = LayoutConfig {
        page_width: Some(400.0),
        ..LayoutConfig::default()
    };
    let dl = crate::layout::layout_with_mnx_scores(&score, &config, 0);
    let lines = glissando_lines(&dl, "gliss/high/low");
    assert_eq!(
        lines.len(),
        2,
        "expected outgoing and incoming halves: {lines:?}"
    );
    let (outgoing, incoming) = (lines[0], lines[1]);
    assert!(
        incoming.1 > outgoing.3 + 4.0 * config.sp,
        "the continuation belongs to the following system: {lines:?}"
    );
    assert!(
        incoming.2 < outgoing.0,
        "the continuation restarts at the left margin"
    );
    assert!(
        outgoing.3 > outgoing.1 && incoming.3 > incoming.1,
        "both halves keep the descending contour: {lines:?}"
    );
    for (x1, y1, x2, y2) in [outgoing, incoming] {
        assert!(
            (y2 - y1).abs() <= (x2 - x1).abs() + 1e-6,
            "short pieces beside the break stay legible diagonals: {lines:?}"
        );
    }
    let label_count = tagged_glissando_commands(&dl, "gliss/high/low")
        .into_iter()
        .filter(|command| matches!(command, RenderCommand::DrawRotatedText { .. }))
        .count();
    assert_eq!(label_count, 1, "only the outgoing half carries the label");
}
