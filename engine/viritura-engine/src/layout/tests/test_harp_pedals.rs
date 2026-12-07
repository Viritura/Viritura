use crate::layout::{layout_score, LayoutConfig};
use crate::parse::parse_mnx;
use crate::render::{smufl::smufl, RenderCommand};
use serde_json::{json, Value};

fn document() -> Value {
    json!({
        "mnx": {"version": 1},
        "global": {"measures": [{"time": {"count": 4, "unit": 4}}]},
        "parts": [{
            "id": "harp", "name": "Harp", "staves": 2,
            "measures": [{
                "clefs": [
                    {"clef": {"sign": "G", "staffPosition": -2}, "staff": 1},
                    {"clef": {"sign": "F", "staffPosition": 2}, "staff": 2}
                ],
                "sequences": [
                    {"staff": 1, "content": [{"duration": {"base": "whole"}, "notes": [{"pitch": {"step": "C", "octave": 5}}]}]},
                    {"staff": 2, "content": [{"duration": {"base": "whole"}, "notes": [{"pitch": {"step": "C", "octave": 3}}]}]}
                ],
                "_x": {"viritura": {"harpPedals": [{
                    "id": "hp", "position": {"fraction": [0, 1]},
                    "tuning": {"D": -1, "C": 0, "B": 1, "E": 0, "F": 1, "G": -1, "A": 0},
                    "source": "calculated"
                }]}}
            }]
        }]
    })
}

#[test]
fn harp_pedals_render_in_foot_order_once_with_joined_glyphs_and_selection_bounds() {
    let score = parse_mnx(&document().to_string()).unwrap();
    let setting = &score.parts[0].measures[0].harp_pedals.as_ref().unwrap()[0];
    assert_eq!(setting.position.fraction, (0, 1));
    assert_eq!(
        setting.source,
        Some(crate::model::HarpPedalSource::Calculated)
    );
    let config = LayoutConfig::default();
    let dl = layout_score(&score, 0, &config);
    let glyphs: Vec<_> = dl
        .commands
        .iter()
        .filter_map(|command| match command {
            RenderCommand::DrawGlyph {
                x,
                y,
                codepoint,
                size,
                font,
                ..
            } if (smufl::HARP_PEDAL_RAISED..=smufl::HARP_PEDAL_DIVIDER).contains(codepoint) => {
                Some((*x, *y, *codepoint, *size, font))
            }
            _ => None,
        })
        .collect();
    assert_eq!(
        glyphs.iter().map(|g| g.2).collect::<Vec<_>>(),
        vec![
            smufl::HARP_PEDAL_RAISED,
            smufl::HARP_PEDAL_CENTERED,
            smufl::HARP_PEDAL_LOWERED,
            smufl::HARP_PEDAL_DIVIDER,
            smufl::HARP_PEDAL_CENTERED,
            smufl::HARP_PEDAL_LOWERED,
            smufl::HARP_PEDAL_RAISED,
            smufl::HARP_PEDAL_CENTERED,
        ]
    );
    for pair in glyphs.windows(2) {
        assert!((pair[1].0 - pair[0].0 - pair[0].3 / 4.0).abs() < 1e-6);
        assert!((pair[1].1 - pair[0].1).abs() < 1e-6);
    }
    let bounds = dl
        .element_bboxes
        .iter()
        .find(|bbox| bbox.element_id == "harpPedal/hp")
        .unwrap();
    for &(x, y, codepoint, size, font) in &glyphs {
        assert_eq!(font, "Bravura");
        let (bx, by, bw, bh) = smufl::glyph_bbox(codepoint);
        let scale = size / 4.0;
        assert!(y + by * scale >= bounds.bbox.y - 1e-6);
        assert!(y + (by + bh) * scale <= bounds.bbox.y + bounds.bbox.height + 1e-6);
        assert!(x + (bx + bw) * scale <= bounds.bbox.x + bounds.bbox.width + 0.01 * config.sp);
    }
}

#[test]
fn harp_pedals_follow_presentation_staff_and_rhythmic_position() {
    let mut input = document();
    input["parts"][0]["measures"][0]["_x"]["viritura"]["harpPedals"][0]["placement"] =
        json!("below");
    let mut score = parse_mnx(&input.to_string()).unwrap();
    let lower = layout_score(&score, 0, &LayoutConfig::default());
    input["parts"][0]["measures"][0]["_x"]["viritura"]["harpPedals"][0]["staff"] = json!(1);
    score = parse_mnx(&input.to_string()).unwrap();
    let upper = layout_score(&score, 0, &LayoutConfig::default());
    let y = |dl: &crate::render::DisplayList| {
        dl.commands
            .iter()
            .find_map(|command| match command {
                RenderCommand::DrawGlyph { y, codepoint, .. }
                    if *codepoint == smufl::HARP_PEDAL_DIVIDER =>
                {
                    Some(*y)
                }
                _ => None,
            })
            .unwrap()
    };
    assert!(y(&upper) < y(&lower));
    input["parts"][0]["measures"][0]["_x"]["viritura"]["harpPedals"][0]["position"] =
        json!({"fraction": [1, 2]});
    let later = layout_score(
        &parse_mnx(&input.to_string()).unwrap(),
        0,
        &LayoutConfig::default(),
    );
    let x = |dl: &crate::render::DisplayList| {
        dl.commands
            .iter()
            .find_map(|command| match command {
                RenderCommand::DrawGlyph { x, codepoint, .. }
                    if *codepoint == smufl::HARP_PEDAL_DIVIDER =>
                {
                    Some(*x)
                }
                _ => None,
            })
            .unwrap()
    };
    assert!(x(&later) > x(&upper));
}

#[test]
fn harp_pedals_support_above_between_below_and_manual_offsets() {
    let input = document();
    let layout_y = |placement: &str, offset: [f64; 2]| {
        let mut input = input.clone();
        input["parts"][0]["measures"][0]["_x"]["viritura"]["harpPedals"][0]["placement"] =
            json!(placement);
        input["parts"][0]["measures"][0]["_x"]["viritura"]["harpPedals"][0]["staff"] = json!(1);
        input["parts"][0]["measures"][0]["_x"]["viritura"]["harpPedals"][0]["manualOffset"] =
            json!(offset);
        input["parts"][0]["measures"][0]["_x"]["viritura"]["harpPedals"][0]["avoidCollisions"] =
            json!(false);
        let score = parse_mnx(&input.to_string()).unwrap();
        let dl = layout_score(&score, 0, &LayoutConfig::default());
        dl.commands
            .iter()
            .find_map(|command| match command {
                RenderCommand::DrawGlyph { y, codepoint, .. }
                    if *codepoint == smufl::HARP_PEDAL_DIVIDER =>
                {
                    Some(*y)
                }
                _ => None,
            })
            .unwrap()
    };
    let above = layout_y("above", [0.0, 0.0]);
    let between = layout_y("between", [0.0, 0.0]);
    let below = layout_y("below", [0.0, 0.0]);
    let offset = layout_y("between", [0.0, 1.0]);
    assert!(above != between && between != below && above != below);
    assert!((offset - (between - LayoutConfig::default().sp)).abs() < 1e-6);
    assert_eq!(
        layout_y("auto", [0.0, 0.0]),
        between,
        "auto should use the inter-staff lane"
    );
}

#[test]
fn unscoped_harp_pedal_placement_uses_the_outer_or_between_staves() {
    let config = LayoutConfig {
        min_note_spacing: 24.0,
        ..LayoutConfig::default()
    };
    for display in ["diagram", "names", "changes"] {
        let mut input = document();
        let template = input["parts"][0]["measures"][0].clone();
        let measures: Vec<_> = ["above", "between", "below"]
            .into_iter()
            .map(|placement| {
                let mut measure = template.clone();
                let setting = &mut measure["_x"]["viritura"]["harpPedals"][0];
                setting["id"] = json!(placement);
                setting["placement"] = json!(placement);
                setting["display"] = json!(display);
                measure
            })
            .collect();
        input["parts"][0]["measures"] = json!(measures);
        input["global"]["measures"] = json!([{"time": {"count": 4, "unit": 4}}, {}, {}]);
        let score = parse_mnx(&input.to_string()).unwrap();

        for dl in [
            layout_score(&score, 0, &config),
            crate::layout::layout_full_score(&score, &config),
        ] {
            let mut staff_ys: Vec<_> = dl
                .measure_bounds
                .iter()
                .filter(|bounds| bounds.index == 0)
                .map(|bounds| bounds.y)
                .collect();
            staff_ys.sort_by(f64::total_cmp);
            staff_ys.dedup_by(|a, b| (*a - *b).abs() < 0.01);
            assert_eq!(staff_ys.len(), 2);
            let bbox = |placement: &str| {
                &dl.element_bboxes
                    .iter()
                    .find(|bbox| bbox.element_id == format!("harpPedal/{placement}"))
                    .unwrap()
                    .bbox
            };
            let above = bbox("above");
            let between = bbox("between");
            let below = bbox("below");
            assert!(
                above.y + above.height < staff_ys[0],
                "{display} above should be above the upper staff"
            );
            assert!(
                between.y >= staff_ys[0] + 4.0 * config.sp
                    && between.y + between.height <= staff_ys[1],
                "{display} between should be between the staves"
            );
            assert!(
                below.y > staff_ys[1] + 4.0 * config.sp,
                "{display} below should be below the lower staff"
            );
        }
    }
}

#[test]
fn explicitly_scoped_harp_pedal_above_uses_its_selected_staff() {
    let mut input = document();
    let setting = &mut input["parts"][0]["measures"][0]["_x"]["viritura"]["harpPedals"][0];
    setting["placement"] = json!("above");
    setting["staff"] = json!(2);
    let score = parse_mnx(&input.to_string()).unwrap();
    let config = LayoutConfig::default();
    for dl in [
        layout_score(&score, 0, &config),
        crate::layout::layout_full_score(&score, &config),
    ] {
        let mut staff_ys: Vec<_> = dl
            .measure_bounds
            .iter()
            .filter(|bounds| bounds.index == 0)
            .map(|bounds| bounds.y)
            .collect();
        staff_ys.sort_by(f64::total_cmp);
        staff_ys.dedup_by(|a, b| (*a - *b).abs() < 0.01);
        assert_eq!(staff_ys.len(), 2);
        let bbox = &dl
            .element_bboxes
            .iter()
            .find(|bbox| bbox.element_id == "harpPedal/hp")
            .unwrap()
            .bbox;
        assert!(bbox.y + bbox.height > staff_ys[0] + 4.0 * config.sp);
        assert!(bbox.y + bbox.height < staff_ys[1]);
    }
}

#[test]
fn harp_pedals_center_between_staves_on_the_horizontal_bar() {
    let mut input = document();
    let template = input["parts"][0]["measures"][0].clone();
    let mut measures = Vec::new();
    for (index, alter) in [-1, 0, 1].into_iter().enumerate() {
        let mut measure = template.clone();
        let setting = &mut measure["_x"]["viritura"]["harpPedals"][0];
        setting["id"] = json!(format!("hp{index}"));
        setting["tuning"] = json!({
            "D": alter, "C": alter, "B": alter, "E": alter,
            "F": alter, "G": alter, "A": alter
        });
        if index == 1 {
            setting["placement"] = json!("auto");
            setting["staff"] = json!(1);
        } else if index == 2 {
            setting["placement"] = json!("between");
            setting["staff"] = json!(2);
            measure["dynamics"] = json!([{
                "id": "below", "type": "immediate", "value": "p",
                "position": {"fraction": [0, 1]}, "placement": "below", "staff": 2
            }]);
        }
        measures.push(measure);
    }
    input["parts"][0]["measures"] = json!(measures);
    input["global"]["measures"] = json!([{"time": {"count": 4, "unit": 4}}, {}, {}]);
    let score = parse_mnx(&input.to_string()).unwrap();
    let config = LayoutConfig {
        min_note_spacing: 24.0,
        ..LayoutConfig::default()
    };
    for dl in [
        layout_score(&score, 0, &config),
        crate::layout::layout_full_score(&score, &config),
    ] {
        let mut staff_ys: Vec<_> = dl
            .measure_bounds
            .iter()
            .filter(|bounds| bounds.index == 0)
            .map(|bounds| bounds.y)
            .collect();
        staff_ys.sort_by(f64::total_cmp);
        staff_ys.dedup_by(|a, b| (*a - *b).abs() < 0.01);
        assert_eq!(staff_ys.len(), 2);
        let gap_center = (staff_ys[0] + 4.0 * config.sp + staff_ys[1]) * 0.5;
        let (_, divider_top, _, divider_height) = smufl::glyph_bbox(smufl::HARP_PEDAL_DIVIDER);
        let bars: Vec<_> = dl
            .commands
            .iter()
            .filter_map(|command| match command {
                RenderCommand::DrawGlyph {
                    y, size, codepoint, ..
                } if *codepoint == smufl::HARP_PEDAL_DIVIDER => {
                    Some(y + (divider_top + divider_height * 0.5) * size / 4.0)
                }
                _ => None,
            })
            .collect();
        assert_eq!(bars.len(), 3);
        for bar_y in bars {
            assert!(
                (bar_y - gap_center).abs() < 1e-6,
                "pedal bar at {bar_y} must align with staff gap center {gap_center}"
            );
        }
    }
}

#[test]
fn full_written_harp_pedals_erase_background_behind_their_printed_marking() {
    for (display, erase) in [("diagram", false), ("names", true), ("changes", false)] {
        let mut input = document();
        input["parts"][0]["measures"][0]["_x"]["viritura"]["harpPedals"][0]["display"] =
            json!(display);
        let score = parse_mnx(&input.to_string()).unwrap();
        let dl = crate::layout::layout_full_score(&score, &LayoutConfig::default());
        let mask_index = dl.commands.iter().enumerate().find_map(|(index, command)| {
            (matches!(command, RenderCommand::EraseRect { .. })
                && dl.element_ids[index].as_deref() == Some("harpPedal/hp"))
            .then_some(index)
        });
        if !erase {
            assert!(
                mask_index.is_none(),
                "{display} should not erase its background"
            );
            continue;
        }
        let mask_index = mask_index.expect("full written pedals should erase their background");
        let RenderCommand::EraseRect { x, y, w, h } = dl.commands[mask_index] else {
            unreachable!();
        };
        let bounds = &dl
            .element_bboxes
            .iter()
            .find(|bbox| bbox.element_id == "harpPedal/hp")
            .unwrap()
            .bbox;
        assert_eq!(
            (x, y, w, h),
            (bounds.x, bounds.y, bounds.width, bounds.height)
        );
        assert!(dl.commands.iter().enumerate().any(|(index, command)| {
            index > mask_index
                && dl.element_ids[index].as_deref() == Some("harpPedal/hp")
                && matches!(command, RenderCommand::DrawGlyph { .. })
        }));
        assert!(
            dl.commands
                .iter()
                .enumerate()
                .filter(|(_, command)| matches!(command, RenderCommand::DrawLine { .. }))
                .all(|(index, _)| index < mask_index),
            "staff lines and barlines must be behind the harp marking"
        );
    }
}

fn pedal_names(dl: &crate::render::DisplayList, id: &str) -> Vec<String> {
    let mut names = Vec::new();
    for (command, element_id) in dl.commands.iter().zip(&dl.element_ids) {
        if element_id.as_deref() != Some(id) {
            continue;
        }
        match command {
            RenderCommand::DrawText { text, .. }
                if text.trim_start_matches([' ', '|']).len() == 1
                    && text.trim_start_matches([' ', '|']).as_bytes()[0].is_ascii_uppercase() =>
            {
                names.push(text.clone());
            }
            RenderCommand::DrawGlyph { codepoint, .. }
                if matches!(
                    *codepoint,
                    smufl::ACCIDENTAL_FLAT | smufl::ACCIDENTAL_NATURAL | smufl::ACCIDENTAL_SHARP
                ) && !names.is_empty() =>
            {
                let symbol = match *codepoint {
                    smufl::ACCIDENTAL_FLAT => 'b',
                    smufl::ACCIDENTAL_NATURAL => 'n',
                    _ => '#',
                };
                names.last_mut().unwrap().push(symbol);
            }
            _ => {}
        }
    }
    names
}

#[test]
fn harp_pedals_can_print_all_names_or_only_changes_from_the_preceding_setting() {
    let mut input = document();
    input["parts"][0]["measures"][0]["_x"]["viritura"]["harpPedals"][0]["display"] = json!("names");
    let names = pedal_names(
        &layout_score(
            &parse_mnx(&input.to_string()).unwrap(),
            0,
            &LayoutConfig::default(),
        ),
        "harpPedal/hp",
    );
    assert_eq!(names, ["Db", "Cn", "B#", "| En", "F#", "Gb", "An"]);

    let first = input["parts"][0]["measures"][0].clone();
    let mut second = first.clone();
    second["_x"]["viritura"]["harpPedals"] = json!([{
        "id": "hp2", "position": {"fraction": [0, 1]}, "display": "changes",
        "tuning": {"D": -1, "C": 1, "B": 1, "E": 0, "F": 0, "G": -1, "A": 0}
    }]);
    let mut empty = first.clone();
    empty.as_object_mut().unwrap().remove("_x");
    input["parts"][0]["measures"] = json!([first, empty, second]);
    input["global"]["measures"] = json!([{"time": {"count": 4, "unit": 4}}, {}, {}]);
    let names = pedal_names(
        &layout_score(
            &parse_mnx(&input.to_string()).unwrap(),
            0,
            &LayoutConfig::default(),
        ),
        "harpPedal/hp2",
    );
    assert_eq!(
        names,
        ["C#", "Fn"],
        "changes compare against the latest earlier setting"
    );

    // A no-op change, or a first setting, falls back to all seven names.
    input["parts"][0]["measures"][2]["_x"]["viritura"]["harpPedals"][0]["tuning"] =
        input["parts"][0]["measures"][0]["_x"]["viritura"]["harpPedals"][0]["tuning"].clone();
    input["parts"][0]["measures"][0]["_x"]["viritura"]["harpPedals"][0]["display"] =
        json!("changes");
    let dl = layout_score(
        &parse_mnx(&input.to_string()).unwrap(),
        0,
        &LayoutConfig::default(),
    );
    assert_eq!(pedal_names(&dl, "harpPedal/hp").len(), 7);
    assert_eq!(pedal_names(&dl, "harpPedal/hp2").len(), 7);
}

#[test]
fn harp_pedals_reject_bad_tuning_positions_and_ids_without_silent_loss() {
    for replacement in [
        json!({"id": "hp", "position": {"fraction": [0, 1]}, "tuning": {"C": 0}}),
        json!({"id": "hp", "position": {"fraction": [0, 0]}, "tuning": {"D": 0, "C": 0, "B": 0, "E": 0, "F": 0, "G": 0, "A": 0}}),
        json!({"id": "hp", "position": {"fraction": [0, 1], "graceIndex": 0}, "tuning": {"D": 0, "C": 0, "B": 0, "E": 0, "F": 0, "G": 0, "A": 0}}),
    ] {
        let mut input = document();
        input["parts"][0]["measures"][0]["_x"]["viritura"]["harpPedals"] = json!([replacement]);
        assert!(parse_mnx(&input.to_string()).is_err());
    }
    let mut input = document();
    let setting = input["parts"][0]["measures"][0]["_x"]["viritura"]["harpPedals"][0].clone();
    input["parts"][0]["measures"][0]["_x"]["viritura"]["harpPedals"] =
        json!([setting.clone(), setting]);
    assert!(parse_mnx(&input.to_string()).is_err());
    let mut input = document();
    input["parts"][0]["measures"][0]["_x"]["viritura"]["harpPedals"][0]["staff"] = json!(3);
    assert!(parse_mnx(&input.to_string()).is_err());
    let mut input = document();
    let measure = input["parts"][0]["measures"][0].clone();
    input["parts"][0]["measures"] = json!([measure.clone(), measure]);
    input["global"]["measures"] = json!([{"time": {"count": 4, "unit": 4}}, {}]);
    assert!(parse_mnx(&input.to_string()).is_err());
}

#[test]
fn harp_pedal_changes_are_not_hidden_inside_collapsed_rest_ranges() {
    let mut input = document();
    input["parts"][0]["staves"] = json!(1);
    let mut marked = input["parts"][0]["measures"][0].clone();
    marked["sequences"] = json!([{"content": [{"duration": {"base": "whole"}, "rest": {}}]}]);
    let mut unmarked = marked.clone();
    unmarked.as_object_mut().unwrap().remove("_x");
    input["parts"][0]["measures"] = json!([
        unmarked.clone(),
        unmarked.clone(),
        marked,
        unmarked.clone(),
        unmarked
    ]);
    input["global"]["measures"] = json!([{"time": {"count": 4, "unit": 4}}, {}, {}, {}, {}]);
    let score = parse_mnx(&input.to_string()).unwrap();
    let resolved = crate::layout::resolve::resolve_measures(&score, 0);
    assert_eq!(
        crate::layout::resolve::detect_multimeasure_rest_groups(&resolved),
        vec![(0, 2), (3, 2)]
    );
}

fn grand_staff_gap_sp(document: &Value) -> f64 {
    use crate::model::score::BarNumberPlacement;
    let document = mnx_document(document);
    let score = parse_mnx(&document.to_string()).unwrap();
    let mut config = LayoutConfig {
        page_width: Some(1200.0),
        page_height: 2000.0,
        ..LayoutConfig::default()
    };
    // Multiple bar-number locations make staff placement measure each lower
    // staff's rendered ink, which is where lane markings were double-counted.
    config.bar_numbers.placements = Some(vec![
        BarNumberPlacement::AboveSystem,
        BarNumberPlacement::BelowSystem,
    ]);
    let dl = crate::layout::layout_with_mnx_scores(&score, &config, 0);
    let mut tops: Vec<f64> = dl.measure_bounds.iter().map(|bounds| bounds.y).collect();
    tops.sort_by(f64::total_cmp);
    tops.dedup_by(|a, b| (*a - *b).abs() < 0.01);
    assert_eq!(tops.len(), 2, "expected one two-staff system: {tops:?}");
    (tops[1] - tops[0]) / config.sp - 4.0
}

#[test]
fn pedal_markings_in_grand_staff_lane_do_not_widen_staff_gap() {
    let mut plain = document();
    plain["parts"][0]["measures"][0]
        .as_object_mut()
        .unwrap()
        .remove("_x");
    let without_pedals = grand_staff_gap_sp(&plain);
    for display in [None, Some("names"), Some("changes")] {
        let mut input = document();
        if let Some(display) = display {
            input["parts"][0]["measures"][0]["_x"]["viritura"]["harpPedals"][0]["display"] =
                json!(display);
        }
        let with_pedals = grand_staff_gap_sp(&input);
        assert!(
            (with_pedals - without_pedals).abs() < 0.01,
            "pedal {display:?} widened the grand staff: {with_pedals} sp vs {without_pedals} sp"
        );
    }
}

#[test]
fn between_dynamic_needs_no_more_room_than_below_dynamic() {
    let gap_for = |placement: &str| {
        let mut doc = document();
        let measure = &mut doc["parts"][0]["measures"][0];
        measure.as_object_mut().unwrap().remove("_x");
        measure["dynamics"] = json!([{
            "type": "immediate", "value": "p",
            "position": {"fraction": [0, 1]}, "placement": placement
        }]);
        grand_staff_gap_sp(&doc)
    };
    let between = gap_for("between");
    let below = gap_for("below");
    assert!(
        between <= below + 0.01,
        "between lane {between} sp exceeds below placement {below} sp"
    );
}

fn mnx_document(input: &Value) -> Value {
    let mut mnx_input = input.clone();
    mnx_input["layouts"] = json!([{"id": "harp-layout", "content": [
        {"type": "staff", "sources": [{"part": "harp", "staff": 1}]},
        {"type": "staff", "sources": [{"part": "harp", "staff": 2}]}
    ]}]);
    mnx_input["scores"] = json!([{"name": "Harp", "layout": "harp-layout"}]);
    mnx_input
}

fn layout_variants(input: &Value, config: &LayoutConfig) -> Vec<crate::render::DisplayList> {
    let score = parse_mnx(&input.to_string()).unwrap();
    let mnx_input = mnx_document(input);
    let mnx_score = parse_mnx(&mnx_input.to_string()).unwrap();
    let mut explicit_input = mnx_input.clone();
    explicit_input["global"]["measures"][0]["id"] = json!("m1");
    explicit_input["scores"][0]["pages"] = json!([{"systems": [{"measure": "m1"}]}]);
    let explicit_score = parse_mnx(&explicit_input.to_string()).unwrap();
    vec![
        layout_score(&score, 0, config),
        crate::layout::layout_full_score(&score, config),
        crate::layout::layout_with_mnx_scores(&mnx_score, config, 0),
        crate::layout::layout_with_mnx_scores(&explicit_score, config, 0),
    ]
}

fn bounds<'a>(dl: &'a crate::render::DisplayList, id: &str) -> &'a crate::render::BoundingBox {
    &dl.element_bboxes
        .iter()
        .find(|b| b.element_id == id)
        .unwrap()
        .bbox
}

#[test]
fn harp_diagrams_dodge_only_immediate_glyph_dynamics_in_the_same_effective_lane() {
    let config = LayoutConfig {
        min_note_spacing: 24.0,
        ..LayoutConfig::default()
    };
    for (pedal, dynamic, pedal_staff, dynamic_staff, dodge) in [
        ("auto", "auto", 2, 1, true),
        ("between", "between", 1, 2, true),
        ("above", "above", 1, 1, true),
        ("below", "below", 2, 2, true),
        ("auto", "between", 2, 1, true),
        ("between", "below", 1, 1, false),
        ("above", "below", 1, 1, false),
    ] {
        let mut input = document();
        let setting = &mut input["parts"][0]["measures"][0]["_x"]["viritura"]["harpPedals"][0];
        setting["placement"] = json!(pedal);
        setting["staff"] = json!(pedal_staff);
        let before = layout_variants(&input, &config);
        input["parts"][0]["measures"][0]["dynamics"] = json!([{
            "id": "d", "type": "immediate", "value": "ff",
            "position": {"fraction": [0, 2]}, "placement": dynamic, "staff": dynamic_staff
        }]);
        for (original, dl) in before.iter().zip(layout_variants(&input, &config)) {
            let hp = bounds(&dl, "harpPedal/hp");
            let dynamic = bounds(&dl, "p0/m0/dynd");
            if dodge {
                assert!(
                    hp.x >= dynamic.x + dynamic.width + 0.5 * config.sp - 0.01,
                    "{pedal}/{dynamic_staff}: diagram must clear dynamic horizontally"
                );
            } else {
                assert!((hp.x - bounds(original, "harpPedal/hp").x).abs() < 1e-6);
            }
        }
    }
}

#[test]
fn harp_diagrams_do_not_dodge_hairpins_text_affixes_or_other_beats() {
    let config = LayoutConfig {
        min_note_spacing: 24.0,
        ..LayoutConfig::default()
    };
    let baseline = layout_variants(&document(), &config);
    for dynamic in [
        json!({"id": "d", "type": "immediate", "value": "p", "position": {"fraction": [0, 1]}, "prefix": "subito"}),
        json!({"id": "d", "type": "immediate", "value": "p", "position": {"fraction": [0, 1]}, "suffix": "dolce"}),
        json!({"id": "d", "type": "immediate", "value": "p", "position": {"fraction": [1, 2]}}),
        json!({"id": "d", "type": "gradual", "value": "p", "position": {"fraction": [0, 1]}, "end": {"measure": "m1", "position": {"fraction": [1, 2]}}, "wedgeType": "increasing"}),
    ] {
        let mut input = document();
        input["global"]["measures"][0]["id"] = json!("m1");
        input["parts"][0]["measures"][0]["dynamics"] = json!([dynamic]);
        for (original, dl) in baseline.iter().zip(layout_variants(&input, &config)) {
            assert!(
                (bounds(&dl, "harpPedal/hp").x - bounds(original, "harpPedal/hp").x).abs() < 1e-6
            );
        }
    }
}

#[test]
fn harp_diagram_barline_overflow_moves_above_but_pinned_offsets_override_it() {
    let config = LayoutConfig {
        min_note_spacing: 24.0,
        ..LayoutConfig::default()
    };
    let mut input = document();
    let setting = &mut input["parts"][0]["measures"][0]["_x"]["viritura"]["harpPedals"][0];
    setting["position"] = json!({"fraction": [1, 1]});
    setting["staff"] = json!(1);
    let automatic = layout_variants(&input, &config);
    input["parts"][0]["measures"][0]["_x"]["viritura"]["harpPedals"][0]["avoidCollisions"] =
        json!(false);
    input["parts"][0]["measures"][0]["_x"]["viritura"]["harpPedals"][0]["manualOffset"] =
        json!([0.5, -0.25]);
    for (auto, pinned) in automatic.iter().zip(layout_variants(&input, &config)) {
        let staff_top = auto
            .measure_bounds
            .iter()
            .map(|b| b.y)
            .fold(f64::INFINITY, f64::min);
        let hp = bounds(auto, "harpPedal/hp");
        assert!(
            hp.y + hp.height < staff_top,
            "overflow must move above the associated staff"
        );
        let manual = bounds(&pinned, "harpPedal/hp");
        assert!(manual.y > staff_top + 4.0 * config.sp);
        assert!((manual.x - hp.x - 0.5 * config.sp).abs() < 1e-6);
    }
}

#[test]
fn harp_diagram_that_only_overflows_after_dynamic_dodge_returns_to_its_anchor_above() {
    let config = LayoutConfig {
        min_note_spacing: 24.0,
        ..LayoutConfig::default()
    };
    let mut input = document();
    let setting = &mut input["parts"][0]["measures"][0]["_x"]["viritura"]["harpPedals"][0];
    setting["staff"] = json!(1);
    setting["position"] = json!({"fraction": [1, 2]});
    let baseline = layout_variants(&input, &config);
    input["parts"][0]["measures"][0]["dynamics"] = json!([{
        "id": "d", "type": "immediate", "value": "ffffff",
        "position": {"fraction": [1, 2]}, "placement": "between", "staff": 2,
        "_x": {"viritura": {"manualOffset": [20, 0]}}
    }]);
    // Put the dynamic's ink just inside the barline, so clearing it would
    // leave too little room for the full diagram.
    for (index, (original, dl)) in baseline
        .iter()
        .zip(layout_variants(&input, &config))
        .enumerate()
    {
        let hp = bounds(original, "harpPedal/hp");
        assert!(hp.y > original.measure_bounds[0].y);
        let right = original.measure_bounds[0].x + original.measure_bounds[0].width;
        let dynamic = bounds(&dl, "p0/m0/dynd").clone();
        let offset = (right - dynamic.width - 0.25 * config.sp - dynamic.x) / config.sp + 20.0;
        let mut adjusted = input.clone();
        adjusted["parts"][0]["measures"][0]["dynamics"][0]["_x"]["viritura"]["manualOffset"] =
            json!([offset, 0]);
        let variants = layout_variants(&adjusted, &config);
        let placed = bounds(&variants[index], "harpPedal/hp");
        assert!(placed.y + placed.height < variants[index].measure_bounds[0].y);
        assert!((placed.x - hp.x).abs() < 1e-6);
    }
}

#[test]
fn harp_diagrams_recompute_across_retained_staff_layers_when_a_peer_dynamic_changes() {
    let config = LayoutConfig {
        min_note_spacing: 24.0,
        ..LayoutConfig::default()
    };
    let mut input = mnx_document(&document());
    let mut cache = crate::layout::cache::LayoutCache::new();
    for value in [None, Some("p"), Some("ff"), None] {
        input["parts"][0]["measures"][0]["dynamics"] = value.map_or_else(
            || json!([]),
            |value| {
                json!([{
                    "id": "d", "type": "immediate", "value": value,
                    "position": {"fraction": [0, 1]}, "staff": 1
                }])
            },
        );
        let score = parse_mnx(&input.to_string()).unwrap();
        cache.set_pending_dirty_range(Some((0, 0)));
        let cold = crate::layout::layout_with_mnx_scores(&score, &config, 0);
        for _ in 0..2 {
            let warm =
                crate::layout::layout_with_mnx_scores_cached(&score, &config, 0, Some(&mut cache));
            assert_eq!(
                cold.to_binary()
                    .iter()
                    .map(|v| v.to_bits())
                    .collect::<Vec<_>>(),
                warm.to_binary()
                    .iter()
                    .map(|v| v.to_bits())
                    .collect::<Vec<_>>(),
                "retained rendering must match fresh rendering for {value:?}",
            );
        }
    }
}

#[test]
fn harp_diagram_barline_fallback_uses_its_full_width_and_allows_an_exact_fit() {
    let config = LayoutConfig {
        min_note_spacing: 24.0,
        ..LayoutConfig::default()
    };
    let mut input = document();
    input["parts"][0]["measures"][0]["_x"]["viritura"]["harpPedals"][0]["staff"] = json!(1);
    for (index, original) in layout_variants(&input, &config).iter().enumerate() {
        let hp = bounds(original, "harpPedal/hp");
        let right = original.measure_bounds[0].x + original.measure_bounds[0].width;
        let exact_offset = (right - hp.x - hp.width) / config.sp;
        for (extra, above) in [(0.0, false), (0.01, true)] {
            let mut adjusted = input.clone();
            adjusted["parts"][0]["measures"][0]["_x"]["viritura"]["harpPedals"][0]
                ["manualOffset"] = json!([exact_offset + extra, 0]);
            let dl = &layout_variants(&adjusted, &config)[index];
            let hp = bounds(dl, "harpPedal/hp");
            let staff_top = dl.measure_bounds[0].y;
            assert_eq!(hp.y + hp.height < staff_top, above, "overflow by {extra}sp");
        }
    }
}
