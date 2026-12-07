// Auto-generated from tests.rs — test_signatures
// 2 test(s)

use crate::layout::config::LayoutConfig;
use crate::layout::measure::*;
use crate::layout::render_signatures::{key_signature_layout, render_key_signature};
use crate::layout::resolve::*;
use crate::layout::{compute_key_signature_positions, layout_full_score, layout_score};
use crate::model::*;
use crate::parse::parse_mnx;
use crate::render::smufl::smufl;
use crate::render::*;

fn key_boundary_document(explicit: bool, fifths: i32) -> serde_json::Value {
    let mut document = serde_json::json!({
        "mnx": {"version": 1},
        "global": {"measures": [
            {"id": "m0", "time": {"count": 4, "unit": 4}, "key": {"fifths": 2}},
            {"id": "m1", "key": {"fifths": fifths}}
        ]},
        "parts": [{"id": "p", "measures": [
            {"clefs": [{"clef": {"sign": "G", "staffPosition": -2}}],
             "sequences": [{"content": [
                 {"duration": {"base": "quarter"}, "notes": [{"pitch": {"step": "C", "octave": 5}}]},
                 {"duration": {"base": "quarter"}, "notes": [{"pitch": {"step": "D", "octave": 5}}]},
                 {"duration": {"base": "quarter"}, "notes": [{"pitch": {"step": "E", "octave": 5}}]},
                 {"duration": {"base": "quarter"}, "notes": [{"pitch": {"step": "G", "octave": 5}}]}
             ]}]},
            {"sequences": [{"content": [
                {"duration": {"base": "whole"}, "notes": [{"pitch": {"step": "C", "octave": 5}}]}
            ]}]}
        ]}],
        "layouts": [{"id": "L", "content": [
            {"type": "staff", "sources": [{"part": "p"}]}
        ]}],
        "scores": [{"name": "Score", "layout": "L", "_x": {"viritura": {
            "layoutBreaks": [{"measure": "m1", "kind": "system"}]
        }}}]
    });
    if explicit {
        document["scores"][0].as_object_mut().unwrap().remove("_x");
        document["scores"][0]["pages"] = serde_json::json!([{"systems": [
            {"measure": "m0"}, {"measure": "m1"}
        ]}]);
    }
    document
}

fn outgoing_key_glyphs(dl: &DisplayList, sp: f64) -> Vec<(u32, f64, f64)> {
    let first = dl
        .measure_bounds
        .iter()
        .find(|bound| bound.index == 0)
        .unwrap();
    let barline_x = first.x + first.width;
    let staff_end = dl
        .commands
        .iter()
        .filter_map(|command| match command {
            RenderCommand::DrawLine { x2, y1, y2, .. }
                if (*y1 - first.y).abs() < 0.01 && (*y2 - first.y).abs() < 0.01 =>
            {
                Some(*x2)
            }
            _ => None,
        })
        .fold(f64::NEG_INFINITY, f64::max);
    dl.commands
        .iter()
        .filter_map(|command| match command {
            RenderCommand::DrawGlyph {
                x, y, codepoint, ..
            } if matches!(
                *codepoint,
                smufl::ACCIDENTAL_SHARP | smufl::ACCIDENTAL_FLAT | smufl::ACCIDENTAL_NATURAL
            ) && *y >= first.y - sp
                && *y <= first.y + 5.0 * sp
                && *x > barline_x =>
            {
                let (left, _, width, _) = smufl::glyph_bbox(*codepoint);
                assert!(
                    *x + left * sp >= barline_x + 0.4 * sp,
                    "courtesy key must follow the system-end barline"
                );
                assert!(
                    *x + (left + width) * sp <= staff_end - 0.4 * sp,
                    "staff lines must extend past the courtesy key"
                );
                Some((*codepoint, *x, *y))
            }
            _ => None,
        })
        .collect()
}

#[test]
fn courtesy_key_after_multimeasure_rest_clears_its_double_barline() {
    use crate::layout::render_barlines::{barline_right_extent, BarlineKind};

    let document = serde_json::json!({
        "mnx": {"version": 1},
        "global": {"measures": [
            {"id": "m0", "key": {"fifths": -3}, "time": {"count": 4, "unit": 4}},
            {"id": "m1", "barline": {"type": "double"}},
            {"id": "m2", "key": {"fifths": -1}}
        ]},
        "parts": [{"id": "p", "measures": [
            {"clefs": [{"clef": {"sign": "G", "staffPosition": -2}}],
             "sequences": [{"content": [{"duration": {"base": "whole"}, "rest": {}}]}]},
            {"sequences": [{"content": [{"duration": {"base": "whole"}, "rest": {}}]}]},
            {"sequences": [{"content": [
                {"duration": {"base": "whole"}, "notes": [{"pitch": {"step": "C", "octave": 5}}]}
            ]}]}
        ]}],
        "layouts": [{"id": "L", "content": [
            {"type": "staff", "sources": [{"part": "p"}]}
        ]}],
        "scores": [{
            "name": "Solo",
            "layout": "L",
            "multimeasureRests": [{"start": "m0", "duration": 2}],
            "_x": {"viritura": {"layoutBreaks": [{"measure": "m2", "kind": "system"}]}}
        }]
    });
    let score = parse_mnx(&document.to_string()).unwrap();
    let config = LayoutConfig {
        page_width: Some(700.0),
        ..Default::default()
    };
    let dl = crate::layout::layout_with_mnx_scores_cached(&score, &config, 0, None);
    let first = dl
        .measure_bounds
        .iter()
        .find(|bound| bound.index == 0 && bound.system_index == 0)
        .expect("first system multi-measure rest");
    let barline_x = first.x + first.width;
    let sp = config.sp;
    let key_ink_left = dl
        .commands
        .iter()
        .filter_map(|command| match command {
            RenderCommand::DrawGlyph {
                x,
                y,
                size,
                codepoint,
                ..
            } if *codepoint == smufl::ACCIDENTAL_FLAT
                && *x > barline_x
                && *y >= first.y - sp
                && *y <= first.y + 5.0 * sp =>
            {
                let (left, _, _, _) = smufl::glyph_bbox(*codepoint);
                Some(x + left * size / 4.0)
            }
            _ => None,
        })
        .fold(f64::INFINITY, f64::min);
    assert!(key_ink_left.is_finite(), "courtesy flat must be rendered");
    let barline_right = barline_right_extent(&BarlineKind::Double, &config, 1.0) * sp;
    assert!(
        ((key_ink_left - barline_x - barline_right) - 0.5 * sp).abs() < 1e-6,
        "courtesy key should clear the actual double barline by 0.5sp"
    );
    let key_ink_right = key_ink_left + smufl::glyph_bbox(smufl::ACCIDENTAL_FLAT).2 * sp;
    assert!(
        (staff_end_x(&dl, first.y) - key_ink_right - 0.5 * sp).abs() < 1e-6,
        "staff tail after the courtesy key should remain 0.5sp"
    );
}

#[test]
fn courtesy_keys_clear_music_and_barlines_in_auto_and_authored_systems() {
    use crate::layout::layout_with_mnx_scores_cached;
    let bits = |dl: &DisplayList| {
        dl.to_binary()
            .iter()
            .map(|f| f.to_bits())
            .collect::<Vec<_>>()
    };
    for explicit in [false, true] {
        for (fifths, naturals, flats) in [(-3, 0, 3), (0, 2, 0), (2, 0, 0)] {
            let document = key_boundary_document(explicit, fifths);
            let mut score = parse_mnx(&document.to_string()).unwrap();
            let config = LayoutConfig {
                page_width: Some(700.0),
                ..Default::default()
            };
            let mut cache = crate::layout::cache::LayoutCache::new();
            let cold = layout_with_mnx_scores_cached(&score, &config, 0, None);
            assert!(cold
                .measure_bounds
                .iter()
                .any(|bound| bound.index == 1 && bound.system_index == 1));
            let glyphs = outgoing_key_glyphs(&cold, config.sp);
            assert_eq!(
                glyphs
                    .iter()
                    .filter(|g| g.0 == smufl::ACCIDENTAL_NATURAL)
                    .count(),
                naturals
            );
            assert_eq!(
                glyphs
                    .iter()
                    .filter(|g| g.0 == smufl::ACCIDENTAL_FLAT)
                    .count(),
                flats
            );
            let first = layout_with_mnx_scores_cached(&score, &config, 0, Some(&mut cache));
            let warm = layout_with_mnx_scores_cached(&score, &config, 0, Some(&mut cache));
            assert_eq!(bits(&cold), bits(&first));
            assert_eq!(bits(&cold), bits(&warm));
            score.global.measures[1].key.as_mut().unwrap().fifths = -1;
            let edited = layout_with_mnx_scores_cached(&score, &config, 0, Some(&mut cache));
            let edited_cold = layout_with_mnx_scores_cached(&score, &config, 0, None);
            assert_eq!(bits(&edited), bits(&edited_cold));
            assert_eq!(outgoing_key_glyphs(&edited, config.sp).len(), 1);
        }
    }
}

#[test]
fn percussion_keys_have_no_glyphs_hitboxes_or_prefix_reserve() {
    for explicit in [false, true] {
        let mut document = key_boundary_document(explicit, -3);
        document["parts"][0]["measures"][0]["clefs"][0]["clef"] =
            serde_json::json!({"sign": "P", "staffPosition": 0});
        for measure in document["parts"][0]["measures"].as_array_mut().unwrap() {
            measure["sequences"][0]["content"] = serde_json::json!([
                {"duration": {"base": "whole"}, "rest": {}}
            ]);
        }
        let score = parse_mnx(&document.to_string()).unwrap();
        let config = LayoutConfig {
            page_width: Some(700.0),
            ..Default::default()
        };
        let resolved = resolve_measures(&score, 0);
        let mut without_key = resolved[0].clone();
        without_key.active_key = KeySignature::default();
        without_key.prev_key = KeySignature::default();
        without_key.global.key = None;
        assert_eq!(
            layout_measure(&resolved[0], config.sp, 0.0, &config, None, &[], 1.0).prefix_width,
            layout_measure(&without_key, config.sp, 0.0, &config, None, &[], 1.0).prefix_width,
        );
        for dl in [
            layout_score(&score, 0, &config),
            layout_full_score(&score, &config),
            crate::layout::layout_with_mnx_scores_cached(&score, &config, 0, None),
        ] {
            assert!(!dl
                .element_bboxes
                .iter()
                .any(|bbox| bbox.element_id.ends_with("/key")));
            assert!(!dl.commands.iter().any(|command| matches!(command,
                RenderCommand::DrawGlyph { codepoint, .. }
                    if matches!(*codepoint, smufl::ACCIDENTAL_SHARP | smufl::ACCIDENTAL_FLAT | smufl::ACCIDENTAL_NATURAL)
            )));
        }
    }
    assert!(compute_key_signature_positions(7, ClefSign::P).is_empty());
}

#[test]
fn courtesy_keys_follow_written_keys_and_clear_a_simultaneous_clef_change() {
    for explicit in [false, true] {
        let mut document = key_boundary_document(explicit, -3);
        document["parts"][0]["transposition"] = serde_json::json!({
            "interval": {"halfSteps": 2, "staffDistance": 1}
        });
        document["scores"][0]["useWritten"] = serde_json::json!(true);
        document["parts"][0]["measures"][1]["clefs"] = serde_json::json!([
            {"clef": {"sign": "F", "staffPosition": 2}}
        ]);
        let score = parse_mnx(&document.to_string()).unwrap();
        let config = LayoutConfig {
            page_width: Some(700.0),
            ..Default::default()
        };
        let dl = crate::layout::layout_with_mnx_scores_cached(&score, &config, 0, None);
        let glyphs = outgoing_key_glyphs(&dl, config.sp);
        assert_eq!(
            glyphs
                .iter()
                .filter(|g| g.0 == smufl::ACCIDENTAL_NATURAL)
                .count(),
            0
        );
        assert_eq!(
            glyphs
                .iter()
                .filter(|g| g.0 == smufl::ACCIDENTAL_FLAT)
                .count(),
            1
        );
        let first = dl
            .measure_bounds
            .iter()
            .find(|bound| bound.index == 0)
            .unwrap();
        let key_left = glyphs
            .iter()
            .map(|glyph| glyph.1 + smufl::glyph_bbox(glyph.0).0 * config.sp)
            .fold(f64::INFINITY, f64::min);
        let clef_right = dl
            .commands
            .iter()
            .find_map(|command| match command {
                RenderCommand::DrawGlyph {
                    x,
                    y,
                    codepoint,
                    size,
                    ..
                } if *codepoint == smufl::F_CLEF && *y < first.y + 5.0 * config.sp => {
                    let (left, _, width, _) = smufl::glyph_bbox(*codepoint);
                    Some(*x + (left + width) * size / 4.0)
                }
                _ => None,
            })
            .expect("courtesy clef before the system-end barline");
        assert!(clef_right <= first.x + first.width);
        assert!(key_left > first.x + first.width);
        let expected_y = key_signature_layout(
            0.0,
            first.y,
            config.sp,
            &KeySignature {
                fifths: -1,
                ..Default::default()
            },
            &Clef::standard(ClefSign::F),
            Some(&KeySignature {
                fifths: 4,
                ..Default::default()
            }),
        );
        assert_eq!(
            glyphs.iter().map(|glyph| glyph.2).collect::<Vec<_>>(),
            expected_y
                .glyphs
                .iter()
                .map(|glyph| glyph.y)
                .collect::<Vec<_>>()
        );
    }
}

#[test]
fn courtesy_keys_render_in_legacy_part_grand_staff_and_full_score_layouts() {
    for staves in [1, 2] {
        let mut document = key_boundary_document(false, -3);
        if staves == 2 {
            document["parts"][0]["staves"] = serde_json::json!(2);
            for measure in document["parts"][0]["measures"].as_array_mut().unwrap() {
                let mut lower = measure["sequences"][0].clone();
                lower["staff"] = serde_json::json!(2);
                measure["sequences"].as_array_mut().unwrap().push(lower);
            }

            document["parts"][0]["measures"][0]["clefs"]
                .as_array_mut()
                .unwrap()
                .push(serde_json::json!({"staff": 2, "clef": {"sign": "F", "staffPosition": 2}}));
        }
        let score = parse_mnx(&document.to_string()).unwrap();
        let config = LayoutConfig {
            page_width: Some(300.0),
            page_margin_left: 0.0,
            page_margin_right: 0.0,
            ..Default::default()
        };
        for dl in [
            layout_score(&score, 0, &config),
            layout_full_score(&score, &config),
        ] {
            assert!(dl
                .measure_bounds
                .iter()
                .any(|bound| bound.index == 1 && bound.system_index == 1));
            let glyphs = outgoing_key_glyphs(&dl, config.sp);
            assert_eq!(
                glyphs
                    .iter()
                    .filter(|g| g.0 == smufl::ACCIDENTAL_NATURAL)
                    .count(),
                0
            );
            assert_eq!(
                glyphs
                    .iter()
                    .filter(|g| g.0 == smufl::ACCIDENTAL_FLAT)
                    .count(),
                3
            );
        }
    }
}

#[test]
fn courtesy_key_suffix_keeps_pitched_and_unpitched_beats_aligned() {
    for explicit in [false, true] {
        let mut document = key_boundary_document(explicit, -3);
        let mut percussion = document["parts"][0].clone();
        percussion["id"] = serde_json::json!("drums");
        percussion["measures"][0]["clefs"][0]["clef"] =
            serde_json::json!({"sign": "P", "staffPosition": 0});
        document["parts"].as_array_mut().unwrap().push(percussion);
        document["layouts"][0]["content"]
            .as_array_mut()
            .unwrap()
            .push(serde_json::json!({"type": "staff", "sources": [{"part": "drums"}]}));
        let score = parse_mnx(&document.to_string()).unwrap();
        let config = LayoutConfig {
            page_width: Some(700.0),
            ..Default::default()
        };
        let dl = crate::layout::layout_with_mnx_scores_cached(&score, &config, 0, None);
        let bounds: Vec<_> = dl
            .measure_bounds
            .iter()
            .filter(|bound| bound.index == 0)
            .collect();
        assert_eq!(bounds.len(), 2);
        for (pitched, unpitched) in bounds[0].beat_anchors.iter().zip(&bounds[1].beat_anchors) {
            assert!(
                (pitched.1 - unpitched.1).abs() < 0.01,
                "courtesy key must reserve the same rhythmic columns on every staff"
            );
        }
        assert_eq!(bounds[0].beat_anchors.len(), bounds[1].beat_anchors.len());
    }
}

/// A dense outgoing measure followed by a system that opens with a bass clef.
fn clef_boundary_document(explicit: bool, staves: u32) -> serde_json::Value {
    let mut document = key_boundary_document(explicit, 2);
    let sixteenths: Vec<_> = (0..16)
        .map(|_| {
            serde_json::json!({"duration": {"base": "16th"},
                "notes": [{"pitch": {"step": "B", "octave": 4}}]})
        })
        .collect();
    document["parts"][0]["measures"][0]["sequences"][0]["content"] = sixteenths.into();
    document["parts"][0]["measures"][1]["clefs"] =
        serde_json::json!([{"clef": {"sign": "F", "staffPosition": 2}}]);
    if staves == 2 {
        document["parts"][0]["staves"] = serde_json::json!(2);
        for measure in document["parts"][0]["measures"].as_array_mut().unwrap() {
            let mut lower = measure["sequences"][0].clone();
            lower["staff"] = serde_json::json!(2);
            measure["sequences"].as_array_mut().unwrap().push(lower);
        }
        document["parts"][0]["measures"][0]["clefs"]
            .as_array_mut()
            .unwrap()
            .push(serde_json::json!({"staff": 2, "clef": {"sign": "F", "staffPosition": 2}}));
    }
    document
}

/// Left ink edge of the courtesy bass clef before the first system's end
/// barline, and the right ink edge of that staff's outgoing noteheads.
fn courtesy_clef_and_music_edges(dl: &DisplayList, sp: f64) -> (f64, f64) {
    let first = dl
        .measure_bounds
        .iter()
        .find(|bound| bound.index == 0)
        .unwrap();
    let barline_x = first.x + first.width;
    let on_staff = |y: f64| y >= first.y - sp && y <= first.y + 5.0 * sp;
    let ink = |x: f64, codepoint: u32, size: f64| {
        let (left, _, width, _) = smufl::glyph_bbox(codepoint);
        (x + left * size / 4.0, x + (left + width) * size / 4.0)
    };
    let clef = dl
        .commands
        .iter()
        .find_map(|command| match command {
            RenderCommand::DrawGlyph {
                x,
                y,
                codepoint,
                size,
                ..
            } if *codepoint == smufl::F_CLEF
                && on_staff(*y)
                && *x > first.x + first.width / 2.0
                && *x < barline_x =>
            {
                Some(ink(*x, *codepoint, *size))
            }
            _ => None,
        })
        .expect("courtesy clef before the system-end barline");
    assert!(clef.1 <= barline_x, "courtesy clef precedes the barline");
    let music_right = dl
        .commands
        .iter()
        .filter_map(|command| match command {
            RenderCommand::DrawGlyph {
                x,
                y,
                codepoint,
                size,
                ..
            } if *codepoint == smufl::NOTEHEAD_BLACK && on_staff(*y) && *x < barline_x => {
                Some(ink(*x, *codepoint, *size).1)
            }
            _ => None,
        })
        .fold(f64::NEG_INFINITY, f64::max);
    (clef.0, music_right)
}

#[test]
fn courtesy_clefs_reserve_space_before_the_barline_in_every_layout_path() {
    let mnx_config = LayoutConfig {
        page_width: Some(700.0),
        ..Default::default()
    };
    let legacy_config = LayoutConfig {
        page_width: Some(300.0),
        page_margin_left: 0.0,
        page_margin_right: 0.0,
        ..Default::default()
    };
    let mut cases = Vec::new();
    for explicit in [false, true] {
        let score = parse_mnx(&clef_boundary_document(explicit, 1).to_string()).unwrap();
        cases.push((
            1,
            crate::layout::layout_with_mnx_scores_cached(&score, &mnx_config, 0, None),
        ));
    }
    for staves in [1, 2] {
        let score = parse_mnx(&clef_boundary_document(false, staves).to_string()).unwrap();
        cases.push((staves, layout_score(&score, 0, &legacy_config)));
        cases.push((staves, layout_full_score(&score, &legacy_config)));
    }
    let sp = mnx_config.sp;
    for (staves, dl) in cases {
        assert!(dl
            .measure_bounds
            .iter()
            .any(|bound| bound.index == 1 && bound.system_index == 1));
        let (clef_left, music_right) = courtesy_clef_and_music_edges(&dl, sp);
        assert!(
            music_right <= clef_left - 0.25 * sp,
            "outgoing music ({music_right}) must clear the courtesy clef ({clef_left})"
        );
        let bounds: Vec<_> = dl
            .measure_bounds
            .iter()
            .filter(|bound| bound.index == 0)
            .collect();
        assert_eq!(bounds.len(), staves as usize);
        if let [upper, lower] = bounds.as_slice() {
            assert_eq!(upper.beat_anchors.len(), lower.beat_anchors.len());
            for (upper, lower) in upper.beat_anchors.iter().zip(&lower.beat_anchors) {
                assert!(
                    (upper.1 - lower.1).abs() < 0.01,
                    "the clef slot is shared by every staff"
                );
            }
        }
    }
}

fn meter_boundary_document(explicit: bool, fifths: i32, count: u32) -> serde_json::Value {
    let mut document = key_boundary_document(explicit, fifths);
    document["global"]["measures"][1]["time"] = serde_json::json!({"count": count, "unit": 4});
    if count == 3 {
        document["parts"][0]["measures"][1]["sequences"][0]["content"] = serde_json::json!([
            {"duration": {"base": "half", "dots": 1}, "notes": [{"pitch": {"step": "C", "octave": 5}}]}
        ]);
    }
    document
}

/// Meter digits engraved after the first system's end barline.
fn courtesy_meter_glyphs(dl: &DisplayList, sp: f64) -> Vec<(u32, f64)> {
    let first = dl
        .measure_bounds
        .iter()
        .find(|bound| bound.index == 0)
        .unwrap();
    let barline_x = first.x + first.width;
    dl.commands
        .iter()
        .filter_map(|command| match command {
            RenderCommand::DrawGlyph {
                x, y, codepoint, ..
            } if (smufl::TIME_SIG_0..=smufl::TIME_SIG_9).contains(codepoint)
                && *y >= first.y - sp
                && *y <= first.y + 5.0 * sp
                && *x > barline_x =>
            {
                Some((*codepoint, *x))
            }
            _ => None,
        })
        .collect()
}

fn staff_end_x(dl: &DisplayList, staff_y: f64) -> f64 {
    dl.commands
        .iter()
        .filter_map(|command| match command {
            RenderCommand::DrawLine { x2, y1, y2, .. }
                if (*y1 - staff_y).abs() < 0.01 && (*y2 - staff_y).abs() < 0.01 =>
            {
                Some(*x2)
            }
            _ => None,
        })
        .fold(f64::NEG_INFINITY, f64::max)
}

#[test]
fn courtesy_meters_follow_the_barline_and_courtesy_key_in_every_layout_path() {
    use crate::layout::layout_with_mnx_scores_cached;
    let bits = |dl: &DisplayList| {
        dl.to_binary()
            .iter()
            .map(|f| f.to_bits())
            .collect::<Vec<_>>()
    };
    let mnx_config = LayoutConfig {
        page_width: Some(700.0),
        ..Default::default()
    };
    let legacy_config = LayoutConfig {
        page_width: Some(300.0),
        page_margin_left: 0.0,
        page_margin_right: 0.0,
        ..Default::default()
    };
    let mut cases = Vec::new();
    for explicit in [false, true] {
        let score = parse_mnx(&meter_boundary_document(explicit, -3, 3).to_string()).unwrap();
        let mut cache = crate::layout::cache::LayoutCache::new();
        let cold = layout_with_mnx_scores_cached(&score, &mnx_config, 0, None);
        let first = layout_with_mnx_scores_cached(&score, &mnx_config, 0, Some(&mut cache));
        let warm = layout_with_mnx_scores_cached(&score, &mnx_config, 0, Some(&mut cache));
        assert_eq!(bits(&cold), bits(&first));
        assert_eq!(bits(&cold), bits(&warm));
        cases.push(cold);
    }
    let score = parse_mnx(&meter_boundary_document(false, -3, 3).to_string()).unwrap();
    cases.push(layout_score(&score, 0, &legacy_config));
    cases.push(layout_full_score(&score, &legacy_config));

    for dl in cases {
        assert!(dl
            .measure_bounds
            .iter()
            .any(|bound| bound.index == 1 && bound.system_index == 1));
        let sp = mnx_config.sp;
        let meter = courtesy_meter_glyphs(&dl, sp);
        let mut digits: Vec<_> = meter.iter().map(|glyph| glyph.0).collect();
        digits.sort_unstable();
        assert_eq!(digits, vec![smufl::TIME_SIG_3, smufl::TIME_SIG_4]);
        let key = outgoing_key_glyphs(&dl, sp);
        assert_eq!(key.len(), 3, "courtesy key precedes the courtesy meter");
        let key_right = key
            .iter()
            .map(|glyph| {
                let (left, _, width, _) = smufl::glyph_bbox(glyph.0);
                glyph.1 + (left + width) * sp
            })
            .fold(f64::NEG_INFINITY, f64::max);
        let meter_left = meter
            .iter()
            .map(|glyph| glyph.1)
            .fold(f64::INFINITY, f64::min);
        let meter_right = meter
            .iter()
            .map(|glyph| {
                let (left, _, width, _) = smufl::glyph_bbox(glyph.0);
                glyph.1 + (left + width) * sp
            })
            .fold(f64::NEG_INFINITY, f64::max);
        assert!(meter_left >= key_right + 0.5 * sp);
        let first = dl
            .measure_bounds
            .iter()
            .find(|bound| bound.index == 0)
            .unwrap();
        assert!(meter_right <= staff_end_x(&dl, first.y) - 0.4 * sp);
    }
}

#[test]
fn courtesy_meters_appear_only_for_a_new_meter() {
    let config = LayoutConfig {
        page_width: Some(700.0),
        ..Default::default()
    };
    for explicit in [false, true] {
        let restated = parse_mnx(&meter_boundary_document(explicit, 2, 4).to_string()).unwrap();
        let dl = crate::layout::layout_with_mnx_scores_cached(&restated, &config, 0, None);
        assert!(courtesy_meter_glyphs(&dl, config.sp).is_empty());
        let first = dl
            .measure_bounds
            .iter()
            .find(|bound| bound.index == 0)
            .unwrap();
        assert!(
            (staff_end_x(&dl, first.y) - (first.x + first.width)).abs() < 0.5 * config.sp,
            "staff lines end at the barline when nothing is announced"
        );

        let changed = parse_mnx(&meter_boundary_document(explicit, 2, 3).to_string()).unwrap();
        let dl = crate::layout::layout_with_mnx_scores_cached(&changed, &config, 0, None);
        let first = dl
            .measure_bounds
            .iter()
            .find(|bound| bound.index == 0)
            .unwrap();
        let meter = courtesy_meter_glyphs(&dl, config.sp);
        assert_eq!(meter.len(), 2);
        assert!(outgoing_key_glyphs(&dl, config.sp).is_empty());
        for glyph in meter {
            assert!(glyph.1 >= first.x + first.width + 0.4 * config.sp);
        }
    }
}

#[test]
fn group_distributed_courtesy_meter_is_engraved_once_per_group() {
    let mut document = meter_boundary_document(false, 2, 3);
    document["parts"][0]["staves"] = serde_json::json!(2);
    for measure in document["parts"][0]["measures"].as_array_mut().unwrap() {
        let mut lower = measure["sequences"][0].clone();
        lower["staff"] = serde_json::json!(2);
        measure["sequences"].as_array_mut().unwrap().push(lower);
    }
    document["parts"][0]["measures"][0]["clefs"]
        .as_array_mut()
        .unwrap()
        .push(serde_json::json!({"staff": 2, "clef": {"sign": "F", "staffPosition": 2}}));
    let score = parse_mnx(&document.to_string()).unwrap();
    let mut config = LayoutConfig {
        page_width: Some(700.0),
        ..Default::default()
    };
    config.time_signature_settings.distribution = TimeSignatureDistribution::PerGroup;
    let dl = crate::layout::layout_with_mnx_scores_cached(&score, &config, 0, None);
    let first = dl
        .measure_bounds
        .iter()
        .find(|bound| bound.index == 0)
        .unwrap();
    let barline_x = first.x + first.width;
    let courtesy_digits = dl
        .commands
        .iter()
        .filter(|command| {
            matches!(command, RenderCommand::DrawGlyph { x, codepoint, .. }
                if (smufl::TIME_SIG_0..=smufl::TIME_SIG_9).contains(codepoint)
                    && *x > barline_x
                    && *x < barline_x + 6.0 * config.sp)
        })
        .count();
    assert_eq!(courtesy_digits, 2);
}

#[test]
fn test_key_signature_advance_is_relative_to_origin() {
    let key = KeySignature {
        fifths: 2,
        ..Default::default()
    };
    let mut at_zero = DisplayList::new(400.0, 200.0);
    let mut at_offset = DisplayList::new(400.0, 200.0);
    let zero_advance = render_key_signature(
        &mut at_zero,
        0.0,
        80.0,
        12.0,
        &key,
        &Clef::standard(ClefSign::G),
        None,
    );
    let offset_advance = render_key_signature(
        &mut at_offset,
        120.0,
        80.0,
        12.0,
        &key,
        &Clef::standard(ClefSign::G),
        None,
    );

    assert!((zero_advance - offset_advance).abs() < 1.0e-9);
}

#[test]
fn key_signature_accidentals_land_on_standard_line_and_space_centers() {
    let tenor = Clef {
        staff_position: 2,
        ..Clef::standard(ClefSign::C)
    };
    let cases = [
        (
            Clef::standard(ClefSign::G),
            [0.0, 3.0, -1.0, 2.0, 5.0, 1.0, 4.0],
            [4.0, 1.0, 5.0, 2.0, 6.0, 3.0, 7.0],
        ),
        (
            Clef::standard(ClefSign::F),
            [2.0, 5.0, 1.0, 4.0, 7.0, 3.0, 6.0],
            [6.0, 3.0, 7.0, 4.0, 8.0, 5.0, 2.0],
        ),
        (
            Clef::standard(ClefSign::C),
            [1.0, 4.0, 0.0, 3.0, 6.0, 2.0, 5.0],
            [5.0, 2.0, 6.0, 3.0, 7.0, 4.0, 8.0],
        ),
        // Tenor clef reads a third below alto; its sharps start low on F3.
        (
            tenor,
            [6.0, 2.0, 5.0, 1.0, 4.0, 0.0, 3.0],
            [3.0, 0.0, 4.0, 1.0, 5.0, 2.0, 6.0],
        ),
    ];

    for (clef, expected_sharps, expected_flats) in cases {
        for (fifths, expected) in [(7, expected_sharps), (-7, expected_flats)] {
            let key = KeySignature {
                fifths,
                ..Default::default()
            };
            let layout = key_signature_layout(0.0, 0.0, 2.0, &key, &clef, None);
            let positions: Vec<_> = layout.glyphs.iter().map(|glyph| glyph.y).collect();
            assert_eq!(positions, expected);
        }
    }
}

#[test]
fn key_signature_extreme_clef_positions_fold_in_constant_time() {
    let key = KeySignature {
        fifths: 7,
        ..Default::default()
    };
    for (staff_position, expected) in [
        (i32::MIN, [3.0, 6.0, 2.0, 5.0, 8.0, 4.0, 7.0]),
        (i32::MAX, [0.0, 3.0, -1.0, 2.0, 5.0, 1.0, 4.0]),
    ] {
        let clef = Clef {
            staff_position,
            ..Clef::standard(ClefSign::C)
        };
        let layout = key_signature_layout(0.0, 0.0, 2.0, &key, &clef, None);
        assert_eq!(
            layout
                .glyphs
                .iter()
                .map(|glyph| glyph.y)
                .collect::<Vec<_>>(),
            expected
        );
    }
}

#[test]
fn sticky_key_positions_match_scaled_signature_engraving() {
    for clef_sign in [ClefSign::G, ClefSign::F, ClefSign::C] {
        for fifths in -7..=7 {
            let key = KeySignature {
                fifths,
                ..Default::default()
            };
            let layout =
                key_signature_layout(80.0, 100.0, 12.0, &key, &Clef::standard(clef_sign), None);
            let expected: Vec<_> = layout
                .glyphs
                .iter()
                .map(|glyph| (glyph.y - 100.0) / 12.0)
                .collect();
            assert_eq!(compute_key_signature_positions(fifths, clef_sign), expected);
        }
    }
}

#[test]
fn extended_key_signatures_render_double_and_triple_accidentals() {
    let sharp_nine = key_signature_layout(
        0.0,
        0.0,
        2.0,
        &KeySignature {
            fifths: 9,
            ..Default::default()
        },
        &Clef::standard(ClefSign::G),
        None,
    );
    assert_eq!(sharp_nine.glyphs.len(), 7);
    assert_eq!(
        sharp_nine
            .glyphs
            .iter()
            .map(|glyph| glyph.codepoint)
            .collect::<Vec<_>>(),
        vec![
            smufl::ACCIDENTAL_DOUBLE_SHARP,
            smufl::ACCIDENTAL_DOUBLE_SHARP,
            smufl::ACCIDENTAL_SHARP,
            smufl::ACCIDENTAL_SHARP,
            smufl::ACCIDENTAL_SHARP,
            smufl::ACCIDENTAL_SHARP,
            smufl::ACCIDENTAL_SHARP,
        ]
    );

    let sharp_fifteen = key_signature_layout(
        0.0,
        0.0,
        2.0,
        &KeySignature {
            fifths: 15,
            ..Default::default()
        },
        &Clef::standard(ClefSign::G),
        None,
    );
    assert_eq!(
        sharp_fifteen.glyphs[0].codepoint,
        smufl::ACCIDENTAL_TRIPLE_SHARP
    );
    assert!(sharp_fifteen.glyphs[1..]
        .iter()
        .all(|glyph| glyph.codepoint == smufl::ACCIDENTAL_DOUBLE_SHARP));
}

#[test]
fn test_time_signature_changes() {
    // Three measures: 4/4, inherit 4/4, then change to 2/4
    let json = r#"{
        "mnx": {"version": 1},
        "global": {"measures": [
            {"time": {"count": 4, "unit": 4}},
            {},
            {"time": {"count": 2, "unit": 4}}
        ]},
        "parts": [{"measures": [
            {
                "clefs": [{"clef": {"sign": "G", "staffPosition": -2}}],
                "sequences": [{"content": [
                    {"duration": {"base": "quarter"}, "notes": [{"pitch": {"step": "C", "octave": 5}}]},
                    {"duration": {"base": "quarter"}, "notes": [{"pitch": {"step": "D", "octave": 5}}]},
                    {"duration": {"base": "quarter"}, "notes": [{"pitch": {"step": "E", "octave": 5}}]},
                    {"duration": {"base": "quarter"}, "notes": [{"pitch": {"step": "F", "octave": 5}}]}
                ]}]
            },
            {
                "sequences": [{"content": [
                    {"duration": {"base": "quarter"}, "notes": [{"pitch": {"step": "C", "octave": 5}}]},
                    {"duration": {"base": "quarter"}, "notes": [{"pitch": {"step": "D", "octave": 5}}]},
                    {"duration": {"base": "quarter"}, "notes": [{"pitch": {"step": "E", "octave": 5}}]},
                    {"duration": {"base": "quarter"}, "notes": [{"pitch": {"step": "F", "octave": 5}}]}
                ]}]
            },
            {
                "sequences": [{"content": [
                    {"duration": {"base": "quarter"}, "notes": [{"pitch": {"step": "B", "octave": 4}}]},
                    {"duration": {"base": "quarter"}, "notes": [{"pitch": {"step": "D", "octave": 5}}]}
                ]}]
            }
        ]}]
    }"#;

    let score = parse_mnx(json).unwrap();
    let config = LayoutConfig::default();
    let sp = config.sp;

    // Verify resolve_measures inherits time correctly
    let resolved = resolve_measures(&score, 0);
    assert_eq!(resolved.len(), 3);
    assert!(
        resolved[0].global.time.is_some(),
        "Measure 0 should have explicit time"
    );
    assert!(
        resolved[1].global.time.is_none(),
        "Measure 1 should NOT have explicit time"
    );
    assert!(
        resolved[2].global.time.is_some(),
        "Measure 2 should have explicit time"
    );
    assert_eq!(
        resolved[0].active_time,
        TimeSignature {
            count: 4,
            unit: 4,
            display: None,
            beat_structure: None,
            grouping_display: None,
        }
    );
    assert_eq!(
        resolved[1].active_time,
        TimeSignature {
            count: 4,
            unit: 4,
            display: None,
            beat_structure: None,
            grouping_display: None,
        }
    );
    assert_eq!(
        resolved[2].active_time,
        TimeSignature {
            count: 2,
            unit: 4,
            display: None,
            beat_structure: None,
            grouping_display: None,
        }
    );

    // Layout and render
    let dl = layout_score(&score, 0, &config);

    // Collect all time-sig digit glyphs (SMuFL 0xE080..0xE089)
    let ts_glyphs: Vec<(f64, f64, u32)> = dl
        .commands
        .iter()
        .filter_map(|cmd| match cmd {
            RenderCommand::DrawGlyph {
                x, y, codepoint, ..
            } if (0xE080..=0xE089).contains(codepoint) => Some((*x, *y, *codepoint)),
            _ => None,
        })
        .collect();

    // Expect 4 time sig digit glyphs: "4","4" for measure 0 and "2","4" for measure 2
    assert_eq!(
        ts_glyphs.len(),
        4,
        "Expected 4 time sig digit glyphs (two per time sig), got {}: {:?}",
        ts_glyphs.len(),
        ts_glyphs
    );

    // First two glyphs: 4/4 (digit 4 = 0xE084)
    assert_eq!(
        ts_glyphs[0].2,
        smufl::TIME_SIG_4,
        "First time sig numerator should be 4"
    );
    assert_eq!(
        ts_glyphs[1].2,
        smufl::TIME_SIG_4,
        "First time sig denominator should be 4"
    );

    // Last two glyphs: 2/4 (digit 2 = 0xE082, digit 4 = 0xE084)
    assert_eq!(
        ts_glyphs[2].2,
        smufl::TIME_SIG_2,
        "Second time sig numerator should be 2"
    );
    assert_eq!(
        ts_glyphs[3].2,
        smufl::TIME_SIG_4,
        "Second time sig denominator should be 4"
    );

    // The 2/4 time sig glyphs should be to the right of the 4/4 ones
    assert!(
        ts_glyphs[2].0 > ts_glyphs[0].0,
        "2/4 time sig should be to the right of 4/4 time sig"
    );

    // Verify measure widths: measure 2 (2/4) should be narrower than measure 0 (4/4)
    let margin_left = config.margin_left * sp;
    let mut x_cursor = margin_left;
    let mut measure_widths = Vec::new();
    for rm in &resolved {
        let ml = layout_measure(rm, sp, x_cursor, &config, None, &[], 1.0);
        measure_widths.push(ml.width);
        x_cursor += ml.width;
    }
    assert!(
        measure_widths[2] < measure_widths[0],
        "2/4 measure ({:.1}) should be narrower than 4/4 measure ({:.1})",
        measure_widths[2],
        measure_widths[0]
    );
}

#[test]
fn test_beat_structure_inherits_with_time_signature() {
    let json = r#"{
        "mnx": {"version": 1},
        "global": {"measures": [
            {"time": {
                "count": 9,
                "unit": 8,
                "_x": {"viritura": {"beatStructure": [2, 3, 2, 2]}}
            }},
            {}
        ]},
        "parts": [{"measures": [
            {"sequences": [{"content": []}]},
            {"sequences": [{"content": []}]}
        ]}]
    }"#;

    let score = parse_mnx(json).unwrap();
    let resolved = resolve_measures(&score, 0);
    assert_eq!(
        resolved[1].active_time.beat_structure,
        Some(vec![2, 3, 2, 2])
    );
}

#[test]
fn first_onset_accidental_padding_does_not_shift_time_signature() {
    let plain = r#"{
        "mnx": {"version": 1},
        "support": {"useAccidentalDisplay": true},
        "global": {"measures": [{"time": {"count": 5, "unit": 4}}]},
        "parts": [{"measures": [{
            "clefs": [{"clef": {"sign": "G", "staffPosition": -2}}],
            "sequences": [{"content": [{
                "duration": {"base": "whole"},
                "notes": [{"pitch": {"step": "C", "octave": 5}}]
            }]}]
        }]}]
    }"#;
    let accidental = r#"{
        "mnx": {"version": 1},
        "support": {"useAccidentalDisplay": true},
        "global": {"measures": [{"time": {"count": 5, "unit": 4}}]},
        "parts": [{"measures": [{
            "clefs": [{"clef": {"sign": "G", "staffPosition": -2}}],
            "sequences": [{"content": [{
                "duration": {"base": "whole"},
                "notes": [{
                    "pitch": {"step": "C", "octave": 5, "alter": -2},
                    "accidentalDisplay": {"show": true, "force": true}
                }]
            }]}]
        }]}]
    }"#;
    let time_signature_x = |json: &str| {
        let display = layout_score(&parse_mnx(json).unwrap(), 0, &LayoutConfig::default());
        display
            .commands
            .iter()
            .filter_map(|command| match command {
                RenderCommand::DrawGlyph { x, codepoint, .. }
                    if *codepoint == smufl::time_sig_digit(5) =>
                {
                    Some(*x)
                }
                _ => None,
            })
            .next()
            .expect("5/4 numerator should be rendered")
    };

    let plain_x = time_signature_x(plain);
    let accidental_x = time_signature_x(accidental);
    assert!(
        (plain_x - accidental_x).abs() < 0.01,
        "first-onset accidental padding must follow the time-signature slot: plain x={plain_x:.2}, accidental x={accidental_x:.2}"
    );
}

#[test]
fn full_score_aligns_time_signatures_before_different_first_onset_extents() {
    let json = r#"{
        "mnx": {"version": 1},
        "support": {"useAccidentalDisplay": true},
        "global": {"measures": [{"time": {"count": 5, "unit": 4}}]},
        "parts": [
            {"measures": [{
                "clefs": [{"clef": {"sign": "G", "staffPosition": -2}}],
                "sequences": [{"content": [{
                    "id": "plain-onset",
                    "duration": {"base": "whole"},
                    "notes": [{"pitch": {"step": "C", "octave": 5}}]
                }]}]
            }]},
            {"measures": [{
                "clefs": [{"clef": {"sign": "F", "staffPosition": 2}}],
                "sequences": [{"content": [{
                    "id": "altered-onset",
                    "duration": {"base": "whole"},
                    "notes": [{
                        "pitch": {"step": "C", "octave": 3, "alter": -2},
                        "accidentalDisplay": {"show": true, "force": true}
                    }]
                }]}]
            }]}
        ]
    }"#;
    let display = layout_full_score(&parse_mnx(json).unwrap(), &LayoutConfig::default());
    let numerator_x: Vec<f64> = display
        .commands
        .iter()
        .filter_map(|command| match command {
            RenderCommand::DrawGlyph { x, codepoint, .. }
                if *codepoint == smufl::time_sig_digit(5) =>
            {
                Some(*x)
            }
            _ => None,
        })
        .collect();
    assert_eq!(numerator_x.len(), 2, "5/4 should render once on each staff");
    assert!(
        (numerator_x[0] - numerator_x[1]).abs() < 0.01,
        "system-aligned time signatures must share x: {:?}",
        numerator_x
    );

    let signature_right = display
        .commands
        .iter()
        .filter_map(|command| match command {
            RenderCommand::DrawGlyph {
                x, size, codepoint, ..
            } if (0xE080..=0xE089).contains(codepoint) => {
                let (bbox_x, _, bbox_width, _) = smufl::glyph_bbox(*codepoint);
                Some(x + (bbox_x + bbox_width) * size / 4.0)
            }
            _ => None,
        })
        .max_by(f64::total_cmp)
        .expect("time signature should render digit ink");
    let onset_ink: Vec<_> = display
        .element_shapes
        .iter()
        .filter(|shape| matches!(shape.kind, ElementKind::Notehead | ElementKind::Accidental))
        .filter_map(|shape| {
            shape
                .bbox(&display.commands)
                .map(|bbox| (shape.kind, bbox.x))
        })
        .collect();
    assert_eq!(
        onset_ink
            .iter()
            .filter(|(kind, _)| *kind == ElementKind::Notehead)
            .count(),
        2,
        "both staves should publish first-onset notehead ink"
    );
    assert_eq!(
        onset_ink
            .iter()
            .filter(|(kind, _)| *kind == ElementKind::Accidental)
            .count(),
        1,
        "the altered staff should publish accidental ink"
    );
    for (kind, onset_x) in onset_ink {
        assert!(
            onset_x > signature_right,
            "{kind:?} at {onset_x:.2} must clear signature ink ending at {signature_right:.2}"
        );
    }
}

#[test]
fn senza_misura_spaces_content_without_changing_the_following_meter() {
    let json = r#"{
        "mnx": {"version": 1},
        "global": {"measures": [
            {"time": {"count": 2, "unit": 4}},
            {"time": {"count": 2, "unit": 4}, "_x": {"viritura": {"senzaMisura": true}}},
            {}
        ]},
        "parts": [{"measures": [
            {"sequences": [{"content": [{"duration": {"base": "half"}, "rest": {}}]}]},
            {"sequences": [{"content": [
                {"id": "cadenza-1", "duration": {"base": "quarter"}, "notes": [{"pitch": {"step": "C", "octave": 5}}]},
                {"id": "cadenza-2", "duration": {"base": "quarter"}, "notes": [{"pitch": {"step": "D", "octave": 5}}]},
                {"id": "cadenza-3", "duration": {"base": "quarter"}, "notes": [{"pitch": {"step": "E", "octave": 5}}]},
                {"id": "cadenza-4", "duration": {"base": "quarter"}, "notes": [{"pitch": {"step": "F", "octave": 5}}]}
            ]}]},
            {"sequences": [{"content": [{"duration": {"base": "half"}, "rest": {}}]}]}
        ]}]
    }"#;

    let mut score = parse_mnx(json).unwrap();
    crate::reconcile::reconcile_score(&mut score);
    let resolved = resolve_measures(&score, 0);
    assert_eq!(resolved[2].active_time.count, 2);
    assert_eq!(resolved[2].active_time.unit, 4);
    assert_eq!(
        resolved[1].part.sequences[0].content.len(),
        4,
        "reconciliation must not alter written senza-misura content"
    );

    let display = layout_score(&score, 0, &LayoutConfig::default());
    assert!(
        display
            .element_bboxes
            .iter()
            .any(|bbox| bbox.element_id.ends_with("cadenza-4")),
        "senza misura must lay out content beyond the inherited meter"
    );
    let following = display
        .measure_bounds
        .iter()
        .find(|bound| bound.index == 2)
        .expect("following measure should have bounds");
    assert_eq!(
        following.total_beats, 2.0,
        "senza-misura display applies only to the measure that declares it"
    );
}

#[test]
fn hidden_senza_misura_reserves_no_prefix_or_glyph() {
    let ts = TimeSignature {
        count: 2,
        unit: 4,
        display: Some(TimeSignatureDisplay::SenzaMisura),
        beat_structure: None,
        grouping_display: None,
    };
    let settings = TimeSignatureSettings {
        senza_misura: SenzaMisuraDisplay::Hidden,
        ..TimeSignatureSettings::default()
    };
    let layout = time_signature_layout(settings, &ts, 0.0, 0.0, 4.0, 1.0, None);

    assert!(layout.glyphs.is_empty());
    assert_eq!(layout.width, 0.0);
    assert_eq!(prefix_reserve(settings, &ts, 1.0, None), 0.0);
}

#[test]
fn beethoven_cadenza_uses_one_measure_for_the_full_oboe_line() {
    let json = include_str!("../../../../../mnx/scores/beethoven-symphony-5-movement-1.mnx");
    let mut score = parse_mnx(json).unwrap();
    let cadenza_index = score
        .global
        .measures
        .iter()
        .position(|measure| {
            measure
                .time
                .as_ref()
                .is_some_and(|time| time.display == Some(TimeSignatureDisplay::SenzaMisura))
        })
        .expect("Beethoven fixture should have a declared senza-misura cadenza");
    let cadenza_lengths: Vec<Vec<usize>> = score
        .parts
        .iter()
        .map(|part| {
            part.measures[cadenza_index]
                .sequences
                .iter()
                .map(|sequence| sequence.content.len())
                .collect()
        })
        .collect();
    crate::reconcile::reconcile_score(&mut score);
    assert!(
        score
            .parts
            .iter()
            .zip(&cadenza_lengths)
            .all(|(part, lengths)| {
                part.measures[cadenza_index]
                    .sequences
                    .iter()
                    .map(|sequence| sequence.content.len())
                    .eq(lengths.iter().copied())
            }),
        "WASM reconciliation must not generate an empty slot in the cadenza"
    );
    let display =
        crate::layout::mnx_layout::layout_with_mnx_scores(&score, &LayoutConfig::default(), 0);
    let cadenza_bounds: Vec<_> = display
        .measure_bounds
        .iter()
        .filter(|bound| bound.index == cadenza_index && bound.part_index == 2)
        .collect();
    assert_eq!(
        cadenza_bounds.len(),
        1,
        "oboe cadenza must have one measure bound"
    );
    let cadenza_bound = cadenza_bounds[0];
    assert_eq!(
        cadenza_bound.total_beats, 9.0,
        "oboe cadenza bounds must span all written events"
    );
    let final_oboe_note = display
        .element_bboxes
        .iter()
        .find(|bbox| {
            bbox.element_id
                .ends_with("019fd344-0a22-77f0-a2d5-9b46986c20b1")
        })
        .expect("oboe cadenza fermata note should render");
    let beat_two_x = cadenza_bound
        .beat_anchors
        .iter()
        .find(|(beat, _)| (*beat - 2.0).abs() < 0.001)
        .map(|(_, x)| *x)
        .expect("cadenza should expose its inherited-meter beat-two anchor");

    assert!(
        final_oboe_note.bbox.x > beat_two_x,
        "the oboe line must continue past the nominal 2/4 boundary"
    );
    assert!(
        final_oboe_note.bbox.x + final_oboe_note.bbox.width
            <= cadenza_bound.x + cadenza_bound.width,
        "the cadenza's final oboe note must remain inside measure 269"
    );
}

#[test]
fn test_clef_changes_mid_measure() {
    let json = std::fs::read_to_string(
        std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .parent()
            .unwrap()
            .parent()
            .unwrap()
            .join("mnx/fixtures/notation/clef-changes.mnx"),
    )
    .expect("clef-changes.mnx should exist");

    let score = parse_mnx(&json).expect("should parse");
    let config = LayoutConfig::default();
    let dl = layout_score(&score, 0, &config);

    // Should have at least the basic render commands (staff lines, clef, notes)
    assert!(
        dl.commands.len() > 10,
        "expected many render commands, got {}",
        dl.commands.len()
    );

    // Find the change clef glyph (regular F clef rendered at 2/3 size)
    let change_size = 4.0 * config.sp * 2.0 / 3.0;
    let change_clef_cmds: Vec<_> = dl
        .commands
        .iter()
        .filter(|cmd| {
            if let RenderCommand::DrawGlyph {
                codepoint, size, ..
            } = cmd
            {
                *codepoint == smufl::F_CLEF && (*size - change_size).abs() < 0.01
            } else {
                false
            }
        })
        .collect();

    assert_eq!(
        change_clef_cmds.len(),
        1,
        "expected exactly 1 F clef change glyph (at 2/3 size), found {}",
        change_clef_cmds.len()
    );

    // Verify the initial G clef is rendered at full size
    let initial_clef_cmds: Vec<_> = dl
        .commands
        .iter()
        .filter(|cmd| {
            if let RenderCommand::DrawGlyph {
                codepoint, size, ..
            } = cmd
            {
                *codepoint == smufl::G_CLEF && (*size - 4.0 * config.sp).abs() < 0.01
            } else {
                false
            }
        })
        .collect();

    assert_eq!(
        initial_clef_cmds.len(),
        1,
        "expected exactly 1 initial G clef glyph, found {}",
        initial_clef_cmds.len()
    );

    // Verify 4 noteheads are rendered (C4, G3, E3, C3)
    let notehead_cmds: Vec<_> = dl
        .commands
        .iter()
        .filter(|cmd| {
            if let RenderCommand::DrawGlyph { codepoint, .. } = cmd {
                *codepoint == smufl::NOTEHEAD_BLACK
            } else {
                false
            }
        })
        .collect();

    assert_eq!(
        notehead_cmds.len(),
        4,
        "expected 4 noteheads, found {}",
        notehead_cmds.len()
    );

    // Verify the change clef x is between event 2 and event 3
    // (between the 2nd and 3rd noteheads)
    let mut notehead_xs: Vec<f64> = dl
        .commands
        .iter()
        .filter_map(|cmd| {
            if let RenderCommand::DrawGlyph { codepoint, x, .. } = cmd {
                if *codepoint == smufl::NOTEHEAD_BLACK {
                    Some(*x)
                } else {
                    None
                }
            } else {
                None
            }
        })
        .collect();
    notehead_xs.sort_by(|a, b| a.partial_cmp(b).unwrap());

    let change_clef_x = if let RenderCommand::DrawGlyph { x, .. } = change_clef_cmds[0] {
        *x
    } else {
        panic!("expected DrawGlyph");
    };

    assert!(
        change_clef_x > notehead_xs[1],
        "change clef x ({:.1}) should be after 2nd note x ({:.1})",
        change_clef_x,
        notehead_xs[1]
    );
    assert!(
        change_clef_x < notehead_xs[2],
        "change clef x ({:.1}) should be before 3rd note x ({:.1})",
        change_clef_x,
        notehead_xs[2]
    );
}

#[test]
fn test_clef_change_at_start_of_non_first_measure() {
    let json = r#"{
        "mnx": {"version": 1},
        "global": {"measures": [
            {"time": {"count": 4, "unit": 4}},
            {"time": {"count": 4, "unit": 4}}
        ]},
        "parts": [{"measures": [
            {
                "clefs": [{"clef": {"sign": "G", "staffPosition": -2}}],
                "sequences": [{"content": [
                    {"duration": {"base": "whole"}, "notes": [{"pitch": {"step": "C", "octave": 5}}]}
                ]}]
            },
            {
                "clefs": [{"clef": {"sign": "F", "staffPosition": 2}}],
                "sequences": [{"content": [
                    {"duration": {"base": "whole"}, "notes": [{"pitch": {"step": "C", "octave": 3}}]}
                ]}]
            }
        ]}]
    }"#;

    let score = parse_mnx(json).unwrap();
    let config = LayoutConfig::default();
    let dl = layout_score(&score, 0, &config);

    let initial_g_clefs: Vec<f64> = dl
        .commands
        .iter()
        .filter_map(|cmd| {
            if let RenderCommand::DrawGlyph {
                x, codepoint, size, ..
            } = cmd
            {
                if *codepoint == smufl::G_CLEF && (*size - 4.0 * config.sp).abs() < 0.01 {
                    return Some(*x);
                }
            }
            None
        })
        .collect();
    assert_eq!(
        initial_g_clefs.len(),
        1,
        "expected 1 initial full-size G clef, found {}",
        initial_g_clefs.len()
    );

    let start_change_f_clefs: Vec<f64> = dl
        .commands
        .iter()
        .filter_map(|cmd| {
            if let RenderCommand::DrawGlyph {
                x, codepoint, size, ..
            } = cmd
            {
                // At start of non-first measure (same system), clef is rendered at 2/3
                // change-clef size per engraving convention (courtesy clef before barline).
                let change_size = 4.0 * config.sp * 2.0 / 3.0;
                if *codepoint == smufl::F_CLEF && (*size - change_size).abs() < 0.01 {
                    return Some(*x);
                }
            }
            None
        })
        .collect();
    assert_eq!(
        start_change_f_clefs.len(),
        1,
        "expected 1 start-of-measure change-size F clef, found {}",
        start_change_f_clefs.len()
    );

    assert!(
        start_change_f_clefs[0] > initial_g_clefs[0],
        "start-of-measure change clef should appear after initial clef"
    );
}

#[test]
fn test_start_of_measure_clef_change_is_before_the_barline() {
    // Standard engraving practice: a clef change that takes effect at the start
    // of a (mid-system) measure is engraved BEFORE the preceding barline, not
    // after it. Two whole-note measures on one system; measure 1 changes to bass
    // clef. The 2/3-size change clef must sit to the LEFT of the measure-1 start
    // barline.
    let json = r#"{
        "mnx": {"version": 1},
        "global": {"measures": [
            {"time": {"count": 4, "unit": 4}},
            {}
        ]},
        "parts": [{"measures": [
            {
                "clefs": [{"clef": {"sign": "G", "staffPosition": -2}}],
                "sequences": [{"content": [
                    {"duration": {"base": "whole"}, "notes": [{"pitch": {"step": "C", "octave": 5}}]}
                ]}]
            },
            {
                "clefs": [{"clef": {"sign": "F", "staffPosition": 2}}],
                "sequences": [{"content": [
                    {"duration": {"base": "whole"}, "notes": [{"pitch": {"step": "C", "octave": 3}}]}
                ]}]
            }
        ]}]
    }"#;

    let score = parse_mnx(json).unwrap();
    let config = LayoutConfig::default();
    let dl = layout_score(&score, 0, &config);

    // The 2/3-size change F clef for the measure-1 clef change.
    let change_size = 4.0 * config.sp * 2.0 / 3.0;
    let change_clef_x = dl
        .commands
        .iter()
        .find_map(|cmd| {
            if let RenderCommand::DrawGlyph {
                x, codepoint, size, ..
            } = cmd
            {
                if *codepoint == smufl::F_CLEF && (*size - change_size).abs() < 0.01 {
                    return Some(*x);
                }
            }
            None
        })
        .expect("expected a 2/3-size change F clef");

    // The measure-1 start barline (tagged "m1/barline"): a vertical DrawLine.
    let barline_x = dl
        .element_ids
        .iter()
        .enumerate()
        .filter(|(_, id)| id.as_deref() == Some("m1/barline"))
        .find_map(|(i, _)| {
            if let RenderCommand::DrawLine { x1, y1, y2, .. } = &dl.commands[i] {
                // Vertical line (barline), not a horizontal staff line.
                if (y1 - y2).abs() > config.sp {
                    return Some(*x1);
                }
            }
            None
        })
        .expect("expected a vertical barline tagged m1/barline");

    assert!(
        change_clef_x < barline_x,
        "start-of-measure clef change should render BEFORE the barline: \
         clef x={change_clef_x:.1}, barline x={barline_x:.1}"
    );
}

#[test]
fn test_start_of_measure_clef_change_clears_double_barline() {
    // When the preceding barline is a DOUBLE barline (two strokes that straddle
    // the anchor x), the change clef must clear the barline's LEFTMOST stroke,
    // not just its center — otherwise the clef visually collides with the left
    // line of the double bar. Regression for that overlap.
    let json = r#"{
        "mnx": {"version": 1},
        "global": {"measures": [
            {"time": {"count": 4, "unit": 4}, "barline": {"type": "double"}},
            {}
        ]},
        "parts": [{"measures": [
            {
                "clefs": [{"clef": {"sign": "G", "staffPosition": -2}}],
                "sequences": [{"content": [
                    {"duration": {"base": "whole"}, "notes": [{"pitch": {"step": "C", "octave": 5}}]}
                ]}]
            },
            {
                "clefs": [{"clef": {"sign": "F", "staffPosition": 2}}],
                "sequences": [{"content": [
                    {"duration": {"base": "whole"}, "notes": [{"pitch": {"step": "C", "octave": 3}}]}
                ]}]
            }
        ]}]
    }"#;

    let score = parse_mnx(json).unwrap();
    let config = LayoutConfig::default();
    let dl = layout_score(&score, 0, &config);
    let sp = config.sp;

    // The 2/3-size change F clef.
    let change_size = 4.0 * sp * 2.0 / 3.0;
    let change_clef_x = dl
        .commands
        .iter()
        .find_map(|cmd| {
            if let RenderCommand::DrawGlyph {
                x, codepoint, size, ..
            } = cmd
            {
                if *codepoint == smufl::F_CLEF && (*size - change_size).abs() < 0.01 {
                    return Some(*x);
                }
            }
            None
        })
        .expect("expected a 2/3-size change F clef");
    // F clef ink width at 2/3 size, from its Bravura glyphBBox.
    let clef_right = change_clef_x + smufl::glyph_bbox(smufl::F_CLEF).2 * (2.0 / 3.0) * sp;

    // Leftmost vertical stroke tagged "m1/barline" = the double bar's left line.
    let leftmost_barline_x = dl
        .element_ids
        .iter()
        .enumerate()
        .filter(|(_, id)| id.as_deref() == Some("m1/barline"))
        .filter_map(|(i, _)| {
            if let RenderCommand::DrawLine { x1, y1, y2, .. } = &dl.commands[i] {
                if (y1 - y2).abs() > sp {
                    return Some(*x1);
                }
            }
            None
        })
        .min_by(f64::total_cmp)
        .expect("expected vertical barline strokes tagged m1/barline");

    assert!(
        clef_right <= leftmost_barline_x,
        "change clef right edge ({clef_right:.1}) must clear the double barline's \
         left stroke ({leftmost_barline_x:.1})"
    );

    // The clef must be RIGHT-aligned against the barline's left stroke with the
    // fixed pad — not left-aligned with a loose, clef-width-dependent gap. This
    // keeps the clef-to-barline padding uniform across clefs of different
    // widths. `leftmost_barline_x` is the left stroke's CENTER; its left ink
    // edge is half a line-width further left, so the expected gap from the clef
    // right edge to the stroke center is `pad + thin/2`.
    let thin = config.barline_width * sp;
    let expected_pad = 0.7 * sp + thin * 0.5;
    let pad = leftmost_barline_x - clef_right;
    assert!(
        (pad - expected_pad).abs() < 0.15 * sp,
        "change clef should keep a readable gap before the double barline \
         (measured {pad:.2}px, expected ~{expected_pad:.2}px), not floating"
    );
}

#[test]
fn test_mid_measure_clef_change_after_triplet_anchors_on_note() {
    // A triplet (three eighths in the space of a quarter) fills beat 1, then a
    // mid-measure clef change sits at beat 2 (whole-note position 1/4) ahead of
    // three quarter notes. The clef must be anchored on the ACTUAL x of the
    // post-triplet note, not on a linear beat→x interpolation: note spacing is
    // logarithmic and tuplet onsets land on non-integer beats, so a linear map
    // would drop the clef into the middle of the triplet.
    let json = r#"{
        "mnx": {"version": 1},
        "global": {"measures": [{"time": {"count": 4, "unit": 4}}]},
        "parts": [{"measures": [{
            "clefs": [
                {"clef": {"sign": "G", "staffPosition": -2}},
                {"position": {"fraction": [1, 4]}, "clef": {"sign": "F", "staffPosition": 2}}
            ],
            "sequences": [{"content": [
                {
                    "type": "tuplet",
                    "inner": {"multiple": 3, "duration": {"base": "eighth"}},
                    "outer": {"multiple": 2, "duration": {"base": "eighth"}},
                    "content": [
                        {"duration": {"base": "eighth"}, "notes": [{"pitch": {"step": "C", "octave": 5}}]},
                        {"duration": {"base": "eighth"}, "notes": [{"pitch": {"step": "D", "octave": 5}}]},
                        {"duration": {"base": "eighth"}, "notes": [{"pitch": {"step": "E", "octave": 5}}]}
                    ]
                },
                {"duration": {"base": "quarter"}, "notes": [{"pitch": {"step": "C", "octave": 3}}]},
                {"duration": {"base": "quarter"}, "notes": [{"pitch": {"step": "D", "octave": 3}}]},
                {"duration": {"base": "quarter"}, "notes": [{"pitch": {"step": "E", "octave": 3}}]}
            ]}]
        }]}]
    }"#;

    let score = parse_mnx(json).unwrap();
    let config = LayoutConfig::default();
    let dl = layout_score(&score, 0, &config);

    // Six noteheads: three triplet eighths, then three quarters.
    let mut notehead_xs: Vec<f64> = dl
        .commands
        .iter()
        .filter_map(|cmd| {
            if let RenderCommand::DrawGlyph { codepoint, x, .. } = cmd {
                (*codepoint == smufl::NOTEHEAD_BLACK).then_some(*x)
            } else {
                None
            }
        })
        .collect();
    notehead_xs.sort_by(f64::total_cmp);
    assert_eq!(
        notehead_xs.len(),
        6,
        "expected 6 noteheads (3 triplet + 3 quarter), found {}",
        notehead_xs.len()
    );

    // The change clef is the F clef rendered at 2/3 size.
    let change_size = 4.0 * config.sp * 2.0 / 3.0;
    let change_clef_xs: Vec<f64> = dl
        .commands
        .iter()
        .filter_map(|cmd| {
            if let RenderCommand::DrawGlyph {
                x, codepoint, size, ..
            } = cmd
            {
                (*codepoint == smufl::F_CLEF && (*size - change_size).abs() < 0.01).then_some(*x)
            } else {
                None
            }
        })
        .collect();
    assert_eq!(
        change_clef_xs.len(),
        1,
        "expected exactly 1 mid-measure change F clef, found {}",
        change_clef_xs.len()
    );
    let change_clef_x = change_clef_xs[0];

    // The clef must sit AFTER the last triplet eighth (index 2) and BEFORE the
    // first post-triplet quarter (index 3). A linear beat→x placement would
    // land it left of the triplet's tail and fail the first assertion.
    assert!(
        change_clef_x > notehead_xs[2],
        "change clef x ({:.1}) must be after the last triplet note ({:.1})",
        change_clef_x,
        notehead_xs[2]
    );
    assert!(
        change_clef_x < notehead_xs[3],
        "change clef x ({:.1}) must be before the first post-triplet note ({:.1})",
        change_clef_x,
        notehead_xs[3]
    );
}

#[test]
fn test_mid_measure_tenor_and_bass_clefs_use_ink_clearances() {
    let layout = |change_sign: &str, change_position: i32| {
        let json = format!(
            r#"{{
                "mnx": {{"version": 1}},
                "global": {{"measures": [{{"time": {{"count": 2, "unit": 4}}}}]}},
                "parts": [{{"measures": [{{
                    "clefs": [
                        {{"clef": {{"sign": "F", "staffPosition": 2}}}},
                        {{"position": {{"fraction": [1, 8]}},
                          "clef": {{"sign": "{change_sign}", "staffPosition": {change_position}}}}}
                    ],
                    "beams": [{{"events": ["after-1", "after-2", "after-3"]}}],
                    "sequences": [{{"content": [
                        {{"id": "before", "duration": {{"base": "eighth"}}, "stemDirection": "up",
                          "notes": [{{"pitch": {{"step": "E", "octave": 4}}}}]}},
                        {{"id": "after-1", "duration": {{"base": "eighth"}},
                          "notes": [{{"pitch": {{"step": "G", "octave": 4}}}}]}},
                        {{"id": "after-2", "duration": {{"base": "eighth"}},
                          "notes": [{{"pitch": {{"step": "A", "octave": 4}}}}]}},
                        {{"id": "after-3", "duration": {{"base": "eighth"}},
                          "notes": [{{"pitch": {{"step": "B", "octave": 4}}}}]}}
                    ]}}]
                }}]}}]
            }}"#
        );
        layout_score(&parse_mnx(&json).unwrap(), 0, &LayoutConfig::default())
    };

    for (sign, staff_position, codepoint, expected_ink_width, name) in [
        ("C", 2, smufl::C_CLEF, 2.796, "tenor"),
        ("F", 2, smufl::F_CLEF, 2.756, "bass"),
    ] {
        assert!(
            (smufl::glyph_bbox(codepoint).2 - expected_ink_width).abs() < f64::EPSILON,
            "{name} clef ink width must match Bravura's glyphBBoxes metadata"
        );
        let dl = layout(sign, staff_position);
        let sp = LayoutConfig::default().sp;
        let change_size = 4.0 * sp * 2.0 / 3.0;
        let clef = dl
            .commands
            .iter()
            .find(|command| {
                matches!(
                    command,
                    RenderCommand::DrawGlyph {
                        codepoint: cp,
                        size,
                        ..
                    } if *cp == codepoint && (*size - change_size).abs() < 0.01
                )
            })
            .and_then(RenderCommand::bbox)
            .expect("change clef bbox");
        let mut noteheads: Vec<_> = dl
            .commands
            .iter()
            .filter(|command| {
                matches!(
                    command,
                    RenderCommand::DrawGlyph { codepoint, .. }
                        if smufl::is_notehead(*codepoint)
                )
            })
            .filter_map(RenderCommand::bbox)
            .collect();
        noteheads.sort_by(|left, right| left.x.total_cmp(&right.x));
        let first_flag = dl
            .commands
            .iter()
            .filter(|command| {
                matches!(
                    command,
                    RenderCommand::DrawGlyph { codepoint, .. }
                        if *codepoint == smufl::FLAG_8TH_UP
                )
            })
            .filter_map(RenderCommand::bbox)
            .min_by(|left, right| left.x.total_cmp(&right.x))
            .expect("first eighth-note flag");
        let prior_right =
            (noteheads[0].x + noteheads[0].width).max(first_flag.x + first_flag.width);
        let following_left = noteheads[1].x;
        let left_gap = clef.x - prior_right;
        let right_gap = following_left - (clef.x + clef.width);

        assert!(
            left_gap >= 0.75 * sp - 0.01,
            "{name} change-clef left ink gap {left_gap:.3}px must clear the \
             preceding flag by 0.75sp"
        );
        assert!(
            right_gap >= 0.75 * sp - 0.01,
            "{name} change-clef right ink gap {right_gap:.3}px must preserve 0.75sp"
        );
        assert!(
            right_gap <= 0.85 * sp + 0.01,
            "{name} change-clef right ink gap {right_gap:.3}px must not include \
             an extra glyph slot"
        );
    }
}

#[test]
fn test_key_signature_vertical_position_follows_clef() {
    let treble_json = r#"{
        "mnx": {"version": 1},
        "global": {"measures": [{"time": {"count": 4, "unit": 4}, "key": {"fifths": 2}}]},
        "parts": [{"measures": [{
            "clefs": [{"clef": {"sign": "G", "staffPosition": -2}}],
            "sequences": [{"content": [
                {"duration": {"base": "whole"}, "notes": [{"pitch": {"step": "C", "octave": 5}}]}
            ]}]
        }]}]
    }"#;

    let bass_json = r#"{
        "mnx": {"version": 1},
        "global": {"measures": [{"time": {"count": 4, "unit": 4}, "key": {"fifths": 2}}]},
        "parts": [{"measures": [{
            "clefs": [{"clef": {"sign": "F", "staffPosition": 2}}],
            "sequences": [{"content": [
                {"duration": {"base": "whole"}, "notes": [{"pitch": {"step": "C", "octave": 3}}]}
            ]}]
        }]}]
    }"#;

    let config = LayoutConfig::default();
    let treble_dl = layout_score(&parse_mnx(treble_json).unwrap(), 0, &config);
    let bass_dl = layout_score(&parse_mnx(bass_json).unwrap(), 0, &config);

    let mut treble_sharp_ys: Vec<f64> = treble_dl
        .commands
        .iter()
        .filter_map(|cmd| {
            if let RenderCommand::DrawGlyph { codepoint, y, .. } = cmd {
                if *codepoint == smufl::ACCIDENTAL_SHARP {
                    return Some(*y);
                }
            }
            None
        })
        .collect();

    let mut bass_sharp_ys: Vec<f64> = bass_dl
        .commands
        .iter()
        .filter_map(|cmd| {
            if let RenderCommand::DrawGlyph { codepoint, y, .. } = cmd {
                if *codepoint == smufl::ACCIDENTAL_SHARP {
                    return Some(*y);
                }
            }
            None
        })
        .collect();

    treble_sharp_ys.sort_by(|a, b| a.partial_cmp(b).unwrap());
    bass_sharp_ys.sort_by(|a, b| a.partial_cmp(b).unwrap());

    assert_eq!(
        treble_sharp_ys.len(),
        2,
        "treble key signature should render 2 sharp glyphs"
    );
    assert_eq!(
        bass_sharp_ys.len(),
        2,
        "bass key signature should render 2 sharp glyphs"
    );

    assert!(
        bass_sharp_ys[0] > treble_sharp_ys[0] + 0.5 * config.sp,
        "bass-clef key signature should be vertically lower than treble: bass y {:.2}, treble y {:.2}",
        bass_sharp_ys[0],
        treble_sharp_ys[0]
    );
}

#[test]
fn tenor_clef_key_signature_sits_a_third_above_alto() {
    let flat_ys = |staff_position: i32| {
        let json = format!(
            r#"{{
                "mnx": {{"version": 1}},
                "global": {{"measures": [{{"time": {{"count": 4, "unit": 4}}, "key": {{"fifths": -2}}}}]}},
                "parts": [{{"measures": [{{
                    "clefs": [{{"clef": {{"sign": "C", "staffPosition": {staff_position}}}}}],
                    "sequences": [{{"content": [
                        {{"duration": {{"base": "whole"}}, "notes": [{{"pitch": {{"step": "C", "octave": 4}}}}]}}
                    ]}}]
                }}]}}]
            }}"#
        );
        let dl = layout_score(&parse_mnx(&json).unwrap(), 0, &LayoutConfig::default());
        dl.commands
            .iter()
            .filter_map(|cmd| match cmd {
                RenderCommand::DrawGlyph { codepoint, y, .. }
                    if *codepoint == smufl::ACCIDENTAL_FLAT =>
                {
                    Some(*y)
                }
                _ => None,
            })
            .collect::<Vec<_>>()
    };

    let sp = LayoutConfig::default().sp;
    let alto = flat_ys(0);
    let tenor = flat_ys(2);
    assert_eq!(alto.len(), 2);
    assert_eq!(tenor.len(), 2);
    for (alto_y, tenor_y) in alto.iter().zip(&tenor) {
        assert!(
            (alto_y - tenor_y - sp).abs() < 1.0e-9,
            "tenor flats should sit one space above alto: alto {alto_y:.2}, tenor {tenor_y:.2}"
        );
    }
}

#[test]
fn test_ottava_clef_g_8vb() {
    // G clef with octave=-1 should render gClef8vb (U+E052)
    let json = r#"{
        "mnx": {"version": 1},
        "global": {"measures": [{"time": {"count": 4, "unit": 4}}]},
        "parts": [{"measures": [{
            "clefs": [{"clef": {"sign": "G", "staffPosition": -2, "octave": -1, "showOctave": true}}],
            "sequences": [{"content": [
                {"duration": {"base": "whole"}, "notes": [{"pitch": {"step": "C", "octave": 4}}]}
            ]}]
        }]}]
    }"#;

    let score = parse_mnx(json).unwrap();
    let config = LayoutConfig::default();
    let dl = layout_score(&score, 0, &config);

    // Should have the G_CLEF_8VB glyph (U+E052) at full size
    let ottava_clef_cmds: Vec<_> = dl
        .commands
        .iter()
        .filter(|cmd| {
            if let RenderCommand::DrawGlyph {
                codepoint, size, ..
            } = cmd
            {
                *codepoint == smufl::G_CLEF_8VB && (*size - 4.0 * config.sp).abs() < 0.01
            } else {
                false
            }
        })
        .collect();

    assert_eq!(
        ottava_clef_cmds.len(),
        1,
        "expected exactly 1 G clef 8vb glyph, found {}",
        ottava_clef_cmds.len()
    );

    // Should NOT have a regular G_CLEF
    let regular_g_clef: Vec<_> = dl
        .commands
        .iter()
        .filter(|cmd| {
            if let RenderCommand::DrawGlyph { codepoint, .. } = cmd {
                *codepoint == smufl::G_CLEF
            } else {
                false
            }
        })
        .collect();
    assert_eq!(
        regular_g_clef.len(),
        0,
        "should not have regular G clef when ottava is used"
    );
}

#[test]
fn test_ottava_clef_f_8va() {
    // F clef with octave=1 should render fClef8va (U+E065)
    let json = r#"{
        "mnx": {"version": 1},
        "global": {"measures": [{"time": {"count": 4, "unit": 4}}]},
        "parts": [{"measures": [{
            "clefs": [{"clef": {"sign": "F", "staffPosition": 2, "octave": 1, "showOctave": true}}],
            "sequences": [{"content": [
                {"duration": {"base": "whole"}, "notes": [{"pitch": {"step": "C", "octave": 4}}]}
            ]}]
        }]}]
    }"#;

    let score = parse_mnx(json).unwrap();
    let config = LayoutConfig::default();
    let dl = layout_score(&score, 0, &config);

    let ottava_clef_cmds: Vec<_> = dl
        .commands
        .iter()
        .filter(|cmd| {
            if let RenderCommand::DrawGlyph {
                codepoint, size, ..
            } = cmd
            {
                *codepoint == smufl::F_CLEF_8VA && (*size - 4.0 * config.sp).abs() < 0.01
            } else {
                false
            }
        })
        .collect();

    assert_eq!(
        ottava_clef_cmds.len(),
        1,
        "expected exactly 1 F clef 8va glyph, found {}",
        ottava_clef_cmds.len()
    );
}

#[test]
fn test_ottava_clef_show_octave_false() {
    // When showOctave=false, should render regular G clef even with octave set
    let json = r#"{
        "mnx": {"version": 1},
        "global": {"measures": [{"time": {"count": 4, "unit": 4}}]},
        "parts": [{"measures": [{
            "clefs": [{"clef": {"sign": "G", "staffPosition": -2, "octave": -1, "showOctave": false}}],
            "sequences": [{"content": [
                {"duration": {"base": "whole"}, "notes": [{"pitch": {"step": "C", "octave": 4}}]}
            ]}]
        }]}]
    }"#;

    let score = parse_mnx(json).unwrap();
    let config = LayoutConfig::default();
    let dl = layout_score(&score, 0, &config);

    // Should have regular G_CLEF, not 8vb
    let regular_g_clef: Vec<_> = dl
        .commands
        .iter()
        .filter(|cmd| {
            if let RenderCommand::DrawGlyph {
                codepoint, size, ..
            } = cmd
            {
                *codepoint == smufl::G_CLEF && (*size - 4.0 * config.sp).abs() < 0.01
            } else {
                false
            }
        })
        .collect();
    assert_eq!(
        regular_g_clef.len(),
        1,
        "expected regular G clef when showOctave=false"
    );

    let ottava_cmds: Vec<_> = dl
        .commands
        .iter()
        .filter(|cmd| {
            if let RenderCommand::DrawGlyph { codepoint, .. } = cmd {
                *codepoint == smufl::G_CLEF_8VB
            } else {
                false
            }
        })
        .collect();
    assert_eq!(
        ottava_cmds.len(),
        0,
        "should not have ottava glyph when showOctave=false"
    );
}

#[test]
fn test_ottava_clef_g_15ma() {
    // G clef with octave=2 should render gClef15ma (U+E054)
    let json = r#"{
        "mnx": {"version": 1},
        "global": {"measures": [{"time": {"count": 4, "unit": 4}}]},
        "parts": [{"measures": [{
            "clefs": [{"clef": {"sign": "G", "staffPosition": -2, "octave": 2}}],
            "sequences": [{"content": [
                {"duration": {"base": "whole"}, "notes": [{"pitch": {"step": "C", "octave": 7}}]}
            ]}]
        }]}]
    }"#;

    let score = parse_mnx(json).unwrap();
    let config = LayoutConfig::default();
    let dl = layout_score(&score, 0, &config);

    let ottava_clef_cmds: Vec<_> = dl
        .commands
        .iter()
        .filter(|cmd| {
            if let RenderCommand::DrawGlyph {
                codepoint, size, ..
            } = cmd
            {
                *codepoint == smufl::G_CLEF_15MA && (*size - 4.0 * config.sp).abs() < 0.01
            } else {
                false
            }
        })
        .collect();

    assert_eq!(
        ottava_clef_cmds.len(),
        1,
        "expected exactly 1 G clef 15ma glyph, found {}",
        ottava_clef_cmds.len()
    );
}

#[test]
fn test_ottava_clef_from_mnx_file() {
    let json = std::fs::read_to_string(
        std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .parent()
            .unwrap()
            .parent()
            .unwrap()
            .join("mnx/fixtures/notation/ottava-clefs.mnx"),
    )
    .expect("ottava-clefs.mnx should exist");

    let score = parse_mnx(&json).expect("should parse");
    let config = LayoutConfig::default();

    // Layout each part and verify ottava clef glyphs
    let expected_glyphs = [
        smufl::G_CLEF_8VB,  // Part 0: Treble 8vb
        smufl::G_CLEF_8VA,  // Part 1: Treble 8va
        smufl::F_CLEF_8VB,  // Part 2: Bass 8vb
        smufl::G_CLEF_15MA, // Part 3: Treble 15ma
    ];

    for (part_idx, &expected_cp) in expected_glyphs.iter().enumerate() {
        let dl = layout_score(&score, part_idx, &config);
        let found: Vec<_> = dl
            .commands
            .iter()
            .filter(|cmd| {
                if let RenderCommand::DrawGlyph {
                    codepoint, size, ..
                } = cmd
                {
                    *codepoint == expected_cp && (*size - 4.0 * config.sp).abs() < 0.01
                } else {
                    false
                }
            })
            .collect();

        assert_eq!(
            found.len(),
            1,
            "Part {} should have exactly 1 ottava clef glyph (0x{:04X}), found {}",
            part_idx,
            expected_cp,
            found.len()
        );
    }
}

/// Test that Bb clarinet transposition transposes C major → D major (2 sharps)
/// when useWritten is true.
#[test]
fn test_transposing_instrument_key_signature() {
    let json = r#"{
        "mnx": { "version": 1 },
        "global": {
            "measures": [
                { "key": { "fifths": 0 }, "time": { "count": 4, "unit": 4 } }
            ]
        },
        "parts": [{
            "name": "Bb Clarinet",
            "transposition": {
                "interval": { "halfSteps": 2, "staffDistance": 1 }
            },
            "measures": [{ "sequences": [{ "content": [
                { "type": "event", "duration": { "base":"quarter" },
                  "notes": [{ "pitch": { "step": "C", "octave": 4 } }] }
            ] }] }]
        }],
        "scores": [{ "name": "Transposed", "useWritten": true }]
    }"#;

    let score = crate::parse::parse_mnx(json).unwrap();
    let config = LayoutConfig::default();
    let dl = crate::layout::layout_score(&score, 0, &config);

    // In C major with Bb clarinet transposition (halfSteps=2), the written key
    // should be D major (2 sharps). Verify we have sharp accidentals rendered.
    let sharp_glyphs: Vec<_> = dl
        .commands
        .iter()
        .filter(|cmd| {
            if let RenderCommand::DrawGlyph { codepoint, .. } = cmd {
                *codepoint == crate::render::smufl::smufl::ACCIDENTAL_SHARP
            } else {
                false
            }
        })
        .collect();
    assert_eq!(
        sharp_glyphs.len(),
        2,
        "Bb clarinet in C major with useWritten should show 2 sharps (D major)"
    );
}

/// Test that note positions are transposed for Bb clarinet.
#[test]
fn test_transposing_instrument_note_position() {
    // Bb clarinet: sounding C4 → written D4 (1 staff position higher)
    // We compare the resolved measure's active_key to verify transposition applied.
    let json = r#"{
        "mnx": { "version": 1 },
        "global": { "measures": [{ "key": { "fifths": 0 }, "time": { "count": 4, "unit": 4 } }] },
        "parts": [{
            "name": "Bb Clarinet",
            "transposition": { "interval": { "halfSteps": 2, "staffDistance": 1 } },
            "measures": [{ "sequences": [{ "content": [
                { "type": "event", "duration": { "base":"quarter" },
                  "notes": [{ "pitch": { "step": "C", "octave": 4 } }] }
            ] }] }]
        }],
        "scores": [{ "name": "Transposed", "useWritten": true }]
    }"#;

    let score = crate::parse::parse_mnx(json).unwrap();

    // Verify the resolved measure has transposed key (D major = 2 sharps)
    let resolved = crate::layout::resolve::resolve_measures(&score, 0);
    assert_eq!(
        resolved[0].active_key.fifths, 2,
        "Bb clarinet in C major with useWritten should resolve to D major (2 sharps)"
    );

    // Verify transposition is set on the resolved measure
    assert_eq!(
        resolved[0].transposition,
        Some((1, 2)),
        "Resolved measure should carry the Bb clarinet transposition interval"
    );

    // Verify the layout produces render commands without panic
    let config = LayoutConfig::default();
    let dl = crate::layout::layout_score(&score, 0, &config);
    assert!(
        !dl.commands.is_empty(),
        "Layout should produce render commands"
    );
}

#[test]
fn test_key_flip_respell_transposed_notes_with_flats() {
    let json = r#"{
        "mnx": { "version": 1 },
        "global": { "measures": [{ "key": { "fifths": 3 }, "time": { "count": 2, "unit": 4 } }] },
        "parts": [{
            "name": "Baritone Saxophone",
            "transposition": {
                "interval": { "halfSteps": 21, "staffDistance": 12 },
                "keyFifthsFlipAt": 6
            },
            "measures": [{ "sequences": [{ "content": [
                { "duration": { "base": "quarter" }, "notes": [{ "pitch": { "step": "E", "octave": 3 } }] },
                { "duration": { "base": "quarter" }, "notes": [{ "pitch": { "step": "A", "octave": 2 } }] }
            ] }] }]
        }],
        "scores": [{ "name": "Transposed", "useWritten": true }]
    }"#;

    let score = crate::parse::parse_mnx(json).unwrap();
    let resolved = crate::layout::resolve::resolve_measures(&score, 0);

    assert_eq!(resolved[0].active_key.fifths, -6);
    assert_eq!(
        resolved[0].transposition,
        Some((12, 21)),
        "key spelling must not change the instrument transposition interval"
    );
    assert_eq!(resolved[0].written_diatonic_adjustment, 1);
    assert_eq!(resolved[0].display_transposition(), Some((13, 21)));

    let config = LayoutConfig::default();
    let layout = layout_measure(&resolved[0], config.sp, 0.0, &config, None, &[], 1.0);
    let events = &layout.voice_layouts[0].events;
    assert_eq!(events.display_pitches(0)[0].step, "D");
    assert_eq!(events.display_pitches(0)[0].alter, Some(-1));
    assert_eq!(events.display_pitches(1)[0].step, "G");
    assert_eq!(events.display_pitches(1)[0].alter, Some(-1));
}

#[test]
fn test_courtesy_clef_at_system_end() {
    // Two systems forced by narrow page width. Measure 1 = G clef, measure 5 = F clef.
    // The F clef should appear as a courtesy (2/3 size) at the end of system 1.
    let json = r#"{
        "mnx": {"version": 1},
        "global": {"measures": [
            {"time": {"count": 4, "unit": 4}},
            {},
            {},
            {},
            {}
        ]},
        "parts": [{"measures": [
            {
                "clefs": [{"clef": {"sign": "G", "staffPosition": -2}}],
                "sequences": [{"content": [
                    {"duration": {"base": "whole"}, "notes": [{"pitch": {"step": "C", "octave": 5}}]}
                ]}]
            },
            {"sequences": [{"content": [{"duration": {"base": "whole"}, "notes": [{"pitch": {"step": "D", "octave": 5}}]}]}]},
            {"sequences": [{"content": [{"duration": {"base": "whole"}, "notes": [{"pitch": {"step": "E", "octave": 5}}]}]}]},
            {"sequences": [{"content": [{"duration": {"base": "whole"}, "notes": [{"pitch": {"step": "F", "octave": 5}}]}]}]},
            {
                "clefs": [{"clef": {"sign": "F", "staffPosition": 2}}],
                "sequences": [{"content": [
                    {"duration": {"base": "whole"}, "notes": [{"pitch": {"step": "C", "octave": 3}}]}
                ]}]
            }
        ]}]
    }"#;

    let score = parse_mnx(json).unwrap();
    // Narrow page to force a system break before measure 5
    let config = LayoutConfig {
        page_width: Some(130.0),
        page_margin_left: 0.0,
        page_margin_right: 0.0,
        ..Default::default()
    };

    let dl = layout_score(&score, 0, &config);
    let change_size = 4.0 * config.sp * 2.0 / 3.0;

    // Count all F clef renderings at change-clef size (2/3)
    let courtesy_f_clefs: Vec<f64> = dl
        .commands
        .iter()
        .filter_map(|cmd| {
            if let RenderCommand::DrawGlyph {
                x, codepoint, size, ..
            } = cmd
            {
                if *codepoint == smufl::F_CLEF && (*size - change_size).abs() < 0.01 {
                    return Some(*x);
                }
            }
            None
        })
        .collect();
    // Should have at least 1 courtesy clef (at end of system 1)
    assert!(
        !courtesy_f_clefs.is_empty(),
        "expected a courtesy F clef at 2/3 size at the end of a system, found none"
    );

    // The full-size F clef should also exist (at start of system 2)
    let full_f_clefs: Vec<f64> = dl
        .commands
        .iter()
        .filter_map(|cmd| {
            if let RenderCommand::DrawGlyph {
                x, codepoint, size, ..
            } = cmd
            {
                if *codepoint == smufl::F_CLEF && (*size - 4.0 * config.sp).abs() < 0.01 {
                    return Some(*x);
                }
            }
            None
        })
        .collect();
    assert!(
        !full_f_clefs.is_empty(),
        "expected a full-size F clef at the start of system 2"
    );

    // Both courtesy (end of system 1) and full-size (start of system 2) should exist.
    // The courtesy clef is at the right edge of system 1 (high x),
    // and the full-size clef is at the left edge of system 2 (low x).
    // Just verify both exist — x comparison is not meaningful across systems.
}

#[test]
fn test_courtesy_clef_follows_end_repeat_at_system_break() {
    let score = parse_mnx(
        r#"{
        "mnx": {"version": 1},
        "global": {"measures": [
            {"time": {"count": 4, "unit": 4}, "repeatEnd": {}},
            {}
        ]},
        "parts": [{"measures": [
            {"clefs": [{"clef": {"sign": "G", "staffPosition": -2}}], "sequences": []},
            {"clefs": [{"clef": {"sign": "F", "staffPosition": 2}}], "sequences": []}
        ]}]
    }"#,
    )
    .unwrap();
    let config = LayoutConfig::default();
    let resolved = resolve_measures(&score, 0);
    let mut outgoing = resolved[0].clone();
    outgoing.system_end =
        crate::layout::courtesy_signatures::courtesy_for_boundary(&outgoing, &resolved[1], &config);
    crate::layout::courtesy_signatures::share_system_end(
        std::iter::once(&mut outgoing),
        &config,
        crate::layout::render_barlines::BarlineKind::RepeatEnd,
    );
    let mut display = DisplayList::new(300.0, 100.0);
    let barline_x = 100.0;
    crate::layout::courtesy_signatures::render_system_end_courtesy(
        &mut display,
        &outgoing,
        barline_x,
        20.0,
        config.sp,
        &config,
    );
    let clef = display
        .commands
        .iter()
        .find_map(|command| match command {
            RenderCommand::DrawGlyph { codepoint, .. } if *codepoint == smufl::F_CLEF => {
                command.bbox()
            }
            _ => None,
        })
        .expect("courtesy clef");
    assert!(clef.x > barline_x, "the clef must follow the end repeat");
    assert!(
        outgoing.system_end.suffix_sp > 0.0,
        "staff lines must extend beneath the clef"
    );
}

#[test]
fn test_start_of_measure_clef_before_barline() {
    // Two measures on the same system. Clef change at start of measure 2
    // should be rendered BEFORE the barline (lower x position).
    let json = r#"{
        "mnx": {"version": 1},
        "global": {"measures": [
            {"time": {"count": 4, "unit": 4}},
            {"time": {"count": 4, "unit": 4}}
        ]},
        "parts": [{"measures": [
            {
                "clefs": [{"clef": {"sign": "G", "staffPosition": -2}}],
                "sequences": [{"content": [
                    {"duration": {"base": "whole"}, "notes": [{"pitch": {"step": "C", "octave": 5}}]}
                ]}]
            },
            {
                "clefs": [{"clef": {"sign": "F", "staffPosition": 2}}],
                "sequences": [{"content": [
                    {"duration": {"base": "whole"}, "notes": [{"pitch": {"step": "C", "octave": 3}}]}
                ]}]
            }
        ]}]
    }"#;

    let score = parse_mnx(json).unwrap();
    let config = LayoutConfig::default();
    let dl = layout_score(&score, 0, &config);

    let change_size = 4.0 * config.sp * 2.0 / 3.0;

    // Find the change-size F clef position
    let change_f_x: Vec<f64> = dl
        .commands
        .iter()
        .filter_map(|cmd| {
            if let RenderCommand::DrawGlyph {
                x, codepoint, size, ..
            } = cmd
            {
                if *codepoint == smufl::F_CLEF && (*size - change_size).abs() < 0.01 {
                    return Some(*x);
                }
            }
            None
        })
        .collect();
    assert_eq!(change_f_x.len(), 1, "expected 1 change-size F clef");

    // Find barline positions (thin vertical lines at measure boundaries)
    let barline_xs: Vec<f64> = dl
        .commands
        .iter()
        .filter_map(|cmd| {
            if let RenderCommand::DrawLine { x1, y1, x2, y2, .. } = cmd {
                // Barlines are vertical lines (same x, different y)
                if (x1 - x2).abs() < 0.01 && (y2 - y1).abs() > 1.0 {
                    return Some(*x1);
                }
            }
            None
        })
        .collect();
    // There should be at least one mid-score barline
    assert!(!barline_xs.is_empty(), "expected barlines in the output");

    // Find the barline closest to the change clef (should be the one right after it)
    let nearest_barline = barline_xs
        .iter()
        .filter(|&&bx| bx > change_f_x[0])
        .copied()
        .reduce(f64::min);
    assert!(
        nearest_barline.is_some(),
        "expected a barline after the change clef"
    );
    assert!(change_f_x[0] < nearest_barline.unwrap(),
        "change clef at start of measure should appear before the barline (clef x={}, barline x={})",
        change_f_x[0], nearest_barline.unwrap());
}

/// A key change to an open/atonal signature must show naturals cancelling the
/// previous key (standard engraving practice). Measure 1 is D major (2 sharps),
/// measure 2 changes to an atonal/open key — the change must render two naturals
/// and no leftover sharps, and reserve space for them so they don't collide.
#[test]
fn test_atonal_key_change_shows_cancellation_naturals() {
    let json = r#"{
        "mnx": {"version": 1},
        "global": {"measures": [
            {"time": {"count": 4, "unit": 4}, "key": {"fifths": 2}},
            {"key": {"fifths": 0, "_x": {"viritura": {"atonal": true}}}}
        ]},
        "parts": [{"measures": [
            {"clefs": [{"clef": {"sign": "G", "staffPosition": -2}}],
             "sequences": [{"content": [
                {"duration": {"base": "whole"}, "notes": [{"pitch": {"step": "D", "octave": 5}}]}
             ]}]},
            {"sequences": [{"content": [
                {"duration": {"base": "whole"}, "notes": [{"pitch": {"step": "D", "octave": 5}}]}
             ]}]}
        ]}]
    }"#;
    let score = parse_mnx(json).unwrap();
    let config = LayoutConfig::default();
    let dl = layout_score(&score, 0, &config);

    // The atonal measure must resolve to fifths 0 with the previous key tracked.
    let resolved = resolve_measures(&score, 0);
    assert_eq!(resolved[1].active_key.fifths, 0);
    assert_eq!(resolved[1].prev_key.fifths, 2);
    assert_eq!(
        resolved[1]
            .prev_key
            .cancellation_count(&resolved[1].active_key),
        2
    );

    // Collect key-signature glyphs (naturals + any sharps) with their x.
    let naturals: Vec<f64> = dl
        .commands
        .iter()
        .filter_map(|cmd| match cmd {
            RenderCommand::DrawGlyph { x, codepoint, .. }
                if *codepoint == smufl::ACCIDENTAL_NATURAL =>
            {
                Some(*x)
            }
            _ => None,
        })
        .collect();
    assert_eq!(
        naturals.len(),
        2,
        "atonal key change should render two cancellation naturals, got {}",
        naturals.len()
    );

    // The naturals must sit left of the atonal measure's note (inside the
    // reserved prefix), not overlapping the notehead.
    let rightmost_natural = naturals.iter().copied().fold(f64::NEG_INFINITY, f64::max);
    let next_notehead_x = dl
        .commands
        .iter()
        .filter_map(|cmd| match cmd {
            RenderCommand::DrawGlyph { x, codepoint, .. }
                if *codepoint == smufl::NOTEHEAD_WHOLE && *x > rightmost_natural =>
            {
                Some(*x)
            }
            _ => None,
        })
        .fold(f64::INFINITY, f64::min);
    assert!(
        next_notehead_x.is_finite(),
        "expected a notehead after the cancellation naturals"
    );
    assert!(
        rightmost_natural + 1.0 * config.sp < next_notehead_x,
        "cancellation naturals (max x={rightmost_natural:.1}) must clear the next notehead (x={next_notehead_x:.1})"
    );
}

/// An open/atonal key signature shows no accidentals, even when it carries a
/// non-zero `fifths` value (e.g. a transposed key written by a transposing-
/// instrument pipeline). The change must cancel the whole previous signature
/// with naturals and must NOT re-draw the transposed key afterwards.
#[test]
fn test_atonal_key_with_residual_fifths_renders_no_accidentals() {
    // Measure 1: D major (2 sharps). Measure 2: open/atonal but with a leftover
    // fifths value of 2 on the key — it must still display as fully open.
    let json = r#"{
        "mnx": {"version": 1},
        "global": {"measures": [
            {"time": {"count": 4, "unit": 4}, "key": {"fifths": 2}},
            {"key": {"fifths": 2, "_x": {"viritura": {"atonal": true}}}}
        ]},
        "parts": [{"measures": [
            {"clefs": [{"clef": {"sign": "G", "staffPosition": -2}}],
             "sequences": [{"content": [
                {"duration": {"base": "whole"}, "notes": [{"pitch": {"step": "D", "octave": 5}}]}
             ]}]},
            {"sequences": [{"content": [
                {"duration": {"base": "whole"}, "notes": [{"pitch": {"step": "D", "octave": 5}}]}
             ]}]}
        ]}]
    }"#;
    let score = parse_mnx(json).unwrap();
    let config = LayoutConfig::default();

    // The atonal key reports zero accidentals despite its residual fifths, and a
    // full cancellation of the outgoing two-sharp signature.
    let resolved = resolve_measures(&score, 0);
    assert_eq!(resolved[1].active_key.accidental_count(), 0);
    assert_eq!(
        resolved[1]
            .prev_key
            .cancellation_count(&resolved[1].active_key),
        2
    );

    let dl = layout_score(&score, 0, &config);
    let naturals = dl
        .commands
        .iter()
        .filter(|c| {
            matches!(c, RenderCommand::DrawGlyph { codepoint, .. }
                if *codepoint == smufl::ACCIDENTAL_NATURAL)
        })
        .count();
    // Measure 1 draws two sharps for its key signature; the atonal measure must
    // add none on top of its cancellation naturals.
    let sharps = dl
        .commands
        .iter()
        .filter(|c| {
            matches!(c, RenderCommand::DrawGlyph { codepoint, .. }
                if *codepoint == smufl::ACCIDENTAL_SHARP)
        })
        .count();
    assert_eq!(naturals, 2, "atonal change should cancel both sharps");
    assert_eq!(
        sharps, 2,
        "only measure 1's two sharps should appear; the atonal measure must not re-add the key"
    );
}

// ── Time signature styles (`_x.viritura.timeSignatures`) ──────────────────
//
// Each style changes where the meter is engraved and how much room it takes,
// so the tests below assert the engraving rule rather than exact pixels:
// where the ink sits relative to the staff, which Bravura cut it uses, and
// whether the staff reserves room for it at all.

use crate::layout::time_signatures::{prefix_reserve, time_signature_layout};
use crate::model::time::{
    LayoutContext, TimeSignatureDistribution, TimeSignaturePosition, TimeSignatureRenderStyle,
    TimeSignatureSettings, TimeSignatureStyles,
};

/// A one-part score in 4/4 with four quarters, optionally carrying a
/// document-level time signature style.
fn styled_score_json(style: Option<&str>) -> String {
    let ext = match style {
        Some(style) => {
            format!(r#", "_x": {{"viritura": {{"timeSignatures": {{"score": "{style}"}}}}}}"#)
        }
        None => String::new(),
    };
    format!(
        r#"{{
            "mnx": {{"version": 1}},
            "global": {{"measures": [{{"time": {{"count": 4, "unit": 4}}}}, {{}}]}},
            "parts": [{{"measures": [
                {{
                    "clefs": [{{"clef": {{"sign": "G", "staffPosition": -2}}}}],
                    "sequences": [{{"content": [
                        {{"duration": {{"base": "quarter"}}, "notes": [{{"pitch": {{"step": "C", "octave": 5}}}}]}},
                        {{"duration": {{"base": "quarter"}}, "notes": [{{"pitch": {{"step": "D", "octave": 5}}}}]}},
                        {{"duration": {{"base": "quarter"}}, "notes": [{{"pitch": {{"step": "E", "octave": 5}}}}]}},
                        {{"duration": {{"base": "quarter"}}, "notes": [{{"pitch": {{"step": "F", "octave": 5}}}}]}}
                    ]}}]
                }},
                {{
                    "sequences": [{{"content": [
                        {{"duration": {{"base": "whole"}}, "notes": [{{"pitch": {{"step": "C", "octave": 5}}}}]}}
                    ]}}]
                }}
            ]}}]{ext}
        }}"#
    )
}

/// Every glyph drawn in a codepoint range, as `(x, y, codepoint, size)`.
fn glyphs_in_range(
    dl: &DisplayList,
    range: std::ops::RangeInclusive<u32>,
) -> Vec<(f64, f64, u32, f64)> {
    dl.commands
        .iter()
        .filter_map(|cmd| match cmd {
            RenderCommand::DrawGlyph {
                x,
                y,
                codepoint,
                size,
                ..
            } if range.contains(codepoint) => Some((*x, *y, *codepoint, *size)),
            _ => None,
        })
        .collect()
}

fn layout_styled(style: Option<&str>) -> (DisplayList, LayoutConfig) {
    let score = parse_mnx(&styled_score_json(style)).expect("fixture parses");
    let config = LayoutConfig::default();
    let dl = layout_score(&score, 0, &config);
    (dl, config)
}

/// Y of the first system's top staff line, read back from the rendered staff
/// lines so the assertions below are independent of page margins.
fn top_staff_y(dl: &DisplayList) -> f64 {
    dl.commands
        .iter()
        .filter_map(|cmd| match cmd {
            RenderCommand::DrawLine { y1, y2, .. } if (y1 - y2).abs() < 1e-6 => Some(*y1),
            _ => None,
        })
        .fold(f64::INFINITY, f64::min)
}

#[test]
fn normal_style_sets_the_meter_inside_the_staff() {
    let (dl, config) = layout_styled(None);
    let sp = config.sp;
    let staff_y = top_staff_y(&dl);
    let digits = glyphs_in_range(&dl, smufl::TIME_SIG_0..=smufl::TIME_SIG_9);
    assert_eq!(digits.len(), 2, "4/4 engraves two digits");
    // Numerator centred on the upper half, denominator on the lower half.
    assert!(
        (digits[0].1 - (staff_y + sp)).abs() < 0.01,
        "numerator sits one space below the top line"
    );
    assert!(
        (digits[1].1 - (staff_y + 3.0 * sp)).abs() < 0.01,
        "denominator sits three spaces below"
    );
    assert!((digits[0].3 - 4.0 * sp).abs() < 0.01, "drawn at staff size");
}

#[test]
fn large_style_overflows_the_staff_and_reserves_more_room() {
    let (dl, config) = layout_styled(Some("large"));
    let sp = config.sp;
    let digits = glyphs_in_range(&dl, smufl::TIME_SIG_0..=smufl::TIME_SIG_9);
    assert_eq!(digits.len(), 2, "a large meter still engraves two digits");
    assert!(
        digits[0].3 > 4.0 * sp,
        "large digits are drawn bigger than staff size, got {}",
        digits[0].3
    );

    let ts = TimeSignature {
        count: 4,
        unit: 4,
        display: None,
        beat_structure: None,
        grouping_display: None,
    };
    let large = TimeSignatureSettings {
        scale: 1.5,
        ..TimeSignatureSettings::default()
    };
    let layout = time_signature_layout(large, &ts, 0.0, 0.0, 4.0 * sp, sp, None);
    assert!(
        layout.top_y < 0.0,
        "the pair reaches above the top staff line"
    );
    assert!(
        layout.bottom_y > 4.0 * sp,
        "and below the bottom staff line"
    );
    assert!(
        prefix_reserve(large, &ts, sp, None)
            > prefix_reserve(TimeSignatureSettings::default(), &ts, sp, None),
        "a large meter reserves more horizontal room than a normal one"
    );
}

#[test]
fn narrow_style_uses_the_condensed_cut_and_reserves_less_room() {
    let (dl, config) = layout_styled(Some("narrow"));
    let sp = config.sp;
    assert!(
        glyphs_in_range(&dl, smufl::TIME_SIG_0..=smufl::TIME_SIG_9).is_empty(),
        "the regular cut is not used"
    );
    let digits = glyphs_in_range(&dl, smufl::TIME_SIG_NARROW_0..=smufl::TIME_SIG_NARROW_9);
    assert_eq!(digits.len(), 2, "4/4 engraves two condensed digits");

    let ts = TimeSignature {
        count: 4,
        unit: 4,
        display: None,
        beat_structure: None,
        grouping_display: None,
    };
    assert!(
        prefix_reserve(
            TimeSignatureSettings {
                render_style: TimeSignatureRenderStyle::Narrow,
                ..TimeSignatureSettings::default()
            },
            &ts,
            sp,
            None,
        ) < prefix_reserve(TimeSignatureSettings::default(), &ts, sp, None),
        "condensed digits are what buys the horizontal room back"
    );
}

#[test]
fn above_staff_style_engraves_over_the_staff_and_reserves_no_slot() {
    let (dl, config) = layout_styled(Some("aboveStaff"));
    let sp = config.sp;
    let staff_y = top_staff_y(&dl);
    let digits = glyphs_in_range(&dl, smufl::TIME_SIG_0..=smufl::TIME_SIG_9);
    assert_eq!(digits.len(), 2, "the meter is still a stacked pair");
    for (_x, y, _cp, size) in &digits {
        assert!(
            *y + size / 4.0 < staff_y,
            "every digit's ink clears the top staff line, got y={y}"
        );
    }
    let ts = TimeSignature {
        count: 4,
        unit: 4,
        display: None,
        beat_structure: None,
        grouping_display: None,
    };
    assert_eq!(
        prefix_reserve(
            TimeSignatureSettings {
                position: TimeSignaturePosition::Above,
                ..TimeSignatureSettings::default()
            },
            &ts,
            sp,
            None,
        ),
        0.0,
        "an above-staff meter takes no room inside the staff"
    );
}

#[test]
fn scale_and_vertical_position_are_independent_of_render_style() {
    let sp = LayoutConfig::default().sp;
    let ts = TimeSignature {
        count: 12,
        unit: 8,
        display: None,
        beat_structure: None,
        grouping_display: None,
    };
    let settings = TimeSignatureSettings {
        render_style: TimeSignatureRenderStyle::Narrow,
        position: TimeSignaturePosition::Bottom,
        scale: 1.7,
        ..TimeSignatureSettings::default()
    };
    let layout = time_signature_layout(settings, &ts, 0.0, 10.0, 10.0 + 4.0 * sp, sp, None);

    assert!(layout.glyphs.iter().all(|glyph| (smufl::TIME_SIG_NARROW_0
        ..=smufl::TIME_SIG_NARROW_9)
        .contains(&glyph.codepoint)));
    assert!(layout
        .glyphs
        .iter()
        .all(|glyph| (glyph.size - 4.0 * sp * 1.7).abs() < 0.01));
    assert!(
        (layout.bottom_y - (10.0 + 4.0 * sp)).abs() < 0.01,
        "bottom alignment uses final ink bounds"
    );
}

#[test]
fn outside_staff_render_style_is_independent_of_distribution_and_scale() {
    let sp = LayoutConfig::default().sp;
    let ts = TimeSignature {
        count: 12,
        unit: 8,
        display: None,
        beat_structure: None,
        grouping_display: None,
    };
    let settings = TimeSignatureSettings {
        render_style: TimeSignatureRenderStyle::OutsideStaff,
        distribution: TimeSignatureDistribution::PerStaff,
        scale: 1.3,
        ..TimeSignatureSettings::default()
    };
    let layout = time_signature_layout(settings, &ts, 0.0, 0.0, 4.0 * sp, sp, None);

    assert!(layout.glyphs.iter().all(|glyph| {
        (smufl::TIME_SIG_LARGE_0..=smufl::TIME_SIG_LARGE_9).contains(&glyph.codepoint)
    }));
    assert!(layout
        .glyphs
        .iter()
        .all(|glyph| (glyph.size - 4.0 * sp * 1.3).abs() < 0.01));
}

#[test]
fn object_configuration_parses_distribution_independently() {
    let settings: TimeSignatureSettings = serde_json::from_value(serde_json::json!({
        "renderStyle": "singleNumber",
        "distribution": "perGroup",
        "grandStaff": "exclude",
        "position": "top",
        "scale": 1.3
    }))
    .expect("settings object parses");
    assert_eq!(
        settings.render_style,
        TimeSignatureRenderStyle::SingleNumber
    );
    assert_eq!(settings.distribution, TimeSignatureDistribution::PerGroup);
    assert_eq!(
        settings.grand_staff,
        crate::model::time::TimeSignatureGrandStaff::Exclude
    );
    assert_eq!(settings.position, TimeSignaturePosition::Top);
    assert_eq!(settings.scale, 1.3);
}

#[test]
fn time_signature_scale_clamps_at_film_score_maximum() {
    let settings: TimeSignatureSettings = serde_json::from_value(serde_json::json!({
        "renderStyle": "outsideStaff",
        "scale": 99
    }))
    .expect("settings object parses");
    assert_eq!(settings.scale, crate::model::time::TIME_SIGNATURE_SCALE_MAX);
}

#[test]
fn single_number_style_engraves_only_the_beat_count() {
    let (dl, config) = layout_styled(Some("singleNumber"));
    let sp = config.sp;
    let staff_y = top_staff_y(&dl);
    let digits = glyphs_in_range(&dl, smufl::TIME_SIG_0..=smufl::TIME_SIG_9);
    assert_eq!(digits.len(), 1, "the count is engraved alone");
    assert_eq!(digits[0].2, smufl::TIME_SIG_4, "the count is 4");
    assert!(
        (digits[0].1 - (staff_y + 2.0 * sp)).abs() < 0.01,
        "a single number is centred on the middle staff line"
    );
    assert!(
        (digits[0].3 - 8.0 * sp).abs() < 0.01,
        "legacy preset preserves its former 2x scale"
    );
}

#[test]
fn note_value_style_replaces_the_denominator_with_its_note() {
    let (dl, _config) = layout_styled(Some("noteValue"));
    let digits = glyphs_in_range(&dl, smufl::TIME_SIG_0..=smufl::TIME_SIG_9);
    assert_eq!(digits.len(), 1, "only the beat count is set as a digit");
    let notes = glyphs_in_range(&dl, smufl::MET_NOTE_QUARTER_UP..=smufl::MET_NOTE_QUARTER_UP);
    assert_eq!(notes.len(), 1, "the denominator is drawn as a quarter note");
}

#[test]
fn legacy_spanning_preset_restores_outside_staff_digits() {
    let (dl, config) = layout_styled(Some("spanning"));
    let sp = config.sp;
    let staff_y = top_staff_y(&dl);
    assert!(
        glyphs_in_range(&dl, smufl::TIME_SIG_0..=smufl::TIME_SIG_9).is_empty(),
        "legacy spanning must not fall back to regular digits"
    );
    let digits = glyphs_in_range(&dl, smufl::TIME_SIG_LARGE_0..=smufl::TIME_SIG_LARGE_9);
    assert_eq!(digits.len(), 2, "the group meter is a stacked pair");
    assert!((digits[0].3 - 8.0 * sp).abs() < 0.01);
    let middle = staff_y + 2.0 * sp;
    let (top, bottom) = (
        digits.iter().map(|g| g.1).fold(f64::INFINITY, f64::min),
        digits.iter().map(|g| g.1).fold(f64::NEG_INFINITY, f64::max),
    );
    assert!(
        top < middle && bottom > middle,
        "the pair straddles the middle of the staff it spans"
    );
}

#[test]
fn score_and_parts_styles_are_resolved_independently() {
    let styles = TimeSignatureStyles {
        score: Some(TimeSignatureSettings {
            scale: 1.5,
            ..TimeSignatureSettings::default()
        }),
        parts: Some(TimeSignatureSettings::default()),
    };
    assert_eq!(styles.resolve(LayoutContext::Score).scale, 1.5);
    assert_eq!(
        styles.resolve(LayoutContext::Part),
        TimeSignatureSettings::default()
    );
    assert_eq!(
        TimeSignatureStyles::default().resolve(LayoutContext::Score),
        TimeSignatureSettings::default(),
        "a document that says nothing engraves normal meters"
    );
}

#[test]
fn a_part_score_definition_reads_the_parts_style() {
    // Two score definitions over the same two parts: index 0 is the full
    // score, index 1 draws one part — the shape the editor's "add part" flow
    // produces. The document asks for large meters in the score and ordinary
    // ones in the parts.
    let json = r#"{
        "mnx": {"version": 1},
        "global": {"measures": [{"time": {"count": 4, "unit": 4}}]},
        "parts": [
            {"id": "p1", "name": "Flute", "measures": [{
                "clefs": [{"clef": {"sign": "G", "staffPosition": -2}}],
                "sequences": [{"content": [{"duration": {"base": "whole"}, "notes": [{"pitch": {"step": "C", "octave": 5}}]}]}]
            }]},
            {"id": "p2", "name": "Oboe", "measures": [{
                "clefs": [{"clef": {"sign": "F", "staffPosition": 2}}],
                "sequences": [{"content": [{"duration": {"base": "whole"}, "notes": [{"pitch": {"step": "C", "octave": 3}}]}]}]
            }]}
        ],
        "layouts": [
            {"id": "L-full", "content": [
                {"type": "staff", "sources": [{"part": "p1"}]},
                {"type": "staff", "sources": [{"part": "p2"}]}
            ]},
            {"id": "L-p1", "content": [{"type": "staff", "sources": [{"part": "p1"}]}]}
        ],
        "scores": [
            {"name": "Full Score", "layout": "L-full"},
            {"name": "Flute", "layout": "L-p1"}
        ],
        "_x": {"viritura": {"timeSignatures": {"score": "large", "parts": "normal"}}}
    }"#;

    let score = parse_mnx(json).expect("fixture parses");
    let config = LayoutConfig::default();
    let sp = config.sp;

    let score_dl = crate::layout::layout_with_mnx_scores(&score, &config, 0);
    let part_dl = crate::layout::layout_with_mnx_scores(&score, &config, 1);

    let score_digits = glyphs_in_range(&score_dl, smufl::TIME_SIG_0..=smufl::TIME_SIG_9);
    let part_digits = glyphs_in_range(&part_dl, smufl::TIME_SIG_0..=smufl::TIME_SIG_9);
    assert!(
        !score_digits.is_empty() && !part_digits.is_empty(),
        "both layouts engrave the meter"
    );
    assert!(
        score_digits[0].3 > 4.0 * sp,
        "the conductor's score gets the large meter"
    );
    assert!(
        (part_digits[0].3 - 4.0 * sp).abs() < 0.01,
        "the player's part gets an ordinary staff-size meter"
    );
}

#[test]
fn per_group_distribution_draws_one_meter_for_a_bracket_group() {
    let json = r#"{
        "mnx": {"version": 1},
        "global": {"measures": [{"time": {"count": 4, "unit": 4}}]},
        "parts": [
            {"id": "p1", "name": "Flute", "measures": [{
                "clefs": [{"clef": {"sign": "G", "staffPosition": -2}}],
                "sequences": [{"content": [{"duration": {"base": "whole"}, "notes": [{"pitch": {"step": "C", "octave": 5}}]}]}]
            }]},
            {"id": "p2", "name": "Oboe", "measures": [{
                "clefs": [{"clef": {"sign": "G", "staffPosition": -2}}],
                "sequences": [{"content": [{"duration": {"base": "whole"}, "notes": [{"pitch": {"step": "E", "octave": 5}}]}]}]
            }]}
        ],
        "layouts": [{"id": "L", "content": [{
            "type": "group", "symbol": "bracket", "content": [
                {"type": "staff", "sources": [{"part": "p1"}]},
                {"type": "staff", "sources": [{"part": "p2"}]}
            ]
        }]}],
        "scores": [{"name": "Full Score", "layout": "L"}],
        "_x": {"viritura": {"timeSignatures": {"score": {
            "distribution": "perGroup",
            "position": "top",
            "scale": 1.25
        }}}}
    }"#;
    let score = parse_mnx(json).expect("fixture parses");
    let dl = crate::layout::layout_with_mnx_scores(&score, &LayoutConfig::default(), 0);
    let digits = glyphs_in_range(&dl, smufl::TIME_SIG_0..=smufl::TIME_SIG_9);

    assert_eq!(
        digits.len(),
        2,
        "one 4/4 meter is shared by the two-staff bracket group"
    );
    assert!(digits.iter().all(|digit| (digit.3 - 60.0).abs() < 0.01));
}

// ── Grouping display (additive numerator / grouping annotation) ───────────
//
// These exercise `time_signature_layout`'s grouping-display axis directly
// (unit-level geometry) and the cascade through a full score layout
// (house style, per-occurrence, and per-staff overrides).

use crate::model::time::GroupingDisplay;

fn irregular_ts() -> TimeSignature {
    // 7/8 grouped 3+2+2 (the automatic default for 7/8). These unit tests
    // force each display mode, so default-ness does not matter here.
    TimeSignature {
        count: 7,
        unit: 8,
        display: None,
        beat_structure: Some(vec![3, 2, 2]),
        grouping_display: None,
    }
}

#[test]
fn additive_numerator_joins_beat_groups_with_the_small_plus_glyph() {
    let ts = irregular_ts();
    let settings = TimeSignatureSettings::default();
    let standard = time_signature_layout(settings, &ts, 0.0, 0.0, 4.0, 1.0, None);
    let additive = time_signature_layout(
        settings,
        &ts,
        0.0,
        0.0,
        4.0,
        1.0,
        Some(GroupingDisplay::Additive),
    );

    let plus_glyphs = additive
        .glyphs
        .iter()
        .filter(|g| g.codepoint == smufl::TIME_SIG_PLUS_SMALL)
        .count();
    assert_eq!(
        plus_glyphs, 2,
        "3+2+2 has two plus signs joining its three groups"
    );
    let plus_y = additive
        .glyphs
        .iter()
        .find(|g| g.codepoint == smufl::TIME_SIG_PLUS_SMALL)
        .unwrap()
        .y;
    let numerator_y = additive
        .glyphs
        .iter()
        .filter(|g| (smufl::TIME_SIG_0..=smufl::TIME_SIG_9).contains(&g.codepoint))
        .map(|g| g.y)
        .fold(f64::INFINITY, f64::min);
    assert!(
        plus_y < numerator_y,
        "the plus crossbar should be lifted clear of the numerator staff line"
    );
    let numerator_digits = additive
        .glyphs
        .iter()
        .filter(|g| (smufl::TIME_SIG_0..=smufl::TIME_SIG_9).contains(&g.codepoint))
        .count();
    // Three numerator digits (3, 2, 2) plus one denominator digit (8).
    assert_eq!(numerator_digits, 4);
    assert!(
        additive.width > standard.width,
        "an additive numerator reserves more width than the plain count"
    );
    // Reserving the correct width: prefix_reserve must grow the same way.
    assert!(
        prefix_reserve(settings, &ts, 1.0, Some(GroupingDisplay::Additive))
            > prefix_reserve(settings, &ts, 1.0, None)
    );
}

#[test]
fn grouping_annotation_adds_a_row_above_the_ordinary_meter() {
    let ts = irregular_ts();
    let settings = TimeSignatureSettings::default();
    let standard = time_signature_layout(settings, &ts, 0.0, 0.0, 4.0, 1.0, None);
    let annotated = time_signature_layout(
        settings,
        &ts,
        0.0,
        0.0,
        4.0,
        1.0,
        Some(GroupingDisplay::Annotation),
    );

    // The ordinary "7/8" numeral pair is still present...
    let plain_numerator = annotated
        .glyphs
        .iter()
        .filter(|g| g.codepoint == smufl::TIME_SIG_7)
        .count();
    assert_eq!(plain_numerator, 1, "the ordinary numerator 7 is unchanged");
    // ...plus generated bold system text above it.
    let annotation = annotated.annotation.as_ref().unwrap();
    assert_eq!(annotation.text, "3+2+2");
    assert!(
        annotation.y < standard.top_y,
        "the annotation baseline should sit above the ordinary meter"
    );
    assert!(
        annotated.top_y < standard.top_y,
        "the annotation extends the layout's ink upward"
    );
    assert!(
        annotated.glyphs.len() == standard.glyphs.len(),
        "annotation must not add glyphs inside the time signature"
    );
}

#[test]
fn tempo_stacks_above_grouping_annotation_text() {
    let events = (0..7)
        .map(|_| r#"{"duration":{"base":"eighth"},"notes":[{"pitch":{"step":"C","octave":5}}]}"#)
        .collect::<Vec<_>>()
        .join(",");
    let json = format!(
        r#"{{
          "mnx": {{"version": 1}},
          "global": {{"measures": [{{
            "time": {{"count":7,"unit":8,"_x":{{"viritura":{{
              "beatStructure":[3,2,2],"groupingDisplay":"annotation"
            }}}}}},
            "tempos": [{{"bpm":120,"value":{{"base":"quarter"}},"_x":{{"viritura":{{"text":[{{"text":"Allegro"}}]}}}}}}]
          }}]}},
          "parts": [{{"measures":[{{"sequences":[{{"content":[{events}]}}]}}]}}]
        }}"#
    );
    let score = parse_mnx(&json).unwrap();
    let dl = layout_score(&score, 0, &LayoutConfig::default());
    let annotation_y = dl.commands.iter().find_map(|command| match command {
        RenderCommand::DrawText { text, y, .. } if text == "3+2+2" => Some(*y),
        _ => None,
    });
    let tempo_y = dl.commands.iter().find_map(|command| match command {
        RenderCommand::DrawText { text, y, .. } if text.contains("Allegro") => Some(*y),
        _ => None,
    });
    assert!(
        tempo_y.expect("tempo text command")
            < annotation_y.expect("grouping annotation text command"),
        "tempo text must stack above grouping annotation text"
    );
}

#[test]
fn staff_time_signatures_center_in_the_widest_shared_slot() {
    let json = r#"{
      "mnx": {"version": 1},
      "global": {"measures": [{"time": {
        "count": 7, "unit": 8,
        "_x": {"viritura": {
          "beatStructure": [3,2,2], "groupingDisplay": "additive"
        }}
      }}]},
      "parts": [
        {"measures": [{"sequences": [], "_x": {"viritura": {
          "groupingDisplayOverrides": [{"staff": 1, "groupingDisplay": "standard"}]
        }}}]},
        {"measures": [{"sequences": []}]}
      ]
    }"#;
    let score = parse_mnx(json).unwrap();
    let upper = resolve_measures(&score, 0);
    let lower = resolve_measures(&score, 1);
    let config = LayoutConfig::default();
    let sp = config.sp;
    let aligned = compute_max_prefix_width([&upper[0], &lower[0]], sp, true, &config);
    let layout = |measure: &ResolvedMeasure| {
        prefix_layout(
            measure,
            sp,
            true,
            Some(aligned),
            None,
            PrefixContext::Alignment,
            &config,
        )
    };
    let upper_layout = layout(&upper[0]);
    let lower_layout = layout(&lower[0]);
    let center = |prefix: &PrefixLayout| {
        prefix.time_signature_x_offset.unwrap() + prefix.time_signature_reserve.unwrap() * 0.5
    };
    assert!(
        (center(&upper_layout) - center(&lower_layout)).abs() < 0.001,
        "staff-local meters must share one horizontal center"
    );
}

#[test]
fn staff_local_meter_prints_its_own_glyph_at_the_global_time_signature_occurrence() {
    // Global 3/4 with staff 1 declaring a synchronous sharedDuration 6/8
    // staff-local meter from measure 1 onward — both have equal measure
    // durations (3 quarter-note beats), so `sharedDuration` validates.
    let json = r#"{
      "mnx": {"version": 1},
      "global": {"measures": [{"time": {"count": 3, "unit": 4}}]},
      "parts": [{"measures": [{
        "sequences": [],
        "_x": {"viritura": {"staffMeters": [
          {"staff": 1, "meter": {"count": 6, "unit": 8}, "synchronization": "sharedDuration"}
        ]}}
      }]}]
    }"#;
    let score = parse_mnx(json).unwrap();
    let resolved = resolve_measures(&score, 0);
    let rm = &resolved[0];

    assert!(
        rm.effective_staff_meter.is_some(),
        "staff 1 should resolve an effective staff-local meter"
    );
    let effective = rm.effective_staff_meter.as_ref().unwrap();
    assert_eq!(effective.time_signature.count, 6);
    assert_eq!(effective.time_signature.unit, 8);

    // The global measure authors a time signature at index 0, so a glyph is
    // due — but it must show the staff-local 6/8, not the global 3/4.
    let displayed = rm.displayed_time_signature().expect("time sig is due");
    assert_eq!(displayed.count, 6);
    assert_eq!(displayed.unit, 8);
    assert_eq!(
        rm.global.time.as_ref().unwrap().count,
        3,
        "global itself is untouched"
    );

    // Automatic beaming keys off the same effective meter.
    assert_eq!(rm.effective_beat_meter().count, 6);
    assert_eq!(rm.effective_beat_meter().unit, 8);
}

#[test]
fn staff_meter_set_prints_a_glyph_even_with_no_global_time_change() {
    // Global 4/4 declared once at measure 0; no further global `time` change.
    // Staff 1 declares a fitMeasure 12/8 staff-local meter starting at
    // measure 1 (mid-piece), where `global.time` is None. A staff beginning
    // a staff-local meter is itself a printed occurrence for that staff,
    // independent of any global change.
    let json = r#"{
      "mnx": {"version": 1},
      "global": {"measures": [{"time": {"count": 4, "unit": 4}}, {}]},
      "parts": [{"measures": [
        {"sequences": []},
        {
          "sequences": [],
          "_x": {"viritura": {"staffMeters": [
            {"staff": 1, "meter": {"count": 12, "unit": 8}, "synchronization": "fitMeasure"}
          ]}}
        }
      ]}]
    }"#;
    let score = parse_mnx(json).unwrap();
    let resolved = resolve_measures(&score, 0);

    // Measure 0: no staffMeters entry, global.time is Some (the piece's
    // initial signature) -> the global 4/4 prints, as always.
    let m0_displayed = resolved[0]
        .displayed_time_signature()
        .expect("initial time sig prints");
    assert_eq!((m0_displayed.count, m0_displayed.unit), (4, 4));

    // Measure 1: global.time is None here, but staff 1 authors a fresh Set
    // -> a glyph is still due, showing the new staff-local 12/8.
    assert!(
        resolved[1].global.time.is_none(),
        "no global time change at measure 1"
    );
    let m1_displayed = resolved[1]
        .displayed_time_signature()
        .expect("a staff-local Set must print even with no global time change");
    assert_eq!((m1_displayed.count, m1_displayed.unit), (12, 8));
}

#[test]
fn staff_meter_reset_prints_the_global_meter_even_with_no_global_time_change() {
    // Staff 1 declares a fitMeasure 6/8 at measure 0 (alongside the global
    // 2/4), then resets back to the global meter at measure 1, where
    // `global.time` is None. The reset must still print — showing the
    // global meter the staff just returned to.
    let json = r#"{
      "mnx": {"version": 1},
      "global": {"measures": [{"time": {"count": 2, "unit": 4}}, {}]},
      "parts": [{"measures": [
        {
          "sequences": [],
          "_x": {"viritura": {"staffMeters": [
            {"staff": 1, "meter": {"count": 6, "unit": 8}, "synchronization": "fitMeasure"}
          ]}}
        },
        {
          "sequences": [],
          "_x": {"viritura": {"staffMeters": [{"staff": 1, "useGlobal": true}]}}
        }
      ]}]
    }"#;
    let score = parse_mnx(json).unwrap();
    let resolved = resolve_measures(&score, 0);

    assert!(
        resolved[1].global.time.is_none(),
        "no global time change at measure 1"
    );
    assert!(
        resolved[1].effective_staff_meter.is_none(),
        "staff 1 has reset back to following the global meter"
    );
    let m1_displayed = resolved[1]
        .displayed_time_signature()
        .expect("a staff-local Reset must print even with no global time change");
    assert_eq!(
        (m1_displayed.count, m1_displayed.unit),
        (2, 4),
        "reset measure shows the global meter the staff returned to"
    );
}

#[test]
fn unchanged_inherited_staff_meter_does_not_reprint() {
    // Staff 1 declares a fitMeasure 6/8 at measure 0; measures 1 and 2 carry
    // no staffMeters entry at all (they simply inherit) and no global time
    // change either -> neither should print a time signature, even though
    // both still have an effective staff-local meter in force.
    let json = r#"{
      "mnx": {"version": 1},
      "global": {"measures": [{"time": {"count": 2, "unit": 4}}, {}, {}]},
      "parts": [{"measures": [
        {
          "sequences": [],
          "_x": {"viritura": {"staffMeters": [
            {"staff": 1, "meter": {"count": 6, "unit": 8}, "synchronization": "fitMeasure"}
          ]}}
        },
        {"sequences": []},
        {"sequences": []}
      ]}]
    }"#;
    let score = parse_mnx(json).unwrap();
    let resolved = resolve_measures(&score, 0);

    assert!(
        resolved[0].displayed_time_signature().is_some(),
        "the initial declaration prints"
    );
    assert!(
        resolved[1].effective_staff_meter.is_some(),
        "measure 1 still inherits the fitMeasure 6/8"
    );
    assert!(
        resolved[1].displayed_time_signature().is_none(),
        "measure 1 has no fresh staffMeters entry and no global change -> no reprint"
    );
    assert!(
        resolved[2].effective_staff_meter.is_some(),
        "measure 2 still inherits the fitMeasure 6/8"
    );
    assert!(
        resolved[2].displayed_time_signature().is_none(),
        "measure 2 has no fresh staffMeters entry and no global change -> no reprint"
    );
}

#[test]
fn inherited_staff_meter_does_not_reprint_for_a_global_only_change() {
    let json = r#"{
      "mnx": {"version": 1},
      "global": {"measures": [
        {"time": {"count": 2, "unit": 4}},
        {"time": {"count": 4, "unit": 4}}
      ]},
      "parts": [{"measures": [
        {
          "sequences": [],
          "_x": {"viritura": {"staffMeters": [
            {"staff": 1, "meter": {"count": 6, "unit": 8}, "synchronization": "fitMeasure"}
          ]}}
        },
        {"sequences": []}
      ]}]
    }"#;
    let score = parse_mnx(json).unwrap();
    let resolved = resolve_measures(&score, 0);

    assert_eq!(
        resolved[1]
            .effective_staff_meter
            .as_ref()
            .expect("local meter remains active")
            .ratio_to_global,
        crate::model::staff_meter::Fraction::new(4, 3)
    );
    assert!(
        resolved[1].displayed_time_signature().is_none(),
        "an inherited local meter must ignore a global-only signature change"
    );
}

#[test]
fn single_group_structure_never_engraves_additive_or_annotation_glyphs() {
    // An authored beatStructure of one all-encompassing group has nothing to
    // add, even when a mode is explicitly forced.
    let ts = TimeSignature {
        count: 4,
        unit: 4,
        display: None,
        beat_structure: Some(vec![4]),
        grouping_display: Some(GroupingDisplay::Additive),
    };
    let settings = TimeSignatureSettings::default();
    let layout = time_signature_layout(
        settings,
        &ts,
        0.0,
        0.0,
        4.0,
        1.0,
        Some(GroupingDisplay::Annotation),
    );
    assert!(
        layout
            .glyphs
            .iter()
            .all(|g| g.codepoint != smufl::TIME_SIG_PLUS_SMALL),
        "a single-group structure falls back to a standard meter"
    );
}

#[test]
fn common_time_display_ignores_grouping_display_entirely() {
    let ts = TimeSignature {
        count: 4,
        unit: 4,
        display: Some(TimeSignatureDisplay::Common),
        beat_structure: Some(vec![2, 2]),
        grouping_display: Some(GroupingDisplay::Additive),
    };
    let settings = TimeSignatureSettings::default();
    let layout = time_signature_layout(
        settings,
        &ts,
        0.0,
        0.0,
        4.0,
        1.0,
        Some(GroupingDisplay::Annotation),
    );
    assert_eq!(layout.glyphs.len(), 1, "still just the common-time symbol");
    assert_eq!(layout.glyphs[0].codepoint, smufl::TIME_SIG_COMMON);
}

fn score_with_house_style_and_time(global_time_json: &str, house_style_json: &str) -> Score {
    let json = format!(
        r#"{{
            "mnx": {{"version": 1}},
            "global": {{"measures": [{{"time": {global_time_json}}}]}},
            "parts": [{{"measures": [
                {{
                    "clefs": [{{"clef": {{"sign": "G", "staffPosition": -2}}}}],
                    "sequences": [{{"content": [
                        {{"duration": {{"base": "whole"}}, "notes": [{{"pitch": {{"step": "C", "octave": 5}}}}]}}
                    ]}}]
                }}
            ]}}],
            "_x": {{"viritura": {{"timeSignatures": {{"score": {house_style_json}}}}}}}
        }}"#
    );
    parse_mnx(&json).expect("fixture parses")
}

#[test]
fn house_style_additive_applies_only_to_non_default_meters() {
    // A 7/8 authored 2+2+3 is non-default (the default is 3+2+2): the house
    // style applies.
    let irregular = score_with_house_style_and_time(
        r#"{"count": 7, "unit": 8, "_x": {"viritura": {"beatStructure": [2, 2, 3]}}}"#,
        r#"{"nonDefaultGroupingDisplay": "additive"}"#,
    );
    let dl = layout_score(&irregular, 0, &LayoutConfig::default());
    assert!(
        !glyphs_in_range(&dl, smufl::TIME_SIG_PLUS_SMALL..=smufl::TIME_SIG_PLUS_SMALL).is_empty(),
        "the non-default 7/8 grouping is engraved additively"
    );

    // An ordinary 4/4 with no authored beatStructure must stay standard —
    // never "1+1+1+1" — under the very same house style.
    let ordinary = score_with_house_style_and_time(
        r#"{"count": 4, "unit": 4}"#,
        r#"{"nonDefaultGroupingDisplay": "additive"}"#,
    );
    let dl = layout_score(&ordinary, 0, &LayoutConfig::default());
    assert!(
        glyphs_in_range(&dl, smufl::TIME_SIG_PLUS_SMALL..=smufl::TIME_SIG_PLUS_SMALL).is_empty(),
        "an ordinary default meter never engraves additive/annotation glyphs"
    );
}

#[test]
fn time_occurrence_override_forces_annotation_without_house_style() {
    let json = r#"{
        "mnx": {"version": 1},
        "global": {"measures": [{"time": {
            "count": 7, "unit": 8,
            "_x": {"viritura": {"beatStructure": [3, 2, 2], "groupingDisplay": "annotation"}}
        }}]},
        "parts": [{"measures": [
            {
                "clefs": [{"clef": {"sign": "G", "staffPosition": -2}}],
                "sequences": [{"content": [
                    {"duration": {"base": "whole"}, "notes": [{"pitch": {"step": "C", "octave": 5}}]}
                ]}]
            }
        ]}]
    }"#;
    let score = parse_mnx(json).expect("fixture parses");
    let dl = layout_score(&score, 0, &LayoutConfig::default());
    let plain_numerator = glyphs_in_range(&dl, smufl::TIME_SIG_7..=smufl::TIME_SIG_7);
    assert_eq!(plain_numerator.len(), 1, "the ordinary 7/8 numeral remains");
    assert!(
        dl.commands.iter().any(
            |command| matches!(command, RenderCommand::DrawText { text, font, .. }
                if text == "3+2+2" && font == "serif bold")
        ),
        "the occurrence override forces bold grouping text with no house style set"
    );
}

#[test]
fn staff_occurrence_override_wins_over_time_occurrence_and_house_style() {
    // Two-staff grand-staff-style part: staff 1 forces standard, staff 2
    // takes the time signature's own "additive" occurrence override. The
    // document house style (also additive) never gets a chance to apply.
    let json = r#"{
        "mnx": {"version": 1},
        "global": {"measures": [{"time": {
            "count": 7, "unit": 8,
            "_x": {"viritura": {"beatStructure": [3, 2, 2], "groupingDisplay": "additive"}}
        }}]},
        "parts": [{"staves": 2, "measures": [
            {
                "clefs": [
                    {"clef": {"sign": "G", "staffPosition": -2}, "staff": 1},
                    {"clef": {"sign": "F", "staffPosition": 2}, "staff": 2}
                ],
                "sequences": [
                    {"staff": 1, "content": [
                        {"duration": {"base": "whole"}, "notes": [{"pitch": {"step": "C", "octave": 5}}]}
                    ]},
                    {"staff": 2, "content": [
                        {"duration": {"base": "whole"}, "notes": [{"pitch": {"step": "C", "octave": 3}}]}
                    ]}
                ],
                "_x": {"viritura": {"groupingDisplayOverrides": [
                    {"staff": 1, "groupingDisplay": "standard"}
                ]}}
            }
        ]}],
        "_x": {"viritura": {"timeSignatures": {"score": {"nonDefaultGroupingDisplay": "additive"}}}}
    }"#;
    let score = parse_mnx(json).expect("fixture parses");
    let dl = layout_score(&score, 0, &LayoutConfig::default());
    let plus_glyphs = glyphs_in_range(&dl, smufl::TIME_SIG_PLUS_SMALL..=smufl::TIME_SIG_PLUS_SMALL);
    assert_eq!(
        plus_glyphs.len(),
        2,
        "only staff 2's meter is additive (3+2+2 has two pluses); staff 1's override forces standard"
    );
}

/// MNX `clef.hide: true` suppresses the clef's glyph entirely (like CSS
/// `display:none`, not `visibility:hidden`) — no G clef glyph should render
/// for a system's initial clef when hidden.
#[test]
fn test_hidden_clef_renders_no_glyph() {
    let json = r#"{
        "mnx": {"version": 1},
        "global": {"measures": [{"time": {"count": 4, "unit": 4}}]},
        "parts": [{"measures": [{
            "clefs": [{"clef": {"sign": "G", "staffPosition": -2, "hide": true}}],
            "sequences": [{"content": [
                {"duration": {"base": "whole"}, "notes": [{"pitch": {"step": "C", "octave": 5}}]}
            ]}]
        }]}]
    }"#;

    let score = parse_mnx(json).unwrap();
    let config = LayoutConfig::default();
    let dl = layout_score(&score, 0, &config);

    let g_clef_glyphs: Vec<_> = dl
        .commands
        .iter()
        .filter(|cmd| matches!(cmd, RenderCommand::DrawGlyph { codepoint, .. } if *codepoint == smufl::G_CLEF))
        .collect();
    assert_eq!(
        g_clef_glyphs.len(),
        0,
        "a hidden clef must not render a glyph"
    );
}

/// A hidden clef must reserve no horizontal space (MNX: "without any space
/// allocated for the clef"). Comparing the first note's x position between a
/// hidden and a visible clef isolates the reclaimed prefix width.
#[test]
fn test_hidden_clef_reserves_no_prefix_space() {
    let make_json = |hide: bool| -> String {
        format!(
            r#"{{
                "mnx": {{"version": 1}},
                "global": {{"measures": [{{"time": {{"count": 4, "unit": 4}}}}]}},
                "parts": [{{"measures": [{{
                    "clefs": [{{"clef": {{"sign": "G", "staffPosition": -2, "hide": {hide}}}}}],
                    "sequences": [{{"content": [
                        {{"duration": {{"base": "whole"}}, "notes": [{{"pitch": {{"step": "C", "octave": 5}}}}]}}
                    ]}}]
                }}]}}]
            }}"#
        )
    };

    let config = LayoutConfig::default();
    let visible_score = parse_mnx(&make_json(false)).unwrap();
    let hidden_score = parse_mnx(&make_json(true)).unwrap();
    let visible_dl = layout_score(&visible_score, 0, &config);
    let hidden_dl = layout_score(&hidden_score, 0, &config);

    let first_notehead_x = |dl: &DisplayList| -> f64 {
        dl.commands
            .iter()
            .find_map(|cmd| {
                if let RenderCommand::DrawGlyph { x, codepoint, .. } = cmd {
                    if *codepoint == smufl::NOTEHEAD_WHOLE {
                        return Some(*x);
                    }
                }
                None
            })
            .expect("expected a whole notehead glyph")
    };

    let visible_x = first_notehead_x(&visible_dl);
    let hidden_x = first_notehead_x(&hidden_dl);
    assert!(
        hidden_x < visible_x,
        "hidden clef should reclaim its prefix space, moving the first note left (visible x={visible_x}, hidden x={hidden_x})"
    );
}

/// A hidden clef still governs pitch placement for notes under it — `hide`
/// only suppresses the glyph and its reserved space, not the clef's pitch
/// reference (per MNX semantics, akin to CSS `display:none`).
#[test]
fn test_hidden_clef_still_governs_pitch_reference() {
    let make_json = |hide: bool| -> String {
        format!(
            r#"{{
                "mnx": {{"version": 1}},
                "global": {{"measures": [{{"time": {{"count": 4, "unit": 4}}}}]}},
                "parts": [{{"measures": [{{
                    "clefs": [{{"clef": {{"sign": "F", "staffPosition": 2, "hide": {hide}}}}}],
                    "sequences": [{{"content": [
                        {{"duration": {{"base": "whole"}}, "notes": [{{"pitch": {{"step": "C", "octave": 3}}}}]}}
                    ]}}]
                }}]}}]
            }}"#
        )
    };

    let config = LayoutConfig::default();
    let visible_score = parse_mnx(&make_json(false)).unwrap();
    let hidden_score = parse_mnx(&make_json(true)).unwrap();
    let visible_dl = layout_score(&visible_score, 0, &config);
    let hidden_dl = layout_score(&hidden_score, 0, &config);

    let notehead_y = |dl: &DisplayList| -> f64 {
        dl.commands
            .iter()
            .find_map(|cmd| {
                if let RenderCommand::DrawGlyph { y, codepoint, .. } = cmd {
                    if *codepoint == smufl::NOTEHEAD_WHOLE {
                        return Some(*y);
                    }
                }
                None
            })
            .expect("expected a whole notehead glyph")
    };

    assert_eq!(
        notehead_y(&visible_dl),
        notehead_y(&hidden_dl),
        "hiding a clef must not change the pitch reference used to place notes"
    );
}

/// Two parts with a clef change late in the second, edited in the first.
fn clef_index_document(count: usize) -> serde_json::Value {
    use serde_json::json;
    let measure = json!({"sequences":[{"content":[
        {"duration":{"base":"whole"},"notes":[{"pitch":{"step":"C","octave":4}}]}
    ]}]});
    let mut globals = vec![json!({}); count];
    globals[0] = json!({"time":{"count":4,"unit":4}});
    let part = |id: &str| json!({"id":id,"measures":vec![measure.clone(); count]});
    let mut value = json!({
        "mnx":{"version":1},
        "global":{"measures":globals},
        "parts":[part("p1"), part("p2")],
        "layouts":[{"id":"L","content":[
            {"type":"staff","sources":[{"part":"p1"}]},
            {"type":"staff","sources":[{"part":"p2"}]}
        ]}],
        "scores":[{"name":"Score","layout":"L"}]
    });
    value["parts"][1]["measures"][count - 3]["clefs"] =
        json!([{"clef":{"sign":"F","staffPosition":2}}]);
    value
}

/// Local edits rescan only the edited cells for start-of-measure clef
/// changes, and adding or removing a clef there matches a cold layout.
#[test]
fn clef_change_index_rescans_only_edited_cells() {
    use super::test_helpers::{set_classified_measure_edit, setup_cache_with_scoped_reuse};
    use serde_json::json;
    const EDIT: usize = 5;
    for (label, config) in [
        (
            "page",
            LayoutConfig {
                page_width: Some(816.0),
                ..LayoutConfig::default()
            },
        ),
        (
            "horizon",
            LayoutConfig {
                horizon_chunk_width: Some(300.0),
                ..LayoutConfig::default()
            },
        ),
    ] {
        let mut first_scans: Vec<usize> = Vec::new();
        for count in [24, 72, 240] {
            let mut value = clef_index_document(count);
            let mut score = crate::parse::parse_mnx(&value.to_string()).unwrap();
            let mut cache = setup_cache_with_scoped_reuse();
            crate::layout::layout_with_mnx_scores_cached(&score, &config, 0, Some(&mut cache));
            for step in 0..3 {
                let previous = score.parts[0].measures[EDIT].clone();
                let edited = &mut value["parts"][0]["measures"][EDIT];
                match step {
                    0 => {
                        edited["sequences"][0]["content"][0]["notes"][0]["pitch"]["step"] =
                            json!("D")
                    }
                    1 => edited["clefs"] = json!([{"clef":{"sign":"F","staffPosition":2}}]),
                    _ => {
                        edited.as_object_mut().unwrap().remove("clefs");
                    }
                }
                score = crate::parse::parse_mnx(&value.to_string()).unwrap();
                set_classified_measure_edit(&mut cache, &score, 0, EDIT, &previous);
                let cached = crate::layout::layout_with_mnx_scores_cached(
                    &score,
                    &config,
                    0,
                    Some(&mut cache),
                );
                let scanned = cache.clef_change_cells_scanned();
                let expected = if config.horizon_chunk_width.is_some() {
                    let mut cold = cache.fresh_cache_with_horizon_partition(&config);
                    crate::layout::layout_with_mnx_scores_cached(
                        &score,
                        &config,
                        0,
                        Some(&mut cold),
                    )
                } else {
                    crate::layout::layout_with_mnx_scores(&score, &config, 0)
                };
                assert_eq!(
                    serde_json::to_value(&cached).unwrap(),
                    serde_json::to_value(&expected).unwrap(),
                    "{label} bars={count} step={step}"
                );
                // A pitch edit rescans the edited cell plus the short scoped
                // walk, independent of score length. Adding or removing a clef
                // carries new clef state to the end, which the resolver walks
                // as well, so only the pitch edit is held flat.
                if step == 0 {
                    let scanned = scanned.expect("index refreshed");
                    assert!(scanned <= 4, "{label} bars={count}: {scanned}");
                    first_scans.push(scanned);
                    assert_eq!(scanned, first_scans[0], "{label} bars={count}");
                }
            }
        }
    }
}
