// Auto-generated from tests.rs — test_repeats
// 12 test(s)

use super::test_helpers::*;
use crate::layout::config::LayoutConfig;
use crate::layout::measure::*;
use crate::layout::resolve::*;
use crate::layout::{
    layout_full_score, layout_score, layout_with_mnx_scores, layout_with_mnx_scores_cached,
};
use crate::parse::parse_mnx;
use crate::render::smufl::smufl;
use crate::render::*;
use std::collections::HashSet;

fn volta_test_score() -> crate::model::Score {
    let upper = serde_json::json!({
        "staff": 1,
        "content": (0..4).map(|_| serde_json::json!({
            "duration": {"base": "quarter"},
            "notes": (["C", "E", "G", "B"].map(|step| serde_json::json!({
                "pitch": {"step": step, "octave": 5}
            })))
        })).collect::<Vec<_>>()
    });
    let lower = serde_json::json!({
        "staff": 2,
        "content": (0..4).map(|_| serde_json::json!({
            "duration": {"base": "quarter"},
            "notes": [{"pitch": {"step": "C", "octave": 3}}]
        })).collect::<Vec<_>>()
    });
    let mut measures = vec![serde_json::json!({"sequences": [upper, lower]}); 24];
    measures[0]["clefs"] = serde_json::json!([
        {"staff": 1, "clef": {"sign": "G", "staffPosition": -2}},
        {"staff": 2, "clef": {"sign": "F", "staffPosition": 2}}
    ]);
    let mut global = (0..24)
        .map(|index| serde_json::json!({"id": format!("m{index}")}))
        .collect::<Vec<_>>();
    global[0]["time"] = serde_json::json!({"count": 4, "unit": 4});
    global[0]["repeatStart"] = serde_json::json!({});
    global[1]["ending"] = serde_json::json!({"duration": 12, "numbers": [1]});
    global[12]["repeatEnd"] = serde_json::json!({});
    global[13]["ending"] = serde_json::json!({"duration": 1, "numbers": [2], "open": true});
    let json = serde_json::json!({
        "mnx": {"version": 1},
        "global": {"measures": global},
        "parts": [{"id": "piano", "name": "Piano", "staves": 2, "measures": measures}],
        "layouts": [{"id": "piano-layout", "content": [
            {"type": "staff", "sources": [{"part": "piano", "staff": 1}]},
            {"type": "staff", "sources": [{"part": "piano", "staff": 2}]}
        ]}],
        "scores": [{"name": "Piano", "layout": "piano-layout"}]
    });
    let mut score = parse_mnx(&json.to_string()).unwrap();
    crate::reconcile::reconcile_score(&mut score);
    score
}

fn volta_commands(display: &DisplayList) -> Vec<&RenderCommand> {
    let id = crate::layout::element_id::volta(1);
    display
        .element_ids
        .iter()
        .enumerate()
        .filter_map(|(index, owner)| {
            (owner.as_deref() == Some(id.as_str())).then_some(&display.commands[index])
        })
        .collect()
}

fn assert_volta_start_columns(display: &DisplayList, start: usize, end: usize, sp: f64) {
    let id = crate::layout::element_id::volta(start);
    for fragment in display
        .element_bboxes
        .iter()
        .filter(|bbox| bbox.element_id == id)
    {
        let first = display
            .measure_bounds
            .iter()
            .filter(|bound| {
                bound.staff_index == 0
                    && (start..=end).contains(&bound.index)
                    && bound.y > fragment.bbox.y
            })
            .min_by(|a, b| a.y.total_cmp(&b.y).then(a.index.cmp(&b.index)))
            .expect("ending fragment has a staff");
        let system_first = display
            .measure_bounds
            .iter()
            .filter(|bound| bound.staff_index == 0 && bound.system_index == first.system_index)
            .min_by_key(|bound| bound.index)
            .unwrap();
        let expected = if first.index == system_first.index {
            assert!(first.prefix_width > 0.0, "system must have a clef prefix");
            first.x + first.prefix_width
        } else {
            first.x
        };
        let actual = fragment.bbox.x + 0.08 * sp;
        assert!(
            (actual - expected).abs() < 1e-6,
            "ending at bar {} should start at {expected}, got {}",
            first.index,
            actual
        );
    }
}

#[test]
fn test_volta_system_start_uses_beat_one_with_notes_and_centered_rests() {
    for resting in [false, true] {
        let mut score = if resting {
            resting_volta_test_score()
        } else {
            volta_test_score()
        };
        let mut ending = score.global.measures[1].ending.take().unwrap();
        ending.duration = 13;
        score.global.measures[0].ending = Some(ending);
        score.global.measures[0].key = Some(crate::model::KeySignature {
            fifths: -2,
            ..Default::default()
        });
        for authored in [false, true] {
            if authored {
                score.scores[0].pages = vec![crate::model::layout::PageDefinition {
                    layout: None,
                    systems: (0..24)
                        .step_by(4)
                        .map(|index| crate::model::layout::SystemDefinition {
                            measure: score.global.measures[index].id.clone().unwrap(),
                            layout: None,
                            staff_changes: Vec::new(),
                        })
                        .collect(),
                }];
            }
            let config = LayoutConfig {
                page_width: Some(500.0),
                multimeasure_rests: resting,
                ..LayoutConfig::default()
            };
            let mut cache = crate::layout::cache::LayoutCache::new();
            for display in [
                layout_score(&score, 0, &config),
                layout_full_score(&score, &config),
                layout_with_mnx_scores(&score, &config, 0),
                layout_with_mnx_scores_cached(&score, &config, 0, Some(&mut cache)),
                layout_with_mnx_scores_cached(&score, &config, 0, Some(&mut cache)),
            ] {
                assert!(display
                    .element_bboxes
                    .iter()
                    .any(|bbox| bbox.element_id == crate::layout::element_id::volta(0)));
                assert_volta_start_columns(&display, 0, 12, config.sp);
            }
        }
    }
}

fn resting_volta_test_score() -> crate::model::Score {
    let mut score = volta_test_score();
    let rest = minimal_spacing_score(
        r#"[{"measures":[{"sequences":[{"content":[{"duration":{"base":"whole"},"rest":{}}]}]}]}]"#,
    );
    for measure in &mut score.parts[0].measures {
        for sequence in &mut measure.sequences {
            sequence.content = rest.parts[0].measures[0].sequences[0].content.clone();
        }
    }
    score
}

fn volta_scope_score(start: usize, duration: usize, marked_measure: usize) -> crate::model::Score {
    let rest = serde_json::json!({
        "sequences": [{"content": [{"duration": {"base": "whole"}, "rest": {}}]}]
    });
    let mut global = (0..12)
        .map(|index| serde_json::json!({"id": format!("m{index}")}))
        .collect::<Vec<_>>();
    global[0]["time"] = serde_json::json!({"count": 4, "unit": 4});
    global[start]["ending"] = serde_json::json!({"duration": duration, "numbers": [1]});
    let parts = (0..4)
        .map(|part| {
            let mut measures = vec![rest.clone(); 12];
            measures[0]["clefs"] =
                serde_json::json!([{"clef": {"sign": "G", "staffPosition": -2}}]);
            if part == 0 {
                measures[marked_measure]["sequences"] = serde_json::json!([{"content": [
                    {"duration": {"base": "quarter"}, "notes": [{"pitch": {"step": "C", "octave": 6}}],
                     "markings": {"accent": {}}},
                    {"duration": {"base": "half", "dots": 1}, "rest": {}}
                ]}]);
            }
            serde_json::json!({"id": format!("p{part}"), "measures": measures})
        })
        .collect::<Vec<_>>();
    let staff =
        |part| serde_json::json!({"type": "staff", "sources": [{"part": format!("p{part}")}]});
    let json = serde_json::json!({
        "mnx": {"version": 1},
        "global": {"measures": global},
        "parts": parts,
        "layouts": [{"id": "full", "content": [
            {"type": "group", "symbol": "bracket", "content": [staff(0), staff(1)]},
            {"type": "group", "symbol": "bracket", "content": [staff(2), staff(3)]}
        ]}],
        "scores": [{"name": "Score", "layout": "full"}]
    });
    let mut score = parse_mnx(&json.to_string()).unwrap();
    crate::reconcile::reconcile_score(&mut score);
    score
}

fn assert_default_volta_placement(
    display: &DisplayList,
    measure: usize,
    staff_indices: &[usize],
    sp: f64,
) {
    let id = crate::layout::element_id::volta(measure);
    let brackets: Vec<_> = display
        .element_bboxes
        .iter()
        .filter(|bbox| bbox.element_id == id)
        .collect();
    assert_eq!(brackets.len(), staff_indices.len());
    for &staff_index in staff_indices {
        let staff = display
            .measure_bounds
            .iter()
            .find(|bound| bound.index == measure && bound.staff_index == staff_index)
            .unwrap();
        let expected_y = staff.y - 2.38 * sp;
        assert!(
            brackets
                .iter()
                .any(|bracket| (bracket.bbox.y - expected_y).abs() < 1e-6),
            "ending for measure {measure} must remain above staff {staff_index} at {expected_y}; got {:?}",
            brackets.iter().map(|bracket| bracket.bbox.y).collect::<Vec<_>>()
        );
    }
}

#[test]
fn test_volta_does_not_follow_articulations_from_earlier_systems() {
    let mut score = volta_scope_score(8, 1, 0);
    let config = LayoutConfig {
        sp: 10.0,
        page_width: Some(400.0),
        page_height: 45.0,
        page_margin_top: 4.0,
        page_margin_bottom: 4.0,
        ..LayoutConfig::default()
    };
    assert_default_volta_placement(&layout_score(&score, 0, &config), 8, &[0], config.sp);
    let mut grand_staff_score = score.clone();
    grand_staff_score.parts[0].staves = 2;
    assert_default_volta_placement(
        &layout_score(&grand_staff_score, 0, &config),
        8,
        &[0],
        config.sp,
    );
    assert_default_volta_placement(&layout_full_score(&score, &config), 8, &[0], config.sp);
    assert_default_volta_placement(
        &layout_with_mnx_scores(&score, &config, 0),
        8,
        &[0, 2],
        config.sp,
    );

    score.scores[0].pages = vec![crate::model::layout::PageDefinition {
        layout: None,
        systems: [0, 4, 8]
            .into_iter()
            .map(|index| crate::model::layout::SystemDefinition {
                measure: score.global.measures[index].id.clone().unwrap(),
                layout: None,
                staff_changes: Vec::new(),
            })
            .collect(),
    }];
    assert_default_volta_placement(
        &layout_with_mnx_scores(&score, &config, 0),
        8,
        &[0, 2],
        config.sp,
    );
}

#[test]
fn test_volta_horizon_clearance_is_scoped_to_its_staff() {
    let score = volta_scope_score(1, 8, 2);
    for horizon_chunk_width in [None, Some(200.0)] {
        let config = LayoutConfig {
            sp: 10.0,
            horizon_chunk_width,
            ..LayoutConfig::default()
        };
        let display = layout_with_mnx_scores(&score, &config, 0);
        let id = crate::layout::element_id::volta(1);
        let brackets: Vec<_> = display
            .element_bboxes
            .iter()
            .filter(|bbox| bbox.element_id == id)
            .collect();
        assert_eq!(brackets.len(), 2);
        let lower_staff = display
            .measure_bounds
            .iter()
            .find(|bound| bound.index == 1 && bound.staff_index == 2)
            .unwrap();
        assert!(
            brackets
                .iter()
                .any(|bracket| (bracket.bbox.y - (lower_staff.y - 2.38 * config.sp)).abs() < 1e-6),
            "the lower staff's ending must not follow the upper staff's articulation"
        );
        let articulation = display
            .element_shapes
            .iter()
            .find(|shape| {
                shape.kind == ElementKind::Articulation && shape.element_id.starts_with("p0/m2/")
            })
            .and_then(|shape| shape.bbox(&display.commands))
            .unwrap();
        assert!(
            brackets
                .iter()
                .any(|bracket| bracket.bbox.y + 2.8 * config.sp <= articulation.y + 1e-6),
            "the upper staff's ending at {:?} must clear its articulation at {}",
            brackets
                .iter()
                .map(|bracket| bracket.bbox.y)
                .collect::<Vec<_>>(),
            articulation.y
        );
    }
}

#[test]
fn test_volta_clears_cross_staff_articulations_on_the_top_staff() {
    let mut score = volta_scope_score(8, 1, 8);
    score.parts[0].staves = 2;
    let sequence = &mut score.parts[0].measures[8].sequences[0];
    sequence.staff = Some(2);
    let crate::model::SequenceContent::Event(event) = &mut sequence.content[0] else {
        panic!("fixture contains a note event");
    };
    event.staff = Some(1);
    let config = LayoutConfig {
        sp: 10.0,
        page_width: Some(400.0),
        page_height: 45.0,
        page_margin_top: 4.0,
        page_margin_bottom: 4.0,
        ..LayoutConfig::default()
    };
    for display in [
        layout_score(&score, 0, &config),
        layout_full_score(&score, &config),
    ] {
        let bracket = display
            .element_bboxes
            .iter()
            .find(|bbox| bbox.element_id == crate::layout::element_id::volta(8))
            .unwrap();
        let articulation = display
            .element_shapes
            .iter()
            .find(|shape| {
                shape.kind == ElementKind::Articulation && shape.element_id.starts_with("p0/m8/")
            })
            .and_then(|shape| shape.bbox(&display.commands))
            .unwrap();
        assert!(
            bracket.bbox.y + 2.8 * config.sp <= articulation.y + 1e-6,
            "ending at {} must clear the cross-staff articulation at {}",
            bracket.bbox.y,
            articulation.y
        );
    }
}

#[test]
fn test_volta_horizon_clears_cross_staff_articulations() {
    let mut score = volta_test_score();
    let marked_score = volta_scope_score(1, 8, 2);
    let mut marked = marked_score.parts[0].measures[2].sequences[0].content[0].clone();
    let crate::model::SequenceContent::Event(event) = &mut marked else {
        panic!("fixture contains a note event");
    };
    event.staff = Some(1);
    event.notes.as_mut().unwrap()[0].pitch.octave = 7;
    score.parts[0].measures[2].sequences[1].content[0] = marked;
    let config = LayoutConfig {
        sp: 10.0,
        horizon_chunk_width: Some(200.0),
        ..LayoutConfig::default()
    };
    let display = layout_with_mnx_scores(&score, &config, 0);
    let bracket = display
        .element_bboxes
        .iter()
        .find(|bbox| bbox.element_id == crate::layout::element_id::volta(1))
        .unwrap();
    let articulation = display
        .element_shapes
        .iter()
        .find(|shape| {
            shape.kind == ElementKind::Articulation && shape.element_id.starts_with("p0/m2/")
        })
        .and_then(|shape| shape.bbox(&display.commands))
        .unwrap();
    assert!(
        bracket.bbox.y + 2.8 * config.sp <= articulation.y + 1e-6,
        "ending at {} must clear the cross-staff articulation at {}",
        bracket.bbox.y,
        articulation.y
    );
}

#[test]
fn test_volta_horizon_patch_keeps_clearance_from_retained_chunks() {
    let mut score = volta_scope_score(1, 8, 2);
    let config = LayoutConfig {
        sp: 10.0,
        horizon_chunk_width: Some(200.0),
        ..LayoutConfig::default()
    };
    let mut cache = crate::layout::cache::LayoutCache::new();
    cache.set_patch_frame_enabled(true);
    let _ = layout_with_mnx_scores_cached(&score, &config, 0, Some(&mut cache));
    let seed = cache.take_pending_patch().expect("seed emits a patch");
    let (_, segments) = super::test_patch_frame::reconstruct(&seed, &[]);
    let marked_chunk = segments
        .iter()
        .position(|segment| {
            segment
                .measure_bounds
                .iter()
                .any(|bound| bound.index == 2 && bound.staff_index == 0)
        })
        .expect("one chunk contains the marked measure");

    let crate::model::SequenceContent::Event(event) =
        &mut score.parts[3].measures[11].sequences[0].content[0]
    else {
        panic!("fixture contains a rest event");
    };
    event.rest.as_mut().unwrap().staff_position = Some(1);
    cache.set_pending_dirty_region(Some(
        crate::layout::cache::DirtyRegion::local_part_measures(
            11,
            11,
            vec![false, false, false, true],
        ),
    ));
    let expected = layout_with_mnx_scores_cached(&score, &config, 0, None);
    let _ = layout_with_mnx_scores_cached(&score, &config, 0, Some(&mut cache));
    let patch = cache.take_pending_patch().expect("edit emits a patch");
    assert!(
        patch.placements.iter().any(|placement| matches!(
            placement,
            crate::layout::cache::SystemPlacement::Reuse { prev_index, .. }
                if *prev_index == marked_chunk
        )),
        "the chunk with the articulation must be retained"
    );
    let (actual, _) = super::test_patch_frame::reconstruct(&patch, &segments);
    let id = crate::layout::element_id::volta(1);
    let brackets = |display: &DisplayList| {
        display
            .element_bboxes
            .iter()
            .filter(|bbox| bbox.element_id == id)
            .map(|bbox| bbox.bbox.y)
            .collect::<Vec<_>>()
    };
    let expected_y = brackets(&expected);
    let actual_y = brackets(&actual);
    assert_eq!(expected_y.len(), 2);
    assert_eq!(actual_y.len(), expected_y.len());
    for (actual, expected) in actual_y.iter().zip(&expected_y) {
        assert!(
            (actual - expected).abs() < 1e-6,
            "patch ending is at {actual}, but a fresh layout places it at {expected}"
        );
    }
}

#[test]
fn test_volta_paged_ending_closes_only_in_its_final_measure() {
    let score = volta_test_score();
    let config = LayoutConfig {
        page_width: Some(500.0),
        ..LayoutConfig::default()
    };
    for display in [
        layout_score(&score, 0, &config),
        layout_full_score(&score, &config),
        layout_with_mnx_scores(&score, &config, 0),
    ] {
        assert_volta_start_columns(&display, 1, 12, config.sp);
        let systems: HashSet<_> = display
            .measure_bounds
            .iter()
            .filter(|bound| bound.staff_index == 0 && (1..=12).contains(&bound.index))
            .map(|bound| bound.system_index)
            .collect();
        assert!(systems.len() >= 3, "fixture must cross multiple systems");
        let id = crate::layout::element_id::volta(1);
        let fragments: Vec<_> = display
            .element_bboxes
            .iter()
            .filter(|bbox| bbox.element_id == id)
            .collect();
        assert_eq!(
            fragments.len(),
            systems.len(),
            "each system needs a selectable continuation"
        );
        let commands = volta_commands(&display);
        assert_eq!(
            commands
                .iter()
                .filter(|command| matches!(command,
                    RenderCommand::DrawText { text, .. } if text == "1."
                ))
                .count(),
            1,
            "only the first fragment has a number"
        );
        let hooks: Vec<_> = commands
            .iter()
            .filter_map(|command| match command {
                RenderCommand::DrawLine { x1, x2, y1, y2, .. }
                    if (x1 - x2).abs() < 1e-9 && (y1 - y2).abs() > 1e-9 =>
                {
                    Some(*x1)
                }
                _ => None,
            })
            .collect();
        assert_eq!(
            hooks.len(),
            2,
            "system seams must not close or restart the ending"
        );
        let closing_bar = display
            .measure_bounds
            .iter()
            .find(|bound| bound.index == 12 && bound.staff_index == 0)
            .unwrap();
        assert!(
            (hooks[1] - closing_bar.x - closing_bar.width + 0.5 * config.sp).abs() < 1e-9,
            "the closing hook must leave half a space before the next ending"
        );
    }
}

#[test]
fn test_volta_horizon_chunks_keep_one_continuous_bracket() {
    let score = volta_test_score();
    let config = LayoutConfig {
        horizon_chunk_width: Some(500.0),
        ..LayoutConfig::default()
    };
    let display = layout_with_mnx_scores(&score, &config, 0);
    let id = crate::layout::element_id::volta(1);
    assert_eq!(
        display
            .element_bboxes
            .iter()
            .filter(|bbox| bbox.element_id == id)
            .count(),
        1
    );
    let commands = volta_commands(&display);
    assert_eq!(
        commands
            .iter()
            .filter(|command| matches!(command,
                RenderCommand::DrawText { text, .. } if text == "1."
            ))
            .count(),
        1
    );
    let closing_bar = display
        .measure_bounds
        .iter()
        .find(|bound| bound.index == 12 && bound.staff_index == 0)
        .unwrap();
    assert!(
        commands.iter().any(|command| matches!(command,
            RenderCommand::DrawLine { x1, x2, y1, y2, .. }
                if (x1 - x2).abs() < 1e-9 && (y1 - y2).abs() > 1e-9
                && (x1 - closing_bar.x - closing_bar.width + 0.5 * config.sp).abs() < 1e-9
        )),
        "the continuous bracket must stop half a space before the adjoining ending"
    );
}

#[test]
fn test_volta_authored_galley_systems_keep_ending_continuations() {
    let mut score = volta_test_score();
    score.scores[0].pages = vec![crate::model::layout::PageDefinition {
        layout: None,
        systems: (0..24)
            .step_by(4)
            .map(|index| crate::model::layout::SystemDefinition {
                measure: score.global.measures[index].id.clone().unwrap(),
                layout: None,
                staff_changes: Vec::new(),
            })
            .collect(),
    }];
    for horizon_chunk_width in [None, Some(500.0)] {
        let config = LayoutConfig {
            horizon_chunk_width,
            ..LayoutConfig::default()
        };
        let display = layout_with_mnx_scores(&score, &config, 0);
        assert_volta_start_columns(&display, 1, 12, config.sp);
        let systems: HashSet<_> = display
            .measure_bounds
            .iter()
            .filter(|bound| bound.staff_index == 0 && (1..=12).contains(&bound.index))
            .map(|bound| bound.system_index)
            .collect();
        assert_eq!(
            systems.len(),
            4,
            "the fixture must honor the authored systems"
        );
        let id = crate::layout::element_id::volta(1);
        assert_eq!(
            display
                .element_bboxes
                .iter()
                .filter(|bbox| bbox.element_id == id)
                .count(),
            systems.len(),
            "authored galley systems must retain every ending fragment"
        );
        assert_eq!(
            volta_commands(&display)
                .iter()
                .filter(|command| matches!(command,
                    RenderCommand::DrawText { text, .. } if text == "1."
                ))
                .count(),
            1
        );
    }
}

#[test]
fn test_volta_collapsed_rest_ending_stops_before_adjoining_ending() {
    let score = resting_volta_test_score();
    let config = LayoutConfig {
        page_width: Some(500.0),
        multimeasure_rests: true,
        ..LayoutConfig::default()
    };
    let display = layout_score(&score, 0, &config);
    let closing_rest = display
        .measure_bounds
        .iter()
        .find(|bound| bound.index == 1 && bound.staff_index == 0)
        .unwrap();
    assert!(
        volta_commands(&display)
            .iter()
            .any(|command| matches!(command,
                RenderCommand::DrawLine { x1, x2, y1, y2, .. }
                    if (x1 - x2).abs() < 1e-9 && (y1 - y2).abs() > 1e-9
                    && (x1 - closing_rest.x - closing_rest.width + 0.5 * config.sp).abs() < 1e-9
            )),
        "a collapsed ending must close half a space before the adjoining ending"
    );
}

#[test]
fn test_volta_pulls_back_before_rehearsal_frame_after_collapsed_rests() {
    for open in [true, false] {
        for offset in [[0.0, 0.0], [-0.5, 0.0], [0.0, 8.0]] {
            let mut score = resting_volta_test_score();
            score.global.measures[12].repeat_end = None;
            score.global.measures[13].ending = None;
            let ending = score.global.measures[1].ending.as_mut().unwrap();
            ending.duration = 1;
            ending.numbers = vec![2];
            ending.open = Some(open);
            score.global.measures[7].extensions = Some(
                serde_json::from_value(serde_json::json!({"viritura": {
                    "rehearsalMark": {"text": [{"text": "I"}], "manualOffset": offset}
                }}))
                .unwrap(),
            );
            for page_width in [None, Some(800.0)] {
                let config = LayoutConfig {
                    page_width,
                    horizon_chunk_width: Some(300.0),
                    multimeasure_rests: true,
                    ..LayoutConfig::default()
                };
                let mut cache = crate::layout::cache::LayoutCache::new();
                for (path, display) in [
                    layout_with_mnx_scores(&score, &config, 0),
                    layout_with_mnx_scores_cached(&score, &config, 0, Some(&mut cache)),
                    layout_with_mnx_scores_cached(&score, &config, 0, Some(&mut cache)),
                ]
                .into_iter()
                .enumerate()
                {
                    let rest = display
                        .measure_bounds
                        .iter()
                        .find(|bound| bound.index == 1 && bound.staff_index == 0)
                        .unwrap();
                    assert!(
                        display.element_bboxes.iter().any(|bbox| bbox.element_id
                            == crate::layout::element_id::multimeasure_count(1)),
                        "missing MMR: path={path}, page_width={page_width:?}"
                    );
                    let mark = display
                        .element_bboxes
                        .iter()
                        .find(|bbox| bbox.element_id == crate::layout::element_id::rehearsal(7))
                        .unwrap();
                    let (right, top, bottom) = volta_commands(&display)
                        .iter()
                        .find_map(|command| match command {
                            RenderCommand::DrawLine {
                                x1,
                                x2,
                                y1,
                                y2,
                                width,
                                ..
                            } if x2 > x1 && (y1 - y2).abs() < 1e-9 => Some((
                                x2 + width * 0.5,
                                y1 - width * 0.5,
                                y1 + width * 0.5 + if open { 0.0 } else { 1.2 * config.sp },
                            )),
                            _ => None,
                        })
                        .unwrap();
                    if top < mark.bbox.y + mark.bbox.height && bottom > mark.bbox.y {
                        assert!(
                            mark.bbox.x - right >= 0.5 * config.sp - 0.01,
                            "ending ink must stop 0.5sp before rehearsal ink: right={right}, mark={:?}",
                            mark.bbox
                        );
                    } else {
                        let expected = rest.x + rest.width - if open { 0.0 } else { config.sp }
                            + 0.16 * config.sp;
                        assert!((right - expected).abs() < 0.01);
                    }
                }
                let mut edited = score.clone();
                edited.global.measures[7].extensions = Some(
                    serde_json::from_value(serde_json::json!({"viritura": {
                        "rehearsalMark": {"text": [{"text": "Wide I"}]}
                    }}))
                    .unwrap(),
                );
                cache.set_pending_dirty_region(Some(
                    crate::layout::cache::DirtyRegion::local_part_measures(7, 7, vec![true]),
                ));
                let warm = layout_with_mnx_scores_cached(&edited, &config, 0, Some(&mut cache));
                let cold = layout_with_mnx_scores(&edited, &config, 0);
                assert_eq!(
                    serde_json::to_value(volta_commands(&warm)).unwrap(),
                    serde_json::to_value(volta_commands(&cold)).unwrap(),
                    "editing the following mark must update retained ending extenders"
                );
            }
        }
    }
}

#[test]
fn test_volta_leaves_one_space_above_multimeasure_rest_counts() {
    use crate::layout::cache::LayoutCache;
    for count in [7, 12] {
        let mut score = resting_volta_test_score();
        let repeat_end = score.global.measures[12].repeat_end.take();
        let second_ending = score.global.measures[13].ending.take();
        score.global.measures[1].ending.as_mut().unwrap().duration = count;
        score.global.measures[count as usize].repeat_end = repeat_end;
        score.global.measures[count as usize + 1].ending = second_ending;
        for page_width in [None, Some(800.0)] {
            let config = LayoutConfig {
                sp: 10.0,
                page_width,
                multimeasure_rests: true,
                horizon_chunk_width: Some(300.0),
                ..LayoutConfig::default()
            };
            let mut cache = LayoutCache::new();
            for _ in 0..2 {
                let display = layout_with_mnx_scores_cached(&score, &config, 0, Some(&mut cache));
                let number = display
                    .element_bboxes
                    .iter()
                    .find(|bbox| {
                        bbox.element_id == crate::layout::element_id::multimeasure_count(1)
                    })
                    .expect("fixture must collapse the first ending into an MMR");
                let bottom = volta_commands(&display)
                    .iter()
                    .find_map(|command| match command {
                        RenderCommand::DrawLine { y1, y2, width, .. } if (y1 - y2).abs() < 1e-9 => {
                            Some(y1 + width * 0.5)
                        }
                        _ => None,
                    })
                    .unwrap();
                assert!(
                    number.bbox.y - bottom >= 1.5 * config.sp - 0.01,
                    "the larger ending label must raise the volta stroke above the MMR count: {:?} vs {bottom}",
                    number.bbox
                );
                let count_ink: Vec<_> = display
                    .commands
                    .iter()
                    .filter_map(|command| {
                        if let RenderCommand::DrawGlyph {
                            codepoint, x, y, ..
                        } = command
                        {
                            if (smufl::time_sig_digit(0)..=smufl::time_sig_digit(9))
                                .contains(codepoint)
                                && *x >= number.bbox.x - 0.01
                                && *x < number.bbox.x + number.bbox.width
                                && *y >= number.bbox.y
                                && *y <= number.bbox.y + number.bbox.height
                            {
                                return command.bbox();
                            }
                        }
                        None
                    })
                    .collect();
                assert!(
                    !count_ink.is_empty(),
                    "the count must be drawn as SMuFL digits"
                );
                for ink in count_ink {
                    assert!(
                        ink.y - bottom >= config.sp - 0.01,
                        "the actual MMR digit ink must clear the bracket by 1sp: {ink:?} vs {bottom}"
                    );
                }
                let second_id = crate::layout::element_id::volta(count as usize + 1);
                let first = display
                    .element_bboxes
                    .iter()
                    .find(|bbox| bbox.element_id == crate::layout::element_id::volta(1))
                    .unwrap();
                let second = display
                    .element_bboxes
                    .iter()
                    .find(|bbox| bbox.element_id == second_id)
                    .unwrap();
                if page_width.is_some() {
                    assert!(
                        first.bbox.y >= config.page_margin_top * config.sp - 0.01,
                        "MMR clearance must remain inside the printable top margin: {:?}",
                        first.bbox
                    );
                }
                let first_system = display
                    .measure_bounds
                    .iter()
                    .find(|bound| bound.index == 1)
                    .unwrap()
                    .system_index;
                let second_system = display
                    .measure_bounds
                    .iter()
                    .find(|bound| bound.index == count as usize + 1)
                    .unwrap()
                    .system_index;
                if first_system == second_system {
                    assert!(
                        (first.bbox.y - second.bbox.y).abs() < 0.01,
                        "adjoining ending brackets must share their elevated line"
                    );
                    assert!(
                        second.bbox.x > first.bbox.x + first.bbox.width,
                        "adjoining ending brackets must have a visible gap"
                    );
                }
            }
        }
    }
}

#[test]
fn test_volta_without_adjoining_ending_keeps_repeat_barline_alignment() {
    let mut score = volta_test_score();
    score.global.measures[13].ending = None;
    let config = LayoutConfig::default();
    let display = layout_score(&score, 0, &config);
    let closing = display
        .measure_bounds
        .iter()
        .find(|bound| bound.index == 12)
        .unwrap();
    assert!(volta_commands(&display).iter().any(|command| matches!(command,
        RenderCommand::DrawLine { x1, x2, y1, y2, .. } if (x1-x2).abs() < 1e-9 && (y1-y2).abs() > 1e-9
        && (x1-closing.x-closing.width).abs() < 1e-9
    )));
}

#[test]
fn test_volta_retention_updates_continuations_after_source_edits() {
    use super::test_patch_frame::reconstruct;
    use crate::layout::cache::{DirtyRegion, LayoutCache};
    use crate::layout::layout_with_mnx_scores_cached;

    for paged in [true, false] {
        let mut score = volta_test_score();
        let config = LayoutConfig {
            page_width: paged.then_some(500.0),
            horizon_chunk_width: (!paged).then_some(500.0),
            ..LayoutConfig::default()
        };
        let mut cache = LayoutCache::new();
        cache.set_patch_frame_enabled(true);
        layout_with_mnx_scores_cached(&score, &config, 0, Some(&mut cache));
        let seed = cache.take_pending_patch().unwrap();
        let (_, mut segments) = reconstruct(&seed, &[]);
        for (duration, open) in [(18, false), (6, true)] {
            let ending = score.global.measures[1].ending.as_mut().unwrap();
            ending.duration = duration;
            ending.open = Some(open);
            ending.color = Some("#663399".into());
            let expected = layout_with_mnx_scores(&score, &config, 0);
            cache.set_pending_dirty_region(Some(DirtyRegion::local_part_measures(
                1,
                1,
                vec![true],
            )));
            layout_with_mnx_scores_cached(&score, &config, 0, Some(&mut cache));
            let patch = cache.take_pending_patch().unwrap();
            let (actual, next) = reconstruct(&patch, &segments);
            assert_eq!(
                serde_json::to_value(volta_commands(&actual)).unwrap(),
                serde_json::to_value(volta_commands(&expected)).unwrap(),
                "retained continuations must follow the edited source ending"
            );
            let id = crate::layout::element_id::volta(1);
            assert_eq!(
                serde_json::to_value(
                    actual
                        .element_bboxes
                        .iter()
                        .filter(|bbox| bbox.element_id == id)
                        .collect::<Vec<_>>()
                )
                .unwrap(),
                serde_json::to_value(
                    expected
                        .element_bboxes
                        .iter()
                        .filter(|bbox| bbox.element_id == id)
                        .collect::<Vec<_>>()
                )
                .unwrap(),
                "retained continuation bounds must follow the source ending"
            );
            segments = next;
        }
    }
}

#[test]
fn test_paged_ending_edits_refresh_index_reused_system_extras() {
    use crate::layout::cache::{DirtyRegion, LayoutCache};
    use crate::model::SequenceContent;

    let mut score = volta_test_score();
    let config = LayoutConfig {
        page_width: Some(500.0),
        ..LayoutConfig::default()
    };
    let bits = |list: &DisplayList| {
        list.to_binary()
            .iter()
            .map(|value| value.to_bits())
            .collect::<Vec<_>>()
    };
    let mut cache = LayoutCache::new();
    cache.set_system_layout_reuse_enabled(true);
    let seed = layout_with_mnx_scores_cached(&score, &config, 0, Some(&mut cache));
    let ending_systems: HashSet<_> = seed
        .measure_bounds
        .iter()
        .filter(|bound| (1..=12).contains(&bound.index))
        .map(|bound| bound.system_index)
        .collect();
    assert!(
        ending_systems.len() >= 2,
        "the first ending must span into later systems"
    );

    // A pitch edit in the ending's first bar leaves the later systems the
    // bracket continues into clean, so their extras come from the index.
    let SequenceContent::Event(event) = &mut score.parts[0].measures[1].sequences[0].content[0]
    else {
        panic!()
    };
    event.notes.as_mut().unwrap()[0].pitch.step = "D".to_string();
    cache.set_pending_dirty_region(Some(DirtyRegion::local_part_measures(1, 1, vec![true])));
    let actual = layout_with_mnx_scores_cached(&score, &config, 0, Some(&mut cache));
    assert_eq!(
        bits(&actual),
        bits(&layout_with_mnx_scores(&score, &config, 0)),
        "pitch edit under a spanning ending"
    );
    assert!(
        cache.system_extras_reuse_hits() > 0,
        "clean systems the ending spans into must reuse their extras"
    );

    // Changing the span moves the bracket in clean systems; the score-wide
    // ending salt must send them back through the content-hash signature.
    let mut previous_end = 12;
    for (duration, open) in [(18, false), (6, true), (12, true), (2, false)] {
        let ending = score.global.measures[1].ending.as_mut().unwrap();
        ending.duration = duration;
        ending.open = Some(open);
        let end = duration as usize;
        cache.set_pending_dirty_region(Some(DirtyRegion::local_part_measures(
            1,
            end.max(previous_end),
            vec![true],
        )));
        previous_end = end;
        let actual = layout_with_mnx_scores_cached(&score, &config, 0, Some(&mut cache));
        assert!(
            cache.system_extras_knobs_changed(),
            "ending duration {duration} must change the extras salt"
        );
        assert_eq!(
            bits(&actual),
            bits(&layout_with_mnx_scores(&score, &config, 0)),
            "paged extras must follow ending duration {duration}, open {open}"
        );
    }
}

#[test]
fn test_repeat_barlines_mnx_produces_glyphs() {
    // Load repeats.mnx which has 1 measure with both repeatStart and repeatEnd.
    // Expect SMuFL repeat barline glyphs (repeatLeft + repeatRight).
    let json = include_str!("../../../../../mnx/upstream/examples/repeats.mnx");
    let score = parse_mnx(json).unwrap();
    let config = LayoutConfig::default();
    let dl = layout_score(&score, 0, &config);

    let glyph_count = dl
        .commands
        .iter()
        .filter(|c| is_repeat_barline_glyph(c))
        .count();
    // RepeatStart glyph + RepeatEnd glyph = at least 2
    assert!(
        glyph_count >= 2,
        "Expected at least 2 repeat barline glyphs for start+end repeats, got {}",
        glyph_count
    );
}

#[test]
fn test_repeat_barlines_mnx_produces_thick_barline_glyphs() {
    // Repeat barlines use SMuFL glyphs that include thick lines.
    // RepeatStart = 1 glyph, RepeatEnd = 1 glyph → at least 2 glyphs.
    let json = include_str!("../../../../../mnx/upstream/examples/repeats.mnx");
    let score = parse_mnx(json).unwrap();
    let config = LayoutConfig::default();
    let dl = layout_score(&score, 0, &config);

    let thick_count = dl
        .commands
        .iter()
        .filter(|c| is_thick_barline_glyph(c))
        .count();
    assert!(
        thick_count >= 2,
        "Expected at least 2 thick barline glyphs for repeat start+end, got {}",
        thick_count
    );
}

#[test]
fn test_repeat_barlines_no_glyphs_without_repeats() {
    // A simple score without repeat markers should produce zero repeat barline glyphs.
    let json = r#"{
        "mnx": {"version": 1},
        "global": {"measures": [{"time": {"count": 4, "unit": 4}}]},
        "parts": [{"measures": [{"clefs": [{"clef": {"sign": "G", "staffPosition": -2}}], "sequences": [{"content": [{"duration": {"base": "whole"}, "notes": [{"pitch": {"step": "C", "octave": 4}}]}]}]}]}]
    }"#;

    let score = parse_mnx(json).unwrap();
    let config = LayoutConfig::default();
    let dl = layout_score(&score, 0, &config);

    let glyph_count = dl
        .commands
        .iter()
        .filter(|c| is_repeat_barline_glyph(c))
        .count();
    assert_eq!(
        glyph_count, 0,
        "Expected 0 repeat barline glyphs for score without repeats, got {}",
        glyph_count
    );
}

#[test]
fn test_implied_start_repeat_no_start_barline() {
    // Load repeats-implied-start-repeat.mnx which has repeatEnd but NO repeatStart.
    // The implied start repeat should NOT render a start-repeat barline.
    // Expect exactly 1 repeat barline glyph (repeatRight for end-repeat only).
    let json =
        include_str!("../../../../../mnx/fixtures/notation/repeats-implied-start-repeat.mnx");
    let score = parse_mnx(json).unwrap();
    let config = LayoutConfig::default();
    let dl = layout_score(&score, 0, &config);

    // Only end-repeat glyph: 1 repeatRight (no repeatLeft)
    let repeat_right_count = dl.commands.iter().filter(|c|
        matches!(c, RenderCommand::DrawGlyph { codepoint, .. } if *codepoint == smufl::REPEAT_RIGHT)
    ).count();
    assert_eq!(
        repeat_right_count, 1,
        "Expected exactly 1 repeatRight glyph (end-repeat only) for implied start repeat, got {}",
        repeat_right_count
    );

    let repeat_left_count = dl.commands.iter().filter(|c|
        matches!(c, RenderCommand::DrawGlyph { codepoint, .. } if *codepoint == smufl::REPEAT_LEFT)
    ).count();
    assert_eq!(
        repeat_left_count, 0,
        "Expected 0 repeatLeft glyphs for implied start repeat, got {}",
        repeat_left_count
    );
}

#[test]
fn test_repeat_count_display_times_greater_than_2() {
    // Load repeats-more-once-repeated.mnx which has repeatEnd.times = 4.
    // Expect a DrawText command with "4x" above the repeat barline.
    let json = include_str!("../../../../../mnx/fixtures/notation/repeats-more-once-repeated.mnx");
    let score = parse_mnx(json).unwrap();
    let config = LayoutConfig::default();
    let dl = layout_score(&score, 0, &config);

    let repeat_texts: Vec<&str> = dl
        .commands
        .iter()
        .filter_map(|c| {
            if let RenderCommand::DrawText { text, font, .. } = c {
                if font == "serif" && text.ends_with('x') {
                    Some(text.as_str())
                } else {
                    None
                }
            } else {
                None
            }
        })
        .collect();

    assert_eq!(
        repeat_texts.len(),
        1,
        "Expected exactly 1 repeat count label, got {:?}",
        repeat_texts
    );
    assert_eq!(
        repeat_texts[0], "4x",
        "Expected repeat count '4x', got '{}'",
        repeat_texts[0]
    );
}

#[test]
fn test_repeat_barline_glyph_size() {
    // Repeat barline glyphs should be rendered at 4.0*sp font size.
    let json = include_str!("../../../../../mnx/upstream/examples/repeats.mnx");
    let score = parse_mnx(json).unwrap();
    let config = LayoutConfig::default();
    let sp = config.sp;
    let dl = layout_score(&score, 0, &config);

    let glyph_sizes: Vec<f64> = dl
        .commands
        .iter()
        .filter_map(|c| {
            if let RenderCommand::DrawGlyph {
                size, codepoint, ..
            } = c
            {
                if is_repeat_barline_glyph_codepoint(*codepoint) {
                    Some(*size)
                } else {
                    None
                }
            } else {
                None
            }
        })
        .collect();

    assert!(!glyph_sizes.is_empty(), "Expected repeat barline glyphs");
    for s in &glyph_sizes {
        assert!(
            (*s - 4.0 * sp).abs() < 0.01,
            "Repeat barline glyph size {:.2} should be {:.2} (4.0*sp)",
            s,
            4.0 * sp
        );
    }
}

#[test]
fn test_repeat_barlines_use_smufl_glyphs() {
    // Repeat barlines should use SMuFL composite glyphs (not geometric primitives).
    let json = include_str!("../../../../../mnx/upstream/examples/repeats.mnx");
    let score = parse_mnx(json).unwrap();
    let config = LayoutConfig::default();
    let dl = layout_score(&score, 0, &config);

    let repeat_left_count = dl.commands.iter().filter(|c|
        matches!(c, RenderCommand::DrawGlyph { codepoint, .. } if *codepoint == smufl::REPEAT_LEFT)
    ).count();
    assert!(
        repeat_left_count >= 1,
        "Expected at least 1 repeatLeft glyph, got {}",
        repeat_left_count
    );

    let repeat_right_count = dl.commands.iter().filter(|c|
        matches!(c, RenderCommand::DrawGlyph { codepoint, .. } if *codepoint == smufl::REPEAT_RIGHT)
    ).count();
    assert!(
        repeat_right_count >= 1,
        "Expected at least 1 repeatRight glyph, got {}",
        repeat_right_count
    );
}

#[test]
fn test_repeat_start_whole_note_no_collision() {
    // The whole note in a measure with repeat-start should not overlap the barline.
    // The note's x position should be past the repeat barline rightmost extent.
    let json = include_str!("../../../../../mnx/upstream/examples/repeats.mnx");
    let score = parse_mnx(json).unwrap();
    let config = LayoutConfig::default();
    let sp = config.sp;

    let resolved = resolve_measures(&score, 0);
    let ottavas = resolve_all_ottavas(&resolved);
    let ml = layout_measure(&resolved[0], sp, 0.0, &config, None, &ottavas, 4.0);

    // The first event should be well past the repeat barline (advance width 1.472sp)
    let first_event_x = ml.voice_layouts[0].events_vec()[0].x;
    let repeat_barline_right_edge = 1.472 * sp;
    assert!(
        first_event_x > repeat_barline_right_edge,
        "First event x={:.2} should be past repeat barline right edge {:.2}",
        first_event_x,
        repeat_barline_right_edge
    );
}

#[test]
fn test_repeat_start_prefix_width_includes_barline() {
    // A measure with repeat-start should have prefix_width that accounts for the barline.
    let json = include_str!("../../../../../mnx/upstream/examples/repeats.mnx");
    let score = parse_mnx(json).unwrap();
    let config = LayoutConfig::default();
    let sp = config.sp;

    let resolved = resolve_measures(&score, 0);
    let ottavas = resolve_all_ottavas(&resolved);
    let ml = layout_measure(&resolved[0], sp, 0.0, &config, None, &ottavas, 4.0);

    // prefix_width should include repeat barline width (≥ 1.5sp contribution)
    assert!(
        ml.prefix_width >= 1.5 * sp,
        "prefix_width {:.2} should be ≥ {:.2} for repeat-start measure",
        ml.prefix_width,
        1.5 * sp
    );
}

#[test]
fn test_first_measure_repeat_after_key_signature() {
    // A start-repeat barline on the very first measure of the piece must be
    // engraved AFTER the clef and key signature (immediately before the music),
    // not at the system's left edge.
    let json = r#"{
        "mnx": {"version": 1},
        "global": {"measures": [
            {"time": {"count": 4, "unit": 4}, "key": {"fifths": 2}, "repeatStart": {}}
        ]},
        "parts": [{"measures": [
            {
                "clefs": [{"clef": {"sign": "G", "staffPosition": -2}}],
                "sequences": [{"content": [
                    {"duration": {"base": "whole"}, "notes": [{"pitch": {"step": "C", "octave": 5}}]}
                ]}]
            }
        ]}]
    }"#;

    let score = parse_mnx(json).unwrap();
    let config = LayoutConfig::default();
    let dl = layout_score(&score, 0, &config);
    let repeat_x = dl
        .commands
        .iter()
        .find_map(|cmd| match cmd {
            RenderCommand::DrawGlyph { codepoint, x, .. } if *codepoint == smufl::REPEAT_LEFT => {
                Some(*x)
            }
            _ => None,
        })
        .expect("expected a REPEAT_LEFT glyph for the start repeat");

    let max_sharp_x = dl
        .commands
        .iter()
        .filter_map(|cmd| match cmd {
            RenderCommand::DrawGlyph { codepoint, x, .. }
                if *codepoint == smufl::ACCIDENTAL_SHARP =>
            {
                Some(*x)
            }
            _ => None,
        })
        .fold(f64::MIN, f64::max);

    assert!(
        repeat_x > max_sharp_x,
        "first-measure repeat barline (x={repeat_x:.2}) must be engraved after \
         the key signature (rightmost sharp x={max_sharp_x:.2})"
    );
}

#[test]
fn test_first_measure_prefix_slots_do_not_overlap() {
    let json = r#"{
        "mnx": {"version": 1},
        "global": {"measures": [
            {"time": {"count": 4, "unit": 4}, "key": {"fifths": 2}, "repeatStart": {}}
        ]},
        "parts": [{"measures": [{
            "clefs": [{"clef": {"sign": "G", "staffPosition": -2}}],
            "sequences": [{"content": [
                {"duration": {"base": "whole"}, "notes": [{"pitch": {"step": "C", "octave": 5}}]}
            ]}]
        }]}]
    }"#;

    let score = parse_mnx(json).unwrap();
    let config = LayoutConfig::default();
    let dl = layout_score(&score, 0, &config);
    let ink_bounds = |codepoints: &[u32]| {
        dl.commands
            .iter()
            .filter_map(|command| match command {
                RenderCommand::DrawGlyph {
                    x, codepoint, size, ..
                } if codepoints.contains(codepoint) => {
                    let (bbox_x, _, bbox_width, _) = smufl::glyph_bbox(*codepoint);
                    let scale = *size / 4.0;
                    Some((x + bbox_x * scale, x + (bbox_x + bbox_width) * scale))
                }
                _ => None,
            })
            .fold(
                (f64::MAX, f64::MIN),
                |(left, right), (glyph_left, glyph_right)| {
                    (left.min(glyph_left), right.max(glyph_right))
                },
            )
    };

    let clef = ink_bounds(&[smufl::G_CLEF]);
    let key = ink_bounds(&[smufl::ACCIDENTAL_SHARP]);
    let time = ink_bounds(&[smufl::time_sig_digit(4)]);
    let repeat = ink_bounds(&[smufl::REPEAT_LEFT]);
    let note = ink_bounds(&[smufl::NOTEHEAD_WHOLE]);

    for (left_name, left, right_name, right) in [
        ("clef", clef, "key signature", key),
        ("key signature", key, "time signature", time),
        ("time signature", time, "repeat start", repeat),
        ("repeat start", repeat, "first note", note),
    ] {
        assert!(
            left.1 <= right.0,
            "{left_name} right ink {:.2} must not overlap {right_name} left ink {:.2}",
            left.1,
            right.0
        );
    }
}

#[test]
fn test_system_start_multimeasure_rest_repeat_after_key_signature() {
    // The user-reported case: a multimeasure rest that opens a new system and
    // carries a start-repeat barline must engrave the repeat AFTER the restated
    // clef and key signature, not at the system's left edge. Mirror the layout
    // of `test_system_start_multimeasure_rest_repeats_clef_and_key`, adding a
    // repeat-start to the measure that opens the second system.
    let json = r#"{
        "mnx": {"version": 1},
        "global": {"measures": [
            {"time": {"count": 4, "unit": 4}, "key": {"fifths": 2}},
            {"repeatStart": {}}, {}, {}, {}, {}, {}
        ]},
        "parts": [{"measures": [
            {
                "clefs": [{"clef": {"sign": "G", "staffPosition": -2}}],
                "sequences": [{"content": [
                    {"duration": {"base": "whole"}, "notes": [{"pitch": {"step": "C", "octave": 5}}]}
                ]}]
            },
            {"sequences": [{"content": [{"duration": {"base": "whole"}, "rest": {}}]}]},
            {"sequences": [{"content": [{"duration": {"base": "whole"}, "rest": {}}]}]},
            {"sequences": [{"content": [{"duration": {"base": "whole"}, "rest": {}}]}]},
            {"sequences": [{"content": [{"duration": {"base": "whole"}, "rest": {}}]}]},
            {"sequences": [{"content": [{"duration": {"base": "whole"}, "rest": {}}]}]},
            {"sequences": [{"content": [{"duration": {"base": "whole"}, "rest": {}}]}]}
        ]}]
    }"#;

    let score = parse_mnx(json).unwrap();
    let config = LayoutConfig {
        multimeasure_rests: true,
        page_width: Some(320.0),
        ..LayoutConfig::default()
    };
    let dl = layout_score(&score, 0, &config);
    let repeat_x = dl
        .commands
        .iter()
        .find_map(|cmd| match cmd {
            RenderCommand::DrawGlyph { codepoint, x, .. } if *codepoint == smufl::REPEAT_LEFT => {
                Some(*x)
            }
            _ => None,
        })
        .expect("expected a REPEAT_LEFT glyph on the system-start multimeasure rest");

    // Rightmost sharp on the system-start multimeasure rest (the second system).
    let max_sharp_x = dl
        .commands
        .iter()
        .filter_map(|cmd| match cmd {
            RenderCommand::DrawGlyph { codepoint, x, .. }
                if *codepoint == smufl::ACCIDENTAL_SHARP =>
            {
                Some(*x)
            }
            _ => None,
        })
        .fold(f64::MIN, f64::max);

    assert!(
        repeat_x > max_sharp_x,
        "system-start multimeasure-rest repeat barline (x={repeat_x:.2}) must be \
         engraved after the restated key signature (rightmost sharp x={max_sharp_x:.2})"
    );
}

#[test]
fn test_final_barline_uses_primitives() {
    // A score with a final barline should produce a DrawRect (thick bar) + DrawLine (thin bar).
    let json = r#"{
        "mnx": {"version": 1},
        "global": {"measures": [{"time": {"count": 4, "unit": 4}, "barline": {"type": "final"}}]},
        "parts": [{"measures": [{"clefs": [{"clef": {"sign": "G", "staffPosition": -2}}], "sequences": [{"content": [{"duration": {"base": "whole"}, "notes": [{"pitch": {"step": "C", "octave": 4}}]}]}]}]}]
    }"#;

    let score = parse_mnx(json).unwrap();
    let config = LayoutConfig::default();
    let dl = layout_score(&score, 0, &config);

    let rect_count = dl
        .commands
        .iter()
        .filter(|c| matches!(c, RenderCommand::DrawRect { color, .. } if color == "#000000"))
        .count();
    assert!(
        rect_count >= 1,
        "Expected at least 1 DrawRect for final barline thick bar, got {}",
        rect_count
    );
}

#[test]
fn test_volta_brackets_simple() {
    // Load repeats-alternate-endings-simple.mnx which has 3 endings:
    //   measure 1: ending {duration:1, numbers:[1]}, repeatEnd
    //   measure 2: ending {duration:1, numbers:[2]}, repeatEnd
    //   measure 3: ending {duration:1, numbers:[3], open:true}
    let json =
        include_str!("../../../../../mnx/fixtures/notation/repeats-alternate-endings-simple.mnx");
    let score = crate::parse::parse_mnx(json).unwrap();
    let config = LayoutConfig::default();
    let sp = config.sp;
    let dl = layout_score(&score, 0, &config);

    // Volta brackets produce DrawText commands with ending labels
    let volta_texts: Vec<(usize, &RenderCommand)> = dl
        .commands
        .iter()
        .enumerate()
        .filter(|(_, c)| {
            matches!(c, RenderCommand::DrawText { text, font, .. }
            if font == "serif bold" && (text == "1." || text == "2." || text == "3."))
        })
        .collect();
    assert_eq!(
        volta_texts.len(),
        3,
        "Expected 3 volta bracket labels (1., 2., 3.), got {}",
        volta_texts.len()
    );
    for (text_index, text) in &volta_texts {
        let RenderCommand::DrawText {
            y, size, baseline, ..
        } = text
        else {
            unreachable!();
        };
        assert!(
            (*size - 2.0 * sp).abs() < 0.01,
            "volta number should use the default 2sp score-text size"
        );
        assert!(
            matches!(baseline, TextBaseline::Top),
            "volta number should grow below its anchor"
        );
        let eid = dl.element_ids[*text_index].as_deref().unwrap();
        let bracket_y = dl
            .commands
            .iter()
            .enumerate()
            .find_map(|(index, command)| {
                if dl.element_ids[index].as_deref() != Some(eid) {
                    return None;
                }
                match command {
                    RenderCommand::DrawLine { y1, y2, .. } if (*y1 - *y2).abs() < 0.01 => Some(*y1),
                    _ => None,
                }
            })
            .expect("volta horizontal line");
        assert!(
            *y > bracket_y,
            "volta number must sit below the horizontal line"
        );
    }

    // Volta brackets produce tagged horizontal top lines.
    let volta_horiz_lines: Vec<(usize, &RenderCommand)> = dl
        .commands
        .iter()
        .enumerate()
        .filter(|c| {
            matches!(c.1, RenderCommand::DrawLine { y1, y2, .. } if (*y1 - *y2).abs() < 0.01)
                && dl.element_ids[c.0]
                    .as_deref()
                    .is_some_and(|id| id.ends_with("/volta"))
        })
        .collect();
    assert_eq!(
        volta_horiz_lines.len(),
        3,
        "Expected 3 horizontal volta bracket lines, got {}",
        volta_horiz_lines.len()
    );

    // Volta brackets have tagged vertical hooks.
    let volta_hooks: Vec<(usize, &RenderCommand)> = dl
        .commands
        .iter()
        .enumerate()
        .filter(|c| {
            matches!(c.1, RenderCommand::DrawLine { x1, x2, .. } if (*x1 - *x2).abs() < 0.01)
                && dl.element_ids[c.0]
                    .as_deref()
                    .is_some_and(|id| id.ends_with("/volta"))
        })
        .collect();
    // Endings 1, 2: left + right hooks = 4; Ending 3 (open): left hook only = 1 → total 5
    assert_eq!(
        volta_hooks.len(),
        5,
        "Expected 5 volta hooks (2+2+1 for closed+closed+open), got {}",
        volta_hooks.len()
    );

    // Every horizontal begins left of its left hook center, creating real ink
    // overlap instead of two butt-capped strokes merely touching centerlines.
    for (line_index, line) in volta_horiz_lines {
        let eid = dl.element_ids[line_index].as_deref().unwrap();
        let RenderCommand::DrawLine { x1, y1, .. } = line else {
            unreachable!();
        };
        let left_hook_x = volta_hooks
            .iter()
            .filter(|(index, _)| dl.element_ids[*index].as_deref() == Some(eid))
            .filter_map(|(_, hook)| match hook {
                RenderCommand::DrawLine { x1, y1: hook_y, .. } if (*hook_y - *y1).abs() < 0.01 => {
                    Some(*x1)
                }
                _ => None,
            })
            .fold(f64::INFINITY, f64::min);
        assert!(
            *x1 < left_hook_x,
            "volta top line must overlap its left hook"
        );
    }
}

#[test]
fn test_volta_brackets_advanced() {
    // Load repeats-alternate-endings-advanced.mnx which has:
    //   measure 1: ending {duration:2, numbers:[1,2]} — multi-value "1, 2."
    //   measure 3: ending {duration:2, numbers:[3], open:true} — single "3."
    let json =
        include_str!("../../../../../mnx/fixtures/notation/repeats-alternate-endings-advanced.mnx");
    let score = crate::parse::parse_mnx(json).unwrap();
    let config = LayoutConfig::default();
    let dl = layout_score(&score, 0, &config);

    // Multi-value label should be "1, 2." (comma-separated, single trailing period)
    let volta_texts: Vec<&RenderCommand> = dl
        .commands
        .iter()
        .filter(|c| matches!(c, RenderCommand::DrawText { font, .. } if font == "serif bold"))
        .collect();
    let labels: Vec<&str> = volta_texts
        .iter()
        .filter_map(|c| {
            if let RenderCommand::DrawText { text, .. } = c {
                Some(text.as_str())
            } else {
                None
            }
        })
        .collect();
    assert!(
        labels.contains(&"1, 2."),
        "Expected multi-value label '1, 2.' in volta texts, got {:?}",
        labels
    );
    assert!(
        labels.contains(&"3."),
        "Expected label '3.' in volta texts, got {:?}",
        labels
    );

    // Should have 2 brackets total (2 horizontal lines)
    let volta_horiz_lines: Vec<&RenderCommand> = dl
        .commands
        .iter()
        .enumerate()
        .filter_map(|(index, command)| {
            (matches!(command, RenderCommand::DrawLine { y1, y2, .. } if (*y1 - *y2).abs() < 0.01)
                && dl.element_ids[index]
                    .as_deref()
                    .is_some_and(|id| id.ends_with("/volta")))
            .then_some(command)
        })
        .collect();
    assert_eq!(
        volta_horiz_lines.len(),
        2,
        "Expected 2 horizontal volta bracket lines, got {}",
        volta_horiz_lines.len()
    );

    // First ending (closed): left + right hooks = 2; second (open): left only = 1 → total 3
    let volta_hooks: Vec<&RenderCommand> = dl
        .commands
        .iter()
        .enumerate()
        .filter_map(|(index, command)| {
            (matches!(command, RenderCommand::DrawLine { x1, x2, .. } if (*x1 - *x2).abs() < 0.01)
                && dl.element_ids[index]
                    .as_deref()
                    .is_some_and(|id| id.ends_with("/volta")))
            .then_some(command)
        })
        .collect();
    assert_eq!(
        volta_hooks.len(),
        3,
        "Expected 3 volta hooks (2 for closed + 1 for open), got {}",
        volta_hooks.len()
    );
}

#[test]
fn test_volta_bracket_avoids_high_note_collisions() {
    let json = r#"{
        "mnx": {"version": 1},
        "global": {"measures": [
            {
                "time": {"count": 4, "unit": 4},
                "ending": {"duration": 2, "numbers": [1]}
            },
            {"repeatEnd": {}}
        ]},
        "parts": [{"measures": [
            {
                "clefs": [{"clef": {"sign": "G", "staffPosition": -2}}],
                "sequences": [{"content": [
                    {"duration": {"base": "eighth"}, "notes": [{"pitch": {"step": "E", "octave": 5}}]},
                    {"duration": {"base": "eighth"}, "notes": [{"pitch": {"step": "F", "octave": 5}}]},
                    {"duration": {"base": "eighth"}, "notes": [{"pitch": {"step": "G", "octave": 5}}]},
                    {"duration": {"base": "eighth"}, "notes": [{"pitch": {"step": "A", "octave": 5}}]},
                    {"duration": {"base": "eighth"}, "notes": [{"pitch": {"step": "B", "octave": 5}}]},
                    {"duration": {"base": "eighth"}, "notes": [{"pitch": {"step": "C", "octave": 6}}]},
                    {"duration": {"base": "eighth"}, "notes": [{"pitch": {"step": "D", "octave": 6}}]},
                    {"duration": {"base": "eighth"}, "notes": [{"pitch": {"step": "E", "octave": 6}}]}
                ]}]
            },
            {
                "sequences": [{"content": [
                    {"duration": {"base": "whole"}, "rest": {}}
                ]}]
            }
        ]}]
    }"#;

    let score = parse_mnx(json).unwrap();
    let config = LayoutConfig::default();
    let dl = layout_score(&score, 0, &config);
    let sp = config.sp;

    let highest_note_y = dl
        .commands
        .iter()
        .filter_map(|c| {
            if let RenderCommand::DrawGlyph { codepoint, y, .. } = c {
                if *codepoint == smufl::NOTEHEAD_BLACK {
                    return Some(*y);
                }
            }
            None
        })
        .fold(f64::INFINITY, f64::min);

    let bracket_y = dl
        .commands
        .iter()
        .filter_map(|c| {
            if let RenderCommand::DrawLine { x1, x2, y1, y2, .. } = c {
                // Horizontal line above the staff with meaningful span = volta top line
                if (*y1 - *y2).abs() < 0.01
                    && (*x2 - *x1) > 3.0 * sp
                    && *y1 < config.margin_top * sp
                {
                    return Some(*y1);
                }
            }
            None
        })
        .fold(f64::INFINITY, f64::min);

    assert!(
        highest_note_y.is_finite(),
        "expected noteheads in test score"
    );
    assert!(
        bracket_y.is_finite(),
        "expected volta horizontal line in test score"
    );
    assert!(
        bracket_y < highest_note_y - 0.5 * sp,
        "volta bracket should be above highest notehead: bracket_y={:.2}, highest_note_y={:.2}",
        bracket_y,
        highest_note_y,
    );
}

#[test]
fn test_alternate_endings_share_same_elevation() {
    // Two consecutive alternate endings should align on a single shared Y,
    // even when local note density differs between ending spans.
    let json = r#"{
        "mnx": {"version": 1},
        "global": {"measures": [
            {"time": {"count": 4, "unit": 4}},
            {"ending": {"duration": 1, "numbers": [1]}, "repeatEnd": {}},
            {"ending": {"duration": 1, "numbers": [2], "open": true}}
        ]},
        "parts": [{"measures": [
            {"clefs": [{"clef": {"sign": "G", "staffPosition": -2}}], "sequences": [{"content": [
                {"duration": {"base": "whole"}, "rest": {}}
            ]}]},
            {"sequences": [{"content": [
                {"duration": {"base": "eighth"}, "notes": [{"pitch": {"step": "B", "octave": 5}}]},
                {"duration": {"base": "eighth"}, "notes": [{"pitch": {"step": "C", "octave": 6}}]},
                {"duration": {"base": "eighth"}, "notes": [{"pitch": {"step": "D", "octave": 6}}]},
                {"duration": {"base": "eighth"}, "notes": [{"pitch": {"step": "E", "octave": 6}}]},
                {"duration": {"base": "eighth"}, "notes": [{"pitch": {"step": "F", "octave": 6}}]},
                {"duration": {"base": "eighth"}, "notes": [{"pitch": {"step": "G", "octave": 6}}]},
                {"duration": {"base": "eighth"}, "notes": [{"pitch": {"step": "A", "octave": 6}}]},
                {"duration": {"base": "eighth"}, "notes": [{"pitch": {"step": "B", "octave": 6}}]}
            ]}]},
            {"sequences": [{"content": [
                {"duration": {"base": "whole"}, "rest": {}}
            ]}]}
        ]}]
    }"#;

    let score = parse_mnx(json).unwrap();
    let config = LayoutConfig::default();
    let dl = layout_score(&score, 0, &config);
    let sp = config.sp;

    let bracket_y_values: Vec<f64> = dl
        .commands
        .iter()
        .enumerate()
        .filter_map(|(index, c)| {
            if let RenderCommand::DrawLine { x1, x2, y1, y2, .. } = c {
                if (*y1 - *y2).abs() < 0.01
                    && (*x2 - *x1) > 1.5 * sp
                    && dl.element_ids[index]
                        .as_deref()
                        .is_some_and(|id| id.ends_with("/volta"))
                {
                    return Some(*y1);
                }
            }
            None
        })
        .collect();

    assert!(
        bracket_y_values.len() >= 2,
        "expected two volta horizontal lines"
    );
    let min_y = bracket_y_values
        .iter()
        .copied()
        .fold(f64::INFINITY, f64::min);
    let max_y = bracket_y_values
        .iter()
        .copied()
        .fold(f64::NEG_INFINITY, f64::max);
    assert!(
        (max_y - min_y).abs() < 0.01,
        "alternate ending brackets should share one elevation, got y values {:?}",
        bracket_y_values,
    );
}

#[test]
fn test_volta_brackets_tagged_with_element_ids() {
    // Volta bracket render commands should be tagged with "m{index}/volta" element IDs
    let json =
        include_str!("../../../../../mnx/fixtures/notation/repeats-alternate-endings-simple.mnx");
    let score = crate::parse::parse_mnx(json).unwrap();
    let config = LayoutConfig::default();
    let dl = layout_score(&score, 0, &config);

    // Collect all element IDs that match the volta pattern
    let volta_ids: HashSet<String> = dl
        .element_ids
        .iter()
        .filter_map(|opt| opt.as_ref())
        .filter(|id| id.contains("/volta"))
        .cloned()
        .collect();

    // The simple alternate endings file has endings on 3 measures
    assert!(
        volta_ids.len() >= 3,
        "Expected at least 3 distinct volta element IDs, got {:?}",
        volta_ids
    );

    // Each volta ID should follow the "m{index}/volta" pattern
    for id in &volta_ids {
        assert!(
            id.starts_with("m") && id.ends_with("/volta"),
            "Volta element ID '{}' should match 'm{{index}}/volta' pattern",
            id
        );
    }

    // Verify that volta text commands are tagged
    for (i, cmd) in dl.commands.iter().enumerate() {
        if let RenderCommand::DrawText { text, font, .. } = cmd {
            if font == "serif" && (text == "1." || text == "2." || text == "3.") {
                let tag = dl.element_ids.get(i).and_then(|o| o.as_ref());
                assert!(
                    tag.is_some() && tag.unwrap().contains("/volta"),
                    "Volta text '{}' at index {} should be tagged with a volta element ID",
                    text,
                    i
                );
            }
        }
    }
}

// ── Measure repeats (simile marks) ──────────────────────────────────

fn measure_repeat_score(repeat_json: &str) -> String {
    format!(
        r#"{{
        "mnx": {{"version": 1}},
        "global": {{"measures": [
            {{"time": {{"count": 4, "unit": 4}}}},
            {{}},
            {{}}
        ]}},
        "parts": [{{"measures": [
            {{
                "clefs": [{{"clef": {{"sign": "G", "staffPosition": -2}}}}],
                "sequences": [{{"content": [
                    {{"duration": {{"base": "whole"}}, "notes": [{{"pitch": {{"step": "C", "octave": 5}}}}]}}
                ]}}]
            }},
            {{"measureRepeat": {repeat_json}, "sequences": [{{"content": []}}]}},
            {{"sequences": [{{"content": [
                {{"duration": {{"base": "whole"}}, "notes": [{{"pitch": {{"step": "G", "octave": 4}}}}]}}
            ]}}]}}
        ]}}]
    }}"#
    )
}

fn measure_repeat_span_score(span: u32) -> String {
    let measure_count = span * 2;
    let global = (0..measure_count)
        .map(|index| {
            if index == 0 {
                r#"{"time":{"count":4,"unit":4}}"#.to_owned()
            } else {
                "{}".to_owned()
            }
        })
        .collect::<Vec<_>>()
        .join(",");
    let parts = (0..measure_count)
        .map(|index| {
            if index < span {
                r#"{"sequences":[{"content":[{"duration":{"base":"whole"},"notes":[{"pitch":{"step":"C","octave":5}}]}]}]}"#
                    .to_owned()
            } else if index == span {
                format!(
                    r#"{{"measureRepeat":{{"number":{span}}},"sequences":[{{"content":[],"fullMeasure":{{"visualDuration":{{"base":"whole"}}}}}}]}}"#
                )
            } else {
                r#"{"sequences":[{"content":[],"fullMeasure":{"visualDuration":{"base":"whole"}}}]}"#
                    .to_owned()
            }
        })
        .collect::<Vec<_>>()
        .join(",");
    format!(
        r#"{{"mnx":{{"version":1}},"global":{{"measures":[{global}]}},"parts":[{{"measures":[{parts}]}}]}}"#
    )
}

fn drawn_codepoints(dl: &DisplayList) -> Vec<u32> {
    dl.commands
        .iter()
        .filter_map(|cmd| match cmd {
            RenderCommand::DrawGlyph { codepoint, .. } => Some(*codepoint),
            _ => None,
        })
        .collect()
}

fn top_staff_y(dl: &DisplayList, sp: f64) -> f64 {
    dl.commands
        .iter()
        .filter_map(|command| match command {
            RenderCommand::DrawLine { y1, y2, x1, x2, .. }
                if (y1 - y2).abs() < 0.01 && (x2 - x1).abs() > sp =>
            {
                Some(*y1)
            }
            _ => None,
        })
        .fold(f64::INFINITY, f64::min)
}

fn measure_repeat_text<'a>(dl: &'a DisplayList, expected: &str) -> Option<(&'a str, f64)> {
    dl.commands.iter().enumerate().find_map(|(index, command)| {
        let is_repeat = dl
            .element_ids
            .get(index)
            .and_then(Option::as_deref)
            .is_some_and(|id| id.ends_with("/measurerepeat"));
        match command {
            RenderCommand::DrawText { text, font, y, .. } if is_repeat && text == expected => {
                Some((font.as_str(), *y))
            }
            _ => None,
        }
    })
}

/// A one-bar simile draws the single-bar slash and, by convention, no count.
#[test]
fn test_measure_repeat_one_bar_renders_slash_without_count() {
    let score = parse_mnx(&measure_repeat_score(r#"{"number": 1}"#)).unwrap();
    let dl = layout_score(&score, 0, &LayoutConfig::default());
    let glyphs = drawn_codepoints(&dl);
    assert_eq!(
        glyphs.iter().filter(|c| **c == smufl::REPEAT_1_BAR).count(),
        1,
        "one-bar simile should draw repeat1Bar exactly once"
    );
    assert!(
        !glyphs.contains(&smufl::time_sig_digit(1)),
        "a one-bar simile should not print a count above the staff"
    );
    assert!(
        dl.element_bboxes
            .iter()
            .any(|bbox| bbox.element_id.ends_with("/measurerepeat")),
        "measure-repeat sign should publish a selectable bounding box"
    );
}

/// A multi-bar simile uses the wider precomposed glyph and prints its span.
#[test]
fn test_measure_repeat_two_bars_renders_count() {
    let score = parse_mnx(&measure_repeat_score(r#"{"number": 2}"#)).unwrap();
    let config = LayoutConfig::default();
    let dl = layout_score(&score, 0, &config);
    let glyphs = drawn_codepoints(&dl);
    assert!(
        glyphs.contains(&smufl::REPEAT_2_BARS),
        "two-bar simile should draw repeat2Bars"
    );
    assert!(
        glyphs.contains(&smufl::time_sig_digit(2)),
        "repeat span should use the multimeasure-rest numeral style"
    );
    assert!(
        measure_repeat_text(&dl, "2").is_none(),
        "repeat span should not use the regular counter font"
    );
    let numeral_y = dl
        .commands
        .iter()
        .enumerate()
        .find_map(|(index, command)| {
            let is_repeat = dl
                .element_ids
                .get(index)
                .and_then(Option::as_deref)
                .is_some_and(|id| id.ends_with("/measurerepeat"));
            match command {
                RenderCommand::DrawGlyph { y, codepoint, .. }
                    if is_repeat && *codepoint == smufl::time_sig_digit(2) =>
                {
                    Some(*y)
                }
                _ => None,
            }
        })
        .expect("two-bar span numeral should be tagged with the repeat");
    let (_, bbox_y, _, bbox_height) = smufl::glyph_bbox(smufl::time_sig_digit(2));
    let ink_bottom = numeral_y + (bbox_y + bbox_height) * config.sp;
    let staff_y = top_staff_y(&dl, config.sp);
    assert!(
        (staff_y - ink_bottom - config.sp).abs() < 0.01,
        "span numeral should clear the staff by 1sp: staff={staff_y:.1}, bottom={ink_bottom:.1}"
    );
}

/// `displayNumber` overrides the convention in both directions.
#[test]
fn test_measure_repeat_display_number_override() {
    let shown = parse_mnx(&measure_repeat_score(
        r#"{"number": 1, "displayNumber": "yes"}"#,
    ))
    .unwrap();
    let dl = layout_score(&shown, 0, &LayoutConfig::default());
    assert!(
        drawn_codepoints(&dl).contains(&smufl::time_sig_digit(1)),
        "displayNumber: yes should print the count on a one-bar simile"
    );

    let hidden = parse_mnx(&measure_repeat_score(
        r#"{"number": 2, "displayNumber": "no"}"#,
    ))
    .unwrap();
    let dl = layout_score(&hidden, 0, &LayoutConfig::default());
    assert!(
        !drawn_codepoints(&dl).contains(&smufl::time_sig_digit(2)),
        "displayNumber: no should suppress the count on a multi-bar simile"
    );
}

/// Two- and four-bar signs centre across the complete covered range.
#[test]
fn test_measure_repeat_centers_across_covered_bar_range() {
    for (span, codepoint) in [(2, smufl::REPEAT_2_BARS), (4, smufl::REPEAT_4_BARS)] {
        let score = parse_mnx(&measure_repeat_span_score(span)).unwrap();
        let config = LayoutConfig::default();
        let dl = layout_score(&score, 0, &config);
        let start_index = span as usize;
        let start = dl
            .measure_bounds
            .iter()
            .find(|bounds| bounds.index == start_index)
            .expect("repeat start measure should have bounds");
        let end = dl
            .measure_bounds
            .iter()
            .find(|bounds| bounds.index == span as usize * 2 - 1)
            .expect("repeat end measure should have bounds");
        let (glyph_x, _, glyph_width, _) = smufl::glyph_bbox(codepoint);
        let rendered_center = dl
            .commands
            .iter()
            .find_map(|command| match command {
                RenderCommand::DrawGlyph {
                    x,
                    codepoint: drawn,
                    ..
                } if *drawn == codepoint => Some(*x + (glyph_x + glyph_width / 2.0) * config.sp),
                _ => None,
            })
            .expect("repeat sign should be drawn");
        let expected_center = (start.x + end.x + end.width) / 2.0;
        assert!(
            (rendered_center - expected_center).abs() < 0.01,
            "{span}-bar sign center ({rendered_center:.1}) should span the covered range ({expected_center:.1})"
        );
        let rests = drawn_codepoints(&dl)
            .into_iter()
            .filter(|codepoint| (smufl::REST_MAXIMA..=smufl::REST_1024TH).contains(codepoint))
            .count();
        assert_eq!(
            rests, 0,
            "all {span} authored bar rests covered by the repeat should be hidden"
        );
    }
}

/// The iteration counter prints above the staff, clear of the staff lines.
#[test]
fn test_measure_repeat_counter_renders_above_staff() {
    let score = parse_mnx(&measure_repeat_score(
        r#"{"number": 1, "counter": {"count": 3, "placement": "above"}}"#,
    ))
    .unwrap();
    let dl = layout_score(&score, 0, &LayoutConfig::default());
    let (font, counter_y) = measure_repeat_text(&dl, "3").expect("counter number should be drawn");
    assert_eq!(
        font, "serif",
        "repeat counter should use the regular text face"
    );
    let sign_y = dl
        .commands
        .iter()
        .find_map(|cmd| match cmd {
            RenderCommand::DrawGlyph { y, codepoint, .. } if *codepoint == smufl::REPEAT_1_BAR => {
                Some(*y)
            }
            _ => None,
        })
        .expect("simile sign should be drawn");
    let staff_y = top_staff_y(&dl, LayoutConfig::default().sp);
    assert!(
        (staff_y - counter_y - LayoutConfig::default().sp).abs() < 0.01,
        "standalone counter ink bottom should clear the staff by 1sp"
    );
    assert!(
        counter_y < sign_y,
        "counter ({counter_y:.1}) should sit above the simile sign ({sign_y:.1})"
    );
}

/// When both a span numeral and iteration counter are shown, the counter stacks
/// 1sp above the numeral's ink top.
#[test]
fn test_measure_repeat_counter_stacks_above_span_number() {
    let score = parse_mnx(&measure_repeat_score(
        r#"{"number": 2, "counter": {"count": 3, "placement": "above"}}"#,
    ))
    .unwrap();
    let config = LayoutConfig::default();
    let dl = layout_score(&score, 0, &config);
    let (_, counter_bottom) =
        measure_repeat_text(&dl, "3").expect("iteration counter should be drawn");
    let span_origin = dl
        .commands
        .iter()
        .enumerate()
        .find_map(|(index, command)| {
            let is_repeat = dl
                .element_ids
                .get(index)
                .and_then(Option::as_deref)
                .is_some_and(|id| id.ends_with("/measurerepeat"));
            match command {
                RenderCommand::DrawGlyph { y, codepoint, .. }
                    if is_repeat && *codepoint == smufl::time_sig_digit(2) =>
                {
                    Some(*y)
                }
                _ => None,
            }
        })
        .expect("span numeral should be drawn");
    let (_, bbox_y, _, _) = smufl::glyph_bbox(smufl::time_sig_digit(2));
    let span_ink_top = span_origin + bbox_y * config.sp;

    assert!(
        (span_ink_top - counter_bottom - config.sp).abs() < 0.01,
        "counter bottom should sit 1sp above span numeral top: counter={counter_bottom:.1}, span_top={span_ink_top:.1}"
    );
}

/// The sign straddles the middle staff line and centres in the measure.
#[test]
fn test_measure_repeat_centered_on_middle_staff_line() {
    let score = parse_mnx(&measure_repeat_score(r#"{"number": 1}"#)).unwrap();
    let config = LayoutConfig::default();
    let dl = layout_score(&score, 0, &config);
    let sp = config.sp;
    let (sign_x, sign_y) = dl
        .commands
        .iter()
        .find_map(|cmd| match cmd {
            RenderCommand::DrawGlyph {
                x, y, codepoint, ..
            } if *codepoint == smufl::REPEAT_1_BAR => Some((*x, *y)),
            _ => None,
        })
        .expect("simile sign should be drawn");

    let staff_y = top_staff_y(&dl, sp);
    assert!(
        (sign_y - (staff_y + 2.0 * sp)).abs() < 0.01,
        "sign baseline ({sign_y:.1}) should sit on the middle staff line ({:.1})",
        staff_y + 2.0 * sp
    );
    let repeat_measure = dl
        .measure_bounds
        .iter()
        .find(|bounds| bounds.index == 1)
        .expect("repeat measure should have bounds");
    let (bbox_x, _, bbox_width, _) = smufl::glyph_bbox(smufl::REPEAT_1_BAR);
    let rendered_center = sign_x + (bbox_x + bbox_width / 2.0) * sp;
    let expected_center = repeat_measure.x + repeat_measure.width / 2.0;
    assert!(
        (rendered_center - expected_center).abs() < 0.01,
        "one-bar sign should center between barlines: rendered={rendered_center:.1}, expected={expected_center:.1}"
    );
}

/// Bars a multi-bar simile covers stay blank: the sign stands in for their
/// music, so the reconciler must not fill them with rests.
#[test]
fn test_measure_repeat_covered_bar_has_no_rest() {
    let json = r#"{
        "mnx": {"version": 1},
        "global": {"measures": [
            {"time": {"count": 4, "unit": 4}},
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
            {"sequences": [{"content": [
                {"duration": {"base": "whole"}, "notes": [{"pitch": {"step": "G", "octave": 4}}]}
            ]}]},
            {"measureRepeat": {"number": 2}, "sequences": [
                {"content": [], "fullMeasure": {"visualDuration": {"base": "whole"}}}
            ]},
            {"sequences": [
                {"content": [], "fullMeasure": {"visualDuration": {"base": "whole"}}}
            ]}
        ]}]
    }"#;
    let mut score = parse_mnx(json).unwrap();
    // Rest filling happens in reconciliation, which every WASM entry point runs
    // before layout.
    crate::reconcile::reconcile_score(&mut score);
    let dl = layout_score(&score, 0, &LayoutConfig::default());
    let rests = drawn_codepoints(&dl)
        .into_iter()
        .filter(|c| (smufl::REST_MAXIMA..=smufl::REST_1024TH).contains(c))
        .count();
    assert_eq!(
        rests, 0,
        "neither the simile bar nor the bar it covers should print a rest"
    );
}

/// A repeat sign suppresses pre-existing bar-rest notation as well as rests the
/// reconciler would otherwise synthesize.
#[test]
fn test_measure_repeat_hides_authored_bar_rest() {
    let sequence_forms = [
        r#"{"content": [], "fullMeasure": {"visualDuration": {"base": "whole"}}}"#,
        r#"{"content": [{"duration": {"base": "whole"}, "rest": {}}]}"#,
    ];

    for sequence in sequence_forms {
        let json = format!(
            r#"{{
                "mnx": {{"version": 1}},
                "global": {{"measures": [{{"time": {{"count": 4, "unit": 4}}}}]}},
                "parts": [{{"measures": [{{
                    "clefs": [{{"clef": {{"sign": "G", "staffPosition": -2}}}}],
                    "measureRepeat": {{"number": 1}},
                    "sequences": [{sequence}]
                }}]}}]
            }}"#
        );
        let score = parse_mnx(&json).unwrap();
        let dl = layout_score(&score, 0, &LayoutConfig::default());
        let rests = drawn_codepoints(&dl)
            .into_iter()
            .filter(|codepoint| (smufl::REST_MAXIMA..=smufl::REST_1024TH).contains(codepoint))
            .count();
        assert_eq!(
            rests, 0,
            "a measure repeat should hide authored bar-rest notation"
        );
        assert!(
            drawn_codepoints(&dl).contains(&smufl::REPEAT_1_BAR),
            "the measure-repeat sign should remain visible"
        );
    }
}

#[test]
fn test_key_change_precedes_mid_system_repeat_start() {
    // Standard engraving practice: a start repeat that coincides with a key
    // change follows the new signature, with a double barline before the key.
    // Transposing staves must agree on the repeat position.
    let notes = |octave: u32| {
        serde_json::json!({"sequences": [{"content": [{"duration": {"base": "whole"},
            "notes": [{"pitch": {"step": "C", "octave": octave}}]}]}]})
    };
    let mut source = serde_json::json!({
        "mnx": {"version": 1},
        "global": {"measures": [
            {"time": {"count": 4, "unit": 4}, "key": {"fifths": 3}},
            {},
            {"key": {"fifths": 0}, "repeatStart": {}},
            {}
        ]},
        "parts": [
            {"id": "P1", "measures": [notes(5), notes(5), notes(5), notes(5)]},
            {"id": "P2", "transposition": {"interval": {"halfSteps": 7, "staffDistance": 4}},
                "measures": [notes(4), notes(4), notes(4), notes(4)]}
        ]
    });
    source["parts"][0]["measures"][0]["clefs"] =
        serde_json::json!([{"clef": {"sign": "G", "staffPosition": -2}}]);
    source["parts"][1]["measures"][0]["clefs"] =
        serde_json::json!([{"clef": {"sign": "G", "staffPosition": -2}}]);
    let config = LayoutConfig::default();
    let sp = config.sp;
    for barline in ["regular", "double"] {
        source["global"]["measures"][1]["barline"] = serde_json::json!({"type": barline});
        let score = parse_mnx(&source.to_string()).unwrap();
        for (display, staves) in [
            (layout_score(&score, 1, &config), 1),
            (layout_with_mnx_scores(&score, &config, 0), 2),
        ] {
            let tagged = |id: &str| -> Vec<&RenderCommand> {
                display
                    .commands
                    .iter()
                    .enumerate()
                    .filter(|(index, _)| display.element_ids[*index].as_deref() == Some(id))
                    .map(|(_, command)| command)
                    .collect()
            };
            let key_right = (0..2)
                .flat_map(|part| tagged(&format!("p{part}/m2/key")))
                .filter_map(RenderCommand::bbox)
                .map(|bbox| bbox.x + bbox.width)
                .fold(f64::NEG_INFINITY, f64::max);
            assert!(key_right.is_finite(), "the key change must render");
            let boundary = tagged("m2/barline");
            let repeat_xs: Vec<f64> = boundary
                .iter()
                .filter_map(|command| match command {
                    RenderCommand::DrawGlyph { codepoint, x, .. }
                        if *codepoint == smufl::REPEAT_LEFT =>
                    {
                        Some(*x)
                    }

                    _ => None,
                })
                .collect();
            assert_eq!(repeat_xs.len(), staves, "one repeat start per staff");
            assert!(
                repeat_xs.iter().all(|x| (x - repeat_xs[0]).abs() < 1e-6),
                "repeat starts must align across transposing staves: {repeat_xs:?}"
            );
            let double_strokes: Vec<_> = boundary
                .iter()
                .filter_map(|command| match command {
                    RenderCommand::DrawLine { x1, .. } if *x1 < repeat_xs[0] => command.bbox(),
                    _ => None,
                })
                .collect();
            let expected_strokes = if staves == 2 { 6 } else { 2 };
            assert_eq!(
                double_strokes.len(),
                expected_strokes,
                "two strokes per staff and connected gap must precede the key"
            );
            for x in &repeat_xs {
                assert!(
                    *x >= key_right + 0.5 * sp - 1e-6,
                    "{barline}: the repeat must follow the key change"
                );
            }
            let boundary_x = display
                .measure_bounds
                .iter()
                .find(|bound| bound.index == 2)
                .unwrap()
                .x;
            let key_left = tagged("p0/m2/key")
                .into_iter()
                .chain(tagged("p1/m2/key"))
                .filter_map(RenderCommand::bbox)
                .map(|bbox| bbox.x)
                .fold(f64::INFINITY, f64::min);
            assert!(
                (key_left - boundary_x - (0.2 + config.barline_width) * sp - 0.5 * sp).abs() < 1e-6,
                "{barline}: the key must clear the double barline's right ink: gap={}sp",
                (key_left - boundary_x) / sp
            );
            for bbox in double_strokes {
                assert!(
                    bbox.x + bbox.width <= key_left - 0.5 * sp + 1e-6,
                    "every double-barline stroke must clear the key signature"
                );
            }
        }
    }
}

#[test]
fn test_time_change_precedes_mid_system_repeat_start() {
    let score = parse_mnx(
        r#"{
        "mnx": {"version": 1},
        "global": {"measures": [
            {"time": {"count": 4, "unit": 4}},
            {"time": {"count": 3, "unit": 4}, "repeatStart": {}},
            {}
        ]},
        "parts": [{"measures": [
            {"clefs": [{"clef": {"sign": "G", "staffPosition": -2}}], "sequences": [{"content": [
                {"duration": {"base": "whole"}, "rest": {}}
            ]}]},
            {"sequences": [{"content": [{"duration": {"base": "half", "dots": 1}, "rest": {}}]}]},
            {"sequences": [{"content": [{"duration": {"base": "half", "dots": 1}, "rest": {}}]}]}
        ]}]
    }"#,
    )
    .unwrap();
    let config = LayoutConfig::default();
    for display in [
        layout_score(&score, 0, &config),
        layout_with_mnx_scores(&score, &config, 0),
    ] {
        let time_right = display
            .commands
            .iter()
            .enumerate()
            .filter(|(index, _)| display.element_ids[*index].as_deref() == Some("m1/time"))
            .filter_map(|(_, command)| command.bbox())
            .map(|bbox| bbox.x + bbox.width)
            .fold(f64::NEG_INFINITY, f64::max);
        let repeat_left = display
            .commands
            .iter()
            .enumerate()
            .filter(|(index, _)| display.element_ids[*index].as_deref() == Some("m1/barline"))
            .filter_map(|(_, command)| match command {
                RenderCommand::DrawGlyph { codepoint, .. } if *codepoint == smufl::REPEAT_LEFT => {
                    command.bbox()
                }
                _ => None,
            })
            .map(|bbox| bbox.x)
            .fold(f64::INFINITY, f64::min);
        assert!(time_right.is_finite() && repeat_left.is_finite());
        assert!(
            time_right < repeat_left,
            "time signature must precede the repeat"
        );
    }
}

#[test]
fn repeat_return_restores_signatures_at_an_implicit_start() {
    let score = parse_mnx(
        r#"{
        "mnx": {"version": 1},
        "global": {"measures": [
            {"id": "m0", "time": {"count": 4, "unit": 4}, "key": {"fifths": 2}},
            {"id": "m1"},
            {"id": "m2", "time": {"count": 3, "unit": 4}, "key": {"fifths": 0}, "repeatEnd": {}}
        ]},
        "parts": [{"measures": [
            {"clefs": [{"clef": {"sign": "G", "staffPosition": -2}}], "sequences": [{"content": [
                {"duration": {"base": "whole"}, "rest": {}}
            ]}]},
            {"sequences": [{"content": [{"duration": {"base": "whole"}, "rest": {}}]}]},
            {"clefs": [{"clef": {"sign": "F", "staffPosition": 2}}], "sequences": [{"content": [
                {"duration": {"base": "half", "dots": 1}, "rest": {}}
            ]}]}
        ]}]
    }"#,
    )
    .unwrap();
    let resolved = resolve_measures(&score, 0);
    assert!(resolved[0].global.repeat_start.is_none());
    assert_eq!(
        resolved[0].repeat_key_restatement_from,
        Some(resolved[2].active_key.clone())
    );
    assert_eq!(
        resolved[0].repeat_time_restatement,
        Some(resolved[0].active_time.clone())
    );
}

#[test]
fn repeat_return_restores_key_meter_and_clef_before_the_repeat_mark() {
    let score = parse_mnx(
        r#"{
        "mnx": {"version": 1},
        "global": {"measures": [
            {"id": "m0", "time": {"count": 4, "unit": 4}, "key": {"fifths": 2}},
            {"id": "m1", "repeatStart": {}},
            {"id": "m2", "time": {"count": 3, "unit": 4}, "key": {"fifths": 0}, "repeatEnd": {}},
            {"id": "m3"}
        ]},
        "parts": [{"id": "p1", "measures": [
            {"clefs": [{"clef": {"sign": "G", "staffPosition": -2}}], "sequences": [{"content": [
                {"duration": {"base": "whole"}, "rest": {}}
            ]}]},
            {"sequences": [{"content": [{"duration": {"base": "whole"}, "rest": {}}]}]},
            {"clefs": [{"clef": {"sign": "F", "staffPosition": 2}}], "sequences": [{"content": [
                {"duration": {"base": "half", "dots": 1}, "rest": {}}
            ]}]},
            {"sequences": [{"content": [{"duration": {"base": "whole"}, "rest": {}}]}]}
        ]}],
        "layouts": [{"id": "L", "content": [
            {"type": "staff", "sources": [{"part": "p1"}]}
        ]}],
        "scores": [{"name": "Score", "layout": "L", "pages": [
            {"systems": [{"measure": "m0"}]}
        ]}]
    }"#,
    )
    .unwrap();
    let resolved = resolve_measures(&score, 0);
    assert_eq!(
        resolved[1].repeat_key_restatement_from,
        Some(resolved[2].active_key.clone())
    );
    assert_eq!(
        resolved[0].trailing_barline_kind,
        crate::layout::render_barlines::BarlineKind::Double
    );
    assert_eq!(
        crate::layout::render_barlines::measure_start_barline_kind(&resolved[1]),
        crate::layout::render_barlines::BarlineKind::Double
    );
    let config = LayoutConfig::default();
    let expected_trailing_reserve = crate::layout::render_barlines::barline_left_extent(
        &crate::layout::render_barlines::BarlineKind::Double,
        &config,
        config.sp,
    ) - crate::layout::render_barlines::barline_left_extent(
        &crate::layout::render_barlines::BarlineKind::Regular,
        &config,
        config.sp,
    );
    assert!(
        (crate::layout::render_barlines::trailing_barline_extra_width(
            &resolved[0],
            &config,
            config.sp,
        ) - expected_trailing_reserve)
            .abs()
            < 1e-9,
        "the preceding measure must reserve the left ink of the restored-key double barline"
    );
    assert_eq!(
        resolved[1].displayed_time_signature(),
        Some(&resolved[1].active_time)
    );
    assert!(
        resolved[1]
            .part
            .clefs
            .as_ref()
            .unwrap()
            .iter()
            .any(|clef| clef.position.is_none() && clef.clef.sign == crate::model::ClefSign::G),
        "the carried clef must be restated at the repeat start"
    );

    for display in [
        layout_score(&score, 0, &LayoutConfig::default()),
        layout_with_mnx_scores(&score, &LayoutConfig::default(), 0),
    ] {
        let double_strokes = display
            .commands
            .iter()
            .zip(&display.element_ids)
            .filter(|(command, id)| {
                id.as_deref() == Some("m1/barline")
                    && matches!(command, RenderCommand::DrawLine { .. })
            })
            .count();
        assert_eq!(
            double_strokes, 2,
            "a restored key at a mid-system repeat needs a preceding double barline"
        );
        let tagged_bounds = |fragment: &str| {
            display
                .commands
                .iter()
                .enumerate()
                .filter(|(index, _)| {
                    display.element_ids[*index]
                        .as_deref()
                        .is_some_and(|id| id.contains(fragment))
                })
                .filter_map(|(_, command)| command.bbox())
                .collect::<Vec<_>>()
        };
        let key_right = tagged_bounds("m1/key")
            .iter()
            .map(|bbox| bbox.x + bbox.width)
            .fold(f64::NEG_INFINITY, f64::max);
        let clef_right = tagged_bounds("/m1/clef")
            .iter()
            .map(|bbox| bbox.x + bbox.width)
            .fold(f64::NEG_INFINITY, f64::max);
        let repeat_left = display
            .commands
            .iter()
            .enumerate()
            .filter(|(index, command)| {
                display.element_ids[*index].as_deref() == Some("m1/barline")
                    && matches!(command, RenderCommand::DrawGlyph { codepoint, .. }
                        if *codepoint == smufl::REPEAT_LEFT)
            })
            .filter_map(|(_, command)| command.bbox())
            .map(|bbox| bbox.x)
            .fold(f64::INFINITY, f64::min);
        assert!(key_right.is_finite(), "the restored key must be rendered");
        assert!(clef_right.is_finite(), "the restored clef must be rendered");
        assert!(
            key_right < repeat_left && clef_right < repeat_left,
            "restored signatures must precede the repeat mark"
        );
    }
}

#[test]
fn repeat_restored_key_and_meter_precede_the_repeat_mark_without_a_clef_change() {
    let score = parse_mnx(
        r#"{
        "mnx": {"version": 1},
        "global": {"measures": [
            {"id": "m0", "time": {"count": 4, "unit": 4}, "key": {"fifths": 2}},
            {"id": "m1", "repeatStart": {}},
            {"id": "m2", "time": {"count": 3, "unit": 4}, "key": {"fifths": 0}, "repeatEnd": {}},
            {"id": "m3"}
        ]},
        "parts": [{"id": "p1", "measures": [
            {"clefs": [{"clef": {"sign": "G", "staffPosition": -2}}], "sequences": [{"content": [
                {"duration": {"base": "whole"}, "rest": {}}
            ]}]},
            {"sequences": [{"content": [{"duration": {"base": "whole"}, "rest": {}}]}]},
            {"sequences": [{"content": [{"duration": {"base": "half", "dots": 1}, "rest": {}}]}]},
            {"sequences": [{"content": [{"duration": {"base": "whole"}, "rest": {}}]}]}
        ]}],
        "layouts": [{"id": "L", "content": [
            {"type": "staff", "sources": [{"part": "p1"}]}
        ]}],
        "scores": [{"name": "Score", "layout": "L"}]
    }"#,
    )
    .unwrap();
    let resolved = resolve_measures(&score, 0);
    assert!(resolved[1].repeat_key_restatement_from.is_some());
    assert!(resolved[1].repeat_time_restatement.is_some());
    assert!(!resolved[1].repeat_clef_restatement);

    for display in [
        layout_score(&score, 0, &LayoutConfig::default()),
        layout_with_mnx_scores(&score, &LayoutConfig::default(), 0),
    ] {
        let tagged_bounds = |fragment: &str| {
            display
                .commands
                .iter()
                .enumerate()
                .filter(|(index, _)| {
                    display.element_ids[*index]
                        .as_deref()
                        .is_some_and(|id| id.contains(fragment))
                })
                .filter_map(|(_, command)| command.bbox())
                .collect::<Vec<_>>()
        };
        let key_right = tagged_bounds("m1/key")
            .iter()
            .map(|bbox| bbox.x + bbox.width)
            .fold(f64::NEG_INFINITY, f64::max);
        let time_right = tagged_bounds("m1/time")
            .iter()
            .map(|bbox| bbox.x + bbox.width)
            .fold(f64::NEG_INFINITY, f64::max);
        let repeat_left = display
            .commands
            .iter()
            .enumerate()
            .filter(|(index, _)| {
                display.element_ids[*index]
                    .as_deref()
                    .is_some_and(|id| id.contains("m1/barline"))
            })
            .filter_map(|(_, command)| match command {
                RenderCommand::DrawGlyph { codepoint, .. } if *codepoint == smufl::REPEAT_LEFT => {
                    command.bbox()
                }
                _ => None,
            })
            .map(|bbox| bbox.x)
            .fold(f64::INFINITY, f64::min);
        assert!(key_right.is_finite() && time_right.is_finite() && repeat_left.is_finite());
        assert!(
            key_right < repeat_left && time_right < repeat_left,
            "restored key and meter must precede the repeat mark"
        );
    }
}

#[test]
fn second_ending_brackets_signatures_continued_from_the_first_ending() {
    let score = parse_mnx(
        r#"{
        "mnx": {"version": 1},
        "global": {"measures": [
            {"id": "m0", "time": {"count": 4, "unit": 4}, "key": {"fifths": 1}, "repeatStart": {}},
            {"id": "m1", "key": {"fifths": 0}, "time": {"count": 3, "unit": 4},
                "ending": {"duration": 1, "numbers": [1]}, "repeatEnd": {}},
            {"id": "m2", "ending": {"duration": 1, "numbers": [2]}},
            {"id": "m3"}
        ]},
        "parts": [{"id": "p1", "measures": [
            {"clefs": [{"clef": {"sign": "G", "staffPosition": -2}}], "sequences": [{"content": [
                {"duration": {"base": "whole"}, "rest": {}}
            ]}]},
            {"clefs": [{"clef": {"sign": "F", "staffPosition": 2}}], "sequences": [{"content": [
                {"duration": {"base": "half", "dots": 1}, "rest": {}}
            ]}]},
            {"sequences": [{"content": [{"duration": {"base": "half", "dots": 1}, "rest": {}}]}]},
            {"sequences": [{"content": [{"duration": {"base": "whole"}, "rest": {}}]}]}
        ]}],
        "layouts": [{"id": "L", "content": [
            {"type": "staff", "sources": [{"part": "p1"}]}
        ]}],
        "scores": [{"name": "Score", "layout": "L"}]
    }"#,
    )
    .unwrap();
    let resolved = resolve_measures(&score, 0);
    assert!(resolved[2].repeat_ending_brackets);
    assert_eq!(
        resolved[2].repeat_key_restatement_from,
        Some(resolved[0].active_key.clone())
    );
    assert_eq!(
        resolved[2]
            .repeat_key_restatement_from
            .as_ref()
            .map(|previous| previous.cancellation_count(&resolved[2].active_key)),
        Some(1),
        "the second-ending reminder must repeat the key-cancellation natural"
    );
    assert!(resolved[2].repeat_time_restatement.is_some());
    assert!(resolved[2].repeat_clef_restatement);

    let display = layout_with_mnx_scores(&score, &LayoutConfig::default(), 0);
    let reminder_lines = display
        .commands
        .iter()
        .enumerate()
        .filter(|(index, command)| {
            display.element_ids[*index].as_deref() == Some("m2/barline")
                && matches!(command, RenderCommand::DrawLine { .. })
        })
        .count();
    let key_reminder_glyphs = display
        .commands
        .iter()
        .enumerate()
        .filter(|(index, command)| {
            display.element_ids[*index].as_deref() == Some("p0/m2/key")
                && matches!(command, RenderCommand::DrawGlyph { .. })
        })
        .count();
    assert!(
        key_reminder_glyphs > 0,
        "the bracketed reminder must show the cancellation natural"
    );
    let bracket_xs = display
        .commands
        .iter()
        .enumerate()
        .filter(|(index, command)| {
            display.element_ids[*index].as_deref() == Some("m2/barline")
                && matches!(command, RenderCommand::DrawLine { x1, x2, .. }
                    if (x1 - x2).abs() < f64::EPSILON)
        })
        .filter_map(|(_, command)| match command {
            RenderCommand::DrawLine { x1, .. } => Some(*x1),
            _ => None,
        })
        .collect::<Vec<_>>();
    let clef_bounds = display
        .commands
        .iter()
        .enumerate()
        .filter(|(index, _)| display.element_ids[*index].as_deref() == Some("p0/m2/clef"))
        .filter_map(|(_, command)| command.bbox())
        .collect::<Vec<_>>();
    let left_bracket = bracket_xs.iter().copied().fold(f64::INFINITY, f64::min);
    let right_bracket = bracket_xs.iter().copied().fold(f64::NEG_INFINITY, f64::max);
    assert!(
        clef_bounds
            .iter()
            .any(|bounds| bounds.x > left_bracket && bounds.x + bounds.width < right_bracket),
        "the continuing clef must be enclosed by the reminder brackets: {bracket_xs:?}, {clef_bounds:?}"
    );
    assert_eq!(
        reminder_lines, 6,
        "bracketed key, meter, and clef reminders need a left and right bracket"
    );
}

#[test]
fn test_clef_change_after_end_repeat_barline() {
    let score = parse_mnx(
        r#"{
        "mnx": {"version": 1},
        "global": {"measures": [
            {"time": {"count": 4, "unit": 4}, "repeatStart": {}},
            {"repeatEnd": {}},
            {}
        ]},
        "parts": [{"measures": [
            {"clefs": [{"clef": {"sign": "G", "staffPosition": -2}}], "sequences": [{"content": [
                {"duration": {"base": "whole"}, "notes": [{"pitch": {"step": "C", "octave": 5}}]}
            ]}]},
            {"sequences": [{"content": [{"duration": {"base": "whole"}, "rest": {}}]}]},
            {"clefs": [{"clef": {"sign": "F", "staffPosition": 2}}], "sequences": [{"content": [
                {"duration": {"base": "whole"}, "notes": [{"pitch": {"step": "C", "octave": 3}}]}
            ]}]}
        ]}]
    }"#,
    )
    .unwrap();
    let config = LayoutConfig::default();
    for display in [
        layout_score(&score, 0, &config),
        layout_with_mnx_scores(&score, &config, 0),
    ] {
        let clef_left = display
            .commands
            .iter()
            .enumerate()
            .filter(|(index, _)| display.element_ids[*index].as_deref() == Some("p0/m2/clef"))
            .filter_map(|(_, command)| command.bbox())
            .map(|bbox| bbox.x)
            .fold(f64::INFINITY, f64::min);
        let repeat_right = display
            .commands
            .iter()
            .enumerate()
            .filter(|(index, _)| display.element_ids[*index].as_deref() == Some("m2/barline"))
            .filter_map(|(_, command)| match command {
                RenderCommand::DrawGlyph { codepoint, .. } if *codepoint == smufl::REPEAT_RIGHT => {
                    command.bbox()
                }
                _ => None,
            })
            .map(|bbox| bbox.x + bbox.width)
            .fold(f64::NEG_INFINITY, f64::max);
        assert!(clef_left.is_finite() && repeat_right.is_finite());
        assert!(clef_left > repeat_right, "clef must follow the end repeat");
    }
}

/// A navigation fixture with `count` bars on two staves. Every structure also
/// ends with a repeated tail so score length adds playback edges.
fn repeat_navigation_document(structure: &str, count: usize) -> serde_json::Value {
    use serde_json::json;
    let mut global: Vec<_> = (0..count)
        .map(|index| json!({"id": format!("m{index}")}))
        .collect();
    global[0]["time"] = json!({"count": 4, "unit": 4});
    global[2]["repeatStart"] = json!({});
    match structure {
        "repeat" => global[9]["repeatEnd"] = json!({}),
        "endings" => {
            global[8]["ending"] = json!({"numbers": [1], "duration": 1});
            global[8]["repeatEnd"] = json!({});
            global[9]["ending"] = json!({"numbers": [2], "duration": 1});
        }
        _ => {
            global[1]["segno"] = json!({"location": {"fraction": [0, 1]}});
            global[5]["repeatEnd"] = json!({});
            global[6]["coda"] = json!({"location": {"fraction": [1, 1]}});
            global[10]["jump"] = json!({"type": "dsAlCoda", "location": {"fraction": [1, 1]}});
            global[12]["coda"] = json!({"location": {"fraction": [0, 1]}});
        }
    }
    global[count - 4]["repeatStart"] = json!({});
    global[count - 1]["repeatEnd"] = json!({});
    let part = |id: &str| {
        let mut measures: Vec<_> = (0..count)
            .map(|index| {
                json!({"sequences": [{"content": [{
                    "id": format!("{id}e{index}"),
                    "duration": {"base": "whole"},
                    "notes": [{"id": format!("{id}n{index}"), "pitch": {"step": "G", "octave": 4}}]
                }]}]})
            })
            .collect();
        measures[0]["clefs"] = json!([{"clef": {"sign": "G", "staffPosition": -2}}]);
        json!({"id": id, "measures": measures})
    };
    json!({
        "mnx": {"version": 1},
        "global": {"measures": global},
        "parts": [part("p1"), part("p2")],
        "layouts": [{"id": "L", "content": [
            {"type": "staff", "sources": [{"part": "p1"}]},
            {"type": "staff", "sources": [{"part": "p2"}]}
        ]}],
        "scores": [{"name": "Score", "layout": "L"}]
    })
}

/// Local edits under repeats, endings and D.S./coda resolve only the edited
/// bar and its playback successors, however long the score is, and every
/// cached frame matches a cold layout in Page, Horizon and galley views.
#[test]
fn repeat_navigation_edits_resolve_in_proportion_to_the_edit() {
    use serde_json::json;
    let modes = [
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
                horizon_chunk_width: Some(400.0),
                ..LayoutConfig::default()
            },
        ),
        ("galley", LayoutConfig::default()),
    ];
    let edits = ["pitch", "articulation", "dynamic", "ottava", "undo"];
    for (mode, config) in &modes {
        for (structure, edit_bar) in [("repeat", 9), ("endings", 8), ("dsAlCoda", 5)] {
            let mut first_spans = None;
            for count in [24, 72, 240] {
                let mut value = repeat_navigation_document(structure, count);
                let mut score = parse_mnx(&value.to_string()).unwrap();
                let mut cache = setup_cache_with_scoped_reuse();
                assert_cached_mnx_matches_fresh(&score, config, &mut cache);
                let original = value["parts"][0]["measures"][edit_bar].clone();
                let mut spans = Vec::new();
                for edit in edits {
                    let measure = &mut value["parts"][0]["measures"][edit_bar];
                    let event = &mut measure["sequences"][0]["content"][0];
                    match edit {
                        // The sharp changes the courtesy at the repeat return.
                        "pitch" => event["notes"][0]["pitch"]["alter"] = json!(1),
                        "articulation" => {
                            event["markings"] = json!({"staccato": {"placement": "below"}});
                        }
                        "dynamic" => {
                            measure["dynamics"] = json!([{
                                "type": "immediate", "value": "f",
                                "position": {"fraction": [0, 1]}
                            }]);
                        }
                        "ottava" => {
                            measure["ottavas"] = json!([{
                                "value": 1,
                                "position": {"fraction": [0, 1]},
                                "end": {"measure": format!("m{edit_bar}"), "position": {"fraction": [3, 4]}}
                            }]);
                        }
                        _ => *measure = original.clone(),
                    }
                    let previous = score.parts[0].measures[edit_bar].clone();
                    score = parse_mnx(&value.to_string()).unwrap();
                    set_classified_measure_edit(&mut cache, &score, 0, edit_bar, &previous);
                    if *mode == "horizon" {
                        assert_cached_mnx_matches_fresh_within(&score, config, &mut cache, 1e-9);
                    } else {
                        assert_cached_mnx_matches_fresh(&score, config, &mut cache);
                    }
                    assert_eq!(cache.last_resolved_full_span(), 2 * count);
                    spans.push(cache.last_resolved_span());
                }
                assert!(
                    spans.iter().all(|&span| (1..=3).contains(&span)),
                    "{mode}/{structure}/{count}: resolved {spans:?} for {edits:?}"
                );
                let first = first_spans.get_or_insert_with(|| spans.clone());
                assert_eq!(
                    *first, spans,
                    "{mode}/{structure}: resolved cells must not grow with score length"
                );
            }
        }
    }
}

/// A named edit to one measure's MNX, with the editor's dirty bar range.
type MarkingStep<'a> = (
    &'static str,
    std::ops::RangeInclusive<usize>,
    Box<dyn Fn(&mut serde_json::Value) + 'a>,
);

/// Apply each step in turn and compare the cached layout with a cold one.
/// `expected` holds resolved cells per step; `None` is a full staff resolve.
fn assert_marking_steps_match_cold(
    mut value: serde_json::Value,
    config: &LayoutConfig,
    steps: &[MarkingStep<'_>],
    expected: &[Option<usize>],
    context: &str,
) {
    let count = value["parts"][0]["measures"].as_array().unwrap().len();
    let mut score = parse_mnx(&value.to_string()).unwrap();
    let mut cache = setup_cache_with_scoped_reuse();
    assert_cached_mnx_matches_fresh(&score, config, &mut cache);
    for ((name, dirty, edit), expected) in steps.iter().zip(expected) {
        let bar = *dirty.start();
        edit(&mut value["parts"][0]["measures"][bar]);
        let previous = score.parts[0].measures[bar].clone();
        score = parse_mnx(&value.to_string()).unwrap();
        set_classified_measure_range_edit(&mut cache, &score, 0, dirty.clone(), &previous);
        if config.horizon_chunk_width.is_some() {
            assert_cached_horizon_matches_cold_partition(&score, config, &mut cache, 1e-9);
        } else {
            assert_cached_mnx_matches_fresh(&score, config, &mut cache);
        }
        assert_eq!(
            cache.last_resolved_full_span(),
            2 * count,
            "{context}: {name}"
        );
        assert_eq!(
            cache.last_resolved_span(),
            expected.unwrap_or(count),
            "{context}: {name}"
        );
    }
}

/// Edits to markings that cross barlines in a repeated score: hairpin and
/// pedal ends moved across the repeat barline or into an ending, pitches under
/// a beam that crosses a barline inside the repeated section, and an ottava
/// whose end moves across the repeat start. Dirty regions follow the editor.
/// Every cached frame must match a cold layout in Page, Horizon and galley
/// views, and the resolved cells must stay the same at every score length. A
/// clef change in the repeated section is the control that must fall back to
/// resolving the whole staff.
#[test]
fn repeat_navigation_cross_bar_marking_edits_match_cold_layout() {
    use serde_json::{json, Value};
    let modes = [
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
                horizon_chunk_width: Some(400.0),
                ..LayoutConfig::default()
            },
        ),
        ("galley", LayoutConfig::default()),
    ];
    let eighth = |id: &str, step: &str| {
        json!({"id": id, "duration": {"base": "eighth"},
            "notes": [{"id": format!("{id}n"), "pitch": {"step": step, "octave": 5}}]})
    };
    // A beam from the end of bar 3 into bar 4, inside every structure's
    // repeated section.
    let add_cross_bar_beam = |value: &mut Value| {
        value["mnx"]["support"] = json!({"useBeams": true});
        let measures = &mut value["parts"][0]["measures"];
        measures[3]["sequences"][0]["content"] = json!([
            {"duration": {"base": "half"}, "rest": {}},
            {"duration": {"base": "quarter"}, "rest": {}},
            eighth("b3a", "C"),
            eighth("b3b", "D")
        ]);
        measures[4]["sequences"][0]["content"] = json!([
            eighth("b4a", "E"),
            eighth("b4b", "F"),
            {"duration": {"base": "quarter"}, "rest": {}},
            {"duration": {"base": "half"}, "rest": {}}
        ]);
        measures[3]["beams"] = json!([{"events": ["b3a", "b3b", "b4a", "b4b"]}]);
    };
    for (structure, barline_bar) in [("repeat", 9), ("endings", 8), ("dsAlCoda", 5)] {
        // Spanners start in the bar before the barline and end either inside
        // their own bar or past the barline.
        let start = barline_bar - 1;
        let past = format!("m{}", barline_bar + 1);
        let own = format!("m{start}");
        let hairpin = |end: &str| {
            json!([{"type": "gradual", "wedgeType": "increasing",
                "position": {"fraction": [0, 1]},
                "end": {"measure": end, "position": {"fraction": [1, 2]}}}])
        };
        let pedal = |end: &str| {
            json!({"viritura": {"pedals": [{"type": "sustain",
                "position": {"fraction": [0, 1]},
                "end": {"measure": end, "position": {"fraction": [1, 2]}}}]}})
        };
        let ottava = |end: &str| {
            json!([{"value": 1, "position": {"fraction": [0, 1]},
                "end": {"measure": end, "position": {"fraction": [3, 4]}}}])
        };
        // Dirty regions follow the editor, which widens an edit through the
        // old and new end bars of its ottavas and pedals.
        let pedal_dirty = start..=barline_bar + 1;
        let steps: Vec<MarkingStep<'_>> = vec![
            (
                "hairpin across",
                start..=start,
                Box::new(|m| m["dynamics"] = hairpin(&past)),
            ),
            (
                "hairpin back",
                start..=start,
                Box::new(|m| m["dynamics"] = hairpin(&own)),
            ),
            (
                "hairpin across again",
                start..=start,
                Box::new(|m| m["dynamics"] = hairpin(&past)),
            ),
            (
                "hairpin removed",
                start..=start,
                Box::new(|m| m["dynamics"] = json!([])),
            ),
            (
                "pedal across",
                pedal_dirty.clone(),
                Box::new(|m| m["_x"] = pedal(&past)),
            ),
            (
                "pedal back",
                pedal_dirty.clone(),
                Box::new(|m| m["_x"] = pedal(&own)),
            ),
            (
                "pedal across again",
                pedal_dirty.clone(),
                Box::new(|m| m["_x"] = pedal(&past)),
            ),
            (
                "pedal removed",
                pedal_dirty,
                Box::new(|m| m["_x"] = json!({})),
            ),
            (
                "beam start pitch",
                3..=3,
                Box::new(|m| {
                    m["sequences"][0]["content"][3]["notes"][0]["pitch"]["alter"] = json!(1)
                }),
            ),
            (
                "beam end pitch",
                4..=4,
                Box::new(|m| {
                    m["sequences"][0]["content"][1]["notes"][0]["pitch"]["octave"] = json!(4);
                }),
            ),
            ("beam removed", 3..=3, Box::new(|m| m["beams"] = json!([]))),
            (
                "beam restored",
                3..=3,
                Box::new(|m| m["beams"] = json!([{"events": ["b3a", "b3b", "b4a", "b4b"]}])),
            ),
            (
                "ottava across repeat start",
                1..=3,
                Box::new(|m| m["ottavas"] = ottava("m3")),
            ),
            (
                "ottava back",
                1..=3,
                Box::new(|m| m["ottavas"] = ottava("m1")),
            ),
            (
                "ottava across again",
                1..=3,
                Box::new(|m| m["ottavas"] = ottava("m3")),
            ),
            (
                "ottava removed",
                1..=3,
                Box::new(|m| m["ottavas"] = json!([])),
            ),
            // Repeated passages restate clefs, so this must fall back.
            (
                "clef in repeated section",
                4..=4,
                Box::new(|m| m["clefs"] = json!([{"clef": {"sign": "F", "staffPosition": 2}}])),
            ),
            ("clef removed", 4..=4, Box::new(|m| m["clefs"] = json!([]))),
        ];
        // Resolved cells per step; `None` is a full resolve of the edited staff.
        let expected = [
            Some(1),
            Some(1),
            Some(1),
            Some(1),
            Some(3),
            Some(3),
            Some(3),
            Some(3),
            Some(2),
            Some(2),
            Some(1),
            Some(1),
            Some(3),
            Some(3),
            Some(3),
            Some(3),
            None,
            None,
        ];
        assert_eq!(steps.len(), expected.len());
        for (mode, config) in &modes {
            for count in [24, 72, 240] {
                let mut value = repeat_navigation_document(structure, count);
                add_cross_bar_beam(&mut value);
                let context = format!("{mode}/{structure}/{count}");
                assert_marking_steps_match_cold(value, config, &steps, &expected, &context);
            }
        }
    }
}
