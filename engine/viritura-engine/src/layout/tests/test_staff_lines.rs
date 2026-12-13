use crate::layout::cache::measure_content_hash;
use crate::layout::config::LayoutConfig;
use crate::layout::resolve::{detect_multimeasure_rest_groups, resolve_measures};
use crate::layout::{layout_full_score, layout_score, layout_with_mnx_scores};
use crate::parse::parse_mnx;
use crate::render::{DisplayList, RenderCommand};

fn tablature_score() -> crate::model::Score {
    parse_mnx(include_str!(
        "../../../../../mnx/fixtures/notation/tablature.mnx"
    ))
    .unwrap()
}

fn tab_frets(display: &DisplayList) -> Vec<(String, String, f64, f64)> {
    display
        .commands
        .iter()
        .enumerate()
        .filter_map(|(index, command)| {
            let id = display.element_ids.get(index)?.as_ref()?;
            match command {
                RenderCommand::DrawText { text, x, y, .. }
                    if id
                        .rsplit('/')
                        .next()
                        .is_some_and(|suffix| suffix.starts_with('n')) =>
                {
                    Some((id.clone(), text.clone(), *x, *y))
                }
                _ => None,
            }
        })
        .collect()
}

fn fifth_string_tuning(step: &str, octave: i64) -> serde_json::Value {
    let strings: Vec<_> = [
        ("E", 4),
        ("B", 3),
        ("G", 3),
        ("D", 3),
        (step, octave),
        ("E", 2),
    ]
    .into_iter()
    .map(|(step, octave)| serde_json::json!({"pitch": {"step": step, "octave": octave}}))
    .collect();
    serde_json::json!({"strings": strings})
}

fn fifth_string_c3(id: String) -> serde_json::Value {
    serde_json::json!({"id": id, "duration": {"base": "quarter"}, "notes": [
        {"pitch": {"step": "C", "octave": 3}, "tab": {"string": 5}}
    ]})
}

fn fret_of(frets: &[(String, String, f64, f64)], event_id: &str) -> String {
    frets
        .iter()
        .find(|(id, ..)| id.ends_with(&format!("/{event_id}/n0")))
        .unwrap_or_else(|| panic!("{event_id} must render a fret"))
        .1
        .clone()
}

fn staff_change_tab_score(parts: [serde_json::Value; 2], change: serde_json::Value) -> String {
    let measures: Vec<_> = (0..parts[0]["measures"].as_array().unwrap().len())
        .map(|index| serde_json::json!({"id": format!("m{index}")}))
        .collect();
    serde_json::json!({
        "mnx": {"version": 1},
        "global": {"measures": measures},
        "parts": parts,
        "layouts": [{"id": "L", "content": [{"type": "staff", "id": "s", "sources": [{"part": "a"}]}]}],
        "scores": [{"name": "Score", "layout": "L", "pages": [{"systems": [{
            "measure": "m0", "staffChanges": [change]
        }]}]}]
    })
    .to_string()
}

#[test]
fn tablature_staff_change_frets_follow_the_source_tuning() {
    let part = |id: &str, tuning: (&str, i64), retune: Option<(&str, i64)>| {
        let measures: Vec<_> = (0..3)
            .map(|measure| {
                let mut value = serde_json::json!({"sequences": [{"content": (0..4)
                    .map(|beat| fifth_string_c3(format!("{id}{measure}{beat}")))
                    .collect::<Vec<_>>()}]});
                if measure == 0 {
                    value["clefs"] = serde_json::json!([
                        {"clef": {"sign": "G", "staffPosition": -2, "octave": -1}}
                    ]);
                    value["stringConfigs"] =
                        serde_json::json!([{"config": fifth_string_tuning(tuning.0, tuning.1)}]);
                }
                if let (1, Some((step, octave))) = (measure, retune) {
                    value["stringConfigs"] = serde_json::json!([{
                        "position": {"fraction": [1, 2]},
                        "config": fifth_string_tuning(step, octave)
                    }]);
                }
                value
            })
            .collect();
        serde_json::json!({"id": id, "measures": measures})
    };
    let document = staff_change_tab_score(
        [
            part("a", ("A", 2), Some(("B", 2))),
            part("b", ("G", 2), None),
        ],
        serde_json::json!({
            "staff": "s",
            "start": {"measure": "m0", "position": {"fraction": [1, 2]}},
            "end": {"measure": "m2", "position": {"fraction": [0, 1]}},
            "sources": [{"part": "b"}]
        }),
    );
    let score = parse_mnx(&document).unwrap();
    let frets = tab_frets(&layout_with_mnx_scores(&score, &LayoutConfig::default(), 0));
    for (event, expected) in [
        ("a00", "3"),
        ("a01", "3"),
        ("b02", "5"),
        ("b03", "5"),
        ("b10", "5"),
        ("b13", "5"),
        // The source's own retuning while it was off the staff applies on return.
        ("a20", "1"),
        ("a23", "1"),
    ] {
        assert_eq!(fret_of(&frets, event), expected, "{event}");
    }
}

#[test]
fn tablature_staff_change_at_a_grace_boundary_switches_tuning_with_the_source() {
    let part = |id: &str, tuning: (&str, i64)| {
        serde_json::json!({"id": id, "measures": [{
            "clefs": [{"clef": {"sign": "G", "staffPosition": -2, "octave": -1}}],
            "stringConfigs": [{"config": fifth_string_tuning(tuning.0, tuning.1)}],
            "sequences": [{"content": [
                fifth_string_c3(format!("{id}-first")),
                {"type": "grace", "content": [
                    fifth_string_c3(format!("{id}-grace-3"))
                ]},
                {"type": "grace", "content": [
                    fifth_string_c3(format!("{id}-grace-2")),
                    fifth_string_c3(format!("{id}-grace-1"))
                ]},
                fifth_string_c3(format!("{id}-target")),
                fifth_string_c3(format!("{id}-third")),
                fifth_string_c3(format!("{id}-fourth"))
            ]}]
        }]})
    };
    let document = staff_change_tab_score(
        [part("a", ("A", 2)), part("b", ("G", 2))],
        serde_json::json!({
            "staff": "s",
            "start": {"measure": "m0", "position": {"fraction": [1, 4], "graceIndex": 1}},
            "sources": [{"part": "b"}]
        }),
    );
    let score = parse_mnx(&document).unwrap();
    let frets = tab_frets(&layout_with_mnx_scores(&score, &LayoutConfig::default(), 0));
    for (event, expected) in [
        ("a-first", "3"),
        ("a-grace-3", "3"),
        ("a-grace-2", "3"),
        ("b-grace-1", "5"),
        ("b-target", "5"),
        ("b-fourth", "5"),
    ] {
        assert_eq!(fret_of(&frets, event), expected, "{event}");
    }
}

#[test]
fn tablature_staff_change_to_untuned_source_clears_and_restores_tuning() {
    let part = |id: &str, tuned: bool| {
        let measures: Vec<_> = (0..3)
            .map(|measure| {
                let mut value = serde_json::json!({"sequences": [{"content": (0..4)
                    .map(|beat| fifth_string_c3(format!("{id}{measure}{beat}")))
                    .collect::<Vec<_>>()}]});
                if measure == 0 && tuned {
                    value["stringConfigs"] =
                        serde_json::json!([{"config": fifth_string_tuning("A", 2)}]);
                }
                value
            })
            .collect();
        serde_json::json!({"id": id, "measures": measures})
    };
    let document = staff_change_tab_score(
        [part("a", true), part("b", false)],
        serde_json::json!({
            "staff": "s",
            "start": {"measure": "m0", "position": {"fraction": [1, 2]}},
            "end": {"measure": "m2", "position": {"fraction": [1, 2]}},
            "sources": [{"part": "b"}]
        }),
    );
    let score = parse_mnx(&document).unwrap();
    let config = LayoutConfig::default();
    let display = layout_with_mnx_scores(&score, &config, 0);
    let frets = tab_frets(&display);
    for event in ["a00", "a01", "a22", "a23"] {
        assert_eq!(fret_of(&frets, event), "3");
    }
    assert!(
        frets.iter().all(|(id, ..)| !id.contains("/b")),
        "untuned source must not inherit the outgoing source's tuning"
    );
    let string_y = frets[0].3;
    let middle_measure = display
        .measure_bounds
        .iter()
        .find(|measure| measure.index == 1)
        .unwrap();
    assert!(
        staff_line_segments(&display, &config)
            .iter()
            .all(|(start, end, y)| {
                (*y - string_y).abs() > 0.001
                    || *end <= middle_measure.x
                    || *start >= middle_measure.x + middle_measure.width
            }),
        "the old TAB strings must not continue through the untuned measure"
    );
}

#[test]
fn tablature_staff_change_from_untuned_source_reserves_companion_geometry() {
    let part = |id: &str, tuned: bool| {
        let mut measure = serde_json::json!({"sequences": [{"content": (0..4)
            .map(|beat| fifth_string_c3(format!("{id}{beat}")))
            .collect::<Vec<_>>()}]});
        if tuned {
            measure["stringConfigs"] = serde_json::json!([{"config": fifth_string_tuning("A", 2)}]);
        }
        serde_json::json!({"id": id, "measures": [measure]})
    };
    let document = staff_change_tab_score(
        [part("a", false), part("b", true)],
        serde_json::json!({
            "staff": "s",
            "start": {"measure": "m0", "position": {"fraction": [1, 2]}},
            "sources": [{"part": "b"}]
        }),
    );
    let score = parse_mnx(&document).unwrap();
    let config = LayoutConfig::default();
    let display = layout_with_mnx_scores(&score, &config, 0);
    let frets = tab_frets(&display);
    assert!(frets.iter().all(|(id, ..)| !id.contains("/a")));
    assert_eq!(fret_of(&frets, "b2"), "3");
    assert_eq!(fret_of(&frets, "b3"), "3");
    let fret = frets
        .iter()
        .find(|(id, ..)| id.ends_with("/b2/n0"))
        .unwrap();
    assert!(
        staff_line_segments(&display, &config)
            .iter()
            .any(|(start, end, y)| (*y - fret.3).abs() < 0.001
                && *start <= fret.2
                && *end > fret.2),
        "the incoming tuning must reserve and render a TAB companion"
    );
}

#[test]
fn tablature_tuning_only_parts_have_no_companion_or_extra_spacing() {
    let mut score = tablature_score();
    score.parts[0].id = Some("guitar".into());
    for measure in &mut score.parts[0].measures {
        for sequence in &mut measure.sequences {
            for item in &mut sequence.content {
                if let crate::model::SequenceContent::Event(event) = item {
                    for note in event.notes.iter_mut().flatten() {
                        note.tab = None;
                    }
                }
            }
        }
    }
    let mut other = score.parts[0].clone();
    other.id = Some("other".into());
    for measure in &mut other.measures {
        measure.string_configs = None;
    }
    score.parts.push(other);
    let mut doc = serde_json::to_value(&score).unwrap();
    doc["layouts"] = serde_json::json!([{"id":"layout","content":[
        {"type":"staff","sources":[{"part":"guitar"}]},
        {"type":"staff","sources":[{"part":"other"}]}
    ]}]);
    doc["scores"] = serde_json::json!([{"name":"score","layout":"layout"}]);
    let score = parse_mnx(&doc.to_string()).unwrap();
    let mut untuned = score.clone();
    for measure in &mut untuned.parts[0].measures {
        measure.string_configs = None;
    }
    for page_width in [None, Some(800.0)] {
        let config = LayoutConfig {
            page_width,
            ..LayoutConfig::default()
        };
        let displays = [
            layout_score(&score, 0, &config),
            layout_full_score(&score, &config),
            layout_with_mnx_scores(&score, &config, 0),
        ];
        let baselines = [
            layout_score(&untuned, 0, &config),
            layout_full_score(&untuned, &config),
            layout_with_mnx_scores(&untuned, &config, 0),
        ];
        for (display, baseline) in displays.iter().zip(&baselines) {
            assert!(display.commands.iter().all(|command| !matches!(command,
                RenderCommand::DrawGlyph { codepoint, .. }
                    if *codepoint == crate::render::smufl::smufl::TAB_CLEF_6STR)));
            assert!(tab_frets(display).is_empty());
            assert_eq!(
                serde_json::to_value(display).unwrap(),
                serde_json::to_value(baseline).unwrap(),
                "tuning alone must not change rendering, staff spacing or page geometry"
            );
        }
    }
}

fn tab_clef_count(display: &DisplayList) -> usize {
    display
        .commands
        .iter()
        .filter(|command| {
            matches!(command, RenderCommand::DrawGlyph { codepoint, .. }
                if *codepoint == crate::render::smufl::smufl::TAB_CLEF_6STR)
        })
        .count()
}

fn layout_staff_tablature_display(doc: &serde_json::Value, tablature: Option<&str>) -> DisplayList {
    layout_staff_tablature_display_with_config(doc, tablature, &LayoutConfig::default())
}

fn layout_staff_tablature_display_with_config(
    doc: &serde_json::Value,
    tablature: Option<&str>,
    config: &LayoutConfig,
) -> DisplayList {
    let mut doc = doc.clone();
    doc["parts"][0]["id"] = serde_json::json!("guitar");
    let mut staff = serde_json::json!({"type": "staff", "sources": [{"part": "guitar"}]});
    if let Some(tablature) = tablature {
        staff["_x"] = serde_json::json!({"viritura": {"tablature": tablature}});
    }
    doc["layouts"] = serde_json::json!([{"id": "layout", "content": [staff]}]);
    doc["scores"] = serde_json::json!([{"name": "score", "layout": "layout"}]);
    layout_with_mnx_scores(&parse_mnx(&doc.to_string()).unwrap(), config, 0)
}

#[test]
fn tablature_only_keeps_measure_and_event_markings_without_notation_noteheads() {
    let mut doc: serde_json::Value = serde_json::from_str(include_str!(
        "../../../../../mnx/fixtures/notation/tablature.mnx"
    ))
    .unwrap();
    doc["parts"][0]["measures"][0]["dynamics"] = serde_json::json!([{
        "id": "retained",
        "type": "immediate",
        "position": {"fraction": [0, 1]},
        "value": "f"
    }]);
    doc["parts"][0]["measures"][0]["sequences"][0]["content"][0]["markings"] =
        serde_json::json!({"staccato": {}});

    let tab = layout_staff_tablature_display(&doc, Some("tab"));
    let has_notehead = tab.commands.iter().any(|command| {
        matches!(
            command,
            RenderCommand::DrawGlyph { codepoint, .. } if (0xE0A0..=0xE0A4).contains(codepoint)
        )
    });
    assert!(!has_notehead, "TAB-only must not draw notation noteheads");
    assert!(
        tab.element_ids
            .iter()
            .flatten()
            .any(|id| id.contains("dynretained")),
        "measure dynamics remain visible"
    );
    assert!(
        tab.commands.iter().any(|command| matches!(
            command,
            RenderCommand::DrawGlyph { codepoint, .. }
                if matches!(
                    *codepoint,
                    crate::render::smufl::smufl::ARTIC_STACCATO_ABOVE
                        | crate::render::smufl::smufl::ARTIC_STACCATO_BELOW
                )
        )),
        "event articulations remain visible"
    );
}

#[test]
fn tablature_only_multimeasure_rest_is_centered_on_the_strings() {
    let mut doc: serde_json::Value = serde_json::from_str(include_str!(
        "../../../../../mnx/fixtures/notation/tablature.mnx"
    ))
    .unwrap();
    for measure in doc["parts"][0]["measures"].as_array_mut().unwrap() {
        measure["sequences"] = serde_json::json!([{
            "content": [],
            "fullMeasure": {"visualDuration": {"base": "whole"}}
        }]);
    }
    let config = LayoutConfig {
        multimeasure_rests: true,
        ..LayoutConfig::default()
    };
    let tab = layout_staff_tablature_display_with_config(&doc, Some("tab"), &config);
    let string_rows: Vec<_> = tab
        .commands
        .iter()
        .filter_map(|command| match command {
            RenderCommand::DrawLine { x1, x2, y1, y2, .. } if x1 != x2 && y1 == y2 => Some(*y1),
            _ => None,
        })
        .collect();
    let string_middle = (string_rows.iter().copied().min_by(f64::total_cmp).unwrap()
        + string_rows.iter().copied().max_by(f64::total_cmp).unwrap())
        * 0.5;
    assert!(
        tab.commands.iter().any(|command| matches!(
            command,
            RenderCommand::DrawRect { y, h, w, .. }
                if (*h - config.sp).abs() < 0.001
                    && *w > 5.0 * config.sp
                    && (*y + *h * 0.5 - string_middle).abs() < 0.001
        )),
        "the multimeasure-rest bar aligns with the center of the TAB staff"
    );
}

#[test]
fn tablature_layout_staff_display_overrides_note_presence() {
    let doc: serde_json::Value = serde_json::from_str(include_str!(
        "../../../../../mnx/fixtures/notation/tablature.mnx"
    ))
    .unwrap();
    assert!(tab_clef_count(&layout_staff_tablature_display(&doc, None)) > 0);
    let notation = layout_staff_tablature_display(&doc, Some("notation"));
    assert_eq!(tab_clef_count(&notation), 0);
    assert!(tab_frets(&notation).is_empty());

    let mut empty = doc.clone();
    for measure in empty["parts"][0]["measures"].as_array_mut().unwrap() {
        measure["sequences"] = serde_json::json!([{"content": []}]);
    }
    assert_eq!(
        tab_clef_count(&layout_staff_tablature_display(&empty, None)),
        0,
        "a tuning alone must not request TAB"
    );
    assert!(
        tab_clef_count(&layout_staff_tablature_display(&empty, Some("both"))) > 0,
        "both must pair TAB with an empty tuned part"
    );

    for measure in empty["parts"][0]["measures"].as_array_mut().unwrap() {
        measure.as_object_mut().unwrap().remove("stringConfigs");
    }
    assert_eq!(
        tab_clef_count(&layout_staff_tablature_display(&empty, Some("both"))),
        0,
        "TAB display needs a tuning"
    );
}

fn bracket_glyphs(display: &DisplayList) -> Vec<(u32, f64, f64)> {
    use crate::render::smufl::smufl::{BRACKET_BOTTOM, BRACKET_TOP};
    display
        .commands
        .iter()
        .filter_map(|command| match command {
            RenderCommand::DrawGlyph {
                codepoint, x, y, ..
            } if [BRACKET_TOP, BRACKET_BOTTOM].contains(codepoint) => Some((*codepoint, *x, *y)),
            _ => None,
        })
        .collect()
}

#[test]
fn tablature_paired_staves_are_bracketed_from_notation_top_to_lowest_string() {
    let doc: serde_json::Value = serde_json::from_str(include_str!(
        "../../../../../mnx/fixtures/notation/tablature.mnx"
    ))
    .unwrap();
    let without_layouts = layout_with_mnx_scores(
        &parse_mnx(&doc.to_string()).unwrap(),
        &LayoutConfig::default(),
        0,
    );
    for both in [
        layout_staff_tablature_display(&doc, Some("both")),
        without_layouts,
    ] {
        assert_pair_bracket(&both);
    }

    for display in ["notation", "tab"] {
        assert!(
            bracket_glyphs(&layout_staff_tablature_display(&doc, Some(display))).is_empty(),
            "{display} alone is one staff and needs no bracket"
        );
    }
}

fn assert_pair_bracket(both: &DisplayList) {
    use crate::render::smufl::smufl::{BRACKET_BOTTOM, BRACKET_TOP};
    let brackets = bracket_glyphs(both);
    let [(BRACKET_TOP, top_x, top_y), (BRACKET_BOTTOM, bottom_x, bottom_y)] = brackets[..] else {
        panic!("Notation and TAB need one bracket, got {brackets:?}");
    };
    assert_eq!(top_x, bottom_x);
    let line_rows: Vec<f64> = both
        .commands
        .iter()
        .filter_map(|command| match command {
            RenderCommand::DrawLine { y1, y2, x1, x2, .. } if y1 == y2 && x1 != x2 => Some(*y1),
            _ => None,
        })
        .collect();
    let notation_top = line_rows.iter().copied().fold(f64::INFINITY, f64::min);
    let lowest_string = line_rows.iter().copied().fold(f64::NEG_INFINITY, f64::max);
    assert!(
        (top_y - notation_top).abs() < 0.01,
        "bracket starts at the notation top"
    );
    assert!(
        (bottom_y - lowest_string).abs() < 0.01,
        "bracket ends at the lowest TAB string"
    );
    let system_line = both.commands.iter().any(|command| {
        matches!(command, RenderCommand::DrawLine { x1, x2, y1, y2, .. }
            if x1 == x2 && *x1 > top_x
                && (y1 - notation_top).abs() < 0.01
                && (y2 - lowest_string).abs() < 0.01)
    });
    assert!(system_line, "a system-start line joins notation and TAB");
}

#[test]
fn tablature_pair_bracket_nests_inside_an_enclosing_group_bracket() {
    use crate::render::smufl::smufl::BRACKET_TOP;
    let mut doc: serde_json::Value = serde_json::from_str(include_str!(
        "../../../../../mnx/fixtures/notation/tablature.mnx"
    ))
    .unwrap();
    doc["parts"][0]["id"] = serde_json::json!("guitar");
    let mut flute = doc["parts"][0].clone();
    flute["id"] = serde_json::json!("flute");
    for measure in flute["measures"].as_array_mut().unwrap() {
        measure.as_object_mut().unwrap().remove("stringConfigs");
    }
    doc["parts"].as_array_mut().unwrap().push(flute);
    doc["layouts"] = serde_json::json!([{"id": "layout", "content": [{
        "type": "group", "symbol": "bracket", "content": [
            {"type": "staff", "sources": [{"part": "flute"}]},
            {"type": "staff", "sources": [{"part": "guitar"}],
                "_x": {"viritura": {"tablature": "both"}}}
        ]
    }]}]);
    doc["scores"] = serde_json::json!([{"name": "score", "layout": "layout"}]);
    let display = layout_with_mnx_scores(
        &parse_mnx(&doc.to_string()).unwrap(),
        &LayoutConfig::default(),
        0,
    );
    let mut tops: Vec<(f64, f64)> = bracket_glyphs(&display)
        .into_iter()
        .filter(|(codepoint, ..)| *codepoint == BRACKET_TOP)
        .map(|(_, x, y)| (x, y))
        .collect();
    tops.sort_by(|a, b| a.0.total_cmp(&b.0));
    let [(outer_x, outer_y), (pair_x, pair_y)] = tops[..] else {
        panic!("expected a group bracket and a pair bracket, got {tops:?}");
    };
    assert!(
        outer_x < pair_x,
        "the group bracket steps outside the pair bracket"
    );
    assert!(outer_y < pair_y, "the group bracket starts at the flute");
    let outer_bottom = bracket_glyphs(&display)
        .into_iter()
        .filter(|(codepoint, x, _)| *codepoint != BRACKET_TOP && (*x - outer_x).abs() < 0.01)
        .map(|(_, _, y)| y)
        .next()
        .unwrap();
    let pair_bottom = bracket_glyphs(&display)
        .into_iter()
        .filter(|(codepoint, x, _)| *codepoint != BRACKET_TOP && (*x - pair_x).abs() < 0.01)
        .map(|(_, _, y)| y)
        .next()
        .unwrap();
    assert!(
        (outer_bottom - pair_bottom).abs() < 0.01,
        "the group bracket reaches the guitar's lowest TAB string"
    );
}

fn glyph_count(display: &DisplayList, codepoints: &[u32]) -> usize {
    display
        .commands
        .iter()
        .filter(|command| {
            matches!(command, RenderCommand::DrawGlyph { codepoint, .. }
                if codepoints.contains(codepoint))
        })
        .count()
}

fn horizontal_line_rows(display: &DisplayList) -> usize {
    let mut rows: Vec<i64> = display
        .commands
        .iter()
        .filter_map(|command| match command {
            RenderCommand::DrawLine { y1, y2, x1, x2, .. } if y1 == y2 && x1 != x2 => {
                Some((*y1 * 100.0).round() as i64)
            }
            _ => None,
        })
        .collect();
    rows.sort_unstable();
    rows.dedup();
    rows.len()
}

/// Vertical stems tagged with an event ID, as `(id, top, bottom)`.
fn event_stems(display: &DisplayList) -> Vec<(String, f64, f64)> {
    display
        .commands
        .iter()
        .enumerate()
        .filter_map(|(index, command)| {
            let id = display.element_ids.get(index)?.as_ref()?;
            match command {
                RenderCommand::DrawLine { x1, x2, y1, y2, .. }
                    if x1 == x2 && id.split('/').count() == 4 =>
                {
                    Some((id.clone(), y1.min(*y2), y1.max(*y2)))
                }
                _ => None,
            }
        })
        .collect()
}

const NOTATION_NOTEHEADS: [u32; 3] = [
    crate::render::smufl::smufl::NOTEHEAD_BLACK,
    crate::render::smufl::smufl::NOTEHEAD_HALF,
    crate::render::smufl::smufl::NOTEHEAD_WHOLE,
];

#[test]
fn tablature_tab_display_replaces_notation_with_rhythm_below() {
    let doc: serde_json::Value = serde_json::from_str(include_str!(
        "../../../../../mnx/fixtures/notation/tablature.mnx"
    ))
    .unwrap();
    let tab = layout_staff_tablature_display(&doc, Some("tab"));
    let both = layout_staff_tablature_display(&doc, Some("both"));
    let g_clef = [crate::render::smufl::smufl::G_CLEF_8VB];

    assert!(tab_clef_count(&tab) > 0);
    assert_eq!(
        glyph_count(&tab, &g_clef),
        0,
        "TAB replaces the notation clef"
    );
    assert_eq!(glyph_count(&tab, &NOTATION_NOTEHEADS), 0);
    assert_eq!(horizontal_line_rows(&tab), 6, "only the six strings remain");

    let frets = tab_frets(&tab);
    let fret_ids: Vec<_> = frets.iter().map(|(id, text, ..)| (id, text)).collect();
    let both_frets = tab_frets(&both);
    let both_ids: Vec<_> = both_frets.iter().map(|(id, text, ..)| (id, text)).collect();
    assert_eq!(fret_ids, both_ids, "frets keep their notehead IDs");
    assert!(frets.iter().all(|(id, ..)| id.contains("/n")));

    let lowest_fret = frets.iter().map(|(.., y)| *y).fold(f64::MIN, f64::max);
    let sp = LayoutConfig::default().sp;
    let stems = event_stems(&tab);
    assert_eq!(
        stems.len(),
        4,
        "quarters take stems; the whole note does not"
    );
    assert!(stems
        .iter()
        .all(|(id, top, _)| id.starts_with("p0/m0/") && *top > lowest_fret + 0.5 * sp));

    assert!(glyph_count(&both, &g_clef) > 0, "both keeps notation");
    assert!(glyph_count(&both, &NOTATION_NOTEHEADS) > 0);
    assert!(event_stems(&both)
        .iter()
        .all(|(_, _, bottom)| *bottom < lowest_fret));
}

#[test]
fn tablature_tab_display_beams_flags_and_dots_rhythm() {
    let mut doc: serde_json::Value = serde_json::from_str(include_str!(
        "../../../../../mnx/fixtures/notation/tablature.mnx"
    ))
    .unwrap();
    let content = doc["parts"][0]["measures"][0]["sequences"][0]["content"]
        .as_array_mut()
        .unwrap();
    content.truncate(3);
    for (index, base) in ["eighth", "eighth", "half"].into_iter().enumerate() {
        content[index]["id"] = serde_json::json!(format!("e{index}"));
        content[index]["duration"] = serde_json::json!({"base": base});
    }
    content[2]["duration"]["dots"] = serde_json::json!(1);
    let mut flagged = doc.clone();
    doc["parts"][0]["measures"][0]["beams"] = serde_json::json!([{"events": ["e0", "e1"]}]);
    doc["mnx"]["support"] = serde_json::json!({"useBeams": true});
    flagged["mnx"]["support"] = serde_json::json!({"useBeams": true});

    let tab = layout_staff_tablature_display(&doc, Some("tab"));
    let beam_rects = tab
        .commands
        .iter()
        .enumerate()
        .filter(|(index, command)| {
            matches!(command, RenderCommand::DrawRect { .. })
                && tab.element_ids[*index].as_deref() == Some("p0/m0/beam0")
        })
        .count();
    assert_eq!(beam_rects, 1, "one eighth-level beam joins the pair");
    let flags = [
        crate::render::smufl::smufl::flag_glyph(1, false).unwrap(),
        crate::render::smufl::smufl::flag_glyph(1, true).unwrap(),
    ];
    assert_eq!(glyph_count(&tab, &flags), 0);
    let dots = tab
        .commands
        .iter()
        .filter(|command| matches!(command, RenderCommand::DrawCircle { .. }))
        .count();
    assert_eq!(dots, 1, "the dotted half keeps its augmentation dot");

    let unbeamed = layout_staff_tablature_display(&flagged, Some("tab"));
    assert_eq!(
        glyph_count(&unbeamed, &flags[..1]),
        2,
        "unbeamed eighths take flags"
    );
}

#[test]
fn tablature_part_presence_keeps_companions_on_systems_without_string_data() {
    for kind in ["event", "grace", "tuplet"] {
        let mut doc: serde_json::Value = serde_json::from_str(include_str!(
            "../../../../../mnx/fixtures/notation/tablature.mnx"
        ))
        .unwrap();
        let mut blank = doc["parts"][0]["measures"][0].clone();
        blank.as_object_mut().unwrap().remove("clefs");
        blank.as_object_mut().unwrap().remove("stringConfigs");
        for event in blank["sequences"][0]["content"].as_array_mut().unwrap() {
            for note in event["notes"].as_array_mut().unwrap() {
                note.as_object_mut().unwrap().remove("tab");
            }
        }
        doc["parts"][0]["measures"]
            .as_array_mut()
            .unwrap()
            .push(blank.clone());
        doc["parts"][0]["measures"][0]["sequences"] = blank["sequences"].clone();
        doc["global"]["measures"][0]["id"] = serde_json::json!("m0");
        doc["global"]["measures"][1]["id"] = serde_json::json!("m1");
        doc["global"]["measures"]
            .as_array_mut()
            .unwrap()
            .push(serde_json::json!({"id":"m2"}));
        doc["parts"][0]["id"] = serde_json::json!("guitar");
        let mut tabbed = doc["parts"][0]["measures"][1]["sequences"][0]["content"][0].clone();
        let mut main = tabbed.clone();
        for note in main["notes"].as_array_mut().unwrap() {
            note.as_object_mut().unwrap().remove("tab");
        }
        match kind {
            "grace" => {
                tabbed["duration"] = serde_json::json!({"base":"eighth"});
                doc["parts"][0]["measures"][1]["sequences"][0]["content"] =
                    serde_json::json!([{"type":"grace","content":[tabbed]},main]);
            }
            "tuplet" => {
                tabbed["duration"] = serde_json::json!({"base":"quarter"});
                main["duration"] = serde_json::json!({"base":"quarter"});
                doc["parts"][0]["measures"][1]["sequences"][0]["content"] = serde_json::json!([
                    {"type":"tuplet","outer":{"duration":{"base":"half"},"multiple":1},
                        "inner":{"duration":{"base":"quarter"},"multiple":3},
                        "content":[tabbed,main.clone(),main]},
                    {"duration":{"base":"half"},"rest":{}}
                ]);
            }
            _ => {}
        }
        doc["layouts"] = serde_json::json!([{"id":"layout","content":[
            {"type":"staff","sources":[{"part":"guitar"}]}
        ]}]);
        doc["scores"] = serde_json::json!([{"name":"score","layout":"layout","pages":[
            {"systems":[{"measure":"m0"},{"measure":"m1"},{"measure":"m2"}]}
        ]}]);
        let score = parse_mnx(&doc.to_string()).unwrap();
        let config = LayoutConfig {
            page_width: Some(1000.0),
            ..LayoutConfig::default()
        };
        let display = layout_with_mnx_scores(&score, &config, 0);
        let clefs = display
            .commands
            .iter()
            .filter(|command| {
                matches!(command,
            RenderCommand::DrawGlyph { codepoint, .. }
                if *codepoint == crate::render::smufl::smufl::TAB_CLEF_6STR)
            })
            .count();
        assert_eq!(clefs, 3, "{kind}: TAB must remain on all three systems");
        let frets = tab_frets(&display);
        for measure in ["/m0/", "/m1/", "/m2/"] {
            assert!(
                frets.iter().any(|(id, ..)| id.contains(measure)),
                "{kind}: untabbed notes in {measure} take default strings"
            );
        }
        for index in [0, 2] {
            let measure = display
                .measure_bounds
                .iter()
                .find(|measure| measure.index == index)
                .unwrap();
            let lines = staff_line_segments(&display, &config)
                .into_iter()
                .filter(|(start, end, y)| {
                    (*start - measure.x).abs() < 0.001
                        && (*end - measure.x - measure.width).abs() < 0.001
                        && *y > measure.y + 4.0 * config.sp
                })
                .count();
            assert_eq!(
                lines, 6,
                "{kind}: a system without string data still needs six TAB strings"
            );
        }
    }
}

#[test]
fn tablature_clears_all_lyric_verses() {
    for verses in [2, 4] {
        let mut doc: serde_json::Value = serde_json::from_str(include_str!(
            "../../../../../mnx/fixtures/notation/tablature.mnx"
        ))
        .unwrap();
        doc["global"]["lyrics"] = serde_json::json!({"lineOrder":["1","2","3","4"]});
        for measure in doc["parts"][0]["measures"].as_array_mut().unwrap() {
            for event in measure["sequences"][0]["content"].as_array_mut().unwrap() {
                let lines: serde_json::Map<String, serde_json::Value> = (1..=verses)
                    .map(|verse| {
                        (
                            verse.to_string(),
                            serde_json::json!({"text":format!("verse{verse}")}),
                        )
                    })
                    .collect();
                event["lyrics"] = serde_json::json!({"lines":lines});
            }
        }
        let score = parse_mnx(&doc.to_string()).unwrap();
        let config = LayoutConfig::default();
        let display = layout_with_mnx_scores(&score, &config, 0);
        let lyric_bottom = display
            .commands
            .iter()
            .filter_map(|command| match command {
                RenderCommand::DrawText { text, .. } if text.starts_with("verse") => {
                    crate::layout::render_annotations::substrate_obstacles::text_command_bbox(
                        command,
                    )
                    .map(|bbox| bbox.y + bbox.height)
                }
                _ => None,
            })
            .reduce(f64::max)
            .expect("lyrics must render");
        let measure = &display.measure_bounds[0];
        let tab_top = staff_line_segments(&display, &config)
            .into_iter()
            .filter(|(start, end, y)| {
                (*start - measure.x).abs() < 0.001
                    && (*end - measure.x - measure.width).abs() < 0.001
                    && *y > measure.y + 4.0 * config.sp
            })
            .map(|(_, _, y)| y)
            .reduce(f64::min)
            .expect("TAB strings must render");
        assert!(
            tab_top >= lyric_bottom + 2.0 * config.sp - 0.001,
            "{verses} lyric verses must clear the TAB staff"
        );
    }
}

#[test]
fn tablature_system_reserves_the_common_origin_and_maximum_string_height() {
    let mut doc: serde_json::Value = serde_json::from_str(include_str!(
        "../../../../../mnx/fixtures/notation/tablature.mnx"
    ))
    .unwrap();
    doc["parts"][0]["id"] = serde_json::json!("guitar");
    doc["parts"][0]["measures"][1]["stringConfigs"] = serde_json::json!([
        {"config":{"strings":[{"pitch":{"step":"C","octave":0}}]}}
    ]);
    doc["parts"][0]["measures"][1]["sequences"][0]["content"] = serde_json::json!([
        {"duration":{"base":"whole"},"notes":[
            {"pitch":{"step":"C","octave":0},"tab":{"string":1,"fret":0}}
        ]}
    ]);
    doc["parts"]
        .as_array_mut()
        .unwrap()
        .push(serde_json::json!({
            "id":"other","measures":(0..2).map(|_| serde_json::json!({
                "sequences":[{"content":[{"duration":{"base":"whole"},
                    "notes":[{"pitch":{"step":"G","octave":4}}]}]}]
            })).collect::<Vec<_>>()
        }));
    doc["layouts"] = serde_json::json!([{"id":"layout","content":[
        {"type":"staff","sources":[{"part":"guitar"}]},
        {"type":"staff","sources":[{"part":"other"}]}
    ]}]);
    doc["scores"] = serde_json::json!([{"name":"score","layout":"layout"}]);
    let score = parse_mnx(&doc.to_string()).unwrap();
    for (page_width, horizon_chunk_width) in
        [(None, None), (Some(800.0), None), (None, Some(400.0))]
    {
        let config = LayoutConfig {
            page_width,
            horizon_chunk_width,
            ..LayoutConfig::default()
        };
        let display = layout_with_mnx_scores(&score, &config, 0);
        let next_staff = display
            .measure_bounds
            .iter()
            .filter(|measure| measure.part_index == 1)
            .map(|measure| measure.y)
            .reduce(f64::min)
            .expect("second staff");
        let tab_bottom = tab_frets(&display)
            .iter()
            .map(|(_, _, _, y)| *y + 0.65 * config.sp)
            .reduce(f64::max)
            .expect("TAB frets");
        assert!(tab_bottom + 2.0 * config.sp <= next_staff,
            "TAB bottom {tab_bottom} must clear next staff {next_staff}, width {page_width:?}, chunks {horizon_chunk_width:?}");
    }
}

#[test]
fn tablature_grace_frets_use_grace_geometry_ids_and_positioned_tuning() {
    let mut doc: serde_json::Value = serde_json::from_str(include_str!(
        "../../../../../mnx/fixtures/notation/tablature.mnx"
    ))
    .unwrap();
    let mut tuning = doc["parts"][0]["measures"][0]["stringConfigs"][0].clone();
    tuning["position"] = serde_json::json!({"fraction":[0,1],"graceIndex":1});
    tuning["config"]["strings"][4]["pitch"] = serde_json::json!({"step":"B","octave":2});
    let mut after_tuning = tuning.clone();
    after_tuning["position"] = serde_json::json!({"fraction":[1,1],"graceIndex":1});
    after_tuning["config"]["strings"][4]["pitch"] = serde_json::json!({"step":"G","octave":2});
    doc["parts"][0]["measures"][0]["stringConfigs"]
        .as_array_mut()
        .unwrap()
        .extend([after_tuning, tuning]);
    let content = doc["parts"][0]["measures"][0]["sequences"][0]["content"]
        .as_array_mut()
        .unwrap();
    content[0]["id"] = serde_json::json!("main");
    content[0]["notes"][0]["tab"]
        .as_object_mut()
        .unwrap()
        .remove("fret");
    content.insert(
        0,
        serde_json::json!({"type":"grace","content": [
            {"id":"grace1","duration":{"base":"eighth"},"notes":[
                {"pitch":{"step":"C","octave":3},"tab":{"string":5,"fret":3}}
            ]},
            {"id":"grace2","duration":{"base":"eighth"},"notes":[
                {"pitch":{"step":"C","octave":3},"tab":{"string":5}}
            ]}
        ]}),
    );
    content.push(serde_json::json!({"type":"grace","content":[
        {"id":"after","duration":{"base":"eighth"},"notes":[
            {"pitch":{"step":"C","octave":3},"tab":{"string":5}}
        ]}
    ]}));
    let mut next_tuning = doc["parts"][0]["measures"][0]["stringConfigs"][2].clone();
    next_tuning["position"] = serde_json::json!({"fraction":[0,1],"graceIndex":0});
    doc["parts"][0]["measures"][1]["stringConfigs"] = serde_json::json!([next_tuning]);
    doc["parts"][0]["measures"][1]["sequences"][0]["content"]
        .as_array_mut()
        .unwrap()
        .insert(
            0,
            serde_json::json!({"type":"grace","content":[
                {"id":"next-grace","duration":{"base":"eighth"},"notes":[
                    {"pitch":{"step":"C","octave":3},"tab":{"string":5}}
                ]}
            ]}),
        );
    let score = parse_mnx(&doc.to_string()).unwrap();
    let config = LayoutConfig::default();
    let display = layout_with_mnx_scores(&score, &config, 0);
    let frets = tab_frets(&display);
    let main = frets
        .iter()
        .find(|(id, _, _, _)| id.ends_with("/main/n0"))
        .unwrap();
    assert_eq!(main.1, "1");
    for (suffix, expected, before) in [
        ("grace1", "3", true),
        ("grace2", "1", true),
        ("after", "5", false),
        ("next-grace", "5", false),
    ] {
        let fret = frets
            .iter()
            .find(|(id, _, _, _)| id.ends_with(&format!("/{suffix}/n0")))
            .expect("tabbed grace must have a fret");
        assert_eq!(fret.1, expected);
        if before {
            assert!(fret.2 < main.2, "grace fret must use its own onset column");
        }
        let note = display
            .commands
            .iter()
            .enumerate()
            .find_map(|(index, command)| match command {
                RenderCommand::DrawGlyph { codepoint, .. }
                    if *codepoint == crate::render::smufl::smufl::NOTEHEAD_BLACK
                        && display.element_ids[index].as_ref() == Some(&fret.0) =>
                {
                    command.bbox()
                }
                _ => None,
            })
            .expect("grace fret must identify the same source grace event as notation");
        assert!((note.x + note.width * 0.5 - fret.2).abs() < 0.01);
        let size = display
            .commands
            .iter()
            .enumerate()
            .find_map(|(index, command)| match command {
                RenderCommand::DrawText { size, .. }
                    if display.element_ids[index].as_ref() == Some(&fret.0) =>
                {
                    Some(*size)
                }
                _ => None,
            })
            .unwrap();
        assert!(size < 1.3 * config.sp, "grace frets use reduced-size type");
    }
}

#[test]
fn tablature_grace_indices_count_backwards_and_omission_precedes_all_graces() {
    let cases = [
        (vec![(None, "G", 2)], ["5", "5", "5", "5"]),
        (vec![(Some(0), "G", 2)], ["3", "3", "3", "5"]),
        (vec![(Some(1), "G", 2)], ["3", "3", "5", "5"]),
        (vec![(Some(2), "G", 2)], ["3", "5", "5", "5"]),
        (
            vec![
                (Some(0), "C", 3),
                (Some(1), "B", 2),
                (Some(2), "A", 2),
                (None, "G", 2),
            ],
            ["5", "3", "1", "0"],
        ),
    ];
    for (changes, expected) in cases {
        let mut doc = serde_json::to_value(tablature_score()).unwrap();
        let template = doc["parts"][0]["measures"][0]["stringConfigs"][0].clone();
        for (grace_index, step, octave) in changes {
            let mut tuning = template.clone();
            tuning["position"] = serde_json::json!({"fraction":[0,1]});
            if let Some(index) = grace_index {
                tuning["position"]["graceIndex"] = serde_json::json!(index);
            }
            tuning["config"]["strings"][4]["pitch"] =
                serde_json::json!({"step":step,"octave":octave});
            doc["parts"][0]["measures"][0]["stringConfigs"]
                .as_array_mut()
                .unwrap()
                .push(tuning);
        }
        let content = doc["parts"][0]["measures"][0]["sequences"][0]["content"]
            .as_array_mut()
            .unwrap();
        content[0]["id"] = serde_json::json!("principal");
        content[0]["notes"][0]["tab"]
            .as_object_mut()
            .unwrap()
            .remove("fret");
        let graces = ["left", "middle", "right"].map(|id| {
            serde_json::json!({
                "id":id,"duration":{"base":"eighth"},
                "notes":[{"pitch":{"step":"C","octave":3},"tab":{"string":5}}]
            })
        });
        content.insert(0, serde_json::json!({"type":"grace","content":graces}));
        let next = &mut doc["parts"][0]["measures"][1]["sequences"][0]["content"][0];
        next["id"] = serde_json::json!("next");
        next["notes"][0]["tab"]
            .as_object_mut()
            .unwrap()
            .remove("fret");
        let score = parse_mnx(&doc.to_string()).unwrap();
        let display = layout_with_mnx_scores(&score, &LayoutConfig::default(), 0);
        let frets = tab_frets(&display);
        for (id, expected) in ["left", "middle", "right", "principal", "next"]
            .into_iter()
            .zip(expected.into_iter().chain([expected[3]]))
        {
            let fret = frets
                .iter()
                .find(|(source, _, _, _)| source.ends_with(&format!("/{id}/n0")))
                .unwrap();
            assert_eq!(fret.1, expected, "incorrect tuning at {id}");
        }
    }
}

#[test]
fn tablature_string_count_changes_at_the_selected_grace_column() {
    for (before, after) in [(6, 4), (4, 6)] {
        for grace_index in [None, Some(0), Some(1)] {
            let mut doc = serde_json::to_value(tablature_score()).unwrap();
            doc["global"]["measures"]
                .as_array_mut()
                .unwrap()
                .truncate(1);
            doc["parts"][0]["measures"]
                .as_array_mut()
                .unwrap()
                .truncate(1);
            let template = doc["parts"][0]["measures"][0]["stringConfigs"][0].clone();
            let mut initial = template.clone();
            initial["config"]["strings"]
                .as_array_mut()
                .unwrap()
                .truncate(before);
            let mut changed = template;
            changed["config"]["strings"]
                .as_array_mut()
                .unwrap()
                .truncate(after);
            changed["position"] = serde_json::json!({"fraction": [1, 4]});
            if let Some(grace_index) = grace_index {
                changed["position"]["graceIndex"] = serde_json::json!(grace_index);
            }
            doc["parts"][0]["measures"][0]["stringConfigs"] = serde_json::json!([initial, changed]);
            let note = |id| {
                serde_json::json!({"id": id, "duration": {"base": "quarter"}, "notes": [
                    {"pitch": {"step": "E", "octave": 4}, "tab": {"string": 1}}
                ]})
            };
            doc["parts"][0]["measures"][0]["sequences"][0]["content"] = serde_json::json!([
                note("first"),
                {"type": "grace", "content": [note("left"), note("right")]},
                note("principal"),
                note("third"),
                note("fourth")
            ]);
            let score = parse_mnx(&doc.to_string()).unwrap();
            let config = LayoutConfig::default();
            let display = layout_with_mnx_scores(&score, &config, 0);
            let frets = tab_frets(&display);
            let find = |id: &str| {
                frets
                    .iter()
                    .find(|(source, ..)| source.ends_with(&format!("/{id}/n0")))
                    .unwrap()
            };
            let left = find("left");
            let right = find("right");
            let first = find("first");
            let principal = find("principal");
            let bottom_y = left.3 + 5.0 * 1.5 * config.sp;
            let segment = staff_line_segments(&display, &config)
                .into_iter()
                .find(|(_, _, y)| (*y - bottom_y).abs() < 0.001)
                .expect("six-string segment");
            let boundary = if before == 6 { segment.1 } else { segment.0 };
            let (previous, next) = match grace_index {
                None => (first.2, left.2),
                Some(0) => (right.2, principal.2),
                Some(1) => (left.2, right.2),
                _ => unreachable!(),
            };
            assert!(
                boundary > previous && boundary <= next,
                "graceIndex {grace_index:?}"
            );
        }
    }
}

#[test]
fn tablature_trailing_graces_use_the_short_final_events_scaled_end() {
    for tuplet in [false, true] {
        let mut doc = serde_json::to_value(tablature_score()).unwrap();
        doc["global"]["measures"]
            .as_array_mut()
            .unwrap()
            .truncate(1);
        doc["parts"][0]["measures"]
            .as_array_mut()
            .unwrap()
            .truncate(1);
        let template = doc["parts"][0]["measures"][0]["stringConfigs"][0].clone();
        for (fraction, index, step, octave) in [
            (if tuplet { [1, 2] } else { [1, 4] }, Some(2), "G", 2),
            (if tuplet { [1, 2] } else { [1, 4] }, Some(1), "B", 2),
            ([1, 1], None, "C", 3),
        ] {
            let mut tuning = template.clone();
            tuning["position"] = serde_json::json!({"fraction":fraction});
            if let Some(index) = index {
                tuning["position"]["graceIndex"] = serde_json::json!(index);
            }
            tuning["config"]["strings"][4]["pitch"] =
                serde_json::json!({"step":step,"octave":octave});
            if index == Some(1) {
                tuning["config"]["strings"]
                    .as_array_mut()
                    .unwrap()
                    .truncate(5);
            }
            doc["parts"][0]["measures"][0]["stringConfigs"]
                .as_array_mut()
                .unwrap()
                .push(tuning);
        }
        let event = serde_json::json!({"id":"principal","duration":{"base":"quarter"},
            "notes":[{"pitch":{"step":"C","octave":3},"tab":{"string":5}}]});
        let timed = if tuplet {
            let mut untabbed = event.clone();
            untabbed.as_object_mut().unwrap().remove("id");
            untabbed["notes"][0].as_object_mut().unwrap().remove("tab");
            serde_json::json!({"type":"tuplet",
                "outer":{"duration":{"base":"half"},"multiple":1},
                "inner":{"duration":{"base":"quarter"},"multiple":3},
                "content":[untabbed.clone(),untabbed,event]})
        } else {
            event
        };
        let graces = ["after-left", "after-right"].map(|id| {
            serde_json::json!({"id":id,"duration":{"base":"eighth"},
                    "notes":[{"pitch":{"step":"C","octave":3},"tab":{"string":5}}]})
        });
        doc["parts"][0]["measures"][0]["sequences"][0]["content"] =
            serde_json::json!([timed, {"type":"grace","content":graces}]);
        let score = parse_mnx(&doc.to_string()).unwrap();
        let display = layout_with_mnx_scores(&score, &LayoutConfig::default(), 0);
        let frets = tab_frets(&display);
        for (id, expected) in [
            ("principal", "3"),
            ("after-left", "5"),
            ("after-right", "1"),
        ] {
            let fret = frets
                .iter()
                .find(|(source, _, _, _)| source.ends_with(&format!("/{id}/n0")))
                .unwrap();
            assert_eq!(fret.1, expected, "{id}, tuplet={tuplet}");
        }
        let left = frets
            .iter()
            .find(|(source, ..)| source.ends_with("/after-left/n0"))
            .unwrap();
        let right = frets
            .iter()
            .find(|(source, ..)| source.ends_with("/after-right/n0"))
            .unwrap();
        let config = LayoutConfig::default();
        let sixth_y = left.3 + 1.5 * config.sp;
        let segment = staff_line_segments(&display, &config)
            .into_iter()
            .find(|(_, end, y)| (*y - sixth_y).abs() < 0.001 && *end > left.2)
            .unwrap();
        assert!(
            segment.1 > left.2 && segment.1 <= right.2,
            "trailing-grace string transition must follow its grace column"
        );
    }
}

#[test]
fn tablature_fixture_has_six_strings_aligned_frets_and_no_tab_noteheads() {
    let score = tablature_score();
    let config = LayoutConfig::default();
    let display = layout_with_mnx_scores(&score, &config, 0);
    let frets = tab_frets(&display);
    let first_note = display
        .element_bboxes
        .iter()
        .find(|element| element.element_id == frets[0].0)
        .unwrap();
    let staff_y = display.measure_bounds[0].y;
    assert!(
        (first_note.bbox.y + first_note.bbox.height * 0.5 - staff_y - 5.0 * config.sp).abs()
            < 0.001,
        "concert C3 must occupy written C4 under the octave-down treble clef"
    );
    let crate::model::SequenceContent::Event(first_event) =
        &score.parts[0].measures[0].sequences[0].content[0]
    else {
        panic!("expected first guitar event");
    };
    assert_eq!(first_event.notes.as_ref().unwrap()[0].pitch.to_midi(), 48);
    assert_eq!(
        frets
            .iter()
            .map(|(_, text, _, _)| text.as_str())
            .collect::<Vec<_>>(),
        ["3", "0", "2", "0", "3", "2", "0", "1"]
    );
    let tab_clef = display
        .commands
        .iter()
        .find_map(|command| match command {
            RenderCommand::DrawGlyph { y, codepoint, .. }
                if *codepoint == crate::render::smufl::smufl::TAB_CLEF_6STR =>
            {
                Some(*y)
            }
            _ => None,
        })
        .expect("SMuFL TAB clef");
    let string_segments: Vec<_> = staff_line_segments(&display, &config)
        .into_iter()
        .filter(|(_, _, y)| *y > tab_clef - 4.0 * config.sp)
        .collect();
    for measure in &display.measure_bounds {
        let full_width_lines = string_segments
            .iter()
            .filter(|(start, end, _)| {
                (*start - measure.x).abs() < 0.001
                    && (*end - measure.x - measure.width).abs() < 0.001
            })
            .count();
        assert_eq!(full_width_lines, 6, "all TAB strings must span the entire measure, including its notation prefix and trailing space");
    }
    let mut string_lines: Vec<_> = string_segments.iter().map(|(_, _, y)| *y).collect();
    string_lines.sort_by(f64::total_cmp);
    string_lines.dedup_by(|a, b| (*a - *b).abs() < 0.001);
    assert_eq!(string_lines.len(), 6);
    for pair in string_lines.windows(2) {
        assert!((pair[1] - pair[0] - 1.5 * config.sp).abs() < 0.001);
    }
    for (id, _, x, y) in &frets {
        assert!(string_lines.iter().any(|line| (*line - *y).abs() < 0.001));
        let note_id = id.as_str();
        let note = display
            .element_bboxes
            .iter()
            .find(|element| element.element_id == note_id)
            .unwrap();
        assert!((note.bbox.x + note.bbox.width * 0.5 - x).abs() < 0.01);
        assert!(display
            .element_bboxes
            .iter()
            .any(|element| &element.element_id == id));
        assert!(display.commands.iter().any(|command| matches!(command,
            RenderCommand::EraseRect { x: left, y: top, w, h }
                if *left < *x && *left + *w > *x && *top < *y && *top + *h > *y)));
    }
    assert!(display.commands.iter().all(|command| !matches!(command,
        RenderCommand::DrawGlyph { y, codepoint, .. }
            if *codepoint == crate::render::smufl::smufl::NOTEHEAD_BLACK
                && *y >= string_lines[0])));
    let wire = serde_json::to_value(&score).unwrap();
    assert_eq!(
        wire["parts"][0]["measures"][0]["stringConfigs"],
        serde_json::from_str::<serde_json::Value>(include_str!(
            "../../../../../mnx/fixtures/notation/tablature.mnx"
        ))
        .unwrap()["parts"][0]["measures"][0]["stringConfigs"]
    );
}

#[test]
fn tablature_calculates_missing_frets_and_places_untabbed_notes_on_free_strings() {
    let mut doc: serde_json::Value = serde_json::from_str(include_str!(
        "../../../../../mnx/fixtures/notation/tablature.mnx"
    ))
    .unwrap();
    let notes = doc["parts"][0]["measures"][1]["sequences"][0]["content"][0]["notes"]
        .as_array_mut()
        .unwrap();
    notes[0]["tab"].as_object_mut().unwrap().remove("fret");
    notes[1]["tab"].as_object_mut().unwrap().remove("fret");
    notes[2].as_object_mut().unwrap().remove("tab");
    notes[3]["pitch"]["octave"] = serde_json::json!(5);
    notes[3]["tab"].as_object_mut().unwrap().remove("fret");
    doc["parts"][0]["measures"][0]["clefs"][0]["clef"]["octave"] = serde_json::json!(-1);
    let score = parse_mnx(&doc.to_string()).unwrap();
    let display = layout_with_mnx_scores(&score, &LayoutConfig::default(), 0);
    let frets = tab_frets(&display);
    assert_eq!(
        frets
            .iter()
            .map(|(_, text, _, _)| text.as_str())
            .collect::<Vec<_>>(),
        ["3", "0", "2", "0", "3", "2", "0", "13"],
        "the untabbed G3 takes the open G string left free by its chord"
    );
    assert!(
        serde_json::to_value(&score).unwrap()["parts"][0]["measures"][1]["sequences"][0]["content"]
            [0]["notes"][0]["tab"]
            .get("fret")
            .is_none(),
        "computed frets must not mutate imported data"
    );
}

#[test]
fn tablature_positioned_tuning_changes_control_calculated_frets() {
    let mut doc: serde_json::Value = serde_json::from_str(include_str!(
        "../../../../../mnx/fixtures/notation/tablature.mnx"
    ))
    .unwrap();
    let mut tuning = doc["parts"][0]["measures"][0]["stringConfigs"][0].clone();
    tuning["position"] = serde_json::json!({"fraction":[1,2]});
    tuning["config"]["strings"][3]["pitch"] = serde_json::json!({"step":"C","octave":3});
    doc["parts"][0]["measures"][0]["stringConfigs"]
        .as_array_mut()
        .unwrap()
        .push(tuning);
    for event in doc["parts"][0]["measures"][0]["sequences"][0]["content"]
        .as_array_mut()
        .unwrap()
    {
        event["notes"][0]["tab"]
            .as_object_mut()
            .unwrap()
            .remove("fret");
    }

    doc["parts"][0]["measures"][1]["sequences"][0]["content"][0]["notes"][1]["tab"]
        .as_object_mut()
        .unwrap()
        .remove("fret");
    let score = parse_mnx(&doc.to_string()).unwrap();
    let display = layout_with_mnx_scores(&score, &LayoutConfig::default(), 0);
    assert_eq!(
        tab_frets(&display)
            .iter()
            .map(|(_, text, _, _)| text.as_str())
            .collect::<Vec<_>>(),
        ["3", "0", "4", "0", "3", "4", "0", "1"]
    );
}

#[test]
fn tablature_roundtrip_preserves_native_global_attributes() {
    let score = parse_mnx(
        r#"{
        "mnx":{"version":1},"global":{"measures":[{}]},
        "parts":[{"measures":[{
            "stringConfigs":[{"id":"setting","_c":"start","config":{"id":"tuning",
                "strings":[{"id":"string","pitch":{"step":"E","octave":2,"_c":"pitch"}}]},
                "position":{"fraction":[0,1],"id":"position"}}],
            "sequences":[{"content":[{"duration":{"base":"quarter"},
                "notes":[{"pitch":{"step":"E","octave":2},
                    "tab":{"string":1,"id":"tab","_c":"open","_x":{"test":{"flag":true}}}}]}]}]
        }]}]}"#,
    )
    .unwrap();
    let wire = serde_json::to_value(&score).unwrap();
    let config = &wire["parts"][0]["measures"][0]["stringConfigs"][0];
    assert_eq!(config["id"], "setting");
    assert_eq!(config["config"]["strings"][0]["pitch"]["_c"], "pitch");
    assert_eq!(config["position"]["id"], "position");
    let tab = &wire["parts"][0]["measures"][0]["sequences"][0]["content"][0]["notes"][0]["tab"];
    assert_eq!(
        tab,
        &serde_json::json!({"string":1,"id":"tab","_c":"open","_x":{"test":{"flag":true}}})
    );
}

#[test]
fn tablature_full_score_reserves_companion_space_between_parts_and_on_the_page() {
    let mut score = tablature_score();
    let mut other_part = score.parts[0].clone();
    other_part.id = Some("other".into());
    for measure in &mut other_part.measures {
        measure.string_configs = None;
        for sequence in &mut measure.sequences {
            for content in &mut sequence.content {
                if let crate::model::SequenceContent::Event(event) = content {
                    for note in event.notes.iter_mut().flatten() {
                        note.tab = None;
                    }
                }
            }
        }
    }
    score.parts.push(other_part);
    for page_width in [None, Some(800.0)] {
        let config = LayoutConfig {
            page_width,
            ..LayoutConfig::default()
        };
        let display = layout_with_mnx_scores(&score, &config, 0);
        let bottom = tab_frets(&display)
            .iter()
            .map(|fret| fret.3)
            .fold(0.0, f64::max);
        let next_staff = display
            .measure_bounds
            .iter()
            .find(|bounds| bounds.part_index == 1)
            .unwrap()
            .y;
        assert!(
            next_staff > bottom + config.sp,
            "TAB must not overlap the next part"
        );
        assert!(
            display.height > bottom + config.sp,
            "the page must contain its TAB staff"
        );
        let mut bracket_columns: Vec<i64> = bracket_glyphs(&display)
            .iter()
            .map(|(_, x, _)| (x * 100.0).round() as i64)
            .collect();
        bracket_columns.sort_unstable();
        bracket_columns.dedup();
        assert_eq!(
            bracket_columns.len(),
            2,
            "the system bracket steps outside the notation/TAB bracket"
        );
    }
}

fn single_measure_score(staff_configs: Option<&str>) -> crate::model::Score {
    let staff_configs = staff_configs.map_or(String::new(), |configs| {
        format!(r#","staffConfigs": {configs}"#)
    });
    parse_mnx(&format!(
        r#"{{
            "mnx": {{"version": 1}},
            "global": {{"measures": [{{"id": "m0", "time": {{"count": 4, "unit": 4}}}}]}},
            "parts": [{{"id": "part", "measures": [{{
                "sequences": [{{"content": [], "fullMeasure": {{"visualDuration": {{"base": "whole"}}}}}}]
                {staff_configs}
            }}]}}]
        }}"#
    ))
    .expect("staff-line test score should parse")
}

fn staff_line_segments(dl: &DisplayList, config: &LayoutConfig) -> Vec<(f64, f64, f64)> {
    let expected_width = config.staff_line_width * config.sp;
    dl.commands
        .iter()
        .filter_map(|command| match command {
            RenderCommand::DrawLine {
                x1,
                y1,
                x2,
                y2,
                width,
                ..
            } if (y1 - y2).abs() < 0.001 && (*width - expected_width).abs() < 0.001 && x2 > x1 => {
                Some((*x1, *x2, *y1))
            }
            _ => None,
        })
        .collect()
}

#[test]
fn default_and_omitted_line_count_render_five_lines() {
    let config = LayoutConfig::default();
    let default_display = layout_score(&single_measure_score(None), 0, &config);
    let omitted_display = layout_score(
        &single_measure_score(Some(r#"[{"config": {}}]"#)),
        0,
        &config,
    );

    assert_eq!(staff_line_segments(&default_display, &config).len(), 5);
    assert_eq!(staff_line_segments(&omitted_display, &config).len(), 5);
}

#[test]
fn omitted_lines_resets_inherited_line_count_to_five() {
    let score = parse_mnx(
        r#"{
            "mnx": {"version": 1},
            "global": {"measures": [
                {"id": "m0", "time": {"count": 4, "unit": 4}},
                {"id": "m1"}
            ]},
            "parts": [{"id": "part", "measures": [
                {
                    "staffConfigs": [{"config": {"lines": 1}}],
                    "sequences": [{"content": [], "fullMeasure": {"visualDuration": {"base": "whole"}}}]
                },
                {
                    "staffConfigs": [{"config": {}}],
                    "sequences": [{"content": [], "fullMeasure": {"visualDuration": {"base": "whole"}}}]
                }
            ]}]
        }"#,
    )
    .unwrap();
    let resolved = resolve_measures(&score, 0);
    assert_eq!(resolved[0].active_staff_lines, 1);
    assert_eq!(resolved[1].active_staff_lines, 5);

    let config = LayoutConfig::default();
    let display = layout_score(&score, 0, &config);
    let lines = staff_line_segments(&display, &config);
    let second_measure = display
        .measure_bounds
        .iter()
        .find(|bounds| bounds.index == 1)
        .unwrap();
    assert_eq!(lines.len(), 5);
    assert!(lines
        .iter()
        .filter(|(_, _, y)| { (*y - (second_measure.y + 2.0 * config.sp)).abs() >= 0.001 })
        .all(|(x1, _, _)| (*x1 - second_measure.x).abs() < 0.001));
}

#[test]
fn single_and_zero_line_staves_render_centered() {
    let config = LayoutConfig::default();
    let single_display = layout_score(
        &single_measure_score(Some(r#"[{"config": {"lines": 1}}]"#)),
        0,
        &config,
    );
    let single_lines = staff_line_segments(&single_display, &config);
    let staff_y = single_display.measure_bounds[0].y;
    assert_eq!(single_lines.len(), 1);
    assert!(
        (single_lines[0].2 - (staff_y + 2.0 * config.sp)).abs() < 0.001,
        "one-line staff must use the canonical middle line"
    );

    let two_line_display = layout_score(
        &single_measure_score(Some(r#"[{"config": {"lines": 2}}]"#)),
        0,
        &config,
    );
    let mut two_line_ys: Vec<_> = staff_line_segments(&two_line_display, &config)
        .into_iter()
        .map(|(_, _, y)| y)
        .collect();
    two_line_ys.sort_by(f64::total_cmp);
    assert_eq!(two_line_ys.len(), 2);
    assert!((two_line_ys[0] - (staff_y + 1.5 * config.sp)).abs() < 0.001);
    assert!((two_line_ys[1] - (staff_y + 2.5 * config.sp)).abs() < 0.001);

    let zero_display = layout_score(
        &single_measure_score(Some(r#"[{"config": {"lines": 0}}]"#)),
        0,
        &config,
    );
    assert!(
        staff_line_segments(&zero_display, &config).is_empty(),
        "zero-line staff must not emit staff lines"
    );
}

fn cutaway_fixture(second_system: bool, authored: bool) -> crate::model::Score {
    let note = serde_json::json!({
        "duration": {"base": "whole"}, "notes": [{"pitch": {"step": "B", "octave": 4}}]
    });
    let rest = serde_json::json!({"duration": {"base": "whole"}, "rest": {}});
    let systems = if second_system {
        serde_json::json!([{"measure": "m0"}, {"measure": "m2"}])
    } else {
        serde_json::json!([{"measure": "m0"}])
    };
    let mut source = serde_json::json!({
        "mnx": {"version": 1},
        "global": {"measures": [
            {"id": "m0", "time": {"count": 4, "unit": 4}},
            {"id": "m1", "key": {"fifths": 2}}, {"id": "m2"}, {"id": "m3"}
        ]},
        "parts": (["top", "middle", "bottom"].map(|id| serde_json::json!({
            "id": id, "name": id, "measures": (0..4).map(|index| serde_json::json!({
                "sequences": [{"content": [if id == "middle" && index < 2 {
                    rest.clone()
                } else {
                    note.clone()
                }]}]
            })).collect::<Vec<_>>()
        }))),
        "layouts": [{"id": "L", "content": [{"type": "group", "symbol": "bracket",
            "content": (["top", "middle", "bottom"].map(|id| serde_json::json!({
                "type": "staff", "id": id, "sources": [{"part": id}]
            })))
        }]}],
        "scores": [{"name": "Score", "layout": "L", "pages": [{"systems": systems}],
            "_x": {"viritura": {
                "autoHideEmptyParts": ["middle"], "autoHideEmptyStaves": {"firstSystem": "show"}
            }}
        }]
    });
    if authored {
        source["parts"][1]["measures"][0]["staffConfigs"] =
            serde_json::json!([{"config": {"lines": 0}}]);
    }
    source["parts"][1]["measures"][1]["clefs"] =
        serde_json::json!([{"clef": {"sign": "F", "staffPosition": 2}}]);
    if !authored {
        source["parts"][1]["measures"][1]["staffConfigs"] =
            serde_json::json!([{"config": {"lines": 3}}]);
    }
    parse_mnx(&source.to_string()).unwrap()
}

#[test]
fn cutaway_ignores_rests_but_draws_and_reports_notes_without_lines() {
    use crate::render::smufl::smufl::{NOTEHEAD_WHOLE, REST_WHOLE};

    let config = LayoutConfig {
        page_width: Some(1000.0),
        staff_cutaways: vec![crate::layout::StaffCutaway {
            layout_staff_id: "middle".into(),
            measures: 0..3,
        }],
        ..LayoutConfig::default()
    };
    let score = cutaway_fixture(false, false);
    let display = layout_with_mnx_scores(&score, &config, 0);
    let bounds: Vec<_> = display
        .measure_bounds
        .iter()
        .filter(|b| b.part_index == 1)
        .collect();
    assert_eq!(bounds.len(), 4);
    assert_eq!(display.cutaway_warnings.len(), 1);
    assert_eq!(display.cutaway_warnings[0].measure_index, 2);
    let glyph_count = |glyph| {
        display.commands.iter().filter(|command| {
            matches!(command, RenderCommand::DrawGlyph { codepoint, .. } if *codepoint == glyph)
        }).count()
    };
    assert_eq!(glyph_count(NOTEHEAD_WHOLE), 10);
    assert_eq!(glyph_count(REST_WHOLE), 0);
    let lines = staff_line_segments(&display, &config);
    let middle_lines: Vec<_> = lines
        .iter()
        .filter(|(_, _, y)| (bounds[0].y..=bounds[0].y + 4.0 * config.sp).contains(y))
        .collect();
    assert_eq!(middle_lines.len(), 6);
    let hidden_end = bounds[2].x + bounds[2].width;
    assert_eq!(
        middle_lines
            .iter()
            .filter(|(x, _, _)| (*x - hidden_end).abs() < 0.001)
            .count(),
        3
    );
    assert_eq!(
        middle_lines
            .iter()
            .filter(|(x, right, _)| { *x < hidden_end && (*right - hidden_end).abs() < 0.001 })
            .count(),
        3,
        "the returning three-line staff extends under its entry signatures"
    );
    for expected in ["p1/m3/clef", "p1/m3/key"] {
        assert!(display
            .element_ids
            .iter()
            .flatten()
            .any(|id| id == expected));
    }
}

#[test]
fn zero_line_staff_collapses_on_first_system_but_stays_for_notes() {
    for authored in [false, true] {
        let config = LayoutConfig {
            page_width: Some(1000.0),
            staff_cutaways: if authored {
                Vec::new()
            } else {
                vec![crate::layout::StaffCutaway {
                    layout_staff_id: "middle".into(),
                    measures: 0..4,
                }]
            },
            ..LayoutConfig::default()
        };
        let display = layout_with_mnx_scores(&cutaway_fixture(true, authored), &config, 0);
        let middle_indices: Vec<_> = display
            .measure_bounds
            .iter()
            .filter(|bound| bound.part_index == 1)
            .map(|bound| bound.index)
            .collect();
        assert_eq!(middle_indices, [2, 3]);
        assert_eq!(display.cutaway_warnings.len(), 2);
    }
}

#[test]
fn authored_ossia_entry_signatures_precede_barline_without_displacing_music() {
    for time_change in [false, true] {
        for same_part in [false, true] {
            assert_ossia_entry_signatures(time_change, same_part);
        }
    }
}

fn assert_ossia_entry_signatures(time_change: bool, same_part: bool) {
    use crate::render::smufl::smufl::G_CLEF;

    let quarters = serde_json::json!({"sequences": [{"content": (0..4).map(|_| serde_json::json!({
        "duration": {"base": "quarter"}, "notes": [{"pitch": {"step": "B", "octave": 4}}]
    })).collect::<Vec<_>>()}]});
    let rest = serde_json::json!({"sequences": [{"content": [{"duration": {"base": "whole"}, "rest": {}}]}]});
    let clef = serde_json::json!([{"clef": {"sign": "G", "staffPosition": -2}}]);
    let mut ossia = vec![rest.clone(), quarters.clone(), quarters.clone(), rest];
    ossia[0]["clefs"] = clef.clone();
    ossia[0]["staffConfigs"] = serde_json::json!([{"config": {"lines": 0}}]);
    ossia[1]["staffConfigs"] = serde_json::json!([{"config": {"lines": 5}}]);
    ossia[3]["staffConfigs"] = serde_json::json!([{"config": {"lines": 0}}]);
    let mut violin = vec![quarters; 4];
    violin[0]["clefs"] = clef;
    let mut source = serde_json::json!({
        "mnx": {"version": 1},
        "global": {"measures": [
            {"id": "m0", "time": {"count": 4, "unit": 4}, "key": {"fifths": 2}}, {}, {}, {}
        ]},
        "parts": [{"id": "ossia", "measures": ossia}, {"id": "violin", "measures": violin}],
        "layouts": [{"id": "L", "content": [
            {"type": "staff", "sources": [{"part": "ossia"}]},
            {"type": "group", "symbol": "noSymbol",
                "content": [{"type": "staff", "sources": [{"part": "violin"}]}]}
        ]}],
        "scores": [{"name": "Score", "layout": "L", "pages": [{"systems": [{"measure": "m0"}]}]}]
    });
    if time_change {
        source["global"]["measures"][1]["time"] = serde_json::json!({"count": 4, "unit": 4});
    }
    if same_part {
        let mut instrument = source["parts"][1].clone();
        instrument["staves"] = serde_json::json!(2);
        for (index, auxiliary) in source["parts"][0]["measures"]
            .as_array()
            .unwrap()
            .iter()
            .enumerate()
        {
            let measure = &mut instrument["measures"][index];
            let mut sequence = auxiliary["sequences"][0].clone();
            sequence["staff"] = serde_json::json!(2);
            measure["sequences"].as_array_mut().unwrap().push(sequence);
            if let Some(configs) = auxiliary.get("staffConfigs") {
                let mut configs = configs.clone();
                configs[0]["staff"] = serde_json::json!(2);
                measure["staffConfigs"] = configs;
            }
            if index == 0 {
                let mut auxiliary_clef = auxiliary["clefs"][0].clone();
                auxiliary_clef["staff"] = serde_json::json!(2);
                measure["clefs"]
                    .as_array_mut()
                    .unwrap()
                    .push(auxiliary_clef);
            }
        }
        source["parts"] = serde_json::json!([instrument]);
        source["layouts"][0]["content"] = serde_json::json!([{
            "type": "group", "symbol": "noSymbol", "content": [
                {"type": "staff", "sources": [{"part": "violin", "staff": 2}]},
                {"type": "staff", "sources": [{"part": "violin", "staff": 1}]}
            ]
        }]);
    }
    let config = LayoutConfig {
        page_width: Some(2000.0),
        ..LayoutConfig::default()
    };
    let display = layout_with_mnx_scores(&parse_mnx(&source.to_string()).unwrap(), &config, 0);
    let mut continuous = source.clone();
    continuous["parts"][0]["measures"][0]["staffConfigs"][0]["config"]["lines"] =
        serde_json::json!(5);
    let baseline = layout_with_mnx_scores(&parse_mnx(&continuous.to_string()).unwrap(), &config, 0);
    let violin_bounds: Vec<_> = display
        .measure_bounds
        .iter()
        .filter(|bound| bound.staff_index == 1)
        .collect();
    let clefs: Vec<_> = display
        .commands
        .iter()
        .filter_map(|command| match command {
            RenderCommand::DrawGlyph {
                x,
                y,
                codepoint,
                size,
                ..
            } if *codepoint == G_CLEF => Some((*x, *y, *size)),
            _ => None,
        })
        .collect();
    let (main, ossia): (Vec<_>, Vec<_>) =
        clefs.iter().partition(|(_, y, _)| *y >= violin_bounds[0].y);
    assert_eq!(
        (main.len(), ossia.len()),
        (1, 1),
        "each staff needs exactly one full-size clef: {clefs:?}"
    );
    let (x, _, size) = ossia[0];
    assert!(
        x < violin_bounds[1].x,
        "entry clef must precede the undisplaced barline"
    );
    assert_eq!(size, main[0].2, "entry clef must be full size");
    for bound in &violin_bounds {
        let expected = baseline
            .measure_bounds
            .iter()
            .find(|other| other.staff_index == 1 && other.index == bound.index)
            .unwrap();
        assert!(
            (bound.x - expected.x).abs() < 0.001
                && (bound.width - expected.width).abs() < 0.001
                && (bound.prefix_width - expected.prefix_width).abs() < 0.001,
            "entry furniture must not change shared measure geometry: {bound:?} vs {expected:?}"
        );
        assert_eq!(
            bound.beat_anchors, expected.beat_anchors,
            "entry furniture must not move any rhythmic columns"
        );
    }
    let ossia_bound = display
        .measure_bounds
        .iter()
        .find(|bound| bound.staff_index == 0 && bound.index == 1)
        .unwrap();
    assert_eq!(
        ossia_bound.beat_anchors, violin_bounds[1].beat_anchors,
        "ossia and main staff notes must remain aligned"
    );
    let mut signature_count = 0;
    let barline_left = ossia_bound.x - 0.5 * config.barline_width * config.sp;
    for (index, command) in display.commands.iter().enumerate() {
        let tag = display.element_ids.get(index).and_then(|id| id.as_deref());
        if !matches!(tag, Some("p0/m1/clef" | "p0/m1/key" | "m1/time")) {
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
            if *y >= violin_bounds[0].y {
                continue;
            }
            let (left, _, width, _) = crate::render::smufl::smufl::glyph_bbox(*codepoint);
            assert!(
                x + (left + width) * size / 4.0 <= barline_left - 0.5 * config.sp + 0.001,
                "entry signatures need half a staff space of barline ink clearance: {command:?}"
            );
            signature_count += 1;
        }
    }
    assert_eq!(signature_count, if time_change { 5 } else { 3 });
    let extension: Vec<_> = staff_line_segments(&display, &config)
        .into_iter()
        .filter(|(left, right, y)| {
            *left < ossia_bound.x
                && (*right - ossia_bound.x).abs() < 0.001
                && *y >= ossia_bound.y - 0.001
                && *y <= ossia_bound.y + 4.0 * config.sp + 0.001
        })
        .collect();
    assert_eq!(extension.len(), 5);
    assert!(
        (extension[0].0 + 0.5 * config.sp - x).abs() < 0.001,
        "extension should begin just before the clef"
    );
    if same_part {
        for bound in &violin_bounds[1..] {
            assert!(
                display.commands.iter().any(|command| {
                    matches!(command, RenderCommand::DrawLine { x1, x2, y1, y2, .. }
                    if (*x1 - bound.x).abs() < 0.001
                        && (*x2 - bound.x).abs() < 0.001
                        && (*y1 - (ossia_bound.y + 4.0 * config.sp)).abs() < 0.001
                        && (*y2 - bound.y).abs() < 0.001)
                }),
                "same-instrument barlines must connect at entry, interior, and exit"
            );
        }
        let final_x = violin_bounds[3].x + violin_bounds[3].width;
        assert!(
            !display.commands.iter().any(|command| {
                matches!(command, RenderCommand::DrawLine { x1, x2, y1, y2, .. }
                if (*x1 - final_x).abs() < config.sp
                    && (*x2 - *x1).abs() < 0.001
                    && *y1 <= ossia_bound.y + 4.0 * config.sp
                    && *y2 >= violin_bounds[3].y)
            }),
            "no connector should continue through the later hidden span"
        );
    }
}

#[test]
fn excessive_line_counts_are_bounded_during_rendering() {
    let config = LayoutConfig::default();
    let display = layout_score(
        &single_measure_score(Some(r#"[{"config": {"lines": 4294967296}}]"#)),
        0,
        &config,
    );
    assert_eq!(
        staff_line_segments(&display, &config).len(),
        super::super::staff_lines::MAX_RENDERED_STAFF_LINES as usize
    );
}

#[test]
fn mid_measure_change_keeps_shared_lines_continuous() {
    let config = LayoutConfig::default();
    let display = layout_score(
        &single_measure_score(Some(
            r#"[{"position": {"fraction": [1, 2]}, "config": {"lines": 1}}]"#,
        )),
        0,
        &config,
    );
    let bounds = &display.measure_bounds[0];
    let lines = staff_line_segments(&display, &config);
    let middle_y = bounds.y + 2.0 * config.sp;
    let middle = lines
        .iter()
        .find(|(_, _, y)| (*y - middle_y).abs() < 0.001)
        .expect("canonical middle staff line should remain");

    assert_eq!(
        lines.len(),
        5,
        "the shared middle line should be coalesced across the transition"
    );
    assert!(
        middle.0 <= bounds.x + 0.001 && middle.1 >= bounds.x + bounds.width - 0.001,
        "middle line should span the complete measure"
    );
    let transition_xs: Vec<_> = lines
        .iter()
        .filter(|(_, _, y)| (*y - middle_y).abs() >= 0.001)
        .map(|(_, x2, _)| *x2)
        .collect();
    assert_eq!(transition_xs.len(), 4);
    assert!(transition_xs
        .iter()
        .all(|x| { *x > bounds.x + bounds.prefix_width && *x < bounds.x + bounds.width }));
    assert!(transition_xs
        .windows(2)
        .all(|pair| (pair[0] - pair[1]).abs() < 0.001));
}

#[test]
fn line_count_persists_across_explicit_systems() {
    let score = parse_mnx(
        r#"{
            "mnx": {"version": 1},
            "global": {"measures": [
                {"id": "m0", "time": {"count": 4, "unit": 4}},
                {"id": "m1"}
            ]},
            "layouts": [{"id": "solo-layout", "content": [
                {"type": "staff", "sources": [{"part": "solo"}]}
            ]}],
            "scores": [{"name": "Solo", "layout": "solo-layout", "pages": [
                {"systems": [{"measure": "m0"}, {"measure": "m1"}]}
            ]}],
            "parts": [{"id": "solo", "measures": [
                {
                    "staffConfigs": [{"config": {"lines": 1}}],
                    "sequences": [{"content": [], "fullMeasure": {"visualDuration": {"base": "whole"}}}]
                },
                {"sequences": [{"content": [], "fullMeasure": {"visualDuration": {"base": "whole"}}}]}
            ]}]
        }"#,
    )
    .unwrap();
    let config = LayoutConfig {
        page_width: Some(800.0),
        ..LayoutConfig::default()
    };
    let display = layout_with_mnx_scores(&score, &config, 0);
    let lines = staff_line_segments(&display, &config);

    assert_eq!(display.measure_bounds.len(), 2);
    assert_ne!(
        display.measure_bounds[0].system_index,
        display.measure_bounds[1].system_index
    );
    assert_eq!(
        lines.len(),
        2,
        "each explicit system should retain one line"
    );
    for bounds in &display.measure_bounds {
        assert!(lines
            .iter()
            .any(|(_, _, y)| (*y - (bounds.y + 2.0 * config.sp)).abs() < 0.001));
    }
}

#[test]
fn staff_targeting_works_in_grand_staff_and_full_score() {
    let score = parse_mnx(
        r#"{
            "mnx": {"version": 1},
            "global": {"measures": [{"id": "m0", "time": {"count": 4, "unit": 4}}]},
            "parts": [{"id": "piano", "name": "Piano", "staves": 2, "measures": [{
                "staffConfigs": [{"staff": 2, "config": {"lines": 1}}],
                "sequences": [
                    {"staff": 1, "content": [], "fullMeasure": {"visualDuration": {"base": "whole"}}},
                    {"staff": 2, "content": [], "fullMeasure": {"visualDuration": {"base": "whole"}}}
                ]
            }]}]
        }"#,
    )
    .unwrap();
    let config = LayoutConfig::default();

    for display in [
        layout_score(&score, 0, &config),
        layout_full_score(&score, &config),
    ] {
        let lines = staff_line_segments(&display, &config);
        assert_eq!(
            lines.len(),
            6,
            "staff 1 should have five lines; staff 2 one"
        );
        let mut bounds: Vec<_> = display.measure_bounds.iter().collect();
        bounds.sort_by_key(|bound| bound.staff_index);
        assert_eq!(bounds.len(), 2);
        let upper_count = lines
            .iter()
            .filter(|(_, _, y)| {
                *y >= bounds[0].y - 0.001 && *y <= bounds[0].y + 4.0 * config.sp + 0.001
            })
            .count();
        let lower_count = lines
            .iter()
            .filter(|(_, _, y)| (*y - (bounds[1].y + 2.0 * config.sp)).abs() < 0.001)
            .count();
        assert_eq!(upper_count, 5);
        assert_eq!(lower_count, 1);
    }
}

#[test]
fn automatic_mnx_flow_preserves_staff_config_and_cache_identity() {
    let make_score = |lines: u32| {
        parse_mnx(&format!(
            r#"{{
                "mnx": {{"version": 1}},
                "global": {{"measures": [
                    {{"id": "m0", "time": {{"count": 4, "unit": 4}}}},
                    {{"id": "m1"}}
                ]}},
                "layouts": [{{"id": "solo-layout", "content": [
                    {{"type": "staff", "sources": [{{"part": "solo"}}]}}
                ]}}],
                "scores": [{{"name": "Solo", "layout": "solo-layout"}}],
                "parts": [{{"id": "solo", "measures": [
                    {{
                        "staffConfigs": [{{"config": {{"lines": {lines}}}}}],
                        "sequences": [{{"content": [], "fullMeasure": {{"visualDuration": {{"base": "whole"}}}}}}]
                    }},
                    {{"sequences": [{{"content": [], "fullMeasure": {{"visualDuration": {{"base": "whole"}}}}}}]}}
                ]}}]
            }}"#
        ))
        .unwrap()
    };
    let config = LayoutConfig::default();
    let one_line_score = make_score(1);
    let display = layout_with_mnx_scores(&one_line_score, &config, 0);
    assert_eq!(staff_line_segments(&display, &config).len(), 1);

    let three_line_score = make_score(3);
    let one_line_resolved = resolve_measures(&one_line_score, 0);
    let three_line_resolved = resolve_measures(&three_line_score, 0);
    assert_ne!(
        measure_content_hash(&one_line_resolved[1]),
        measure_content_hash(&three_line_resolved[1]),
        "inherited line state must participate in the measure cache key"
    );
}

#[test]
fn staff_config_change_splits_multimeasure_rest() {
    let score = parse_mnx(
        r#"{
            "mnx": {"version": 1},
            "global": {"measures": [
                {"id": "m0", "time": {"count": 4, "unit": 4}},
                {"id": "m1"},
                {"id": "m2"},
                {"id": "m3"},
                {"id": "m4"}
            ]},
            "parts": [{"id": "solo", "measures": [
                {"sequences": [{"content": [], "fullMeasure": {"visualDuration": {"base": "whole"}}}]},
                {"sequences": [{"content": [], "fullMeasure": {"visualDuration": {"base": "whole"}}}]},
                {
                    "staffConfigs": [{"config": {"lines": 1}}],
                    "sequences": [{"content": [], "fullMeasure": {"visualDuration": {"base": "whole"}}}]
                },
                {"sequences": [{"content": [], "fullMeasure": {"visualDuration": {"base": "whole"}}}]},
                {"sequences": [{"content": [], "fullMeasure": {"visualDuration": {"base": "whole"}}}]}
            ]}]
        }"#,
    )
    .unwrap();
    let resolved = resolve_measures(&score, 0);
    assert_eq!(
        detect_multimeasure_rest_groups(&resolved),
        vec![(0, 2), (3, 2)],
        "the config measure must be isolated from rests on both sides"
    );
    let config = LayoutConfig {
        multimeasure_rests: true,
        ..LayoutConfig::default()
    };
    let display = layout_score(&score, 0, &config);
    let visible: Vec<_> = display
        .measure_bounds
        .iter()
        .map(|bounds| bounds.index)
        .collect();
    assert_eq!(visible, vec![0, 2, 3]);
}

#[test]
fn targeted_staff_config_splits_authored_multimeasure_rest() {
    let score = parse_mnx(
        r#"{
            "mnx": {"version": 1},
            "global": {"measures": [
                {"id": "m0", "time": {"count": 4, "unit": 4}},
                {"id": "m1"},
                {"id": "m2"},
                {"id": "m3"},
                {"id": "m4"}
            ]},
            "layouts": [{"id": "piano-layout", "content": [{
                "type": "group",
                "symbol": "brace",
                "content": [
                    {"type": "staff", "sources": [{"part": "piano", "staff": 1}]},
                    {"type": "staff", "sources": [{"part": "piano", "staff": 2}]}
                ]
            }]}],
            "scores": [{
                "name": "Piano",
                "layout": "piano-layout",
                "multimeasureRests": [{"start": "m0", "duration": 5}]
            }],
            "parts": [{"id": "piano", "staves": 2, "measures": [
                {"sequences": [
                    {"staff": 1, "content": [], "fullMeasure": {"visualDuration": {"base": "whole"}}},
                    {"staff": 2, "content": [], "fullMeasure": {"visualDuration": {"base": "whole"}}}
                ]},
                {"sequences": [
                    {"staff": 1, "content": [], "fullMeasure": {"visualDuration": {"base": "whole"}}},
                    {"staff": 2, "content": [], "fullMeasure": {"visualDuration": {"base": "whole"}}}
                ]},
                {
                    "staffConfigs": [{"staff": 2, "config": {"lines": 1}}],
                    "sequences": [
                        {"staff": 1, "content": [], "fullMeasure": {"visualDuration": {"base": "whole"}}},
                        {"staff": 2, "content": [], "fullMeasure": {"visualDuration": {"base": "whole"}}}
                    ]
                },
                {"sequences": [
                    {"staff": 1, "content": [], "fullMeasure": {"visualDuration": {"base": "whole"}}},
                    {"staff": 2, "content": [], "fullMeasure": {"visualDuration": {"base": "whole"}}}
                ]},
                {"sequences": [
                    {"staff": 1, "content": [], "fullMeasure": {"visualDuration": {"base": "whole"}}},
                    {"staff": 2, "content": [], "fullMeasure": {"visualDuration": {"base": "whole"}}}
                ]}
            ]}]
        }"#,
    )
    .unwrap();
    let display = layout_with_mnx_scores(&score, &LayoutConfig::default(), 0);
    let visible: std::collections::BTreeSet<_> = display
        .measure_bounds
        .iter()
        .map(|bounds| bounds.index)
        .collect();
    assert_eq!(
        visible,
        [0, 2, 3].into_iter().collect(),
        "a staff-2 config measure must be isolated from an authored rest"
    );
}

#[test]
fn explicit_system_backfills_staff_lines_before_its_first_measure() {
    let score = parse_mnx(
        r#"{
            "mnx": {"version": 1},
            "global": {"measures": [
                {"id": "m0", "time": {"count": 4, "unit": 4}},
                {"id": "m1"},
                {"id": "m2"}
            ]},
            "layouts": [{"id": "solo-layout", "content": [
                {"type": "staff", "sources": [{"part": "solo"}]}
            ]}],
            "scores": [{"name": "Excerpt", "layout": "solo-layout", "pages": [
                {"systems": [{"measure": "m2"}]}
            ]}],
            "parts": [{"id": "solo", "measures": [
                {
                    "staffConfigs": [{"config": {"lines": 1}}],
                    "sequences": [{"content": [], "fullMeasure": {"visualDuration": {"base": "whole"}}}]
                },
                {"sequences": [{"content": [], "fullMeasure": {"visualDuration": {"base": "whole"}}}]},
                {"sequences": [{"content": [], "fullMeasure": {"visualDuration": {"base": "whole"}}}]}
            ]}]
        }"#,
    )
    .unwrap();
    let config = LayoutConfig::default();
    let display = layout_with_mnx_scores(&score, &config, 0);

    assert_eq!(display.measure_bounds.len(), 1);
    assert_eq!(display.measure_bounds[0].index, 2);
    assert_eq!(
        staff_line_segments(&display, &config).len(),
        1,
        "an unseen explicit staff must inherit prior staffConfigs"
    );
}

#[test]
fn tablature_places_untabbed_chords_at_the_lowest_compact_position_on_free_strings() {
    let mut doc: serde_json::Value = serde_json::from_str(include_str!(
        "../../../../../mnx/fixtures/notation/tablature.mnx"
    ))
    .unwrap();
    let pitches = |notes: &[(&str, i64)]| -> serde_json::Value {
        notes
            .iter()
            .map(|(step, octave)| serde_json::json!({"pitch": {"step": step, "octave": octave}}))
            .collect()
    };
    let content = &mut doc["parts"][0]["measures"][0]["sequences"][0]["content"];
    *content = serde_json::json!([
        {"id": "chord", "duration": {"base": "half"},
            "notes": pitches(&[("C", 3), ("E", 3), ("G", 3), ("C", 4)])},
        {"id": "pinned", "duration": {"base": "quarter"}, "notes": [
            {"pitch": {"step": "B", "octave": 3}, "tab": {"string": 3}},
            {"pitch": {"step": "B", "octave": 3}}
        ]},
        {"id": "low", "duration": {"base": "quarter"}, "notes": pitches(&[("C", 2)])}
    ]);
    let tab = layout_staff_tablature_display(&doc, Some("tab"));
    let frets = tab_frets(&tab);
    // A fret and its sounding pitch identify the string uniquely.
    let fret_of_note = |event: &str, note: usize| {
        frets
            .iter()
            .find(|(id, ..)| id.ends_with(&format!("/{event}/n{note}")))
            .map(|(_, text, ..)| text.clone())
    };
    assert_eq!(
        [0, 1, 2, 3].map(|note| fret_of_note("chord", note)),
        ["3", "2", "0", "1"].map(|text| Some(text.to_owned())),
        "open C major shape: A3, D2, open G, B1"
    );
    assert_eq!(
        fret_of_note("pinned", 0).as_deref(),
        Some("4"),
        "authored G string kept"
    );
    assert_eq!(
        fret_of_note("pinned", 1).as_deref(),
        Some("0"),
        "the unison takes the open B string, not the reserved G string"
    );
    assert!(
        frets.iter().all(|(id, ..)| !id.contains("low/")),
        "pitches below the lowest string get no fret"
    );
    assert_eq!(
        event_stems(&tab).len(),
        3,
        "TAB-only rhythm stems every pitched event, placed or not"
    );
}
