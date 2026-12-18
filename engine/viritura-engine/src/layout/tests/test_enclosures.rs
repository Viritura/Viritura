use crate::layout::config::LayoutConfig;
use crate::layout::resolve::{
    detect_multimeasure_rest_groups, resolve_measures, split_authored_mmr_ranges,
};
use crate::layout::{layout_score, layout_with_mnx_scores};
use crate::model::NoteValueBase;
use crate::parse::parse_mnx;
use crate::render::smufl::smufl;
use crate::render::{BoundingBox, DisplayList, ElementKind, RenderCommand};
use serde_json::json;
use std::collections::HashMap;

fn glyph_bounds(display: &DisplayList, id: &str, codepoint: u32) -> BoundingBox {
    display
        .commands
        .iter()
        .zip(&display.element_ids)
        .find_map(|(command, element)| {
            let matches_id = element
                .as_deref()
                .is_some_and(|element| element.ends_with(id));
            let matches_glyph = match command {
                RenderCommand::DrawGlyph { codepoint: cp, .. }
                | RenderCommand::DrawStretchedGlyph { codepoint: cp, .. } => *cp == codepoint,
                _ => false,
            };
            (matches_id && matches_glyph)
                .then(|| command.bbox())
                .flatten()
        })
        .unwrap_or_else(|| panic!("missing glyph {codepoint:x} for {id}"))
}

fn assert_surrounds(left: &BoundingBox, right: &BoundingBox, content: &BoundingBox) {
    assert!(left.x + left.width < content.x);
    assert!(right.x > content.x + content.width);
    for side in [left, right] {
        assert!(side.y <= content.y);
        assert!(side.y + side.height >= content.y + content.height);
    }
}

#[test]
fn nested_accidental_and_dots_belong_to_only_the_marked_chord_note() {
    let score = parse_mnx(
        &json!({
            "mnx": {"version": 1, "support": {"useAccidentalDisplay": true}},
            "global": {"measures": [{"time": {"count": 4, "unit": 4}}]},
            "parts": [{"measures": [{"sequences": [{"content": [{
                "id": "chord", "duration": {"base": "quarter", "dots": 1},
                "notes": [
                    {"pitch": {"step": "F", "octave": 4, "alter": 1},
                     "accidentalDisplay": {"show": true, "enclosure": {"symbol": "parentheses"}},
                     "markings": {"enclosure": {"symbol": "brackets"}}},
                    {"pitch": {"step": "C", "octave": 5}}
                ]
            }]}]}]}]
        })
        .to_string(),
    )
    .unwrap();
    let display = layout_score(&score, 0, &LayoutConfig::default());
    let left = glyph_bounds(&display, "/chord/n0", smufl::ACCIDENTAL_BRACKET_LEFT);
    let right = glyph_bounds(&display, "/chord/n0", smufl::ACCIDENTAL_BRACKET_RIGHT);
    let head = glyph_bounds(&display, "/chord/n0", smufl::NOTEHEAD_BLACK);
    let accidental = display
        .element_bboxes
        .iter()
        .find(|bbox| bbox.element_id.ends_with("/chord/acc0"))
        .expect("nested accidental hit box")
        .bbox
        .clone();
    let dot = display
        .element_shapes
        .iter()
        .find(|shape| shape.element_id.ends_with("/chord/dot/0/0"))
        .and_then(|shape| shape.bbox(&display.commands))
        .expect("marked note's dot");
    assert_surrounds(&left, &right, &head.union(&accidental).union(&dot));
    assert!(display.commands.iter().zip(&display.element_ids).any(|(command, id)| {
        id.as_deref().is_some_and(|id| id.ends_with("/chord/acc0"))
            && matches!(command, RenderCommand::DrawGlyph { codepoint, .. } if *codepoint == smufl::ACCIDENTAL_PARENS_LEFT)
    }));
    assert!(!display
        .commands
        .iter()
        .zip(&display.element_ids)
        .any(|(command, id)| {
            id.as_deref().is_some_and(|id| id.ends_with("/chord/n1"))
                && matches!(command, RenderCommand::DrawStretchedGlyph { .. })
        }));
    for side in [&left, &right] {
        assert!(display
            .element_bboxes
            .iter()
            .any(|entry| entry.element_id.ends_with("/chord/n0") && &entry.bbox == side));
        assert!(display.element_shapes.iter().any(|shape| {
            shape.element_id.ends_with("/chord/n0")
                && shape.kind == ElementKind::Notehead
                && shape.bbox(&display.commands).as_ref() == Some(side)
        }));
    }
}

#[test]
fn dotted_and_full_measure_rests_have_enclosures_and_clear_neighbors() {
    let score = parse_mnx(&json!({
        "mnx": {"version": 1},
        "global": {"measures": [{"time": {"count": 1, "unit": 4}}, {}]},
        "parts": [{"measures": [
            {"sequences": [{"content": [
                {"id": "rest", "duration": {"base": "128th", "dots": 2},
                 "rest": {"markings": {"enclosure": {"symbol": "parentheses"}}}},
                {"id": "next", "duration": {"base": "128th"},
                 "notes": [{"pitch": {"step": "B", "octave": 4}, "markings": {"enclosure": {"symbol": "brackets"}}}]}
            ]}]},
            {"sequences": [{"content": [], "fullMeasure": {
                "id": "full", "visualDuration": {"base": "whole", "dots": 1},
                "markings": {"enclosure": {"symbol": "brackets"}}
            }}]}
        ]}]
    }).to_string()).unwrap();
    let config = LayoutConfig::default();
    let display = layout_score(&score, 0, &config);
    let left = glyph_bounds(&display, "/rest", smufl::NOTEHEAD_PARENTHESIS_LEFT);
    let right = glyph_bounds(&display, "/rest", smufl::NOTEHEAD_PARENTHESIS_RIGHT);
    let rest = glyph_bounds(
        &display,
        "/rest",
        smufl::rest_glyph(&NoteValueBase::HundredTwentyEighth),
    );
    assert_surrounds(&left, &right, &rest);
    let dots: Vec<_> = display
        .commands
        .iter()
        .filter_map(|command| match command {
            RenderCommand::DrawGlyph { codepoint, .. } if *codepoint == smufl::AUGMENTATION_DOT => {
                command.bbox()
            }
            _ => None,
        })
        .filter(|dot| dot.x > rest.x && dot.x < right.x)
        .collect();
    assert_eq!(dots.len(), 2);
    for dot in dots {
        assert_surrounds(&left, &right, &dot);
    }
    let next_left = glyph_bounds(&display, "/next/n0", smufl::ACCIDENTAL_BRACKET_LEFT);
    assert!(
        right.x + right.width < next_left.x,
        "adjacent enclosed ink must not collide"
    );

    let full_left = glyph_bounds(&display, "/full", smufl::ACCIDENTAL_BRACKET_LEFT);
    let full_right = glyph_bounds(&display, "/full", smufl::ACCIDENTAL_BRACKET_RIGHT);
    let whole_rest = glyph_bounds(&display, "/full", smufl::REST_WHOLE);
    assert_surrounds(&full_left, &full_right, &whole_rest);
    let full_dot = display
        .commands
        .iter()
        .filter_map(|command| match command {
            RenderCommand::DrawGlyph { codepoint, .. } if *codepoint == smufl::AUGMENTATION_DOT => {
                command.bbox()
            }
            _ => None,
        })
        .find(|dot| dot.x > whole_rest.x && dot.x < full_right.x)
        .expect("full-measure rest dot");
    assert_surrounds(&full_left, &full_right, &full_dot);
    let bar = display
        .measure_bounds
        .iter()
        .find(|bounds| bounds.index == 1)
        .unwrap();
    assert!(full_left.x > bar.x);
    assert!(full_right.x + full_right.width < bar.x + bar.width);
}

#[test]
fn enclosed_note_in_a_second_does_not_cover_the_other_chord_note() {
    for (marked_index, stem) in [(0, "up"), (1, "up"), (0, "down"), (1, "down")] {
        let mut notes = json!([
            {"pitch": {"step": "C", "octave": 5, "alter": 1},
             "accidentalDisplay": {"show": true, "enclosure": {"symbol": "parentheses"}}},
            {"pitch": {"step": "D", "octave": 5, "alter": -1},
             "accidentalDisplay": {"show": true}}
        ]);
        notes[marked_index]["markings"] = json!({"enclosure": {"symbol": "brackets"}});
        let score = parse_mnx(
            &json!({
                "mnx": {"version": 1, "support": {"useAccidentalDisplay": true}},
                "global": {"measures": [{"time": {"count": 4, "unit": 4}}]},
                "parts": [{"measures": [{"sequences": [{"content": [{
                    "id": "second", "duration": {"base": "quarter", "dots": 1}, "notes": notes,
                    "stemDirection": stem
                }]}]}]}]
            })
            .to_string(),
        )
        .unwrap();
        let display = layout_score(&score, 0, &LayoutConfig::default());
        let marked_id = format!("/second/n{marked_index}");
        let other_id = format!("/second/n{}", 1 - marked_index);
        let left = glyph_bounds(&display, &marked_id, smufl::ACCIDENTAL_BRACKET_LEFT);
        let right = glyph_bounds(&display, &marked_id, smufl::ACCIDENTAL_BRACKET_RIGHT);
        let marked = glyph_bounds(&display, &marked_id, smufl::NOTEHEAD_BLACK);
        let other = glyph_bounds(&display, &other_id, smufl::NOTEHEAD_BLACK);
        let dot = |index| {
            let id = format!("/second/dot/{index}/0");
            display
                .element_shapes
                .iter()
                .find(|shape| shape.element_id.ends_with(&id))
                .and_then(|shape| shape.bbox(&display.commands))
                .expect("chord dot")
        };
        let accidental = |index| {
            let id = format!("/second/acc{index}");
            display
                .element_bboxes
                .iter()
                .find(|entry| entry.element_id.ends_with(&id))
                .expect("chord accidental")
                .bbox
                .clone()
        };
        assert_surrounds(
            &left,
            &right,
            &marked
                .union(&dot(marked_index))
                .union(&accidental(marked_index)),
        );
        for unrelated in [other, dot(1 - marked_index), accidental(1 - marked_index)] {
            assert!(
                right.x + right.width <= unrelated.x || unrelated.x + unrelated.width <= left.x,
                "enclosure [{left:?}, {right:?}] overlaps unmarked ink {unrelated:?}"
            );
        }
        assert!(
            display.element_shapes.iter().any(|shape| {
                shape.kind == ElementKind::Stem
                    && shape
                        .bbox(&display.commands)
                        .is_some_and(|bbox| bbox.width > bbox.height)
            }),
            "displaced note needs a stem connection"
        );
    }
}

#[test]
fn tall_enclosure_does_not_cover_a_third_or_another_note_in_a_cluster() {
    for steps in [&["C", "E"][..], &["C", "D", "E"][..]] {
        let notes: Vec<_> = steps
            .iter()
            .enumerate()
            .map(|(index, step)| {
                if index == 0 {
                    json!({
                        "pitch": {"step": step, "octave": 5, "alter": 1},
                        "accidentalDisplay": {"show": true, "enclosure": {"symbol": "parentheses"}},
                        "markings": {"enclosure": {"symbol": "brackets"}}
                    })
                } else {
                    json!({"pitch": {"step": step, "octave": 5}})
                }
            })
            .collect();
        let score = parse_mnx(
            &json!({
                "mnx": {"version": 1, "support": {"useAccidentalDisplay": true}},
                "global": {"measures": [{"time": {"count": 4, "unit": 4}}]},
                "parts": [{"measures": [{"sequences": [{"content": [{
                    "id": "cluster", "duration": {"base": "quarter", "dots": 1}, "notes": notes
                }]}]}]}]
            })
            .to_string(),
        )
        .unwrap();
        let display = layout_score(&score, 0, &LayoutConfig::default());
        let left = glyph_bounds(&display, "/cluster/n0", smufl::ACCIDENTAL_BRACKET_LEFT);
        let right = glyph_bounds(&display, "/cluster/n0", smufl::ACCIDENTAL_BRACKET_RIGHT);
        let accidental = glyph_bounds(&display, "/cluster/acc0", smufl::ACCIDENTAL_SHARP);
        assert_surrounds(&left, &right, &accidental);
        for index in 1..steps.len() {
            let head = glyph_bounds(
                &display,
                &format!("/cluster/n{index}"),
                smufl::NOTEHEAD_BLACK,
            );
            assert!(
                head.x + head.width < left.x || right.x + right.width < head.x,
                "enclosed {steps:?} contains another note: {head:?} in [{left:?}, {right:?}]"
            );
        }
    }
}

#[test]
fn enclosed_whole_note_in_another_voice_clears_the_unmarked_note() {
    let score = parse_mnx(
        &json!({
            "mnx": {"version": 1},
            "global": {"measures": [{"time": {"count": 4, "unit": 4}}]},
            "parts": [{"measures": [{"sequences": [
                {"content": [{"id": "marked", "duration": {"base": "whole"}, "notes": [{
                    "pitch": {"step": "C", "octave": 5},
                    "markings": {"enclosure": {"symbol": "brackets"}}
                }]}]},
                {"content": [{"id": "plain", "duration": {"base": "whole"}, "notes": [{
                    "pitch": {"step": "C", "octave": 5}
                }]}]}
            ]}]}]
        })
        .to_string(),
    )
    .unwrap();
    let display = layout_score(&score, 0, &LayoutConfig::default());
    let left = glyph_bounds(&display, "/marked/n0", smufl::ACCIDENTAL_BRACKET_LEFT);
    let right = glyph_bounds(&display, "/marked/n0", smufl::ACCIDENTAL_BRACKET_RIGHT);
    let marked = glyph_bounds(&display, "/marked/n0", smufl::NOTEHEAD_WHOLE);
    let plain = glyph_bounds(&display, "/plain/n0", smufl::NOTEHEAD_WHOLE);
    assert_surrounds(&left, &right, &marked);
    assert!(right.x + right.width <= plain.x || plain.x + plain.width <= left.x);
}

#[test]
fn enclosed_dotted_note_in_another_voice_clears_the_unmarked_note() {
    let score = parse_mnx(
        &json!({
            "mnx": {"version": 1},
            "global": {"measures": [{"time": {"count": 4, "unit": 4}}]},
            "parts": [{"measures": [{"sequences": [
                {"content": [{"id": "marked", "duration": {"base": "quarter", "dots": 1},
                    "notes": [{
                        "pitch": {"step": "C", "octave": 5},
                        "markings": {"enclosure": {"symbol": "brackets"}}
                    }]}]},
                {"content": [{"id": "plain", "duration": {"base": "quarter"}, "notes": [{
                    "pitch": {"step": "C", "octave": 5}
                }]}]}
            ]}]}]
        })
        .to_string(),
    )
    .unwrap();
    let display = layout_score(&score, 0, &LayoutConfig::default());
    let left = glyph_bounds(&display, "/marked/n0", smufl::ACCIDENTAL_BRACKET_LEFT);
    let right = glyph_bounds(&display, "/marked/n0", smufl::ACCIDENTAL_BRACKET_RIGHT);
    let plain = glyph_bounds(&display, "/plain/n0", smufl::NOTEHEAD_BLACK);
    assert!(
        right.x + right.width <= plain.x || plain.x + plain.width <= left.x,
        "enclosure [{left:?}, {right:?}] overlaps the other voice's note {plain:?}"
    );
}

#[test]
fn simultaneous_enclosed_and_dotted_notes_clear_each_other_and_the_next_onset() {
    for marked_voice in 0..2 {
        for dotted_voice in 0..2 {
            let mut events = [
                json!({"id": "v0", "duration": {"base": "128th"}, "notes": [
                    {"pitch": {"step": "C", "octave": 5}}
                ]}),
                json!({"id": "v1", "duration": {"base": "128th"}, "notes": [
                    {"pitch": {"step": "C", "octave": 5, "alter": 1}, "accidentalDisplay": {"show": true}}
                ]}),
            ];
            events[marked_voice]["notes"][0]["markings"] =
                json!({"enclosure": {"symbol": "brackets"}});
            events[dotted_voice]["duration"]["dots"] = json!(2);
            let score = parse_mnx(
                &json!({
                    "mnx": {"version": 1, "support": {"useAccidentalDisplay": true}},
                    "global": {"measures": [{"time": {"count": 4, "unit": 4}}]},
                    "parts": [{"measures": [{"sequences": [
                        {"content": [events[0], {"id": "next", "duration": {"base": "quarter"},
                            "notes": [{"pitch": {"step": "C", "octave": 5}}]}]},
                        {"content": [events[1]]}
                    ]}]}]
                })
                .to_string(),
            )
            .unwrap();
            let display = layout_score(&score, 0, &LayoutConfig::default());
            let marked = format!("/v{marked_voice}/n0");
            let plain = format!("/v{}/n0", 1 - marked_voice);
            let left = glyph_bounds(&display, &marked, smufl::ACCIDENTAL_BRACKET_LEFT);
            let right = glyph_bounds(&display, &marked, smufl::ACCIDENTAL_BRACKET_RIGHT);
            let other = glyph_bounds(&display, &plain, smufl::NOTEHEAD_BLACK);
            let next = glyph_bounds(&display, "/next/n0", smufl::NOTEHEAD_BLACK);
            let last_dot = format!("/v{dotted_voice}/dot/0/1");
            let dot = display
                .element_shapes
                .iter()
                .find(|shape| shape.element_id.ends_with(&last_dot))
                .and_then(|shape| shape.bbox(&display.commands))
                .expect("second augmentation dot");
            assert!(
                right.x + right.width <= other.x || other.x + other.width <= left.x,
                "marked voice {marked_voice}, dotted voice {dotted_voice}: {left:?} {right:?} {other:?}"
            );
            assert!(
                next.x
                    > (right.x + right.width)
                        .max(other.x + other.width)
                        .max(dot.x + dot.width),
                "next onset collides after voices {marked_voice}, {dotted_voice}: {next:?}"
            );
            let accidental = glyph_bounds(&display, "/v1/acc0", smufl::ACCIDENTAL_SHARP);
            if marked_voice == 1 {
                assert_surrounds(&left, &right, &accidental);
            } else if dotted_voice == 1 {
                assert!(right.x + right.width < accidental.x);
            } else {
                // The more-dotted note takes the right-hand column, so the
                // sharp on the plain left-hand note precedes the bracket.
                assert!(accidental.x + accidental.width < left.x);
            }
        }
    }
}

#[test]
fn three_enclosed_voices_pack_before_the_next_onset() {
    let mut sequences: Vec<_> = (0..3)
        .map(|voice| {
            json!({"content": [{
                "id": format!("voice{voice}"),
                "duration": {"base": "128th", "dots": voice},
                "notes": [{"pitch": {"step": "C", "octave": 5}, "markings": {
                    "enclosure": {"symbol": "brackets"}
                }}]
            }]})
        })
        .collect();
    sequences[0]["content"].as_array_mut().unwrap().push(json!({
        "id": "next", "duration": {"base": "quarter"},
        "notes": [{"pitch": {"step": "C", "octave": 5}}]
    }));
    let score = parse_mnx(
        &json!({
            "mnx": {"version": 1},
            "global": {"measures": [{"time": {"count": 4, "unit": 4}}]},
            "parts": [{"measures": [{"sequences": sequences}]}]
        })
        .to_string(),
    )
    .unwrap();
    let display = layout_score(&score, 0, &LayoutConfig::default());
    let mut bounds: Vec<_> = (0..3)
        .map(|voice| {
            let id = format!("/voice{voice}/n0");
            glyph_bounds(&display, &id, smufl::ACCIDENTAL_BRACKET_LEFT).union(&glyph_bounds(
                &display,
                &id,
                smufl::ACCIDENTAL_BRACKET_RIGHT,
            ))
        })
        .collect();
    bounds.sort_by(|a, b| a.x.total_cmp(&b.x));
    for pair in bounds.windows(2) {
        assert!(pair[0].x + pair[0].width < pair[1].x, "{pair:?}");
    }
    let right = bounds.last().unwrap();
    let next = glyph_bounds(&display, "/next/n0", smufl::NOTEHEAD_BLACK);
    assert!(
        right.x + right.width < next.x,
        "{right:?} overlaps {next:?}"
    );
}

#[test]
fn a_marked_secondary_voice_rest_is_not_suppressed() {
    let score = parse_mnx(
        &json!({
            "mnx": {"version": 1},
            "global": {"measures": [{"time": {"count": 4, "unit": 4}}]},
            "parts": [{"measures": [{"sequences": [
                {"content": [{"id": "plain", "duration": {"base": "whole"}, "rest": {}}]},
                {"content": [{"id": "marked", "duration": {"base": "whole"},
                    "rest": {"markings": {"enclosure": {"symbol": "parentheses"}}}}]}
            ]}]}]
        })
        .to_string(),
    )
    .unwrap();
    let display = layout_score(&score, 0, &LayoutConfig::default());
    let left = glyph_bounds(&display, "/marked", smufl::NOTEHEAD_PARENTHESIS_LEFT);
    let right = glyph_bounds(&display, "/marked", smufl::NOTEHEAD_PARENTHESIS_RIGHT);
    let rest = glyph_bounds(&display, "/marked", smufl::REST_WHOLE);
    assert_surrounds(&left, &right, &rest);
}

#[test]
fn condensing_keeps_enclosed_rests_in_inactive_sources() {
    for full_measure in [false, true] {
        let sequence = if full_measure {
            json!({"content": [], "fullMeasure": {
                "id": "marked", "visualDuration": {"base": "whole"},
                "markings": {"enclosure": {"symbol": "brackets"}}
            }})
        } else {
            json!({"content": [{"id": "marked", "duration": {"base": "whole"},
                "rest": {"markings": {"enclosure": {"symbol": "brackets"}}}}]})
        };
        let score = parse_mnx(&json!({
            "mnx": {"version": 1},
            "global": {"measures": [{"time": {"count": 4, "unit": 4}}]},
            "parts": [
                {"id": "p1", "measures": [{"sequences": [{"content": [{
                    "duration": {"base": "whole"}, "notes": [{"pitch": {"step": "C", "octave": 4}}]
                }]}]}]},
                {"id": "p2", "measures": [{"sequences": [sequence]}]}
            ],
            "layouts": [{"id": "condensed", "content": [{
                "type": "staff", "sources": [{"part": "p1"}, {"part": "p2"}]
            }]}],
            "scores": [{"name": "Condensed", "layout": "condensed"}]
        }).to_string()).unwrap();
        let display = layout_with_mnx_scores(&score, &LayoutConfig::default(), 0);
        let left = glyph_bounds(&display, "/marked", smufl::ACCIDENTAL_BRACKET_LEFT);
        let right = glyph_bounds(&display, "/marked", smufl::ACCIDENTAL_BRACKET_RIGHT);
        let rest = glyph_bounds(&display, "/marked", smufl::REST_WHOLE);
        assert_surrounds(&left, &right, &rest);
    }
}

#[test]
fn authored_unison_override_cannot_discard_a_note_enclosure() {
    let score = parse_mnx(&json!({
        "mnx": {"version": 1},
        "global": {"measures": [{"time": {"count": 4, "unit": 4}}]},
        "parts": [
            {"id": "p1", "measures": [{"_x": {"viritura": {"condensingOverride": "unison"}},
                "sequences": [{"content": [{"id": "plain", "duration": {"base": "whole"},
                    "notes": [{"pitch": {"step": "C", "octave": 4}}]}]}]}]},
            {"id": "p2", "measures": [{"sequences": [{"content": [{"id": "marked", "duration": {"base": "whole"},
                "notes": [{"pitch": {"step": "C", "octave": 4},
                    "markings": {"enclosure": {"symbol": "parentheses"}}}]}]}]}]}
        ],
        "layouts": [{"id": "condensed", "content": [{
            "type": "staff", "sources": [{"part": "p1"}, {"part": "p2"}]
        }]}],
        "scores": [{"name": "Condensed", "layout": "condensed"}]
    }).to_string()).unwrap();
    let display = layout_with_mnx_scores(&score, &LayoutConfig::default(), 0);
    glyph_bounds(&display, "/marked/n0", smufl::NOTEHEAD_PARENTHESIS_LEFT);
    glyph_bounds(&display, "/plain/n0", smufl::NOTEHEAD_WHOLE);
}

#[test]
fn enclosed_grace_notes_have_room_for_accidentals_and_dots() {
    let score = parse_mnx(
        &json!({
            "mnx": {"version": 1},
            "global": {"measures": [{"time": {"count": 4, "unit": 4}}]},
            "parts": [{"measures": [{"sequences": [{"content": [
                {"type": "grace", "content": [
                    {"id": "g1", "duration": {"base": "eighth", "dots": 1},
                        "notes": [{"pitch": {"step": "C", "octave": 5, "alter": 1},
                            "markings": {"enclosure": {"symbol": "brackets"}}}]},
                    {"id": "g2", "duration": {"base": "eighth"},
                        "notes": [{"pitch": {"step": "D", "octave": 5, "alter": -1},
                            "markings": {"enclosure": {"symbol": "parentheses"}}}]}
                ]},
                {"id": "main", "duration": {"base": "whole"},
                    "notes": [{"pitch": {"step": "E", "octave": 5}}]}
            ]}]}]}]
        })
        .to_string(),
    )
    .unwrap();
    let display = layout_score(&score, 0, &LayoutConfig::default());
    let first_right = glyph_bounds(&display, "/g1/n0", smufl::ACCIDENTAL_BRACKET_RIGHT);
    let second_left = glyph_bounds(&display, "/g2/n0", smufl::NOTEHEAD_PARENTHESIS_LEFT);
    let second_right = glyph_bounds(&display, "/g2/n0", smufl::NOTEHEAD_PARENTHESIS_RIGHT);
    let principal = glyph_bounds(&display, "/main/n0", smufl::NOTEHEAD_WHOLE);
    assert!(first_right.x + first_right.width < second_left.x);
    assert!(second_right.x + second_right.width < principal.x);
}

#[test]
fn artificial_harmonic_keeps_parenthesized_note_aligned_with_diamond() {
    let score = parse_mnx(
        &json!({
            "mnx": {"version": 1},
            "global": {"measures": [{"time": {"count": 4, "unit": 4}}]},
            "parts": [{"measures": [{"sequences": [{"content": [{
                "id": "harmonic",
                "duration": {"base": "eighth"},
                "notes": [
                    {"pitch": {"step": "A", "octave": 4},
                     "markings": {"enclosure": {"symbol": "parentheses"}}},
                    {"pitch": {"step": "D", "octave": 5},
                     "notehead": {"shape": "diamond", "glyph": "noteheadDiamondHalfOld"}}
                ]
            }]}]}]}]
        })
        .to_string(),
    )
    .unwrap();
    let display = layout_score(&score, 0, &LayoutConfig::default());
    let notehead = |id: &str| {
        display
            .commands
            .iter()
            .zip(&display.element_ids)
            .find_map(|(command, element_id)| {
                if !element_id
                    .as_deref()
                    .is_some_and(|element_id| element_id.ends_with(id))
                {
                    return None;
                }
                match command {
                    RenderCommand::DrawGlyph { codepoint, x, .. } => Some((*codepoint, *x)),
                    _ => None,
                }
            })
            .unwrap_or_else(|| panic!("missing notehead for {id}"))
    };
    let (lower_glyph, lower_x) = notehead("/harmonic/n0");
    let (upper_glyph, upper_x) = notehead("/harmonic/n1");
    assert_eq!(lower_glyph, smufl::NOTEHEAD_BLACK);
    assert_eq!(upper_glyph, smufl::NOTEHEAD_DIAMOND_HALF);
    let lower_origin = lower_x + smufl::notehead_origin(lower_glyph);
    let upper_origin = upper_x + smufl::notehead_origin(upper_glyph);
    assert!(
        (lower_origin - upper_origin).abs() < 1e-6,
        "harmonic noteheads should share a rhythmic column: {lower_origin} vs {upper_origin}"
    );
}

#[test]
fn enclosed_grace_chord_clears_its_other_note_and_the_next_grace() {
    for stem in ["up", "down"] {
        let score = parse_mnx(
            &json!({
                "mnx": {"version": 1},
                "global": {"measures": [{"time": {"count": 4, "unit": 4}}]},
                "parts": [{"measures": [{"sequences": [{"content": [
                    {"type": "grace", "content": [
                        {"id": "chord", "duration": {"base": "eighth", "dots": 1},
                         "stemDirection": stem, "notes": [
                            {"pitch": {"step": "C", "octave": 5}, "markings": {
                                "enclosure": {"symbol": "brackets"}
                            }},
                            {"pitch": {"step": "D", "octave": 5}}
                         ]},
                        {"id": "next", "duration": {"base": "eighth"},
                         "notes": [{"pitch": {"step": "D", "octave": 5}}]}
                    ]},
                    {"id": "main", "duration": {"base": "quarter"},
                     "notes": [{"pitch": {"step": "D", "octave": 5}}]}
                ]}]}]}]
            })
            .to_string(),
        )
        .unwrap();
        let display = layout_score(&score, 0, &LayoutConfig::default());
        let left = glyph_bounds(&display, "/chord/n0", smufl::ACCIDENTAL_BRACKET_LEFT);
        let right = glyph_bounds(&display, "/chord/n0", smufl::ACCIDENTAL_BRACKET_RIGHT);
        let head = glyph_bounds(&display, "/chord/n0", smufl::NOTEHEAD_BLACK);
        let other = glyph_bounds(&display, "/chord/n1", smufl::NOTEHEAD_BLACK);
        let next = glyph_bounds(&display, "/next/n0", smufl::NOTEHEAD_BLACK);
        assert_surrounds(&left, &right, &head);
        assert!(other.x + other.width < left.x || right.x + right.width < other.x);
        assert!(next.x > (right.x + right.width).max(other.x + other.width));
    }
}

#[test]
fn kit_note_enclosures_follow_the_percussion_notehead() {
    let score = parse_mnx(&json!({
        "mnx": {"version": 1},
        "global": {"measures": [{"time": {"count": 4, "unit": 4}}]},
        "parts": [{
            "kit": {"cymbal": {"staffPosition": 4, "notehead": {"shape": "x"}}},
            "measures": [{"sequences": [{"content": [{
                "id": "hit", "duration": {"base": "quarter", "dots": 1},
                "kitNotes": [{"kitComponent": "cymbal", "markings": {"enclosure": {"symbol": "parentheses"}}}]
            }]}]}]
        }]
    }).to_string()).unwrap();
    let display = layout_score(&score, 0, &LayoutConfig::default());
    let left = glyph_bounds(&display, "/hit/n0", smufl::NOTEHEAD_PARENTHESIS_LEFT);
    let right = glyph_bounds(&display, "/hit/n0", smufl::NOTEHEAD_PARENTHESIS_RIGHT);
    let head = glyph_bounds(&display, "/hit/n0", smufl::NOTEHEAD_X_BLACK);
    assert_surrounds(&left, &right, &head);
}

#[test]
fn enclosed_bar_rests_interrupt_detected_and_authored_multimeasure_rests() {
    for full_measure in [false, true] {
        let rest = if full_measure {
            json!({"sequences": [{"content": [], "fullMeasure": {"visualDuration": {"base": "whole"}}}]})
        } else {
            json!({"sequences": [{"content": [{"duration": {"base": "whole"}, "rest": {}}]}]})
        };
        let mut marked = rest.clone();
        if full_measure {
            marked["sequences"][0]["fullMeasure"]["markings"] =
                json!({"enclosure": {"symbol": "brackets"}});
        } else {
            marked["sequences"][0]["content"][0]["rest"]["markings"] =
                json!({"enclosure": {"symbol": "brackets"}});
        }
        let score = parse_mnx(
            &json!({
                "mnx": {"version": 1},
                "global": {"measures": [{"time": {"count": 4, "unit": 4}}, {}, {}, {}, {}]},
                "parts": [{"measures": [rest.clone(), rest.clone(), marked, rest.clone(), rest]}]
            })
            .to_string(),
        )
        .unwrap();
        let resolved = resolve_measures(&score, 0);
        assert_eq!(
            detect_multimeasure_rest_groups(&resolved),
            vec![(0, 2), (3, 2)]
        );
        let (starts, skipped) = split_authored_mmr_ranges(&HashMap::from([(0, 5)]), &resolved);
        assert_eq!(starts, HashMap::from([(0, 2), (3, 2)]));
        assert!(!skipped.contains(&2));
    }
}

#[test]
fn condensed_unisons_keep_note_specific_enclosures() {
    let score = parse_mnx(&json!({
        "mnx": {"version": 1},
        "global": {"measures": [{"time": {"count": 4, "unit": 4}}]},
        "parts": [
            {"id": "p1", "measures": [{"sequences": [{"content": [{
                "id": "plain", "duration": {"base": "whole"}, "notes": [{"pitch": {"step": "C", "octave": 4}}]
            }]}]}]},
            {"id": "p2", "measures": [{"sequences": [{"content": [{
                "id": "marked", "duration": {"base": "whole"}, "notes": [{
                    "pitch": {"step": "C", "octave": 4}, "markings": {"enclosure": {"symbol": "parentheses"}}
                }]
            }]}]}]}
        ],
        "layouts": [{"id": "condensed", "content": [{"type": "staff", "sources": [{"part": "p1"}, {"part": "p2"}]}]}],
        "scores": [{"name": "Condensed", "layout": "condensed"}]
    }).to_string()).unwrap();
    let display = layout_with_mnx_scores(&score, &LayoutConfig::default(), 0);
    let left = glyph_bounds(&display, "/marked/n0", smufl::NOTEHEAD_PARENTHESIS_LEFT);
    let right = glyph_bounds(&display, "/marked/n0", smufl::NOTEHEAD_PARENTHESIS_RIGHT);
    let marked = glyph_bounds(&display, "/marked/n0", smufl::NOTEHEAD_WHOLE);
    let plain = glyph_bounds(&display, "/plain/n0", smufl::NOTEHEAD_WHOLE);
    assert_surrounds(&left, &right, &marked);
    assert!(plain.x + plain.width < left.x || right.x + right.width < plain.x);
}
