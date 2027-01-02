use super::test_helpers::{is_accidental_glyph, is_notehead_glyph, minimal_spacing_score};
use crate::layout::config::LayoutConfig;
use crate::layout::mnx_layout::layout_with_mnx_scores;
use crate::layout::resolve::resolve_measures;
use crate::layout::spacing::{
    build_log_spacing_for_part_measure, build_log_spacing_for_resolved_measure,
    build_merged_log_spacing_for_part_measures, LogSpacing,
};
use crate::layout::{layout_full_score, layout_score};
use crate::model::KeySignature;
use crate::parse::parse_mnx;
use crate::render::smufl::smufl;
use crate::render::RenderCommand;

fn part(content: &str) -> String {
    format!(
        r#"[{{
            "measures": [{{
                "sequences": [{{"content": [{content}]}}]
            }}]
        }}]"#
    )
}

fn spacing(content: &str) -> LogSpacing {
    spacing_with(content, &LayoutConfig::default())
}

fn spacing_with(content: &str, config: &LayoutConfig) -> LogSpacing {
    let score = minimal_spacing_score(&part(content));
    build_log_spacing_for_part_measure(
        &score.parts[0].measures[0],
        4.0,
        0.25,
        config,
        &KeySignature::default(),
    )
}

#[test]
fn quarter_note_space_scales_duration_gaps_but_not_collision_floors() {
    let first_gap = |content: &str, quarter_note_space: f64| {
        let config = LayoutConfig {
            quarter_note_space,
            ..LayoutConfig::default()
        };
        let spacing = spacing_with(content, &config);
        spacing.mapping[1].1 - spacing.mapping[0].1
    };
    let halves = r#"
        {"duration":{"base":"half"},"notes":[{"pitch":{"step":"C","octave":5}}]},
        {"duration":{"base":"half"},"notes":[{"pitch":{"step":"D","octave":5}}]}
    "#;
    let sixteenths = r#"
        {"duration":{"base":"16th"},"notes":[{"pitch":{"step":"C","octave":5}}]},
        {"duration":{"base":"16th"},"notes":[{"pitch":{"step":"D","octave":5}}]},
        {"duration":{"base":"16th"},"notes":[{"pitch":{"step":"E","octave":5}}]},
        {"duration":{"base":"16th"},"notes":[{"pitch":{"step":"F","octave":5}}]}
    "#;

    let default = LayoutConfig::default().quarter_note_space;
    assert!((first_gap(halves, 2.0 * default) - 2.0 * first_gap(halves, default)).abs() < 1e-9);
    // Sixteenths already sit on the collision floor, so tighter spacing can't
    // push them closer.
    assert_eq!(
        first_gap(sixteenths, 0.5 * default),
        first_gap(sixteenths, default)
    );
}

#[test]
fn explicit_terminal_bar_preserves_merged_staff_clearance() {
    let parts: Vec<_> = (0..2)
        .map(|part_index| {
            let notes: Vec<_> = ["C", "D", "E", "F", "G", "A", "B", "C"]
                .iter()
                .enumerate()
                .map(|(index, step)| {
                    serde_json::json!({
                        "id": format!("p{part_index}-tail-{index}"),
                        "duration": {"base": "eighth"},
                        "notes": [{"pitch": {
                            "step": step, "octave": 4 + index / 7,
                            "alter": if index % 2 == part_index { 1 } else { 0 }
                        }}]
                    })
                })
                .collect();
            serde_json::json!({
                "id": format!("P{part_index}"),
                "measures": [
                    {"sequences": [{"content": [{
                        "duration": {"base": "whole"},
                        "notes": [{"pitch": {"step": "B", "octave": 4}}]
                    }]}]},
                    {"sequences": [{"content": notes}]}
                ]
            })
        })
        .collect();
    let score = parse_mnx(
        &serde_json::json!({
            "mnx": {"version": 1},
            "global": {"measures": [
                {"id": "m0", "time": {"count": 4, "unit": 4}},
                {"id": "m1"}
            ]},
            "parts": parts,
            "layouts": [{"id": "L", "content": [
                {"type": "staff", "sources": [{"part": "P0"}]},
                {"type": "staff", "sources": [{"part": "P1"}]}
            ]}],
            "scores": [{"name": "Score", "layout": "L", "pages": [
                {"systems": [{"measure": "m0"}]}
            ]}]
        })
        .to_string(),
    )
    .unwrap();
    let config = LayoutConfig {
        sp: 10.0,
        page_width: Some(2000.0),
        ..LayoutConfig::default()
    };
    let mut automatic_score = score.clone();
    automatic_score.scores[0].pages.clear();
    let automatic = crate::layout::layout_with_mnx_scores(&automatic_score, &config, 0);
    let automatic_tail = automatic
        .measure_bounds
        .iter()
        .find(|bound| bound.index == 1 && bound.staff_index == 0)
        .unwrap();
    let mut cache = crate::layout::cache::LayoutCache::new();
    for _ in 0..2 {
        let display =
            crate::layout::layout_with_mnx_scores_cached(&score, &config, 0, Some(&mut cache));
        let tail = display
            .measure_bounds
            .iter()
            .find(|bound| bound.index == 1 && bound.staff_index == 0)
            .unwrap();
        assert!(
            tail.width >= automatic_tail.width - 0.01,
            "authored terminal bar needs the same merged rhythmic budget as automatic flow: {} < {}",
            tail.width,
            automatic_tail.width
        );
        for part_index in 0..2 {
            let xs: Vec<_> = (0..8)
                .map(|index| {
                    let suffix = format!("/p{part_index}-tail-{index}/n0");
                    display
                        .commands
                        .iter()
                        .zip(&display.element_ids)
                        .find_map(|(command, id)| match command {
                            RenderCommand::DrawGlyph { x, .. }
                                if is_notehead_glyph(command)
                                    && id.as_ref().is_some_and(|id| id.ends_with(&suffix)) =>
                            {
                                Some(*x)
                            }
                            _ => None,
                        })
                        .unwrap()
                })
                .collect();
            for pair in xs.windows(2) {
                let minimum = (2.0 * config.notehead_rx + 0.5) * config.sp;
                assert!(
                    pair[1] - pair[0] >= minimum - 0.01,
                    "terminal bar staff {part_index}: gap {} must retain {minimum}px clearance",
                    pair[1] - pair[0]
                );
            }
        }
    }
}

#[test]
fn single_staff_system_openings_clear_repeated_clef_and_key() {
    use crate::layout::element_id;

    let score = parse_mnx(
        &serde_json::json!({
            "mnx": {"version": 1},
            "global": {"measures": [
                {"time": {"count": 4, "unit": 4}, "key": {"fifths": 3}},
                {}, {}, {}, {}, {}
            ]},
            "parts": [{"measures": (0..6).map(|mi| {
                let mut measure = serde_json::json!({"sequences": [{"content":
                    (0..4).map(|beat| serde_json::json!({
                        "id": format!("m{mi}-beat{beat}"),
                        "duration": {"base": "quarter"},
                        "notes": [{"pitch": {"step": "A", "octave": 4}}]
                    })).collect::<Vec<_>>()
                }]});
                if mi == 0 {
                    measure["clefs"] = serde_json::json!([{"clef": {"sign": "G", "staffPosition": -2}}]);
                }
                measure
            }).collect::<Vec<_>>()}]
        })
        .to_string(),
    )
    .unwrap();
    let config = LayoutConfig {
        sp: 10.0,
        page_width: Some(240.0),
        page_margin_left: 0.0,
        page_margin_right: 0.0,
        ..Default::default()
    };
    let display = layout_score(&score, 0, &config);
    let mut continuation_starts = 0;
    for mi in 0..6 {
        let glyph_bounds = |id: String| {
            display
                .commands
                .iter()
                .zip(&display.element_ids)
                .filter(move |(cmd, tag)| {
                    tag.as_deref() == Some(id.as_str())
                        && matches!(cmd, RenderCommand::DrawGlyph { .. })
                })
                .filter_map(|(cmd, _)| cmd.bbox())
        };
        let Some(clef) = glyph_bounds(element_id::clef(0, mi)).next() else {
            continue;
        };
        let key = glyph_bounds(element_id::key_sig(0, mi)).collect::<Vec<_>>();
        assert_eq!(key.len(), 3);
        let mut prefix_right = key
            .iter()
            .fold(clef.x + clef.width, |right, g| right.max(g.x + g.width));
        if mi == 0 {
            prefix_right = glyph_bounds(element_id::time_sig(mi))
                .fold(prefix_right, |right, g| right.max(g.x + g.width));
        } else {
            continuation_starts += 1;
            assert!(glyph_bounds(element_id::time_sig(mi)).next().is_none());
        }
        let event = element_id::event(0, mi, 0, &format!("m{mi}-beat0"));
        let head = glyph_bounds(element_id::notehead(&event, 0))
            .next()
            .unwrap();
        let gap = (head.x - prefix_right) / config.sp;
        assert!(gap >= 1.0, "bar {}: only {gap:.2}sp after prefix", mi + 1);
    }
    assert!(
        continuation_starts > 0,
        "score must wrap onto another system"
    );
}

#[test]
fn explicit_system_start_furniture_preserves_rhythmic_spacing() {
    let parts: Vec<_> = ["flute-1", "flute-2", "bass", "silent"]
        .iter()
        .enumerate()
        .map(|(part_index, id)| {
            let measures: Vec<_> = (0..12)
                .map(|measure_index| {
                    let content = if part_index == 3 {
                        vec![serde_json::json!({"duration": {"base": "whole"}, "rest": {}})]
                    } else {
                        (0..8)
                            .map(|event_index| serde_json::json!({
                                "id": format!("p{part_index}-m{measure_index}-e{event_index}"),
                                "duration": {"base": "eighth"},
                                "notes": [{"pitch": {"step": "E", "octave": if part_index == 2 { 3 } else { 5 }}}]
                            }))
                            .collect()
                    };
                    let mut measure = serde_json::json!({"sequences": [{"content": content}]});
                    if measure_index == 0 {
                        measure["clefs"] = serde_json::json!([{"clef": {
                            "sign": if part_index == 2 { "F" } else { "G" },
                            "staffPosition": if part_index == 2 { 2 } else { -2 }
                        }}]);
                    }
                    measure
                })
                .collect();
            serde_json::json!({"id": id, "name": id, "measures": measures})
        })
        .collect();
    let mut global: Vec<_> = (0..12)
        .map(|index| serde_json::json!({"id": format!("m{index}")}))
        .collect();
    global[0]["time"] = serde_json::json!({"count": 4, "unit": 4});
    global[0]["key"] = serde_json::json!({"fifths": 3});
    let score = parse_mnx(
        &serde_json::json!({
            "mnx": {"version": 1},
            "global": {"measures": global},
            "parts": parts,
            "layouts": [{"id": "L", "content": [
                {"type": "staff", "sources": [{"part": "flute-1"}, {"part": "flute-2"}]},
                {"type": "staff", "sources": [{"part": "bass"}]},
                {"type": "staff", "sources": [{"part": "silent"}]}
            ]}],
            "scores": [{"name": "Condensed", "layout": "L", "pages": [
                {"systems": [{"measure": "m0"}]},
                {"systems": [{"measure": "m4"}]},
                {"systems": [{"measure": "m8"}]}
            ], "_x": {"viritura": {"autoHideEmptyParts": ["silent"]}}}]
        })
        .to_string(),
    )
    .unwrap();
    for page_width in [1400.0, 2500.0] {
        let config = LayoutConfig {
            sp: 10.0,
            page_width: Some(page_width),
            page_margin_left: 5.0,
            page_margin_right: 5.0,
            ..LayoutConfig::default()
        };
        let mut cache = crate::layout::cache::LayoutCache::new();
        for _ in 0..2 {
            let display =
                crate::layout::layout_with_mnx_scores_cached(&score, &config, 0, Some(&mut cache));
            assert_eq!(display.pages.len(), 3);
            for start in [4, 8] {
                for staff_index in [0, 1] {
                    let find = |index| {
                        display
                            .measure_bounds
                            .iter()
                            .find(|bound| bound.index == index && bound.staff_index == staff_index)
                            .unwrap()
                    };
                    let first = find(start);
                    let middle = find(start + 1);
                    assert_eq!(first.system_index, middle.system_index);
                    assert_eq!(first.beat_anchors.len(), middle.beat_anchors.len());
                    for (head, mid) in first
                        .beat_anchors
                        .windows(2)
                        .zip(middle.beat_anchors.windows(2))
                    {
                        let head_gap = head[1].1 - head[0].1;
                        let mid_gap = mid[1].1 - mid[0].1;
                        assert!(
                            (head_gap - mid_gap).abs() < 0.01,
                            "bar {start}, staff {staff_index}: system-start gap {head_gap} differs from identical middle-bar gap {mid_gap}"
                        );
                    }
                }
            }
            let second_system_end = display
                .measure_bounds
                .iter()
                .filter(|bound| bound.system_index == 1)
                .map(|bound| bound.x + bound.width)
                .fold(0.0_f64, f64::max);
            assert!((second_system_end - (page_width - 50.0)).abs() < 0.01);
        }
    }
}

#[test]
fn transposed_chromatic_accidentals_keep_distinct_ink() {
    let json = r#"{
        "mnx": {"version": 1},
        "global": {"measures": [{"time": {"count": 1, "unit": 4}, "key": {"fifths": 0}}]},
        "parts": [{
            "transposition": {"interval": {"staffDistance": 8, "halfSteps": 14}, "prefersWrittenPitches": true},
            "measures": [{
                "clefs": [{"clef": {"sign": "G", "staffPosition": -2}}],
                "sequences": [{"content": [
                    {"id": "chromatic-f", "duration": {"base": "16th"}, "notes": [{"pitch": {"step": "E", "octave": 4}}]},
                    {"id": "chromatic-e", "duration": {"base": "16th"}, "notes": [{"pitch": {"step": "D", "octave": 4, "alter": 1}}]},
                    {"id": "chromatic-d", "duration": {"base": "16th"}, "notes": [{"pitch": {"step": "C", "octave": 4, "alter": 1}}]},
                    {"id": "chromatic-c", "duration": {"base": "16th"}, "notes": [{"pitch": {"step": "B", "octave": 3, "alter": 1}}]}
                ]}]
            }]
        }]
    }"#;
    let display = layout_score(&parse_mnx(json).unwrap(), 0, &LayoutConfig::default());
    let accidentals: Vec<_> = display
        .commands
        .iter()
        .filter(|command| is_accidental_glyph(command))
        .filter_map(RenderCommand::bbox)
        .collect();
    let double_sharps = display
        .commands
        .iter()
        .filter(|command| {
            matches!(command, RenderCommand::DrawGlyph { codepoint, .. } if *codepoint == smufl::ACCIDENTAL_DOUBLE_SHARP)
        })
        .count();

    assert_eq!(
        double_sharps, 1,
        "written C double-sharp must use one SMuFL glyph"
    );
    for (index, left) in accidentals.iter().enumerate() {
        for right in accidentals.iter().skip(index + 1) {
            let overlap_x = left.x < right.x + right.width && right.x < left.x + left.width;
            let overlap_y = left.y < right.y + right.height && right.y < left.y + left.height;
            assert!(
                !(overlap_x && overlap_y),
                "transposed accidental ink must not overlap"
            );
        }
    }
}

#[test]
fn sixteenth_beam_clears_following_dotted_eighth_rest() {
    let json = r#"{
        "mnx": {"version": 1},
        "global": {"measures": [{"time": {"count": 2, "unit": 4}}]},
        "parts": [{"measures": [{
            "clefs": [{"clef": {"sign": "G", "staffPosition": -2}}],
            "beams": [{"events": ["beam-1", "beam-2", "beam-3", "beam-4"]}],
            "sequences": [{"content": [
                {"id": "beam-1", "duration": {"base": "16th"}, "notes": [{"pitch": {"step": "B", "octave": 3}}]},
                {"id": "beam-2", "duration": {"base": "16th"}, "notes": [{"pitch": {"step": "D", "octave": 4}}]},
                {"id": "beam-3", "duration": {"base": "16th"}, "notes": [{"pitch": {"step": "E", "octave": 4}}]},
                {"id": "beam-4", "duration": {"base": "16th"}, "notes": [{"pitch": {"step": "F", "octave": 4}}]},
                {"id": "dotted-rest", "duration": {"base": "eighth", "dots": 1}, "rest": {}},
                {"duration": {"base": "16th"}, "rest": {}}
            ]}]
        }]}]
    }"#;
    let config = LayoutConfig::default();
    let display = layout_score(&parse_mnx(json).unwrap(), 0, &config);
    let beam_right = display
        .commands
        .iter()
        .filter(|command| matches!(command, RenderCommand::DrawPolygon { .. }))
        .filter_map(RenderCommand::bbox)
        .map(|bbox| bbox.x + bbox.width)
        .fold(f64::NEG_INFINITY, f64::max);
    let rest_left = display
        .commands
        .iter()
        .enumerate()
        .filter(|(index, _)| {
            display.element_ids[*index]
                .as_deref()
                .is_some_and(|id| id.ends_with("dotted-rest"))
        })
        .filter_map(|(_, command)| command.bbox())
        .map(|bbox| bbox.x)
        .fold(f64::INFINITY, f64::min);

    assert!(beam_right.is_finite() && rest_left.is_finite());
    assert!(
        rest_left - beam_right >= 0.2 * config.sp - 0.01,
        "beam right {beam_right} must clear dotted-rest left {rest_left} by 0.2sp"
    );
}

#[test]
fn dense_sixteenths_balance_plain_and_accidental_gaps() {
    let spacing = spacing(
        r#"
        {"duration":{"base":"16th"},"stemDirection":"down","notes":[{"pitch":{"step":"C","octave":4}}]},
        {"duration":{"base":"16th"},"stemDirection":"down","notes":[{"pitch":{"step":"D","octave":4}}]},
        {"duration":{"base":"16th"},"stemDirection":"down","notes":[{"pitch":{"step":"F","octave":4,"alter":1}}]},
        {"duration":{"base":"16th"},"stemDirection":"down","notes":[{"pitch":{"step":"G","octave":4}}]}
        "#,
    );
    let plain_gap = spacing.mapping[1].1 - spacing.mapping[0].1;
    let accidental_gap = spacing.mapping[2].1 - spacing.mapping[1].1;
    let minimum_plain_gap = 2.0 * LayoutConfig::default().notehead_rx + 0.5;
    let sharp_width = smufl::glyph_bbox(smufl::ACCIDENTAL_SHARP).2;

    assert!(plain_gap >= minimum_plain_gap - 1.0e-9);
    assert!(
        accidental_gap - plain_gap <= sharp_width + 0.25,
        "accidental gap {accidental_gap} must stay proportional to plain gap {plain_gap}"
    );
}

#[test]
fn beamed_augmentation_dots_clear_following_natural() {
    for (dots, short_duration) in [(1, "16th"), (2, "32nd")] {
        for explicit_beams in [false, true] {
            let mut input = serde_json::json!({
                "mnx": {"version": 1},
                "global": {"measures": [{"time": {"count": 1, "unit": 4}}]},
                "parts": [{"measures": [{
                    "clefs": [{"clef": {"sign": "G", "staffPosition": -2}}],
                    "sequences": [{"content": [
                        {"id": "dotted", "duration": {"base": "eighth", "dots": dots},
                         "notes": [{"pitch": {"step": "D", "octave": 6, "alter": 1}}]},
                        {"id": "natural", "duration": {"base": short_duration},
                         "notes": [{"pitch": {"step": "D", "octave": 6}}]}
                    ]}]
                }]}]
            });
            if explicit_beams {
                input["mnx"]["support"] = serde_json::json!({"useBeams": true});
                input["parts"][0]["measures"][0]["beams"] =
                    serde_json::json!([{"events": ["dotted", "natural"]}]);
            }
            let score = parse_mnx(&input.to_string()).unwrap();
            let config = LayoutConfig::default();
            let display = layout_score(&score, 0, &config);
            assert!(display
                .commands
                .iter()
                .any(super::test_helpers::is_beam_polygon));

            let glyphs = |codepoint| {
                display
                    .commands
                    .iter()
                    .filter_map(move |command| match command {
                        RenderCommand::DrawGlyph { codepoint: cp, .. } if *cp == codepoint => {
                            command.bbox()
                        }
                        _ => None,
                    })
            };
            let rightmost_dot = glyphs(smufl::AUGMENTATION_DOT)
                .max_by(|left, right| left.x.total_cmp(&right.x))
                .unwrap();
            let natural = glyphs(smufl::ACCIDENTAL_NATURAL).next().unwrap();
            assert!(rightmost_dot.y < natural.y + natural.height);
            assert!(natural.y < rightmost_dot.y + rightmost_dot.height);
            let gap = natural.x - rightmost_dot.x - rightmost_dot.width;
            let minimum_gap = 0.5 * config.sp;
            assert!(
                gap >= minimum_gap - 0.01,
                "{dots} dots, explicit beams={explicit_beams}: natural needs {minimum_gap}px after the dot, got {gap}px"
            );

            let heads: Vec<_> = glyphs(smufl::NOTEHEAD_BLACK).collect();
            assert_eq!(heads.len(), 2);
            let required_advance = heads[1].x - heads[0].x - gap + minimum_gap;
            let resolved = resolve_measures(&score, 0);
            let spacing =
                build_log_spacing_for_resolved_measure(&resolved[0], 1.0, 0.125, &config, true);
            let compressed_advance =
                spacing.lookup_x(spacing.mapping[1].0, 0.0, 0.0) - spacing.lookup_x(0.0, 0.0, 0.0);
            assert!(
                compressed_advance >= required_advance - 0.01,
                "dot-to-natural clearance must survive compression: {compressed_advance}px < {required_advance}px"
            );
        }
    }
}

#[test]
fn note_slide_markings_clear_adjacent_glyph_ink() {
    let input = serde_json::json!({
        "mnx": {"version": 1},
        "global": {"measures": [{"time": {"count": 1, "unit": 4}}]},
        "parts": [{"measures": [{"sequences": [{"content": [
            {"id": "first", "duration": {"base": "16th"}, "notes": [{
                "pitch": {"step": "B", "octave": 4},
                "markings": {"slideIn": {"type": "scoop"}, "slideOut": {"type": "doit"}}
            }]},
            {"id": "second", "duration": {"base": "16th"}, "notes": [{
                "pitch": {"step": "B", "octave": 4},
                "markings": {"slideIn": {"type": "plop"}, "slideOut": {"type": "falloff"}}
            }]}
        ]}]}]}]
    });
    let config = LayoutConfig::default();
    let dl = layout_score(&parse_mnx(&input.to_string()).unwrap(), 0, &config);
    let bounds = |suffix: &str| {
        dl.element_shapes
            .iter()
            .find(|shape| shape.element_id.ends_with(suffix))
            .and_then(|shape| shape.bbox(&dl.commands))
            .unwrap()
    };
    let outgoing = bounds("first/n0/slideOut");
    let incoming = bounds("second/n0/slideIn");
    assert!(incoming.x - outgoing.x - outgoing.width >= 0.4 * config.sp - 0.01);
    let first = bounds("first/n0/slideIn");
    let last = bounds("second/n0/slideOut");
    let measure = &dl.measure_bounds[0];
    assert!(first.x >= measure.x + measure.prefix_width - 0.01);
    assert!(last.x + last.width <= measure.x + measure.width);
}

#[test]
fn note_slide_markings_reserve_horizontal_ink_clearance() {
    let spacing = spacing(
        r#"
        {"duration":{"base":"16th"},"notes":[{"pitch":{"step":"C","octave":4},"markings":{"slideOut":{"type":"doit"}}}]},
        {"duration":{"base":"16th"},"notes":[{"pitch":{"step":"D","octave":4}}]}
        "#,
    );
    let gap = spacing.mapping[1].1 - spacing.mapping[0].1;
    let required = 2.0 * LayoutConfig::default().notehead_rx
        + smufl::note_slide_extent(smufl::BRASS_DOIT_SHORT)
        + 0.4;
    assert!(
        gap >= required - 0.01,
        "neighboring onsets must clear the SMuFL ink envelope ({required}sp), got {gap}sp"
    );
}

#[test]
fn flagged_notes_clear_following_noteheads() {
    for (duration, flag_count) in [("eighth", 1), ("16th", 2), ("32nd", 3), ("64th", 4)] {
        let score = parse_mnx(
            &serde_json::json!({
                "mnx": {"version": 1},
                "global": {"measures": [{"time": {"count": 1, "unit": 4}}]},
                "parts": [{"measures": [{
                    "clefs": [{"clef": {"sign": "G", "staffPosition": -2}}],
                    "sequences": [{"content": [
                        {"id": "flagged", "stemDirection": "up", "duration": {"base": duration},
                         "notes": [{"pitch": {"step": "G", "octave": 4}}]},
                        {"id": "next", "stemDirection": "down", "duration": {"base": "quarter"},
                         "notes": [{"pitch": {"step": "B", "octave": 4}}]}
                    ]}]
                }]}]
            })
            .to_string(),
        )
        .unwrap();
        let config = LayoutConfig::default();
        let display = layout_score(&score, 0, &config);
        let glyph_bounds = |suffix: &str, flag: bool| {
            display
                .commands
                .iter()
                .zip(&display.element_ids)
                .find_map(|(command, id)| match command {
                    RenderCommand::DrawGlyph {
                        codepoint,
                        x,
                        y,
                        size,
                        ..
                    } if if flag {
                        smufl::flag_glyph(flag_count, true) == Some(*codepoint)
                    } else {
                        id.as_ref().is_some_and(|id| id.ends_with(suffix))
                            && is_notehead_glyph(command)
                    } =>
                    {
                        let (bx, by, width, height) = smufl::glyph_bbox(*codepoint);
                        let scale = size / 4.0;
                        Some((
                            x + bx * scale,
                            y + by * scale,
                            x + (bx + width) * scale,
                            y + (by + height) * scale,
                        ))
                    }
                    _ => None,
                })
                .unwrap_or_else(|| {
                    panic!("missing glyph {suffix}, flag={flag}, duration={duration}")
                })
        };
        let flag = glyph_bounds("flagged", true);
        let head = glyph_bounds("next/n0", false);
        assert!(flag.1 < head.3 && head.1 < flag.3);
        assert!(
            head.0 - flag.2 >= 0.2 * config.sp - 0.01,
            "{duration} flag must clear the following notehead, gap={}sp",
            (head.0 - flag.2) / config.sp
        );
        let first = glyph_bounds("flagged/n0", false);
        let spacing = build_log_spacing_for_part_measure(
            &score.parts[0].measures[0],
            1.0,
            0.25,
            &config,
            &KeySignature::default(),
        );
        let compressed_width = spacing.rigid_total * config.sp * 0.5;
        let compressed_gap = spacing.lookup_x(spacing.mapping[1].0, compressed_width, 0.0)
            - spacing.lookup_x(0.0, compressed_width, 0.0);
        assert!(
            compressed_gap >= flag.2 - first.0 + 0.2 * config.sp - 0.01,
            "{duration} flag clearance must survive compression"
        );
    }
}

#[test]
fn flagged_note_clearance_remains_stretchable() {
    let spacing = spacing(
        r#"
        {"duration":{"base":"eighth"},"notes":[{"pitch":{"step":"G","octave":4}}]},
        {"duration":{"base":"quarter"},"notes":[{"pitch":{"step":"B","octave":4}}]},
        {"duration":{"base":"quarter"},"notes":[{"pitch":{"step":"D","octave":5}}]}
        "#,
    );
    let base_width = spacing.total_width * spacing.base_sp;
    let expanded_width = base_width * 1.5;
    let position =
        |index: usize, width: f64| spacing.lookup_x(spacing.mapping[index].0, width, 0.0);
    let natural_flag_gap = position(1, base_width) - position(0, base_width);
    let natural_quarter_gap = position(2, base_width) - position(1, base_width);
    let expanded_flag_gap = position(1, expanded_width) - position(0, expanded_width);
    let expanded_quarter_gap = position(2, expanded_width) - position(1, expanded_width);
    let flag_stretch = (expanded_flag_gap - natural_flag_gap) / natural_flag_gap;
    let quarter_stretch = (expanded_quarter_gap - natural_quarter_gap) / natural_quarter_gap;
    assert!(
        flag_stretch > 0.4,
        "flagged gap should stretch with the system"
    );
    assert!(
        (flag_stretch - quarter_stretch).abs() < 0.01,
        "flagged and quarter gaps should retain their proportional spring stretch"
    );
}

#[test]
fn accidental_clearance_remains_stretchable() {
    let spacing = spacing(
        r#"
        {"duration":{"base":"quarter"},"notes":[{"pitch":{"step":"E","octave":7}}]},
        {"duration":{"base":"quarter"},"notes":[{"pitch":{"step":"C","octave":7},"accidentalDisplay":{"show":true}}]},
        {"duration":{"base":"quarter"},"notes":[{"pitch":{"step":"A","octave":6}}]},
        {"duration":{"base":"quarter"},"notes":[{"pitch":{"step":"F","octave":6}}]}
        "#,
    );
    let base_width = spacing.total_width * spacing.base_sp;
    let expanded_width = base_width * 1.5;
    let position =
        |index: usize, width: f64| spacing.lookup_x(spacing.mapping[index].0, width, 0.0);
    let base_accidental_gap = position(1, base_width) - position(0, base_width);
    let base_quarter_gap = position(2, base_width) - position(1, base_width);
    let expanded_accidental_gap = position(1, expanded_width) - position(0, expanded_width);
    let expanded_quarter_gap = position(2, expanded_width) - position(1, expanded_width);
    let accidental_stretch = (expanded_accidental_gap - base_accidental_gap) / base_accidental_gap;
    let quarter_stretch = (expanded_quarter_gap - base_quarter_gap) / base_quarter_gap;
    assert!(
        accidental_stretch > 0.4,
        "accidental gap should stretch with the system"
    );
    assert!(
        (accidental_stretch - quarter_stretch).abs() < 0.01,
        "accidental and plain quarter gaps should retain proportional spring stretch: accidental={accidental_stretch}, plain={quarter_stretch}, base=({base_accidental_gap}, {base_quarter_gap}), expanded=({expanded_accidental_gap}, {expanded_quarter_gap})"
    );
}

#[test]
fn auto_beamed_sixteenths_do_not_reserve_flag_clearance() {
    let content: Vec<_> = (0..16)
        .map(|_| {
            serde_json::json!({
                "duration": {"base": "16th"},
                "notes": [{"pitch": {"step": "C", "octave": 5}}]
            })
        })
        .collect();
    let spacing = |use_beams| {
        let mut document = serde_json::json!({
            "mnx": {"version": 1},
            "global": {"measures": [{"time": {"count": 4, "unit": 4}}]},
            "parts": [{"measures": [{
                "sequences": [{"content": content.clone()}]
            }]}]
        });
        if use_beams {
            document["mnx"]["support"] = serde_json::json!({"useBeams": true});
        }
        let score = parse_mnx(&document.to_string()).unwrap();
        let measures = resolve_measures(&score, 0);
        build_log_spacing_for_resolved_measure(
            &measures[0],
            4.0,
            0.25,
            &LayoutConfig::default(),
            true,
        )
    };

    let auto_beamed = spacing(false);
    let flagged = spacing(true);
    assert!(
        flagged.minimum_total > auto_beamed.minimum_total + 10.0,
        "unbeamed sixteenth flags should add a compression floor, but auto-beamed notes should not: auto={}, flagged={}",
        auto_beamed.minimum_total,
        flagged.minimum_total
    );
}

#[test]
fn dotted_rest_clears_adjacent_sixteenth_ink_in_both_directions() {
    let json = r#"{
        "mnx": {"version": 1},
        "global": {"measures": [{"time": {"count": 1, "unit": 2}}]},
        "parts": [{"measures": [{
            "clefs": [{"clef": {"sign": "G", "staffPosition": -2}}],
            "sequences": [{"content": [
                {"id": "before", "duration": {"base": "16th"}, "notes": [{"pitch": {"step": "B", "octave": 3}}]},
                {"id": "middle-rest", "duration": {"base": "eighth", "dots": 1}, "rest": {}},
                {"id": "after", "duration": {"base": "16th"}, "notes": [{"pitch": {"step": "B", "octave": 3}}]},
                {"duration": {"base": "eighth"}, "rest": {}}
            ]}]
        }]}]
    }"#;
    let config = LayoutConfig::default();
    let display = layout_score(&parse_mnx(json).unwrap(), 0, &config);
    let event_bbox = |suffix: &str| {
        display
            .element_bboxes
            .iter()
            .find(|bbox| bbox.element_id.ends_with(suffix))
            .map(|bbox| bbox.bbox.clone())
            .unwrap_or_else(|| panic!("missing event {suffix}"))
    };
    let before = event_bbox("before");
    let rest = event_bbox("middle-rest");
    let after = event_bbox("after");
    let gap = 0.2 * config.sp;

    assert!(rest.x - (before.x + before.width) >= gap - 0.01);
    assert!(after.x - (rest.x + rest.width) >= gap - 0.01);
}

#[test]
fn onset_positions_are_monotonic() {
    let spacing = spacing(
        r#"
        {"duration":{"base":"16th"},"notes":[{"pitch":{"step":"C","octave":4}}]},
        {"duration":{"base":"eighth"},"notes":[{"pitch":{"step":"D","octave":4}}]},
        {"duration":{"base":"quarter"},"notes":[{"pitch":{"step":"E","octave":4}}]},
        {"duration":{"base":"half"},"notes":[{"pitch":{"step":"F","octave":4}}]}
        "#,
    );
    assert!(spacing
        .mapping
        .windows(2)
        .all(|pair| { pair[0].0 < pair[1].0 && pair[0].1 <= pair[1].1 }));
}

#[test]
fn shared_spacing_aligns_cross_staff_onsets() {
    let upper = minimal_spacing_score(&part(
        r#"
        {"duration":{"base":"quarter"},"notes":[{"pitch":{"step":"C","octave":5}}]},
        {"duration":{"base":"quarter"},"notes":[{"pitch":{"step":"D","octave":5}}]}
        "#,
    ));
    let lower = minimal_spacing_score(&part(
        r#"
        {"duration":{"base":"half"},"notes":[{"pitch":{"step":"C","octave":3}}]},
        {"duration":{"base":"half"},"notes":[{"pitch":{"step":"D","octave":3}}]}
        "#,
    ));
    let measures = [&upper.parts[0].measures[0], &lower.parts[0].measures[0]];
    let keys = [KeySignature::default(), KeySignature::default()];
    let key_refs = [&keys[0], &keys[1]];
    let merged = build_merged_log_spacing_for_part_measures(
        &measures,
        4.0,
        0.25,
        &LayoutConfig::default(),
        &key_refs,
    );
    let origin = 10.0;
    let width = merged.total_width * merged.base_sp;
    let upper_x = merged.lookup_x(2.0, width, origin);
    let lower_x = merged.lookup_x(2.0, width, origin);
    assert!((upper_x - lower_x).abs() < 1e-9);
}

#[test]
fn accidental_clearance_survives_extreme_compression() {
    let spacing = spacing(
        r#"
        {"duration":{"base":"quarter"},"notes":[{"pitch":{"step":"C","octave":4}}]},
        {"duration":{"base":"quarter"},"notes":[{"pitch":{"step":"C","octave":4,"alter":1}}]}
        "#,
    );
    let compressed = spacing.rigid_total * spacing.base_sp * 0.5;
    let first = spacing.lookup_x(0.0, compressed, 0.0);
    let second = spacing.lookup_x(1.0, compressed, 0.0);
    let config = LayoutConfig::default();
    let minimum_gap = (2.0 * config.notehead_rx + smufl::accidental_width(1) + 0.2) * config.sp;
    assert!(second - first >= minimum_gap);
}

#[test]
fn consecutive_accidentals_keep_separate_compression_floors() {
    let spacing = spacing(
        r#"
        {"duration":{"base":"quarter"},"notes":[{"pitch":{"step":"C","octave":4}}]},
        {"duration":{"base":"quarter"},"notes":[{"pitch":{"step":"D","octave":4,"alter":1}}]},
        {"duration":{"base":"quarter"},"notes":[{"pitch":{"step":"E","octave":4,"alter":1}}]},
        {"duration":{"base":"quarter"},"notes":[{"pitch":{"step":"F","octave":4,"alter":1}}]}
        "#,
    );
    let config = LayoutConfig::default();
    let minimum_gap = (2.0 * config.notehead_rx + smufl::accidental_width(1) + 0.2) * config.sp;
    for pair in spacing.mapping.windows(2) {
        let gap = spacing.lookup_x(pair[1].0, 0.0, 0.0) - spacing.lookup_x(pair[0].0, 0.0, 0.0);
        assert!(
            gap >= minimum_gap,
            "each accidental must clear the preceding notehead under compression: gap={gap}, minimum={minimum_gap}"
        );
    }
}

#[test]
fn accidental_collision_clearance_is_a_hard_floor() {
    let plain = spacing(
        r#"
        {"duration":{"base":"eighth"},"notes":[{"pitch":{"step":"C","octave":4}}]},
        {"duration":{"base":"eighth"},"notes":[{"pitch":{"step":"D","octave":4}}]}
        "#,
    );
    let obstructed = spacing(
        r#"
        {"duration":{"base":"eighth"},"notes":[{"pitch":{"step":"C","octave":4}}]},
        {"duration":{"base":"eighth"},"notes":[{"pitch":{"step":"D","octave":4,"alter":1}}]}
        "#,
    );
    assert!(obstructed.minimum_widths[1] > plain.minimum_widths[1]);
}

#[test]
fn adding_an_obstacle_never_reduces_spacing() {
    let plain = spacing(
        r#"
        {"duration":{"base":"quarter"},"notes":[{"pitch":{"step":"C","octave":4}}]},
        {"duration":{"base":"quarter"},"notes":[{"pitch":{"step":"D","octave":4}}]}
        "#,
    );
    let obstructed = spacing(
        r#"
        {"duration":{"base":"quarter"},"notes":[{"pitch":{"step":"C","octave":4}}]},
        {"duration":{"base":"quarter"},"notes":[{"pitch":{"step":"D","octave":4,"alter":1}}]}
        "#,
    );
    assert!(obstructed.total_width >= plain.total_width);
    assert!(obstructed.rigid_total >= plain.rigid_total);
}

#[test]
fn merging_staff_spacing_is_monotonic() {
    let sparse = minimal_spacing_score(&part(
        r#"{"duration":{"base":"whole"},"notes":[{"pitch":{"step":"C","octave":4}}]}"#,
    ));
    let dense = minimal_spacing_score(&part(
        r#"
        {"duration":{"base":"quarter"},"notes":[{"pitch":{"step":"C","octave":4}}]},
        {"duration":{"base":"quarter"},"notes":[{"pitch":{"step":"D","octave":4}}]},
        {"duration":{"base":"quarter"},"notes":[{"pitch":{"step":"E","octave":4}}]},
        {"duration":{"base":"quarter"},"notes":[{"pitch":{"step":"F","octave":4}}]}
        "#,
    ));
    let config = LayoutConfig::default();
    let key = KeySignature::default();
    let sparse_spacing =
        build_log_spacing_for_part_measure(&sparse.parts[0].measures[0], 4.0, 0.25, &config, &key);
    let dense_spacing =
        build_log_spacing_for_part_measure(&dense.parts[0].measures[0], 4.0, 0.25, &config, &key);
    let merged = build_merged_log_spacing_for_part_measures(
        &[&sparse.parts[0].measures[0], &dense.parts[0].measures[0]],
        4.0,
        0.25,
        &config,
        &[&key, &key],
    );
    assert!(merged.total_width >= sparse_spacing.total_width);
    assert!(merged.total_width >= dense_spacing.total_width);
}

#[test]
fn equivalent_tuplet_representations_have_identical_spacing() {
    let flat = spacing(
        r#"{"type":"tuplet",
            "inner":{"duration":{"base":"eighth"},"multiple":3},
            "outer":{"duration":{"base":"quarter"},"multiple":1},
            "content":[
                {"duration":{"base":"eighth"},"notes":[{"pitch":{"step":"C","octave":4}}]},
                {"duration":{"base":"eighth"},"notes":[{"pitch":{"step":"D","octave":4}}]},
                {"duration":{"base":"eighth"},"notes":[{"pitch":{"step":"E","octave":4}}]}
            ]}"#,
    );
    let nested = spacing(
        r#"{"type":"tuplet",
            "inner":{"duration":{"base":"eighth"},"multiple":3},
            "outer":{"duration":{"base":"quarter"},"multiple":1},
            "content":[{"type":"tuplet",
                "inner":{"duration":{"base":"eighth"},"multiple":3},
                "outer":{"duration":{"base":"eighth"},"multiple":3},
                "content":[
                    {"duration":{"base":"eighth"},"notes":[{"pitch":{"step":"C","octave":4}}]},
                    {"duration":{"base":"eighth"},"notes":[{"pitch":{"step":"D","octave":4}}]},
                    {"duration":{"base":"eighth"},"notes":[{"pitch":{"step":"E","octave":4}}]}
                ]
            }]}"#,
    );
    assert_eq!(flat.mapping, nested.mapping);
    assert!((flat.total_width - nested.total_width).abs() < 1e-9);
}

#[test]
fn trailing_ink_clearance_is_rigid() {
    let spacing = spacing(
        r#"
        {"duration":{"base":"half"},"notes":[{"pitch":{"step":"C","octave":4}}]},
        {"duration":{"base":"half"},"notes":[
            {"pitch":{"step":"D","octave":4}},
            {"pitch":{"step":"E","octave":4}}
        ]}
        "#,
    );
    assert!(
        spacing.rigid_total > spacing.rigid_widths.last().copied().unwrap_or_default(),
        "the final onset must carry an incompressible post-onset tail"
    );
}

#[test]
fn trailing_grace_notes_request_rigid_barline_clearance() {
    let plain = spacing(
        r#"
        {"duration":{"base":"quarter"},"notes":[{"pitch":{"step":"G","octave":5}}]}
        "#,
    );
    let with_grace = spacing(
        r#"
        {"duration":{"base":"quarter"},"notes":[{"pitch":{"step":"G","octave":5}}]},
        {"type":"grace","content":[
            {"duration":{"base":"16th"},"notes":[{"pitch":{"step":"F","octave":5}}]},
            {"duration":{"base":"16th"},"notes":[{"pitch":{"step":"G","octave":5}}]}
        ]}
        "#,
    );

    assert!(
        with_grace.rigid_total > plain.rigid_total,
        "trailing grace ink must add rigid clearance before the barline"
    );
}

#[test]
fn leading_barline_clearance_composes_cluster_accidentals_and_shared_clef_gap() {
    let json = r#"{
        "mnx": {"version": 1},
        "global": {"measures": [
            {"time": {"count": 2, "unit": 4}},
            {}
        ]},
        "parts": [
            {"measures": [
                {"clefs": [{"clef": {"sign": "G", "staffPosition": -2}}],
                 "sequences": [{"content": [
                    {"duration": {"base": "half"}, "notes": [{"pitch": {"step": "G", "octave": 4}}]}
                 ]}]},
                {"sequences": [{"content": [
                    {"id": "stacked-second", "duration": {"base": "half"}, "notes": [
                        {"pitch": {"step": "C", "octave": 5, "alter": 1}, "accidentalDisplay": {"show": true}},
                        {"pitch": {"step": "D", "octave": 5, "alter": -1}, "accidentalDisplay": {"show": true}}
                    ]}
                ]}]}
            ]},
            {"measures": [
                {"clefs": [{"clef": {"sign": "G", "staffPosition": -2}}],
                 "sequences": [{"content": [
                    {"duration": {"base": "half"}, "notes": [{"pitch": {"step": "G", "octave": 4}}]}
                 ]}]},
                {"sequences": [{"content": [
                    {"id": "plain-second", "duration": {"base": "half"}, "notes": [
                        {"pitch": {"step": "C", "octave": 5}},
                        {"pitch": {"step": "D", "octave": 5}}
                    ]}
                ]}]}
            ]},
            {"measures": [
                {"clefs": [{"clef": {"sign": "G", "staffPosition": -2}}],
                 "sequences": [{"content": [
                    {"duration": {"base": "half"}, "notes": [{"pitch": {"step": "G", "octave": 4}}]}
                 ]}]},
                {"clefs": [{"clef": {"sign": "F", "staffPosition": 2}}],
                 "sequences": [{"content": [
                    {"id": "clef-staff", "duration": {"base": "half"}, "notes": [{"pitch": {"step": "C", "octave": 3}}]}
                 ]}]}
            ]}
        ]
    }"#;
    let config = LayoutConfig::default();
    let display = layout_full_score(&crate::parse::parse_mnx(json).unwrap(), &config);
    let bounds: Vec<_> = display
        .measure_bounds
        .iter()
        .filter(|bounds| bounds.index == 1)
        .collect();
    assert_eq!(bounds.len(), 3);
    let onset_x = bounds[0].beat_anchors[0].1;
    assert!(
        bounds
            .iter()
            .all(|measure| (measure.beat_anchors[0].1 - onset_x).abs() < 0.01),
        "cluster and clef-change staves must retain one shared rhythmic onset"
    );

    for measure in bounds {
        let barline_right = measure.x + config.barline_width * config.sp * 0.5;
        let ink_left = display
            .commands
            .iter()
            .enumerate()
            .filter(|(_, command)| is_accidental_glyph(command) || is_notehead_glyph(command))
            .filter(|(index, _)| {
                display.element_ids[*index]
                    .as_deref()
                    .is_some_and(|id| id.contains("/m1/"))
            })
            .filter_map(|(_, command)| command.bbox())
            .filter(|bbox| {
                bbox.x >= measure.x - 4.0 * config.sp
                    && bbox.x < onset_x + 2.0 * config.sp
                    && bbox.y < measure.y + measure.height + 5.0 * config.sp
                    && bbox.y + bbox.height > measure.y - 5.0 * config.sp
            })
            .map(|bbox| bbox.x)
            .fold(f64::INFINITY, f64::min);
        assert!(
            ink_left - barline_right >= 0.5 * config.sp - 0.01,
            "staff {} leading ink must clear the barline by 0.5sp",
            measure.part_index
        );
    }
}

#[test]
fn beethoven_5_1_m39_condensed_winds_clear_trailing_barline_on_shared_onset() {
    let json = include_str!("../../../../../mnx/scores/beethoven-symphony-5-movement-1.mnx");
    let mut score = crate::parse::parse_mnx(json).unwrap();
    let opening_time = score.global.measures[0].time.clone();
    let opening_key = score.global.measures[0].key.clone();
    let opening_clefs: Vec<_> = score
        .parts
        .iter()
        .map(|part| part.measures[0].clefs.clone())
        .collect();
    score.global.measures = score.global.measures[37..=38].to_vec();
    score.global.measures[0].time = opening_time;
    score.global.measures[0].key = opening_key;
    for (part, clefs) in score.parts.iter_mut().zip(opening_clefs) {
        part.measures = part.measures[37..=38].to_vec();
        part.measures[0].clefs = clefs;
    }
    let config = LayoutConfig {
        page_width: Some(50.0),
        ..LayoutConfig::default()
    };
    let display = layout_with_mnx_scores(&score, &config, 1);
    let wind_event_ids = [
        [
            "019fd344-0a1f-7ee7-a94d-781ce442e3b3",
            "019fd344-0a29-730c-863b-fad92c25ab2f",
        ],
        [
            "019fd344-0a31-7220-a4e6-dbd800bf1c3b",
            "019fd344-0a40-72cd-b49b-4630d655033a",
        ],
        [
            "019fd344-0a4d-728e-95c4-ed8ee6242dea",
            "019fd344-0a55-7ce6-a43f-2078baa75aeb",
        ],
    ];
    let event_ink: Vec<_> = wind_event_ids
        .iter()
        .map(|ids| {
            ids.iter()
                .map(|id| {
                    display
                        .element_bboxes
                        .iter()
                        .find(|bbox| bbox.element_id.ends_with(id))
                        .unwrap_or_else(|| panic!("missing condensed Beethoven event {id}"))
                })
                .collect::<Vec<_>>()
        })
        .collect();
    let bounds: Vec<_> = display
        .measure_bounds
        .iter()
        .filter(|bounds| bounds.index == 1 && (1..=3).contains(&bounds.part_index))
        .collect();
    assert_eq!(bounds.len(), 3);
    let onset_x = bounds[0].beat_anchors[0].1;
    assert!(
        bounds
            .iter()
            .all(|measure| (measure.beat_anchors[0].1 - onset_x).abs() < 0.01),
        "condensed oboe, clarinet, and bassoon must share the m39 onset x"
    );
    let minimum_clearance = 0.5 * config.sp;
    for (events, measure) in event_ink.iter().zip(&bounds) {
        let barline_left = measure.x + measure.width - config.barline_width * config.sp * 0.5;
        let ink_right = events
            .iter()
            .map(|event| event.bbox.x + event.bbox.width)
            .fold(f64::NEG_INFINITY, f64::max);
        assert!(
            barline_left - ink_right >= minimum_clearance - 0.01,
            "final onset ink right {:.2} must clear barline left {:.2} by {:.2}px",
            ink_right,
            barline_left,
            minimum_clearance
        );
    }
}

#[test]
fn beethoven_5_1_boundary_after_m93_clears_ink_without_misalignment() {
    let json = include_str!("../../../../../mnx/scores/beethoven-symphony-5-movement-1.mnx");
    let score = crate::parse::parse_mnx(json).unwrap();
    let config = LayoutConfig::default();
    let display = layout_with_mnx_scores(&score, &config, 1);
    let bounds: Vec<_> = display
        .measure_bounds
        .iter()
        .filter(|bounds| bounds.index == 93)
        .collect();
    assert_eq!(bounds.len(), 18);
    let onset_x = bounds[0].beat_anchors[0].1;
    assert!(
        bounds
            .iter()
            .all(|measure| (measure.beat_anchors[0].1 - onset_x).abs() < 0.01),
        "all visible staves must share the m94 onset x"
    );
    let minimum_clearance = 0.5 * config.sp;
    let mut checked_staves = 0;
    for measure in bounds {
        let barline_right = measure.x + config.barline_width * config.sp * 0.5;
        let ink_left = display
            .commands
            .iter()
            .enumerate()
            .filter(|(_, command)| is_accidental_glyph(command) || is_notehead_glyph(command))
            .filter(|(index, _)| {
                display.element_ids[*index]
                    .as_deref()
                    .is_some_and(|id| id.contains("/m93/"))
            })
            .filter_map(|(index, command)| command.bbox().map(|bbox| (index, bbox)))
            .filter(|(_, bbox)| {
                bbox.x >= measure.x - 4.0 * config.sp
                    && bbox.x < onset_x + 2.0 * config.sp
                    && bbox.y < measure.y + measure.height + 5.0 * config.sp
                    && bbox.y + bbox.height > measure.y - 5.0 * config.sp
            })
            .map(|(_, bbox)| bbox.x)
            .fold(f64::INFINITY, f64::min);
        if !ink_left.is_finite() {
            continue;
        }
        checked_staves += 1;
        assert!(
            ink_left - barline_right >= minimum_clearance - 0.01,
            "staff {} first onset {:.2}, prefix {:.2}, ink left {:.2} must clear barline right {:.2} by {:.2}px",
            measure.part_index,
            onset_x,
            measure.prefix_width,
            ink_left,
            barline_right,
            minimum_clearance
        );
    }
    assert!(
        checked_staves >= 8,
        "expected pitched first-onset ink across the orchestra"
    );
}

#[test]
fn fit_measure_staff_meter_scales_onsets_into_global_equivalent_beats() {
    // Global 2/4 (2 quarter-note beats). Staff 1's own part has no local
    // meter and writes two ordinary quarter notes, giving onsets at beat 0
    // and beat 1. Staff 2 declares a fitMeasure 6/8 staff-local meter (two
    // dotted-quarter pulses = 3 written beats) and writes the same two-pulse
    // rhythm as two dotted quarters. The derived ratio (2/3) must scale
    // those onsets into the same global-equivalent beat 0 and beat 1 so the
    // two staves' onset columns still align for spacing purposes, even
    // though the written durations differ.
    let json = r#"{
        "mnx": {"version": 1},
        "global": {"measures": [{"time": {"count": 2, "unit": 4}}]},
        "parts": [{"measures": [{
            "sequences": [{"staff": 1, "content": [
                {"duration": {"base": "quarter"}, "notes": [{"pitch": {"step": "C", "octave": 4}}]},
                {"duration": {"base": "quarter"}, "notes": [{"pitch": {"step": "D", "octave": 4}}]}
            ]}]
        }]}, {"measures": [{
            "sequences": [{"staff": 1, "content": [
                {"duration": {"base": "quarter", "dots": 1}, "notes": [{"pitch": {"step": "C", "octave": 3}}]},
                {"duration": {"base": "quarter", "dots": 1}, "notes": [{"pitch": {"step": "D", "octave": 3}}]}
            ]}],
            "_x": {"viritura": {"staffMeters": [
                {"staff": 1, "meter": {"count": 6, "unit": 8}, "synchronization": "fitMeasure"}
            ]}}
        }]}]
    }"#;
    let score = parse_mnx(json).unwrap();
    let config = LayoutConfig::default();

    let ordinary = resolve_measures(&score, 0);
    let ordinary_spacing =
        build_log_spacing_for_resolved_measure(&ordinary[0], 2.0, 0.5, &config, false);
    let ordinary_beats: Vec<f64> = ordinary_spacing.mapping.iter().map(|(b, _)| *b).collect();

    let fit_measure = resolve_measures(&score, 1);
    assert!(
        fit_measure[0].effective_staff_meter.is_some(),
        "staff should resolve its fitMeasure staff-local meter"
    );
    // 2 written beats/measure * ratio must equal the global 2 beats.
    let fit_measure_spacing =
        build_log_spacing_for_resolved_measure(&fit_measure[0], 2.0, 0.5, &config, false);
    let fit_measure_beats: Vec<f64> = fit_measure_spacing
        .mapping
        .iter()
        .map(|(b, _)| *b)
        .collect();

    assert_eq!(
        fit_measure_beats.len(),
        ordinary_beats.len(),
        "same number of onsets"
    );
    for (fit_beat, ordinary_beat) in fit_measure_beats.iter().zip(ordinary_beats.iter()) {
        assert!(
            (fit_beat - ordinary_beat).abs() < 1e-6,
            "fitMeasure onset {fit_beat} should land on the same global-equivalent beat as {ordinary_beat}"
        );
    }
}
