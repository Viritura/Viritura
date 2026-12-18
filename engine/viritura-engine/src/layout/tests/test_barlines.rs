// Tests for heavy, dotted, heavyLight, and heavyHeavy barline types

use crate::layout::config::LayoutConfig;
use crate::layout::render_barlines::*;
use crate::layout::types::MeasureLayout;
use crate::layout::{layout_full_score, layout_score, layout_with_mnx_scores};
use crate::model::*;
use crate::parse::parse_mnx;
use crate::render::*;

#[allow(dead_code)] // future barline tests will check specific glyph codepoints; kept as a typed helper.
fn is_barline_glyph_codepoint(cmd: &RenderCommand, expected_cp: u32) -> bool {
    matches!(cmd, RenderCommand::DrawGlyph { codepoint, .. } if *codepoint == expected_cp)
}

fn is_thick_rect(cmd: &RenderCommand) -> bool {
    matches!(cmd, RenderCommand::DrawRect { color, .. } if color == "#000000")
}

fn is_dot(cmd: &RenderCommand) -> bool {
    matches!(cmd, RenderCommand::DrawCircle { .. })
}

#[test]
fn repeat_start_left_extent_matches_glyph_anchor() {
    let config = LayoutConfig::default();

    assert_eq!(
        barline_left_extent(&BarlineKind::RepeatStart, &config, config.sp),
        0.0
    );
}

#[test]
fn barline_extents_match_rendered_primitive_ink() {
    for thin in [0.12, 0.16, 0.3] {
        let config = LayoutConfig {
            barline_width: thin,
            ..Default::default()
        };
        let sp = config.sp;
        for kind in [
            BarlineKind::Regular,
            BarlineKind::Double,
            BarlineKind::Final,
            BarlineKind::Heavy,
            BarlineKind::HeavyLight,
            BarlineKind::HeavyHeavy,
            BarlineKind::Dotted,
            BarlineKind::Dashed,
            BarlineKind::Tick,
            BarlineKind::Short,
        ] {
            let mut dl = DisplayList::new(800.0, 600.0);
            let anchor = 100.0;
            render_barline(&mut dl, anchor, 60.0, 4.0 * sp, sp, &config, &kind);
            let (left, right) = dl.commands.iter().fold(
                (f64::INFINITY, f64::NEG_INFINITY),
                |(left, right), cmd| {
                    let (l, r) = match cmd {
                        RenderCommand::DrawLine { x1, x2, width, .. } => {
                            (x1.min(*x2) - width * 0.5, x1.max(*x2) + width * 0.5)
                        }
                        RenderCommand::DrawRect { x, w, .. } => (*x, x + w),
                        RenderCommand::DrawCircle { cx, r, .. } => (cx - r, cx + r),
                        _ => panic!("unexpected barline command: {cmd:?}"),
                    };
                    (left.min(l), right.max(r))
                },
            );
            assert!(
                (anchor - left - barline_left_extent(&kind, &config, sp)).abs() < 1e-9,
                "{kind:?}"
            );
            assert!(
                (right - anchor - barline_right_extent(&kind, &config, sp)).abs() < 1e-9,
                "{kind:?}"
            );
            assert!(
                (right - left - barline_ink_width(&kind, &config, sp)).abs() < 1e-9,
                "{kind:?}"
            );
        }
    }
}

#[test]
fn key_changes_clear_the_right_ink_of_every_barline() {
    use crate::layout::measure::compute_prefix_width;
    use crate::layout::render_signatures::key_signature_prefix_x;
    use crate::layout::resolve::resolve_measures;
    use crate::render::smufl::smufl;

    let json = r#"{
        "mnx": {"version": 1},
        "global": {"measures": [
            {"time": {"count": 4, "unit": 4}},
            {"key": {"fifths": 2}, "time": {"count": 3, "unit": 4}}
        ]},
        "parts": [{"measures": [
            {"clefs": [{"clef": {"sign": "G", "staffPosition": -2}}],
             "sequences": [{"content": [{"duration": {"base": "whole"}, "rest": {}}]}]},
            {"sequences": [{"content": [{"duration": {"base": "half"}, "dots": 1,
                "notes": [{"pitch": {"step": "D", "octave": 5}}]}]}]}
        ]}]
    }"#;
    let boundaries = [
        BarlineType::Regular,
        BarlineType::Double,
        BarlineType::Final,
        BarlineType::Heavy,
        BarlineType::HeavyLight,
        BarlineType::HeavyHeavy,
        BarlineType::Dotted,
        BarlineType::Dashed,
        BarlineType::Tick,
        BarlineType::Short,
        BarlineType::NoBarline,
    ]
    .map(|barline| (barline, false, false));
    for (barline, repeat_end, repeat_start) in boundaries.into_iter().chain([
        (BarlineType::Regular, true, false),
        (BarlineType::Regular, false, true),
        (BarlineType::Regular, true, true),
    ]) {
        let mut score = parse_mnx(json).unwrap();
        score.global.measures[0].barline = Some(Barline {
            barline_type: barline,
        });
        score.global.measures[0].repeat_end = repeat_end.then_some(RepeatEnd { times: None });
        score.global.measures[1].repeat_start = repeat_start.then_some(RepeatStart { times: None });
        let config = LayoutConfig::default();
        let sp = config.sp;
        let dl = layout_score(&score, 0, &config);
        let resolved = resolve_measures(&score, 0);
        let kind = measure_start_barline_kind(&resolved[1]);
        let ml =
            crate::layout::measure::layout_measure(&resolved[1], sp, 0.0, &config, None, &[], 1.0);
        let key_origin = key_signature_prefix_x(&ml, sp, 0.0, &config);
        assert!(
            (key_origin - barline_right_extent(&kind, &config, sp) - 0.5 * sp).abs() < 1e-9,
            "{kind:?}"
        );

        let tagged_key_ink = dl
            .commands
            .iter()
            .zip(&dl.element_ids)
            .filter_map(|(cmd, id)| match cmd {
                RenderCommand::DrawGlyph {
                    x, size, codepoint, ..
                } if id.as_deref() == Some("p0/m1/key") => {
                    let (bearing, _, _, _) = smufl::glyph_bbox(*codepoint);
                    Some(x + bearing * size / 4.0)
                }
                _ => None,
            })
            .fold(f64::INFINITY, f64::min);
        assert!(tagged_key_ink.is_finite(), "key signature was not tagged");
        let boundary = dl
            .measure_bounds
            .iter()
            .find(|bound| bound.index == 1)
            .unwrap();
        assert!(
            (tagged_key_ink - boundary.x - key_origin).abs() < 1e-9,
            "{kind:?}"
        );
        let key_bbox = dl
            .element_bboxes
            .iter()
            .find(|bbox| bbox.element_id == "p0/m1/key")
            .unwrap();
        assert!(
            key_bbox.bbox.x < tagged_key_ink
                && key_bbox.bbox.x + key_bbox.bbox.width > tagged_key_ink
        );

        let regular_width = {
            let mut regular = resolved[1].clone();
            regular.prev_barline_type = Some(BarlineType::Regular);
            regular.prev_has_repeat_end = false;
            regular.global.repeat_start = None;
            compute_prefix_width(&regular, sp, false, &config)
        };
        let deferred_repeat_slot = if defers_repeat_start(&resolved[1], false) {
            1.5 * sp
        } else {
            0.0
        };
        let expected_delta = barline_right_extent(&kind, &config, sp)
            - barline_right_extent(&BarlineKind::Regular, &config, sp)
            + deferred_repeat_slot;
        assert!(
            (compute_prefix_width(&resolved[1], sp, false, &config)
                - regular_width
                - expected_delta)
                .abs()
                < 1e-9,
            "{kind:?}"
        );
        let mut regular = resolved[1].clone();
        regular.prev_barline_type = Some(BarlineType::Regular);
        assert!(
            (compute_prefix_width(&resolved[1], sp, true, &config)
                - compute_prefix_width(&regular, sp, true, &config))
            .abs()
                < 1e-9
        );
    }
}

#[test]
fn first_onset_ink_clears_the_barline_without_double_padding() {
    use crate::layout::measure::{prefix_layout, PrefixContext};
    use crate::layout::resolve::resolve_measures;

    for notes in [
        r#"{"pitch": {"step": "C", "octave": 5, "alter": 1}}"#,
        r#"{"pitch": {"step": "C", "octave": 5}}, {"pitch": {"step": "D", "octave": 5}}"#,
    ] {
        let json = format!(
            r#"{{
            "mnx": {{"version": 1}},
            "global": {{"measures": [{{"time": {{"count": 4, "unit": 4}}}}, {{}}]}},
            "parts": [{{"measures": [
                {{"clefs": [{{"clef": {{"sign": "G", "staffPosition": -2}}}}],
                 "sequences": [{{"content": [{{"duration": {{"base": "whole"}}, "rest": {{}}}}]}}]}},
                {{"sequences": [{{"content": [{{"duration": {{"base": "whole"}}, "notes": [{notes}]}}]}}]}}
            ]}}]
        }}"#
        );
        let score = parse_mnx(&json).unwrap();
        let resolved = resolve_measures(&score, 0);
        for thin in [0.12, 0.16, 0.3] {
            let config = LayoutConfig {
                barline_width: thin,
                ..Default::default()
            };
            let sp = config.sp;
            for context in [PrefixContext::Alignment, PrefixContext::MeasureLayout] {
                let mut measure = resolved[1].clone();
                measure.prev_barline_type = Some(BarlineType::NoBarline);
                let baseline = prefix_layout(&measure, sp, false, None, None, context, &config);
                assert!(baseline.first_onset_padding > 0.0);
                for kind in [
                    BarlineType::Regular,
                    BarlineType::Double,
                    BarlineType::Final,
                    BarlineType::Heavy,
                ] {
                    measure.prev_barline_type = Some(kind);
                    let prefix = prefix_layout(&measure, sp, false, None, None, context, &config);
                    let expected = baseline.first_onset_padding
                        + barline_right_extent(&BarlineKind::from(kind), &config, sp);
                    assert!(
                        (prefix.first_onset_padding - expected).abs() < 1e-9,
                        "{kind:?}"
                    );
                    assert!((prefix.width - expected).abs() < 1e-9,
                        "{kind:?}: prefix {} must equal the single barline-relative clearance {expected}",
                        prefix.width);
                }
            }
        }
    }
}

#[test]
fn previous_barline_changes_invalidate_following_measure_cache() {
    use crate::layout::cache::measure_content_hash;
    use crate::layout::resolve::{barline_context_matches, resolve_measures};
    let json = r#"{
        "mnx": {"version": 1}, "global": {"measures": [{}, {}]},
        "parts": [{"measures": [{"sequences": []}, {"sequences": []}]}]
    }"#;
    let mut score = parse_mnx(json).unwrap();
    let prior = resolve_measures(&score, 0);
    let hash = measure_content_hash(&prior[1]);
    assert!(barline_context_matches(&prior, &score.global.measures, 0));
    score.global.measures[0].barline = Some(Barline {
        barline_type: BarlineType::Double,
    });
    assert!(!barline_context_matches(&prior, &score.global.measures, 0));
    let updated = resolve_measures(&score, 0);
    assert_ne!(hash, measure_content_hash(&updated[1]));
    assert!(barline_context_matches(&updated, &score.global.measures, 0));
    score.global.measures[0].repeat_end = Some(RepeatEnd { times: None });
    let repeated = resolve_measures(&score, 0);
    assert_ne!(
        measure_content_hash(&updated[1]),
        measure_content_hash(&repeated[1])
    );
    assert!(!barline_context_matches(
        &updated,
        &score.global.measures,
        0
    ));
}

#[test]
fn test_heavy_barline_uses_primitive() {
    let mut dl = DisplayList::new(800.0, 600.0);
    let config = LayoutConfig::default();
    let sp = 12.0;
    let staff_y = 60.0;
    let staff_height = 4.0 * sp;

    render_barline(
        &mut dl,
        100.0,
        staff_y,
        staff_height,
        sp,
        &config,
        &BarlineKind::Heavy,
    );

    let rect_count = dl.commands.iter().filter(|c| is_thick_rect(c)).count();
    assert_eq!(
        rect_count, 1,
        "Expected 1 DrawRect for heavy barline, got {}",
        rect_count
    );
}

#[test]
fn test_dotted_barline_uses_dots() {
    let mut dl = DisplayList::new(800.0, 600.0);
    let config = LayoutConfig::default();
    let sp = 12.0;
    let staff_y = 60.0;
    let staff_height = 4.0 * sp;

    render_barline(
        &mut dl,
        100.0,
        staff_y,
        staff_height,
        sp,
        &config,
        &BarlineKind::Dotted,
    );

    let dot_count = dl.commands.iter().filter(|c| is_dot(c)).count();
    assert!(
        dot_count >= 3,
        "Expected at least 3 dots for dotted barline, got {}",
        dot_count
    );
}

#[test]
fn test_heavy_light_barline_uses_primitives() {
    let mut dl = DisplayList::new(800.0, 600.0);
    let config = LayoutConfig::default();
    let sp = 12.0;
    let staff_y = 60.0;
    let staff_height = 4.0 * sp;

    render_barline(
        &mut dl,
        100.0,
        staff_y,
        staff_height,
        sp,
        &config,
        &BarlineKind::HeavyLight,
    );

    // 1 rect (thick) + 1 line (thin)
    let rect_count = dl.commands.iter().filter(|c| is_thick_rect(c)).count();
    assert_eq!(
        rect_count, 1,
        "Expected 1 DrawRect for heavyLight barline, got {}",
        rect_count
    );
}

#[test]
fn test_heavy_heavy_barline_uses_primitives() {
    let mut dl = DisplayList::new(800.0, 600.0);
    let config = LayoutConfig::default();
    let sp = 12.0;
    let staff_y = 60.0;
    let staff_height = 4.0 * sp;

    render_barline(
        &mut dl,
        100.0,
        staff_y,
        staff_height,
        sp,
        &config,
        &BarlineKind::HeavyHeavy,
    );

    // 2 rects (both thick)
    let rect_count = dl.commands.iter().filter(|c| is_thick_rect(c)).count();
    assert_eq!(
        rect_count, 2,
        "Expected 2 DrawRect for heavyHeavy barline, got {}",
        rect_count
    );
}

#[test]
fn test_barline_primitives_span_staff_height() {
    // Primitive barlines (Heavy, HeavyLight, HeavyHeavy) should span the full staff height.
    let sp = 12.0;
    let config = LayoutConfig::default();
    let staff_y = 60.0;
    let staff_height = 4.0 * sp;

    let types = [
        BarlineKind::Heavy,
        BarlineKind::HeavyLight,
        BarlineKind::HeavyHeavy,
    ];

    for bt in &types {
        let mut dl = DisplayList::new(800.0, 600.0);
        render_barline(&mut dl, 100.0, staff_y, staff_height, sp, &config, bt);

        let rects: Vec<(f64, f64)> = dl
            .commands
            .iter()
            .filter_map(|cmd| {
                if let RenderCommand::DrawRect { y, h, .. } = cmd {
                    Some((*y, *h))
                } else {
                    None
                }
            })
            .collect();

        assert!(!rects.is_empty(), "Expected DrawRect for {:?}", bt);
        for (y, h) in &rects {
            assert!(
                (*y - staff_y).abs() < 0.01,
                "{:?} rect y={:.2} should be {:.2} (staff_y)",
                bt,
                y,
                staff_y
            );
            assert!(
                (*h - staff_height).abs() < 0.01,
                "{:?} rect h={:.2} should be {:.2} (staff_height)",
                bt,
                h,
                staff_height
            );
        }
    }
}

fn measure_layout_for_boundary(boundary: &str, forced_width: Option<f64>) -> MeasureLayout {
    let json = format!(
        r#"{{
            "mnx": {{"version": 1}},
            "global": {{"measures": [{{
                "time": {{"count": 4, "unit": 4}}{boundary}
            }}]}},
            "parts": [{{"measures": [{{
                "clefs": [{{"clef": {{"sign": "G", "staffPosition": -2}}}}],
                "sequences": [{{"content": [
                    {{"duration": {{"base": "quarter"}}, "notes": [{{"pitch": {{"step": "C", "octave": 4}}}}]}},
                    {{"duration": {{"base": "quarter"}}, "notes": [{{"pitch": {{"step": "D", "octave": 4}}}}]}},
                    {{"duration": {{"base": "quarter"}}, "notes": [{{"pitch": {{"step": "E", "octave": 4}}}}]}},
                    {{"duration": {{"base": "quarter"}}, "notes": [{{"pitch": {{"step": "F", "octave": 4}}}}]}}
                ]}}]
            }}]}}]
        }}"#
    );
    let score = parse_mnx(&json).unwrap();
    let config = LayoutConfig::default();
    let resolved = crate::layout::resolve::resolve_measures(&score, 0);
    crate::layout::measure::layout_measure(
        &resolved[0],
        config.sp,
        0.0,
        &config,
        forced_width,
        &[],
        1.0,
    )
}

#[test]
fn test_wide_end_barlines_add_width_without_consuming_rhythmic_space() {
    let config = LayoutConfig::default();
    let regular = measure_layout_for_boundary(r#", "barline": {"type": "regular"}"#, None);
    let cases = [
        (r#", "barline": {"type": "double"}"#, BarlineKind::Double),
        (r#", "barline": {"type": "final"}"#, BarlineKind::Final),
        (r#", "repeatEnd": {}"#, BarlineKind::RepeatEnd),
    ];
    let regular_events = &regular.voice_layouts[0].events;
    let regular_gap = regular_events.x(3) - regular_events.x(0);
    let regular_ink = barline_ink_width(&BarlineKind::Regular, &config, config.sp);

    for (boundary, kind) in cases {
        let natural = measure_layout_for_boundary(boundary, None);
        let events = &natural.voice_layouts[0].events;
        let gap = events.x(3) - events.x(0);
        // A double barline straddles its anchor; the following prefix or
        // courtesy suffix clears the ink after it.
        let expected_extra = if kind == BarlineKind::Double {
            barline_left_extent(&kind, &config, config.sp)
                - barline_left_extent(&BarlineKind::Regular, &config, config.sp)
        } else {
            barline_ink_width(&kind, &config, config.sp) - regular_ink
        };

        assert!(
            (gap - regular_gap).abs() < 1e-9,
            "{kind:?} changed natural rhythmic spacing by {}",
            gap - regular_gap
        );
        assert!(
            (natural.width - regular.width - expected_extra).abs() < 1e-9,
            "{kind:?} should add {expected_extra} to the measure width"
        );

        let forced = measure_layout_for_boundary(boundary, Some(natural.width));
        let forced_events = &forced.voice_layouts[0].events;
        let forced_gap = forced_events.x(3) - forced_events.x(0);
        assert!(
            (forced_gap - regular_gap).abs() < 1e-9,
            "{kind:?} forced layout did not preserve its rhythmic width"
        );
    }
}

#[test]
fn double_barlines_keep_the_regular_trailing_ink_gap() {
    let config = LayoutConfig::default();
    let sp = config.sp;
    let gap_before_trailing_ink = |first_extra: &str, second: &str| {
        let json = format!(
            r#"{{
                "mnx": {{"version": 1}},
                "global": {{"measures": [{{"time": {{"count": 4, "unit": 4}}{first_extra}}}, {second}]}},
                "parts": [{{"measures": [
                    {{"clefs": [{{"clef": {{"sign": "G", "staffPosition": -2}}}}],
                     "sequences": [{{"content": [
                        {{"duration": {{"base": "half"}}, "notes": [{{"pitch": {{"step": "C", "octave": 5}}}}]}},
                        {{"duration": {{"base": "half"}}, "notes": [{{"pitch": {{"step": "C", "octave": 5}}}}]}}
                     ]}}]}},
                    {{"sequences": [{{"content": [
                        {{"duration": {{"base": "whole"}}, "notes": [{{"pitch": {{"step": "C", "octave": 5}}}}]}}
                    ]}}]}}
                ]}}]
            }}"#
        );
        let score = parse_mnx(&json).unwrap();
        let resolved = crate::layout::resolve::resolve_measures(&score, 0);
        let kind = measure_start_barline_kind(&resolved[1]);
        let ml =
            crate::layout::measure::layout_measure(&resolved[0], sp, 0.0, &config, None, &[], 1.0);
        let last_onset = ml.voice_layouts[0].events.x(1);
        (
            kind,
            ml.width - barline_left_extent(&kind, &config, sp) - last_onset,
        )
    };

    let (regular_kind, regular_gap) = gap_before_trailing_ink("", "{}");
    assert_eq!(regular_kind, BarlineKind::Regular);
    for (first_extra, second) in [
        (
            r#", "barline": {"type": "double"}"#,
            r#"{"key": {"fifths": -4}}"#,
        ),
        ("", r#"{"key": {"fifths": -4}, "repeatStart": {}}"#),
    ] {
        let (kind, gap) = gap_before_trailing_ink(first_extra, second);
        assert_eq!(kind, BarlineKind::Double, "{second}");
        assert!(
            (gap - regular_gap).abs() < 1e-9,
            "{second}: double barline gap {gap} should match regular {regular_gap}"
        );
    }
}

#[test]
fn test_adjacent_repeat_end_and_start_reserve_combined_barline_width() {
    let json = r#"{
        "mnx": {"version": 1},
        "global": {"measures": [
            {"time": {"count": 4, "unit": 4}, "repeatEnd": {}},
            {"repeatStart": {}}
        ]},
        "parts": [{"measures": [
            {"sequences": [{"content": [
                {"duration": {"base": "whole"}, "notes": [{"pitch": {"step": "C", "octave": 4}}]}
            ]}]},
            {"sequences": [{"content": [
                {"duration": {"base": "whole"}, "notes": [{"pitch": {"step": "D", "octave": 4}}]}
            ]}]}
        ]}]
    }"#;
    let score = parse_mnx(json).unwrap();
    let config = LayoutConfig::default();
    let resolved = crate::layout::resolve::resolve_measures(&score, 0);
    let regular_width = barline_ink_width(&BarlineKind::Regular, &config, config.sp);
    let combined_width = barline_ink_width(&BarlineKind::RepeatBoth, &config, config.sp);
    let combined_hash = crate::layout::cache::measure_content_hash(&resolved[0]);
    let mut repeat_end_only = resolved[0].clone();
    repeat_end_only.trailing_barline_kind = BarlineKind::RepeatEnd;

    assert_eq!(resolved[0].trailing_barline_kind, BarlineKind::RepeatBoth);
    assert_ne!(
        combined_hash,
        crate::layout::cache::measure_content_hash(&repeat_end_only),
        "the following measure's repeat start must invalidate cached width"
    );
    assert!(
        (trailing_barline_extra_width(&resolved[0], &config, config.sp)
            - (combined_width - regular_width))
            .abs()
            < 1e-9
    );
}

#[test]
fn start_repeat_does_not_expand_the_preceding_measure() {
    let json = r#"{
        "mnx": {"version": 1},
        "global": {"measures": [
            {"time": {"count": 4, "unit": 4}},
            {"repeatStart": {}}
        ]},
        "parts": [{"measures": [
            {"sequences": [{"content": [
                {"duration": {"base": "whole"}, "notes": [{"pitch": {"step": "C", "octave": 4}}]}
            ]}]},
            {"sequences": [{"content": [
                {"duration": {"base": "whole"}, "notes": [{"pitch": {"step": "D", "octave": 4}}]}
            ]}]}
        ]}]
    }"#;
    let score = parse_mnx(json).unwrap();
    let config = LayoutConfig::default();
    let sp = config.sp;
    let resolved = crate::layout::resolve::resolve_measures(&score, 0);
    assert_eq!(resolved[0].trailing_barline_kind, BarlineKind::RepeatStart);
    assert_eq!(
        measure_start_barline_kind(&resolved[1]),
        BarlineKind::RepeatStart
    );

    let with_repeat =
        crate::layout::measure::layout_measure(&resolved[0], sp, 0.0, &config, None, &[], 1.0);
    let mut regular_boundary = resolved[0].clone();
    regular_boundary.trailing_barline_kind = BarlineKind::Regular;
    let regular =
        crate::layout::measure::layout_measure(&regular_boundary, sp, 0.0, &config, None, &[], 1.0);

    assert!(
        (with_repeat.width - regular.width).abs() < 1e-9,
        "the repeat-start glyph is drawn after the boundary, so it must not widen the preceding measure"
    );
}

#[test]
fn test_final_barline_primitive_alignment() {
    // Final barline: thick bar right edge at x, thin line to the left.
    let sp = 12.0;
    let config = LayoutConfig::default();
    let staff_y = 60.0;
    let staff_height = 4.0 * sp;
    let x = 100.0;

    let mut dl = DisplayList::new(800.0, 600.0);
    render_barline(
        &mut dl,
        x,
        staff_y,
        staff_height,
        sp,
        &config,
        &BarlineKind::Final,
    );

    // Should have 1 DrawRect (thick bar) with right edge at x
    let rects: Vec<(f64, f64)> = dl
        .commands
        .iter()
        .filter_map(|cmd| {
            if let RenderCommand::DrawRect { x: rx, w, .. } = cmd {
                Some((*rx, *w))
            } else {
                None
            }
        })
        .collect();
    assert_eq!(rects.len(), 1, "Expected 1 DrawRect for final barline");
    let (rx, rw) = rects[0];
    assert!(
        (rx + rw - x).abs() < 0.01,
        "Thick bar right edge {:.2} should be at x={:.2}",
        rx + rw,
        x
    );
}

#[test]
fn test_parse_heavy_dotted_barlines() {
    let json = r#"{
        "mnx": {"version": 1},
        "global": {
            "measures": [
                {"time": {"count": 4, "unit": 4}},
                {"barline": {"type": "heavy"}},
                {"barline": {"type": "dotted"}},
                {"barline": {"type": "heavyLight"}},
                {"barline": {"type": "heavyHeavy"}}
            ]
        },
        "parts": [{
            "measures": [
                {"sequences": [{"content": [{"type": "event", "duration": {"base": "whole"}, "rest": {}}]}]},
                {"sequences": [{"content": [{"type": "event", "duration": {"base": "whole"}, "rest": {}}]}]},
                {"sequences": [{"content": [{"type": "event", "duration": {"base": "whole"}, "rest": {}}]}]},
                {"sequences": [{"content": [{"type": "event", "duration": {"base": "whole"}, "rest": {}}]}]},
                {"sequences": [{"content": [{"type": "event", "duration": {"base": "whole"}, "rest": {}}]}]}
            ]
        }]
    }"#;

    let score = parse_mnx(json).expect("parse failed");
    assert_eq!(
        score.global.measures[1]
            .barline
            .as_ref()
            .unwrap()
            .barline_type,
        BarlineType::Heavy
    );
    assert_eq!(
        score.global.measures[2]
            .barline
            .as_ref()
            .unwrap()
            .barline_type,
        BarlineType::Dotted
    );
    assert_eq!(
        score.global.measures[3]
            .barline
            .as_ref()
            .unwrap()
            .barline_type,
        BarlineType::HeavyLight
    );
    assert_eq!(
        score.global.measures[4]
            .barline
            .as_ref()
            .unwrap()
            .barline_type,
        BarlineType::HeavyHeavy
    );
}

#[test]
fn test_barline_styles_mnx_produces_expected_commands() {
    // The barline-styles.mnx file includes heavy, dotted, heavyLight, heavyHeavy barlines.
    let json = include_str!("../../../../../mnx/fixtures/notation/barline-styles.mnx");
    let score = parse_mnx(json).unwrap();
    let config = LayoutConfig::default();
    let dl = layout_score(&score, 0, &config);

    // Check for heavy barline (DrawRect)
    let heavy = dl.commands.iter().filter(|c| is_thick_rect(c)).count();
    assert!(
        heavy >= 1,
        "Expected at least 1 DrawRect for heavy barline, got {}",
        heavy
    );

    // Check for dotted barline (DrawCircle dots)
    let dotted = dl.commands.iter().filter(|c| is_dot(c)).count();
    assert!(
        dotted >= 1,
        "Expected at least 1 dot for dotted barline, got {}",
        dotted
    );
}

#[test]
fn test_barline_tagging_two_measures() {
    // A 2-measure score: the barline between m0 and m1 should be tagged "m1/barline"
    let json = r#"{
        "mnx": {"version": 1},
        "global": {
            "measures": [
                {"time": {"count": 4, "unit": 4}},
                {}
            ]
        },
        "parts": [{
            "measures": [
                {"sequences": [{"content": [{"type": "event", "duration": {"base": "whole"}, "rest": {}}]}]},
                {"sequences": [{"content": [{"type": "event", "duration": {"base": "whole"}, "rest": {}}]}]}
            ]
        }]
    }"#;

    let score = parse_mnx(json).expect("parse failed");
    let config = LayoutConfig::default();
    let dl = layout_score(&score, 0, &config);

    // The inter-measure barline should be tagged with "m1/barline"
    let barline_tags: Vec<_> = dl
        .element_ids
        .iter()
        .filter_map(|id| id.as_ref())
        .filter(|id| id.contains("/barline"))
        .collect();
    assert!(
        !barline_tags.is_empty(),
        "Expected at least one barline tag in element_ids"
    );
    assert!(
        barline_tags.iter().any(|t| *t == "m1/barline"),
        "Expected 'm1/barline' tag, got: {:?}",
        barline_tags
    );
}

#[test]
fn test_barline_tagging_heavy_barline() {
    // A 2-measure score with a heavy barline: tagged commands should include the glyph
    let json = r#"{
        "mnx": {"version": 1},
        "global": {
            "measures": [
                {"time": {"count": 4, "unit": 4}, "barline": {"type": "heavy"}},
                {}
            ]
        },
        "parts": [{
            "measures": [
                {"sequences": [{"content": [{"type": "event", "duration": {"base": "whole"}, "rest": {}}]}]},
                {"sequences": [{"content": [{"type": "event", "duration": {"base": "whole"}, "rest": {}}]}]}
            ]
        }]
    }"#;

    let score = parse_mnx(json).expect("parse failed");
    let config = LayoutConfig::default();
    let dl = layout_score(&score, 0, &config);

    // Find the command(s) tagged with "m1/barline"
    let tagged_indices: Vec<usize> = dl
        .element_ids
        .iter()
        .enumerate()
        .filter_map(|(i, id)| {
            if id.as_deref() == Some("m1/barline") {
                Some(i)
            } else {
                None
            }
        })
        .collect();
    assert!(
        !tagged_indices.is_empty(),
        "Expected commands tagged 'm1/barline'"
    );

    // At least one tagged command should be a DrawRect (the heavy barline)
    let has_heavy = tagged_indices
        .iter()
        .any(|&i| is_thick_rect(&dl.commands[i]));
    assert!(
        has_heavy,
        "Expected heavy barline rect among tagged commands"
    );
}

#[test]
fn double_barline_after_collapsed_rests_keeps_both_strokes() {
    let score = parse_mnx(r#"{
        "mnx": {"version": 1},
        "global": {"measures": [
            {"id": "m0", "time": {"count": 4, "unit": 4}},
            {"id": "m1", "barline": {"type": "double"}}, {"id": "m2"}
        ]},
        "parts": [{"id": "P1", "measures": [
            {"sequences": [{"content": [{"duration": {"base": "whole"}, "rest": {}}]}]},
            {"sequences": [{"content": [{"duration": {"base": "whole"}, "rest": {}}]}]},
            {"sequences": [{"content": [{"duration": {"base": "whole"}, "notes": [{"pitch": {"step": "C", "octave": 5}}]}]}]}
        ]}],
        "layouts": [{"id": "part", "content": [{"type": "staff", "sources": [{"part": "P1"}]}]}],
        "scores": [{"name": "Part", "layout": "part"}]
    }"#).unwrap();
    let stroke_count = |dl: &DisplayList, id: &str| {
        let mut xs: Vec<_> = dl
            .commands
            .iter()
            .enumerate()
            .filter_map(|(index, command)| {
                if dl.element_ids[index].as_deref() != Some(id) {
                    return None;
                }
                match command {
                    RenderCommand::DrawLine { x1, x2, .. } if (x1 - x2).abs() < 1e-6 => Some(*x1),
                    _ => None,
                }
            })
            .collect();
        xs.sort_by(f64::total_cmp);
        xs.dedup_by(|left, right| (*left - *right).abs() < 1e-6);
        xs.len()
    };
    for page_width in [None, Some(900.0)] {
        let config = LayoutConfig {
            multimeasure_rests: true,
            page_width,
            ..LayoutConfig::default()
        };
        for (path, dl) in [
            ("part", layout_score(&score, 0, &config)),
            ("logical part", layout_with_mnx_scores(&score, &config, 0)),
        ] {
            assert!(
                dl.element_bboxes
                    .iter()
                    .any(|entry| entry.element_id == "m0/mmrcount"),
                "{path} must actually collapse the two rests"
            );
            assert_eq!(
                stroke_count(&dl, "m2/barline"),
                2,
                "{path}, page_width={page_width:?}: double barline must survive the collapsed rest"
            );
        }
    }
    let mut split = score;
    split.scores[0].multimeasure_rests = vec![MultimeasureRestRange {
        start: "m0".into(),
        duration: 2,
        label: None,
    }];
    split.scores[0].pages = serde_json::from_value(serde_json::json!([{"systems": [
        {"measure": "m0", "layout": "part"}, {"measure": "m2", "layout": "part"}
    ]}]))
    .unwrap();
    let config = LayoutConfig {
        multimeasure_rests: true,
        page_width: Some(900.0),
        ..LayoutConfig::default()
    };
    let mut cache = crate::layout::cache::LayoutCache::default();
    for (kind, expected_strokes) in [
        (BarlineType::Regular, 1),
        (BarlineType::Double, 2),
        (BarlineType::Double, 2),
    ] {
        split.global.measures[1].barline = Some(Barline { barline_type: kind });
        let dl = crate::layout::layout_with_mnx_scores_cached(&split, &config, 0, Some(&mut cache));
        assert!(dl
            .element_bboxes
            .iter()
            .any(|entry| entry.element_id == "m0/mmrcount"));
        assert_eq!(stroke_count(&dl, "m2/barline"), expected_strokes,
            "a collapsed rest's system-end boundary must retain the real measure ID and update on a warm cache");
        assert!(
            !dl.element_ids
                .iter()
                .any(|id| id.as_deref() == Some("m1/barline")),
            "a hidden interior boundary must not receive the visible barline's selection ID"
        );
    }
}

#[test]
fn test_barline_tagging_double_barline() {
    // Double barline produces 2 DrawLine commands; both should be tagged
    let json = r#"{
        "mnx": {"version": 1},
        "global": {
            "measures": [
                {"time": {"count": 4, "unit": 4}, "barline": {"type": "double"}},
                {}
            ]
        },
        "parts": [{
            "measures": [
                {"sequences": [{"content": [{"type": "event", "duration": {"base": "whole"}, "rest": {}}]}]},
                {"sequences": [{"content": [{"type": "event", "duration": {"base": "whole"}, "rest": {}}]}]}
            ]
        }]
    }"#;

    let score = parse_mnx(json).expect("parse failed");
    let config = LayoutConfig::default();
    let dl = layout_score(&score, 0, &config);

    let tagged_count = dl
        .element_ids
        .iter()
        .filter(|id| id.as_deref() == Some("m1/barline"))
        .count();
    assert!(
        tagged_count >= 2,
        "Double barline should tag at least 2 commands, got {}",
        tagged_count
    );
}

#[test]
fn system_end_barline_respects_explicit_styles_and_repeats() {
    let score = parse_mnx(
        r#"{
            "mnx": {"version": 1},
            "global": {"measures": [{}]},
            "parts": [{"measures": [{"sequences": [{"content": []}]}]}]
        }"#,
    )
    .unwrap();
    let mut resolved = crate::layout::resolve::resolve_measures(&score, 0).remove(0);
    assert_eq!(
        system_end_barline_kind(&resolved, false),
        BarlineKind::Regular
    );
    assert_eq!(system_end_barline_kind(&resolved, true), BarlineKind::Final);

    resolved.global.barline = Some(Barline {
        barline_type: BarlineType::Double,
    });
    assert_eq!(
        system_end_barline_kind(&resolved, false),
        BarlineKind::Double
    );
    assert_eq!(
        system_end_barline_kind(&resolved, true),
        BarlineKind::Double
    );

    resolved.global.repeat_end = Some(RepeatEnd { times: None });
    assert_eq!(
        system_end_barline_kind(&resolved, false),
        BarlineKind::RepeatEnd
    );
    assert_eq!(
        system_end_barline_kind(&resolved, true),
        BarlineKind::RepeatEnd
    );

    resolved.global.repeat_end = None;
    resolved.global.barline = Some(Barline {
        barline_type: BarlineType::NoBarline,
    });
    assert_eq!(
        system_end_barline_kind(&resolved, false),
        BarlineKind::NoBarline
    );
}

#[test]
fn key_change_double_barline_survives_system_breaks() {
    let mut value = serde_json::json!({
        "mnx": {"version": 1},
        "global": {"measures": [
            {"id": "first", "time": {"count": 4, "unit": 4}, "key": {"fifths": 0},
             "barline": {"type": "double"}},
            {"id": "second", "key": {"fifths": 2}}
        ]},
        "parts": [
            {"id": "piano", "staves": 2, "measures": [
                {"clefs": [
                    {"staff": 1, "clef": {"sign": "G", "staffPosition": -2}},
                    {"staff": 2, "clef": {"sign": "F", "staffPosition": 2}}
                ], "sequences": [
                    {"staff": 1, "content": [{"duration": {"base": "whole"}, "rest": {}}]},
                    {"staff": 2, "content": [{"duration": {"base": "whole"}, "rest": {}}]}
                ]},
                {"sequences": [
                    {"staff": 1, "content": [{"duration": {"base": "whole"}, "rest": {}}]},
                    {"staff": 2, "content": [{"duration": {"base": "whole"}, "rest": {}}]}
                ]}
            ]},
            {"id": "flute", "measures": [
                {"sequences": [{"content": [{"duration": {"base": "whole"}, "rest": {}}]}]},
                {"sequences": [{"content": [{"duration": {"base": "whole"}, "rest": {}}]}]}
            ]}
        ],
        "layouts": [{"id": "full", "content": [
            {"type": "group", "symbol": "brace", "content": [
                {"type": "staff", "sources": [{"part": "piano", "staff": 1}]},
                {"type": "staff", "sources": [{"part": "piano", "staff": 2}]}
            ]},
            {"type": "staff", "sources": [{"part": "flute"}]}
        ]}],
        "scores": [{"name": "Full", "layout": "full"}]
    });
    let config = LayoutConfig {
        page_width: Some(360.0),
        ..LayoutConfig::default()
    };
    let score = parse_mnx(&value.to_string()).unwrap();
    value["scores"][0]["pages"] = serde_json::json!([{"systems": [
        {"measure": "first", "layout": "full"},
        {"measure": "second", "layout": "full"}
    ]}]);
    let explicit = parse_mnx(&value.to_string()).unwrap();

    for (name, display, staff_count) in [
        ("single", layout_score(&score, 1, &config), 1),
        ("grand staff", layout_score(&score, 0, &config), 2),
        ("full score", layout_full_score(&score, &config), 3),
        ("MNX auto", layout_with_mnx_scores(&score, &config, 0), 3),
        (
            "MNX explicit",
            layout_with_mnx_scores(&explicit, &config, 0),
            3,
        ),
    ] {
        let mut first: Vec<_> = display
            .measure_bounds
            .iter()
            .filter(|bounds| bounds.index == 0)
            .collect();
        first.sort_by(|left, right| left.y.total_cmp(&right.y));
        assert_eq!(first.len(), staff_count, "{name}");
        let next_system = display
            .measure_bounds
            .iter()
            .find(|bounds| bounds.index == 1)
            .unwrap()
            .system_index;
        assert_ne!(
            first[0].system_index, next_system,
            "{name}: expected a system break"
        );

        let tagged_lines: Vec<_> = display
            .commands
            .iter()
            .zip(&display.element_ids)
            .filter_map(|(command, id)| match command {
                RenderCommand::DrawLine { x1, y1, x2, y2, .. }
                    if id.as_deref() == Some("m1/barline") && (x1 - x2).abs() < 1e-6 =>
                {
                    Some((*x1, *y1, *y2))
                }
                _ => None,
            })
            .collect();
        let half_separation = (0.4 + config.barline_width) * config.sp * 0.5;
        for bounds in &first {
            let mut strokes: Vec<_> = tagged_lines
                .iter()
                .filter(|(_, top, bottom)| {
                    (top - bounds.y).abs() < 1e-6
                        && (bottom - bounds.y - bounds.height).abs() < 1e-6
                })
                .map(|(x, _, _)| *x)
                .collect();
            strokes.sort_by(f64::total_cmp);
            assert_eq!(strokes.len(), 2, "{name}: {strokes:?}");
            let anchor = bounds.x + bounds.width;
            assert!(
                (strokes[0] - (anchor - half_separation)).abs() < 1e-6,
                "{name}"
            );
            assert!(
                (strokes[1] - (anchor + half_separation)).abs() < 1e-6,
                "{name}"
            );
        }
        if first.len() >= 2 {
            let connectors = tagged_lines
                .iter()
                .filter(|(_, top, bottom)| {
                    (top - first[0].y - first[0].height).abs() < 1e-6
                        && (bottom - first[1].y).abs() < 1e-6
                })
                .count();
            assert_eq!(connectors, 2, "{name}: both barline strokes must connect");
        }
    }
}

#[test]
fn test_barline_tagging_repeat_start_first_measure() {
    // First measure with repeat-start: the repeat barline at the start is
    // rendered by render_measure, and the final barline at the end uses
    // index+1 (m1/barline) to avoid ID collision with the start barline.
    let json = r#"{
        "mnx": {"version": 1},
        "global": {
            "measures": [
                {"time": {"count": 4, "unit": 4}, "repeat-start": {}}
            ]
        },
        "parts": [{
            "measures": [
                {"sequences": [{"content": [{"type": "event", "duration": {"base": "whole"}, "rest": {}}]}]}
            ]
        }]
    }"#;

    let score = parse_mnx(json).expect("parse failed");
    let config = LayoutConfig::default();
    let dl = layout_score(&score, 0, &config);

    let barline_tags: Vec<_> = dl
        .element_ids
        .iter()
        .filter_map(|id| id.as_ref())
        .filter(|id| id.contains("/barline"))
        .collect();
    assert!(
        !barline_tags.is_empty(),
        "Expected barline tags, got: {:?}",
        barline_tags
    );
    // Final barline uses measure index + 1 to avoid colliding with
    // the start barline's element ID.
    assert!(
        barline_tags.iter().any(|t| *t == "m1/barline"),
        "Expected 'm1/barline' tag for final barline, got: {:?}",
        barline_tags
    );
}

#[test]
fn overfull_measure_keeps_its_rest_inside_the_closing_barline() {
    // One bar wider than the system is squeezed by justification; its events
    // keep their minimum spacing, so the closing barline must follow them.
    let value = serde_json::json!({
        "mnx": {"version": 1},
        "global": {"measures": [
            {"time": {"count": 4, "unit": 4}, "key": {"fifths": 0}, "barline": {"type": "double"}},
            {"key": {"fifths": 2}}
        ]},
        "parts": [
            {"id": "flute", "measures": [
                {"sequences": [{"content": [{"id": "r0", "duration": {"base": "whole"}, "rest": {}}]}]},
                {"sequences": [{"content": [{"id": "r1", "duration": {"base": "whole"}, "rest": {}}]}]}
            ]},
            {"id": "oboe", "measures": [
                {"sequences": [{"content": [{"id": "o0", "duration": {"base": "whole"}, "rest": {}}]}]},
                {"sequences": [{"content": [{"id": "o1", "duration": {"base": "whole"}, "rest": {}}]}]}
            ]}
        ]
    });
    let config = LayoutConfig {
        page_width: Some(360.0),
        ..LayoutConfig::default()
    };
    let score = parse_mnx(&value.to_string()).unwrap();
    let sp = config.sp;
    for (name, display) in [
        ("single", layout_score(&score, 0, &config)),
        ("full score", layout_full_score(&score, &config)),
    ] {
        for (measure, rest_suffixes) in [(0, ["/r0", "/o0"]), (1, ["/r1", "/o1"])] {
            let barline = format!("m{}/barline", measure + 1);
            let boxes = |suffix: &str| -> Vec<BoundingBox> {
                display
                    .commands
                    .iter()
                    .zip(&display.element_ids)
                    .filter(|(_, id)| id.as_deref().is_some_and(|id| id.ends_with(suffix)))
                    .filter_map(|(command, _)| command.bbox())
                    .collect()
            };
            let barlines = boxes(&barline);
            assert!(!barlines.is_empty(), "{name}: {barline}");
            for rest in rest_suffixes.iter().flat_map(|suffix| boxes(suffix)) {
                let rest_y = rest.y + rest.height / 2.0;
                let ink_left = barlines
                    .iter()
                    .filter(|b| b.y <= rest_y && rest_y <= b.y + b.height)
                    .map(|b| b.x)
                    .fold(f64::INFINITY, f64::min);
                assert!(
                    rest.x + rest.width + 0.5 * sp <= ink_left,
                    "{name} m{measure}: rest ink ends at {} but {barline} ink starts at {ink_left}",
                    rest.x + rest.width
                );
            }
        }
        let mut closing: Vec<f64> = display
            .measure_bounds
            .iter()
            .filter(|bounds| bounds.index == 1)
            .map(|bounds| bounds.x + bounds.width)
            .collect();
        closing.dedup_by(|a, b| (*a - *b).abs() < 1e-6);
        assert_eq!(closing.len(), 1, "{name}: staves disagree on {closing:?}");
    }
}

#[test]
fn justification_keeps_squeezed_rest_bars_clear_inside_the_margin() {
    // Mid-system key changes make rest bars carry wide fixed prefixes. When a
    // system is compressed, those bars keep their content floor by taking
    // width from roomier bars rather than letting the barline cut the rest.
    let notes: Vec<_> = (0..16)
        .map(|i| serde_json::json!({"duration": {"base": "16th"}, "notes": [{"pitch": {"step": "C", "octave": 5}, "id": format!("n{i}")}]}))
        .collect();
    let rest = |id: &str| serde_json::json!({"sequences": [{"content": [{"id": id, "duration": {"base": "whole"}, "rest": {}}]}]});
    let value = serde_json::json!({
        "mnx": {"version": 1},
        "global": {"measures": [
            {"time": {"count": 4, "unit": 4}, "key": {"fifths": 0}},
            {"key": {"fifths": 7}},
            {"key": {"fifths": -7}},
            {}
        ]},
        "parts": [{"id": "p", "measures": [
            {"sequences": [{"content": notes}]},
            rest("r1"),
            rest("r2"),
            {"sequences": [{"content": notes}]}
        ]}]
    });
    let score = parse_mnx(&value.to_string()).unwrap();
    // The first system [m0, m1] is compressed and followed by a courtesy
    // key; the later single-bar systems end at the justified edge.
    let config = LayoutConfig {
        page_width: Some(840.0),
        ..LayoutConfig::default()
    };
    let sp = config.sp;
    let display = layout_score(&score, 0, &config);
    let justified_edge = display
        .measure_bounds
        .iter()
        .map(|bounds| bounds.x + bounds.width)
        .fold(f64::NEG_INFINITY, f64::max);
    let staff_end = display
        .commands
        .iter()
        .filter_map(|command| match command {
            RenderCommand::DrawLine { x2, y1, y2, .. } if (*y1 - *y2).abs() < 0.01 => Some(*x2),
            _ => None,
        })
        .fold(f64::NEG_INFINITY, f64::max);
    assert!(
        staff_end <= justified_edge + 0.01,
        "staff lines end at {staff_end}, past the justified edge {justified_edge}"
    );
    let boxes = |suffix: &str| -> Vec<BoundingBox> {
        display
            .commands
            .iter()
            .zip(&display.element_ids)
            .filter(|(_, id)| id.as_deref().is_some_and(|id| id.ends_with(suffix)))
            .filter_map(|(command, _)| command.bbox())
            .collect()
    };
    for (measure, rest_id) in [(1, "/r1"), (2, "/r2")] {
        let barline = format!("m{}/barline", measure + 1);
        let ink_left = boxes(&barline)
            .iter()
            .map(|b| b.x)
            .fold(f64::INFINITY, f64::min);
        let rests = boxes(rest_id);
        assert!(!rests.is_empty(), "{rest_id}");
        for rest in rests {
            assert!(
                rest.x + rest.width + 0.5 * sp <= ink_left,
                "{rest_id} ink ends at {} but {barline} starts at {ink_left}",
                rest.x + rest.width
            );
        }
    }
}

/// Vertical lines that start at the top-left corner of a staff.
fn system_start_lines(dl: &DisplayList) -> Vec<(f64, f64)> {
    let staff_starts: Vec<(f64, f64)> = dl
        .commands
        .iter()
        .filter_map(|cmd| match cmd {
            RenderCommand::DrawLine { x1, y1, y2, .. } if (y1 - y2).abs() < 1e-6 => {
                Some((*x1, *y1))
            }
            _ => None,
        })
        .collect();
    dl.commands
        .iter()
        .filter_map(|cmd| match cmd {
            RenderCommand::DrawLine {
                x1,
                y1,
                x2,
                y2,
                width,
                ..
            } if (x1 - x2).abs() < 1e-6
                && staff_starts
                    .iter()
                    .any(|(x, y)| (x - x1).abs() < 0.5 && (y - y1).abs() < 0.5) =>
            {
                Some((*y2 - *y1, *width))
            }
            _ => None,
        })
        .collect()
}

#[test]
fn authored_single_staff_systems_have_no_system_start_barline() {
    let json = include_str!("../../../../../mnx/fixtures/notation/condensing-test.mnx");
    let score = parse_mnx(json).unwrap();
    let config = LayoutConfig {
        page_width: Some(800.0),
        ..LayoutConfig::default()
    };

    let full_score = system_start_lines(&layout_with_mnx_scores(&score, &config, 0));
    let &(_, start_width) = full_score
        .iter()
        .max_by(|a, b| a.0.total_cmp(&b.0))
        .expect("a two-staff authored system joins its staves at the left edge");

    let condensed = system_start_lines(&layout_with_mnx_scores(&score, &config, 1));
    assert!(
        condensed
            .iter()
            .all(|(_, width)| (width - start_width).abs() > 1e-6),
        "a single-staff authored system must not draw a system-start barline: {condensed:?}"
    );
}
