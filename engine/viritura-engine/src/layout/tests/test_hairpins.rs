// Auto-generated from tests.rs — test_hairpins
// 3 test(s)

use crate::layout::cache::LayoutCache;
use crate::layout::config::LayoutConfig;
use crate::layout::{layout_score, layout_with_mnx_scores_cached};
use crate::render::*;
use std::collections::HashSet;

fn tuplet_dynamic_lane_document(above: bool, bracket: bool, avoid: bool) -> serde_json::Value {
    let tuplets: Vec<_> =
        (0..2)
            .map(|group| {
                let notes: Vec<_> = ["C", "D", "E", "F", "G"]
                .iter()
                .map(|step| serde_json::json!({
                    "duration": {"base": "16th"},
                    "notes": [{"pitch": {"step": step, "octave": if above { 4 } else { 5 }}}]
                }))
                .collect();
                serde_json::json!({
                    "type": "tuplet",
                    "inner": {"multiple": 5, "duration": {"base": "16th"}},
                    "outer": {"multiple": 4, "duration": {"base": "16th"}},
                    "placement": if (group == 1) == above { "above" } else { "below" },
                    "bracket": if bracket { "yes" } else { "no" },
                    "content": notes
                })
            })
            .chain(std::iter::once(serde_json::json!({
                "duration": {"base": "quarter"},
                "notes": [{"pitch": {"step": "A", "octave": if above { 4 } else { 5 }}}]
            })))
            .collect();
    let placement = if above { "above" } else { "below" };
    serde_json::json!({
        "mnx": {"version": 1},
        "global": {"measures": [{"id": "m0", "time": {"count": 3, "unit": 4}}]},
        "parts": [{"measures": [{
            "sequences": [{"content": tuplets}],
            "dynamics": [
                {"id": "quiet", "type": "immediate", "value": "p",
                 "position": {"fraction": [0, 1]}, "placement": placement},
                {"id": "grow", "type": "gradual", "wedgeType": "increasing",
                 "position": {"fraction": [0, 1]},
                 "end": {"measure": "m0", "position": {"fraction": [1, 2]}},
                 "placement": placement, "_x": {"viritura": {"avoidCollisions": avoid}}},
                {"id": "loud", "type": "immediate", "value": "f",
                 "position": {"fraction": [1, 2]}, "placement": placement}
            ]
        }]}]
    })
}

fn tuplet_dynamic_lane_score(above: bool, bracket: bool, avoid: bool) -> crate::model::Score {
    crate::parse::parse_mnx(&tuplet_dynamic_lane_document(above, bracket, avoid).to_string())
        .unwrap()
}

#[test]
fn dynamics_lane_clears_tuplet_numbers_and_brackets() {
    let config = LayoutConfig {
        sp: 10.0,
        ..LayoutConfig::default()
    };
    for (above, bracket, octave) in [
        (false, false, 5),
        (false, true, 5),
        (true, false, 4),
        (true, true, 4),
        (false, true, 3),
        (true, true, 6),
    ] {
        let mut document = tuplet_dynamic_lane_document(above, bracket, true);
        document["parts"][0]["measures"][0]["sequences"][0]["content"][2]["notes"][0]["pitch"]
            ["octave"] = serde_json::json!(octave);
        let score = crate::parse::parse_mnx(&document.to_string()).unwrap();
        let mut cache = LayoutCache::new();
        let display = layout_with_mnx_scores_cached(&score, &config, 0, Some(&mut cache));
        let warm = layout_with_mnx_scores_cached(&score, &config, 0, Some(&mut cache));
        assert_eq!(
            serde_json::to_value(&display).unwrap(),
            serde_json::to_value(&warm).unwrap()
        );
        let tuplets: Vec<_> = display
            .element_shapes
            .iter()
            .filter(|shape| shape.kind == ElementKind::Tuplet)
            .filter_map(|shape| shape.bbox(&display.commands))
            .collect();
        assert!(!tuplets.is_empty());
        let wedge = display
            .element_bboxes
            .iter()
            .find(|element| element.element_id.ends_with("/hairpingrow"))
            .unwrap();
        let gap = 0.5 * config.sp;
        for tuplet in &tuplets {
            if above {
                assert!(
                    wedge.bbox.y + wedge.bbox.height <= tuplet.y - gap + 0.01,
                    "above hairpin must clear tuplet ink: {:?} vs {tuplet:?}",
                    wedge.bbox
                );
            } else {
                assert!(
                    wedge.bbox.y >= tuplet.y + tuplet.height + gap - 0.01,
                    "below hairpin must clear tuplet ink: {:?} vs {tuplet:?}",
                    wedge.bbox
                );
            }
        }
        let spine = display
            .commands
            .iter()
            .zip(&display.element_ids)
            .find_map(|(command, id)| match command {
                RenderCommand::DrawLine { y1, .. }
                    if id.as_ref().is_some_and(|id| id.ends_with("/hairpingrow")) =>
                {
                    Some(*y1)
                }
                _ => None,
            })
            .unwrap();
        for suffix in ["/dynquiet", "/dynloud"] {
            let baseline = display
                .commands
                .iter()
                .zip(&display.element_ids)
                .find_map(|(command, id)| match command {
                    RenderCommand::DrawGlyph { y, .. }
                        if id.as_ref().is_some_and(|id| id.ends_with(suffix)) =>
                    {
                        Some(*y)
                    }
                    _ => None,
                })
                .unwrap();
            assert!(
                (baseline - 0.5 * config.sp - spine).abs() < 0.01,
                "endpoint dynamics must move with the hairpin"
            );
        }
    }
}

#[test]
fn tuplet_clearance_keeps_chained_hairpins_aligned() {
    let mut document = tuplet_dynamic_lane_document(false, true, true);
    let content = document["parts"][0]["measures"][0]["sequences"][0]["content"]
        .as_array_mut()
        .unwrap();
    let third = content[1].clone();
    content[1]["placement"] = serde_json::json!("above");
    content[2] = third;
    let dynamics = document["parts"][0]["measures"][0]["dynamics"]
        .as_array_mut()
        .unwrap();
    dynamics[1]["end"]["position"]["fraction"] = serde_json::json!([1, 4]);
    dynamics[2]["position"]["fraction"] = serde_json::json!([1, 4]);
    dynamics.push(serde_json::json!({
        "id": "fade", "type": "gradual", "wedgeType": "decreasing",
        "position": {"fraction": [1, 4]},
        "end": {"measure": "m0", "position": {"fraction": [3, 4]}},
        "placement": "below"
    }));
    dynamics.push(serde_json::json!({
        "id": "end", "type": "immediate", "value": "pp",
        "position": {"fraction": [3, 4]}, "placement": "below"
    }));
    let score = crate::parse::parse_mnx(&document.to_string()).unwrap();
    let config = LayoutConfig {
        sp: 10.0,
        ..LayoutConfig::default()
    };
    let display = layout_score(&score, 0, &config);
    let spines: Vec<_> = display
        .commands
        .iter()
        .zip(&display.element_ids)
        .filter_map(|(command, id)| match command {
            RenderCommand::DrawLine { y1, .. }
                if id.as_ref().is_some_and(|id| id.ends_with("/hairpingrow")) =>
            {
                Some(*y1)
            }
            RenderCommand::DrawLine { y2, .. }
                if id.as_ref().is_some_and(|id| id.ends_with("/hairpinfade")) =>
            {
                Some(*y2)
            }
            _ => None,
        })
        .collect();
    assert_eq!(spines.len(), 4);
    for pair in spines.windows(2) {
        assert!(
            (pair[0] - pair[1]).abs() < 0.01,
            "chained hairpins must share their dynamics line: {spines:?}"
        );
    }
}

#[test]
fn tuplet_dynamic_lanes_preserve_manual_positioning() {
    let config = LayoutConfig {
        sp: 10.0,
        ..LayoutConfig::default()
    };
    let disabled = layout_score(&tuplet_dynamic_lane_score(false, true, false), 0, &config);
    let mut manual_score = tuplet_dynamic_lane_score(false, true, true);
    manual_score.parts[0].measures[0].dynamics.as_mut().unwrap()[1].manual_offset =
        Some([0.0, 2.0]);
    let manual = layout_score(&manual_score, 0, &config);
    let automatic = layout_score(&tuplet_dynamic_lane_score(false, true, true), 0, &config);
    let bounds = |display: &DisplayList, id: &str| {
        display
            .element_bboxes
            .iter()
            .find(|bbox| bbox.element_id.ends_with(id))
            .unwrap()
            .bbox
            .clone()
    };
    assert!(bounds(&automatic, "/hairpingrow").y > bounds(&disabled, "/hairpingrow").y + config.sp);
    for id in ["/dynquiet", "/dynloud"] {
        assert_eq!(bounds(&manual, id), bounds(&disabled, id));
        assert!(bounds(&automatic, id).y > bounds(&disabled, id).y);
    }

    let mut pinned_endpoint = tuplet_dynamic_lane_score(false, true, true);
    pinned_endpoint.parts[0].measures[0]
        .dynamics
        .as_mut()
        .unwrap()[0]
        .avoid_collisions = Some(false);
    let mut pinned_disabled = pinned_endpoint.clone();
    pinned_disabled.parts[0].measures[0]
        .dynamics
        .as_mut()
        .unwrap()[1]
        .avoid_collisions = Some(false);
    let pinned_disabled = layout_score(&pinned_disabled, 0, &config);
    let pinned = layout_score(&pinned_endpoint, 0, &config);
    for id in ["/dynquiet", "/dynloud"] {
        assert_eq!(bounds(&pinned, id), bounds(&pinned_disabled, id));
    }
}

#[test]
fn paged_tuplet_dynamic_lane_stays_inside_printable_margins() {
    let mut document = tuplet_dynamic_lane_document(false, true, true);
    let sounding = document["parts"][0].clone();
    let mut parts: Vec<_> = (0..7)
        .map(|index| {
            serde_json::json!({
                "id": format!("rest-{index}"),
                "measures": [{"sequences": [{"content": [{
                    "duration": {"base": "half", "dots": 1}, "rest": {}
                }]}]}]
            })
        })
        .collect();
    let mut sounding = sounding;
    sounding["id"] = serde_json::json!("tuplet");
    parts.push(sounding);
    document["parts"] = serde_json::json!(parts);
    let content: Vec<_> = (0..7)
        .map(|index| {
            serde_json::json!({
                "type": "staff", "sources": [{"part": format!("rest-{index}")}]
            })
        })
        .chain(std::iter::once(serde_json::json!({
            "type": "staff", "sources": [{"part": "tuplet"}]
        })))
        .collect();
    document["layouts"] = serde_json::json!([{"id": "L", "content": content}]);
    document["scores"] = serde_json::json!([{"name": "Score", "layout": "L",
        "pages": [{"systems": [{"measure": "m0"}]}]}]);
    let score = crate::parse::parse_mnx(&document.to_string()).unwrap();
    let config = LayoutConfig {
        sp: 10.0,
        page_width: Some(1000.0),
        page_height: 130.0,
        page_margin_top: 5.0,
        page_margin_bottom: 5.0,
        ..LayoutConfig::default()
    };
    let display = crate::layout::layout_with_mnx_scores(&score, &config, 0);
    let bottom = (config.page_height - config.page_margin_bottom) * config.sp;
    for element in &display.element_bboxes {
        assert!(
            element.bbox.y + element.bbox.height <= bottom + 0.01,
            "{} crosses printable bottom: {:?}",
            element.element_id,
            element.bbox
        );
    }

    document["layouts"][0]["content"]
        .as_array_mut()
        .unwrap()
        .swap(0, 7);
    let score = crate::parse::parse_mnx(&document.to_string()).unwrap();
    let config = LayoutConfig {
        page_height: 95.0,
        ..config
    };
    let display = crate::layout::layout_with_mnx_scores(&score, &config, 0);
    let next_staff = display
        .measure_bounds
        .iter()
        .find(|bounds| bounds.staff_index == 1)
        .unwrap();
    for element in display.element_bboxes.iter().filter(|element| {
        element.element_id.starts_with("p7/")
            && (element.element_id.contains("/dyn") || element.element_id.contains("/hairpin"))
    }) {
        assert!(
            next_staff.y - element.bbox.y - element.bbox.height
                >= config.min_intra_staff_clearance * config.sp - 0.01,
            "{} must retain interstaff clearance: {:?} vs next staff {}",
            element.element_id,
            element.bbox,
            next_staff.y
        );
    }
}

#[test]
fn test_hairpin_crescendo_render() {
    // Load hairpins.mnx: crescendo in m1, decrescendo in m2
    let json = std::fs::read_to_string(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../mnx/fixtures/notation/hairpins.mnx"
    ))
    .expect("Failed to read hairpins.mnx");
    let score = crate::parse::parse_mnx(&json).expect("Failed to parse hairpins.mnx");
    let config = LayoutConfig::default();
    let dl = layout_score(&score, 0, &config);
    let sp = config.sp;
    let staff_y = config.margin_top * sp;
    let staff_bottom = staff_y + 4.0 * sp;

    // Hairpins are drawn as pairs of converging/diverging lines below the staff.
    // Look for lines below the staff that form the wedge shape.
    let below_staff_diag_lines: Vec<_> = dl
        .commands
        .iter()
        .filter(|cmd| {
            if let RenderCommand::DrawLine { y1, y2, x1, x2, .. } = cmd {
                // Non-horizontal, non-vertical lines below staff
                let below = *y1 > staff_bottom && *y2 > staff_bottom;
                let not_horiz = (*y1 - *y2).abs() > 0.1;
                let not_vert = (*x1 - *x2).abs() > 0.1;
                below && not_horiz && not_vert
            } else {
                false
            }
        })
        .collect();

    // Should have at least 4 diagonal lines (2 per hairpin × 2 hairpins)
    assert!(
        below_staff_diag_lines.len() >= 4,
        "Expected at least 4 hairpin lines below staff, got {}",
        below_staff_diag_lines.len()
    );
}

#[test]
fn test_hairpin_wedge_opening_angle() {
    // Verify that crescendo opens to the right (y values diverge at end)
    // and decrescendo opens to the left (y values diverge at start)
    let json = std::fs::read_to_string(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../mnx/fixtures/notation/hairpins.mnx"
    ))
    .expect("Failed to read hairpins.mnx");
    let score = crate::parse::parse_mnx(&json).expect("Failed to parse hairpins.mnx");

    let config = LayoutConfig::default();
    let dl = layout_score(&score, 0, &config);
    let sp = config.sp;
    let staff_y = config.margin_top * sp;
    let staff_bottom = staff_y + 4.0 * sp;

    // Collect all diagonal lines below staff
    let diag_lines: Vec<(f64, f64, f64, f64)> = dl
        .commands
        .iter()
        .filter_map(|cmd| {
            if let RenderCommand::DrawLine { x1, y1, x2, y2, .. } = cmd {
                let below = *y1 > staff_bottom && *y2 > staff_bottom;
                let not_horiz = (*y1 - *y2).abs() > 0.1;
                let not_vert = (*x1 - *x2).abs() > 0.1;
                if below && not_horiz && not_vert {
                    Some((*x1, *y1, *x2, *y2))
                } else {
                    None
                }
            } else {
                None
            }
        })
        .collect();

    assert!(
        diag_lines.len() >= 2,
        "Need at least 2 diagonal lines for a hairpin"
    );

    // For crescendo (first pair): lines should converge at x1 (same y1) and diverge at x2
    // Find a pair that shares approximately the same x1 (start of crescendo)
    let mut found_crescendo_pair = false;
    for i in 0..diag_lines.len() {
        for j in (i + 1)..diag_lines.len() {
            let (ax1, _ay1, ax2, ay2) = diag_lines[i];
            let (bx1, _by1, bx2, by2) = diag_lines[j];
            // Same start x (within tolerance)
            if (ax1 - bx1).abs() < 1.0 && (ax2 - bx2).abs() < 1.0 {
                // End y values should diverge (one above center, one below)
                let spread = (ay2 - by2).abs();
                if spread > 0.5 * sp {
                    found_crescendo_pair = true;
                    break;
                }
            }
        }
        if found_crescendo_pair {
            break;
        }
    }
    assert!(
        found_crescendo_pair,
        "Expected a crescendo/decrescendo wedge pair with diverging end points"
    );
}

#[test]
fn test_hairpin_orient_above_places_wedge_above_staff() {
    let json = r#"{
        "mnx": { "version": 1 },
        "global": { "measures": [{ "id": "m1", "time": { "count": 4, "unit": 4 } }] },
        "parts": [{ "measures": [{
            "sequences": [{ "content": [{ "duration": { "base": "whole" }, "rest": {} }] }],
            "dynamics": [{
                "id": "above-hairpin",
                "type": "gradual",
                "position": { "fraction": [0, 1] },
                "end": { "measure": "m1", "position": { "fraction": [1, 1] } },
                "wedgeType": "increasing",
                "placement": "above"
            }]
        }] }]
    }"#;
    let score = crate::parse::parse_mnx(json).expect("parse above hairpin");
    let config = LayoutConfig::default();
    let dl = layout_score(&score, 0, &config);
    let staff_y = config.margin_top * config.sp;
    let wedge_lines: Vec<_> = dl
        .commands
        .iter()
        .zip(dl.element_ids.iter())
        .filter_map(|(command, id)| {
            if id.as_deref() == Some("p0/m0/hairpinabove-hairpin") {
                if let RenderCommand::DrawLine { y1, y2, .. } = command {
                    return Some((*y1, *y2));
                }
            }
            None
        })
        .collect();
    assert_eq!(wedge_lines.len(), 2);
    assert!(
        wedge_lines
            .iter()
            .all(|(y1, y2)| *y1 < staff_y && *y2 < staff_y),
        "above hairpin must remain above staff top {staff_y}: {wedge_lines:?}"
    );
}

#[test]
fn test_cross_measure_hairpin_keeps_full_horizontal_span() {
    let json = r#"{
        "mnx": {"version": 1},
        "global": {"measures": [
            {"id": "m1", "time": {"count": 4, "unit": 4}},
            {"id": "m2"}
        ]},
        "parts": [{"measures": [
            {
                "dynamics": [
                    {"id": "start-p", "type": "immediate", "position": {"fraction": [0, 1]}, "value": "p"},
                    {"id": "cross-bar", "type": "gradual", "position": {"fraction": [0, 1]},
                     "end": {"measure": "m2", "position": {"fraction": [1, 1]}},
                     "wedgeType": "increasing", "visuallyContinues": "start-p"}
                ],
                "sequences": [{"content": [
                    {"id": "source", "duration": {"base": "whole"},
                     "notes": [{"id": "source-note", "pitch": {"step": "C", "octave": 4},
                                "ties": [{"target": "target-note"}]}]}
                ]}]
            },
            {
                "sequences": [{"content": [
                    {"id": "target", "duration": {"base": "whole"},
                     "notes": [{"id": "target-note", "pitch": {"step": "C", "octave": 4}}]}
                ]}]
            }
        ]}]
    }"#;
    let score = crate::parse::parse_mnx(json).expect("parse cross-measure hairpin");
    let config = LayoutConfig::default();
    let dl = layout_score(&score, 0, &config);
    let lines: Vec<_> = dl
        .commands
        .iter()
        .zip(&dl.element_ids)
        .filter_map(|(command, id)| {
            if id.as_deref() != Some("p0/m0/hairpincross-bar") {
                return None;
            }
            if let RenderCommand::DrawLine { x1, x2, .. } = command {
                return Some((*x1, *x2));
            }
            None
        })
        .collect();

    assert_eq!(lines.len(), 2);
    assert!(
        lines.iter().all(|(x1, x2)| x2 - x1 > 10.0 * config.sp),
        "cross-measure wedge collapsed: {lines:?}"
    );
}

#[test]
fn mahler_inline_expression_clears_the_cello_tie_with_its_dynamic() {
    use crate::layout::cache::LayoutCache;
    use crate::layout::layout_with_mnx_scores_cached;
    let score = crate::parse::parse_mnx(include_str!(
        "../../../../../mnx/fixtures/issue-773/Mahler-DerAbschied-Patterson-p1-2.mnx"
    ))
    .unwrap();
    let config = LayoutConfig {
        page_width: Some(2000.0),
        ..LayoutConfig::default()
    };
    let mut cache = LayoutCache::new();
    for pass in 0..3 {
        let display =
            layout_with_mnx_scores_cached(&score, &config, 0, (pass != 0).then_some(&mut cache));
        let (eid, baseline) = display
            .commands
            .iter()
            .zip(&display.element_ids)
            .find_map(|(command, id)| match command {
                RenderCommand::DrawText { text, y, .. } if text == "emerge from piano" => {
                    Some((id.as_deref().unwrap(), *y))
                }
                _ => None,
            })
            .expect("cello expression");
        let (left, right, top, _) =
            crate::layout::render_annotations::marking_extent(&display, 0, eid).unwrap();
        let tie_edge = display
            .commands
            .iter()
            .zip(&display.element_ids)
            .filter_map(|(command, id)| {
                if !id
                    .as_deref()
                    .is_some_and(|id| id.starts_with("tie/") && id.contains("/ev2268n1"))
                {
                    return None;
                }
                if let RenderCommand::DrawFilledBezier {
                    x1,
                    y1,
                    ocx1,
                    ocy1,
                    ocx2,
                    ocy2,
                    x2,
                    y2,
                    ..
                } = command
                {
                    crate::layout::render_annotations::tie_lower_edge_over_span(
                        (*x1, *y1),
                        (*ocx1, *ocy1),
                        (*ocx2, *ocy2),
                        (*x2, *y2),
                        left,
                        right,
                    )
                } else {
                    None
                }
            })
            .max_by(f64::total_cmp)
            .expect("tie above expression");
        assert!(
            top >= tie_edge + 0.5 * config.sp - 1e-6,
            "expression ink must clear tie: top={top}, tie={tie_edge}"
        );
        let dynamic_baseline = display
            .commands
            .iter()
            .zip(&display.element_ids)
            .find_map(|(command, id)| match command {
                RenderCommand::DrawGlyph { y, .. }
                    if id.as_deref().is_some_and(|id| id.starts_with("p4/m4/dyn")) =>
                {
                    Some(*y)
                }
                _ => None,
            })
            .expect("cello pp");
        assert!((baseline - dynamic_baseline).abs() < 1e-6);
    }
}

fn slur_dynamic_expression_score() -> crate::model::Score {
    let json = r#"{
        "mnx": {"version": 1},
        "global": {"measures": [{"id": "m1", "time": {"count": 4, "unit": 4}}]},
        "parts": [{"measures": [{
            "clefs": [{"clef": {"sign": "G", "staffPosition": -2}}],
            "text": [
                {"type": "expression", "text": [{"text": "cresc."}], "position": {"fraction": [0, 1]}}
            ],
            "dynamics": [
                {"id": "start-p", "type": "immediate", "position": {"fraction": [0, 1]}, "value": "p"},
                {"id": "under-slur", "type": "gradual", "position": {"fraction": [0, 1]},
                 "end": {"measure": "m1", "position": {"fraction": [3, 4]}},
                 "wedgeType": "increasing", "visuallyContinues": "start-p"}
            ],
            "sequences": [{"content": [
                {"id": "slur-source", "duration": {"base": "quarter"},
                 "notes": [{"pitch": {"step": "C", "octave": 4}}],
                 "slurs": [{"target": "slur-target", "side": "down"}]},
                {"duration": {"base": "quarter"}, "notes": [{"pitch": {"step": "D", "octave": 4}}]},
                {"id": "slur-target", "duration": {"base": "quarter"},
                 "notes": [{"pitch": {"step": "E", "octave": 4}}]},
                {"duration": {"base": "quarter"}, "notes": [{"pitch": {"step": "F", "octave": 4}}]}
            ]}]
        }]}]
    }"#;
    crate::parse::parse_mnx(json).unwrap()
}

#[test]
fn manually_placed_inline_expressions_do_not_ride_moved_dynamics() {
    for manual_offset in [false, true] {
        let mut score = slur_dynamic_expression_score();
        let expression = &mut score.parts[0].measures[0].expressions.as_mut().unwrap()[0];
        if manual_offset {
            expression.manual_offset = Some([0.0, 1.0]);
        } else {
            expression.avoid_collisions = Some(false);
        }
        let config = LayoutConfig::default();
        let with_slur = layout_score(&score, 0, &config);
        for content in &mut score.parts[0].measures[0].sequences[0].content {
            if let crate::model::SequenceContent::Event(event) = content {
                event.slurs = None;
            }
        }
        let without_slur = layout_score(&score, 0, &config);
        let baseline = |display: &DisplayList, eid: &str| {
            display
                .commands
                .iter()
                .zip(&display.element_ids)
                .find_map(|(command, id)| {
                    if id.as_deref() != Some(eid) {
                        return None;
                    }
                    match command {
                        RenderCommand::DrawText { y, .. } | RenderCommand::DrawGlyph { y, .. } => {
                            Some(*y)
                        }
                        _ => None,
                    }
                })
                .unwrap()
        };
        assert!(
            (baseline(&with_slur, "p0/m0/expr0") - baseline(&without_slur, "p0/m0/expr0")).abs()
                < 1e-6
        );
        assert!(
            baseline(&with_slur, "p0/m0/dynstart-p")
                > baseline(&without_slur, "p0/m0/dynstart-p") + 0.5 * config.sp
        );
    }
}

#[test]
fn test_dynamic_pinned_hairpin_clears_slur_over_full_span() {
    let config = LayoutConfig::default();
    let dl = layout_score(&slur_dynamic_expression_score(), 0, &config);
    let slur = dl
        .slur_geometries
        .iter()
        .find(|geometry| geometry.curve_dir > 0.0)
        .expect("below slur");
    let slur_bottom = slur.p0_y.max(slur.p1_y).max(slur.p2_y).max(slur.p3_y) + slur.thickness * 0.5;
    let hairpin_top = dl
        .commands
        .iter()
        .zip(dl.element_ids.iter())
        .filter_map(|(command, id)| {
            if id.as_deref() != Some("p0/m0/hairpinunder-slur") {
                return None;
            }
            match command {
                RenderCommand::DrawLine { y1, y2, .. } => Some(y1.min(*y2)),
                _ => None,
            }
        })
        .min_by(f64::total_cmp)
        .expect("hairpin lines");
    let dynamic_baseline = dl
        .commands
        .iter()
        .zip(dl.element_ids.iter())
        .find_map(|(command, id)| match (command, id.as_deref()) {
            (RenderCommand::DrawGlyph { y, .. }, Some("p0/m0/dynstart-p")) => Some(*y),
            _ => None,
        })
        .expect("p dynamic baseline");
    let expression_baseline = dl
        .commands
        .iter()
        .zip(dl.element_ids.iter())
        .find_map(|(command, id)| match (command, id.as_deref()) {
            (RenderCommand::DrawText { y, text, .. }, Some("p0/m0/expr0")) if text == "cresc." => {
                Some(*y)
            }
            _ => None,
        })
        .expect("cresc. expression baseline");

    assert!(
        hairpin_top >= slur_bottom + 0.4 * config.sp,
        "hairpin must clear the slur across its full span: top={hairpin_top:.2}, \
         slur_bottom={slur_bottom:.2}"
    );
    assert!(
        (dynamic_baseline - expression_baseline).abs() < 1.0e-9,
        "co-located p and cresc. must retain one baseline after slur clearance"
    );
}

#[test]
fn test_rhapsody_rehearsal_28_violin_hairpin_clears_slur() {
    let json = include_str!("../../../../../mnx/scores/Rhapsody in Blue.mnx");
    let score = crate::parse::parse_mnx(json).expect("parse Rhapsody");
    let config = LayoutConfig {
        page_width: None,
        horizon_chunk_width: Some(3000.0),
        ..LayoutConfig::default()
    };
    let mut cache = LayoutCache::new();
    let dl = layout_with_mnx_scores_cached(&score, &config, 29, Some(&mut cache));
    let hairpin_id = "p28/m302/hairpin9487eb6c-01f9-7cba-8995-37820ee3b3a7";
    let hairpin_lines: Vec<_> = dl
        .commands
        .iter()
        .zip(dl.element_ids.iter())
        .filter_map(|(command, id)| {
            if id.as_deref() != Some(hairpin_id) {
                return None;
            }
            match command {
                RenderCommand::DrawLine { x1, y1, x2, y2, .. } => Some((*x1, *y1, *x2, *y2)),
                _ => None,
            }
        })
        .collect();
    assert_eq!(hairpin_lines.len(), 2, "rehearsal-28 Violin I hairpin");
    let x_lo = hairpin_lines
        .iter()
        .flat_map(|line| [line.0, line.2])
        .fold(f64::INFINITY, f64::min);
    let x_hi = hairpin_lines
        .iter()
        .flat_map(|line| [line.0, line.2])
        .fold(f64::NEG_INFINITY, f64::max);
    let hairpin_top = hairpin_lines
        .iter()
        .flat_map(|line| [line.1, line.3])
        .fold(f64::INFINITY, f64::min);
    let relevant_slurs: Vec<_> = dl
        .slur_geometries
        .iter()
        .filter(|geometry| {
            geometry.curve_dir > 0.0
                && geometry.p3_x.max(geometry.p0_x) >= x_lo
                && geometry.p0_x.min(geometry.p3_x) <= x_hi
                && geometry.p0_y > hairpin_top - 4.0 * config.sp
                && geometry.p0_y < hairpin_top + 2.0 * config.sp
        })
        .cloned()
        .collect();
    let sampled_bottom =
        crate::layout::render_annotations::lowest_slur_edge_below(&relevant_slurs, x_lo, x_hi)
            .expect("sampled slur edge");
    let nearby_tie_bottom = dl
        .commands
        .iter()
        .enumerate()
        .filter_map(|(index, command)| {
            let is_tie = dl
                .element_ids
                .get(index)
                .and_then(|id| id.as_deref())
                .is_some_and(|id| id.starts_with("tie/"));
            if !is_tie {
                return None;
            }
            let RenderCommand::DrawFilledBezier {
                x1,
                y1,
                x2,
                y2,
                ocx1,
                ocy1,
                ocx2,
                ocy2,
                ..
            } = command
            else {
                return None;
            };
            if *ocy1 <= *y1
                || x1.max(*x2) < x_lo
                || x1.min(*x2) > x_hi
                || *y1 < hairpin_top - 4.0 * config.sp
                || *y1 > hairpin_top + 2.0 * config.sp
            {
                return None;
            }
            crate::layout::render_annotations::tie_lower_edge_over_span(
                (*x1, *y1),
                (*ocx1, *ocy1),
                (*ocx2, *ocy2),
                (*x2, *y2),
                x_lo,
                x_hi,
            )
        })
        .max_by(f64::total_cmp)
        .expect("nearby below tie");
    assert!(
        hairpin_top >= sampled_bottom + 0.9 * config.sp,
        "rehearsal-28 hairpin must clear its slur: top={hairpin_top:.2}, \
         slur_bottom={sampled_bottom:.2}"
    );
    assert!(
        hairpin_top >= nearby_tie_bottom + 0.9 * config.sp,
        "rehearsal-28 hairpin must clear its tie: top={hairpin_top:.2}, \
         tie_bottom={nearby_tie_bottom:.2}"
    );
}

#[test]
fn test_hairpin_position_below_staff() {
    let json = std::fs::read_to_string(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../mnx/fixtures/notation/hairpins.mnx"
    ))
    .expect("Failed to read hairpins.mnx");
    let score = crate::parse::parse_mnx(&json).expect("Failed to parse hairpins.mnx");

    let config = LayoutConfig::default();
    let dl = layout_score(&score, 0, &config);
    let sp = config.sp;
    let staff_y = config.margin_top * sp;
    let staff_bottom = staff_y + 4.0 * sp;
    let min_y = staff_bottom + config.dynamics_min_distance * sp;

    // All hairpin lines should be at or below the minimum dynamics distance
    let diag_lines: Vec<(f64, f64)> = dl
        .commands
        .iter()
        .filter_map(|cmd| {
            if let RenderCommand::DrawLine { y1, y2, x1, x2, .. } = cmd {
                let below = *y1 > staff_bottom && *y2 > staff_bottom;
                let not_horiz = (*y1 - *y2).abs() > 0.1;
                let not_vert = (*x1 - *x2).abs() > 0.1;
                if below && not_horiz && not_vert {
                    Some((*y1, *y2))
                } else {
                    None
                }
            } else {
                None
            }
        })
        .collect();

    assert!(!diag_lines.is_empty(), "Should have hairpin lines");
    for (y1, y2) in &diag_lines {
        let center_y = (y1 + y2) / 2.0;
        // Center should be at or below the minimum distance
        assert!(
            center_y >= min_y - 2.0 * sp,
            "Hairpin center y={} should be near or below min_y={}",
            center_y,
            min_y
        );
    }
}

#[test]
fn test_hairpin_element_ids_tagged() {
    let json = std::fs::read_to_string(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../mnx/fixtures/notation/hairpins.mnx"
    ))
    .expect("Failed to read hairpins.mnx");
    let score = crate::parse::parse_mnx(&json).expect("Failed to parse hairpins.mnx");

    let config = LayoutConfig::default();
    let dl = layout_score(&score, 0, &config);

    // Hairpins should be tagged with element IDs like "p0/m0/hairpin0"
    let hairpin_ids: Vec<_> = dl
        .element_ids
        .iter()
        .filter_map(|id| id.as_ref())
        .filter(|id| id.contains("/hairpin"))
        .collect();
    assert!(
        !hairpin_ids.is_empty(),
        "Hairpin render commands should have element IDs"
    );

    // Each hairpin produces 2 tagged commands (two lines of the wedge)
    // Verify format: p{N}/m{N}/hairpin{N}
    for id in &hairpin_ids {
        assert!(
            id.starts_with("p"),
            "Hairpin ID should start with 'p': {}",
            id
        );
        assert!(id.contains("/m"), "Hairpin ID should contain '/m': {}", id);
        assert!(
            id.contains("/hairpin"),
            "Hairpin ID should contain '/hairpin': {}",
            id
        );
    }

    // Count unique hairpin IDs — each should have exactly 2 commands
    let unique_ids: HashSet<_> = hairpin_ids.iter().collect();
    for uid in &unique_ids {
        let count = hairpin_ids.iter().filter(|id| id == uid).count();
        assert_eq!(
            count, 2,
            "Hairpin {} should tag exactly 2 commands, got {}",
            uid, count
        );
    }
}

#[test]
fn test_hairpin_mid_measure_placement() {
    // Hairpin starts at beat 2 within a whole-note measure.
    // Should render at proportional position, not snapped to the whole note.
    let json = r#"{
        "mnx": {"version": 1},
        "global": {"measures": [{"id": "m1", "time": {"count": 4, "unit": 4}}]},
        "parts": [{"measures": [{
            "clefs": [{"clef": {"sign": "G", "staffPosition": -2}}],
            "dynamics": [{
                "type": "gradual",
                "position": {"fraction": [2, 4]},
                "end": {"measure": "m1", "position": {"fraction": [3, 4]}},
                "wedgeType": "increasing"
            }],
            "sequences": [{"content": [
                {"duration": {"base": "whole"}, "notes": [{"pitch": {"step": "C", "octave": 4}}]}
            ]}]
        }]}]
    }"#;

    let score = crate::parse::parse_mnx(json).unwrap();
    let config = LayoutConfig::default();
    let dl = layout_score(&score, 0, &config);

    let hairpin_bboxes: Vec<_> = dl
        .element_bboxes
        .iter()
        .filter(|eb| eb.element_id.contains("/hairpin"))
        .collect();
    assert_eq!(hairpin_bboxes.len(), 1, "Expected 1 hairpin bbox");

    let hb = &hairpin_bboxes[0];
    // The whole note bbox starts near the measure prefix
    let note_bboxes: Vec<_> = dl
        .element_bboxes
        .iter()
        .filter(|eb| eb.element_id.contains("/s0/"))
        .collect();
    assert!(!note_bboxes.is_empty(), "Should have note bboxes");
    let note_x = note_bboxes[0].bbox.x;

    // Hairpin at beat 2/4 should start well to the right of the note at beat 0
    assert!(hb.bbox.x > note_x + 10.0,
        "Hairpin at beat 2 should be positioned to the right of the whole note, got hairpin.x={:.1} vs note.x={:.1}",
        hb.bbox.x, note_x);
}

#[test]
fn paged_hairpin_placement_ignores_dynamics_on_other_pages() {
    fn target_hairpin_y(
        has_prior_page_dynamic: bool,
        has_other_staff_dynamic: bool,
        page_width: Option<f64>,
    ) -> Vec<(f64, f64)> {
        let prior_dynamics = if has_prior_page_dynamic {
            r#","dynamics":[{"id":"prior","type":"immediate","position":{"fraction":[0,1]},"value":"f","placement":"above"}]"#
        } else {
            ""
        };
        let other_staff_dynamics = if has_other_staff_dynamic {
            r#""dynamics":[{"id":"other-staff","type":"immediate","position":{"fraction":[0,1]},"value":"f","placement":"above"}],"#
        } else {
            ""
        };
        let json = format!(
            r#"{{
                "mnx":{{"version":1}},
                "global":{{"measures":[{{"id":"m1","time":{{"count":4,"unit":4}}}},{{"id":"m2"}}]}},
                "parts":[{{"id":"p1","name":"Part","measures":[
                    {{"sequences":[{{"content":[{{"duration":{{"base":"whole"}},"notes":[{{"pitch":{{"step":"C","octave":4}}}}]}}]}}]{prior_dynamics}}},
                    {{"dynamics":[{{"id":"target","type":"gradual","position":{{"fraction":[0,1]}},"end":{{"measure":"m2","position":{{"fraction":[3,4]}}}},"wedgeType":"increasing","placement":"above"}}],
                     "sequences":[{{"content":[{{"duration":{{"base":"whole"}},"notes":[{{"pitch":{{"step":"D","octave":4}}}}]}}]}}]}}
                ]}},{{"id":"p2","name":"Other part","measures":[
                    {{"sequences":[{{"fullMeasure":{{"visualDuration":{{"base":"whole"}}}}}}]}},
                    {{{other_staff_dynamics}"sequences":[{{"fullMeasure":{{"visualDuration":{{"base":"whole"}}}}}}]}}
                ]}}],
                "layouts":[{{"id":"L","content":[
                    {{"type":"staff","sources":[{{"part":"p2"}}]}},
                    {{"type":"staff","sources":[{{"part":"p1"}}]}}
                ]}}],
                "scores":[{{"name":"Test","layout":"L","pages":[
                    {{"systems":[{{"measure":"m1"}}]}},
                    {{"systems":[{{"measure":"m2"}}]}}
                ]}}]
            }}"#
        );
        let score = crate::parse::parse_mnx(&json).unwrap();
        let display = crate::layout::layout_with_mnx_scores(
            &score,
            &LayoutConfig {
                page_width,
                ..LayoutConfig::default()
            },
            0,
        );
        let target_id = "p0/m1/hairpintarget";
        let ys: Vec<_> = display
            .commands
            .iter()
            .zip(&display.element_ids)
            .filter_map(|(command, id)| {
                if id.as_deref() != Some(target_id) {
                    return None;
                }
                match command {
                    RenderCommand::DrawLine { y1, y2, .. } => Some((*y1, *y2)),
                    _ => None,
                }
            })
            .collect();
        assert_eq!(ys.len(), 2, "target hairpin strokes should render");
        ys
    }

    let baseline_page = target_hairpin_y(false, false, Some(1000.0));
    assert_eq!(
        target_hairpin_y(true, false, Some(1000.0)),
        baseline_page,
        "a prior page's dynamics must not push this page's hairpin"
    );
    assert_eq!(
        target_hairpin_y(false, true, None),
        target_hairpin_y(false, false, None),
        "another staff's dynamics must not push this Horizon hairpin"
    );
}

#[test]
fn test_hairpin_spine_aligns_to_dynamic_midline() {
    // A crescendo that begins at a dynamic should pin its spine to the optical
    // midline of the dynamic letters (~0.5sp above the glyph baseline), not to
    // an independent below-staff collision pass.
    let json = r#"{
        "mnx": {"version": 1},
        "global": {"measures": [{"id": "m1", "time": {"count": 4, "unit": 4}}]},
        "parts": [{"measures": [{
            "clefs": [{"clef": {"sign": "G", "staffPosition": -2}}],
            "dynamics": [
                {"type": "immediate", "position": {"fraction": [0, 1]}, "value": "p"},
                {"type": "gradual",
                "position": {"fraction": [0, 1]},
                "end": {"measure": "m1", "position": {"fraction": [3, 4]}},
                "wedgeType": "increasing"}
            ],
            "sequences": [{"content": [
                {"duration": {"base": "quarter"}, "notes": [{"pitch": {"step": "C", "octave": 4}}]},
                {"duration": {"base": "quarter"}, "notes": [{"pitch": {"step": "D", "octave": 4}}]},
                {"duration": {"base": "quarter"}, "notes": [{"pitch": {"step": "E", "octave": 4}}]},
                {"duration": {"base": "quarter"}, "notes": [{"pitch": {"step": "F", "octave": 4}}]}
            ]}]
        }]}]
    }"#;

    let score = crate::parse::parse_mnx(json).unwrap();
    let config = LayoutConfig::default();
    let dl = layout_score(&score, 0, &config);
    let sp = config.sp;

    // Dynamic glyph baseline Y (dynamics codepoints live in 0xE520..=0xE54F).
    let dyn_baseline = dl
        .commands
        .iter()
        .find_map(|cmd| {
            if let RenderCommand::DrawGlyph { y, codepoint, .. } = cmd {
                if (0xE520..=0xE54F).contains(codepoint) {
                    return Some(*y);
                }
            }
            None
        })
        .expect("Expected a dynamics glyph");

    // For a crescendo the wedge is closed at its start: both diagonal lines
    // share the same starting Y, which is the spine. Take the smaller-x end.
    let mut spine_ys: Vec<f64> = dl
        .commands
        .iter()
        .filter_map(|cmd| {
            if let RenderCommand::DrawLine { x1, y1, x2, y2, .. } = cmd {
                let not_horiz = (*y1 - *y2).abs() > 0.1;
                let not_vert = (*x1 - *x2).abs() > 0.1;
                if not_horiz && not_vert {
                    // Closed (convergent) end is at the smaller x.
                    return Some(if *x1 <= *x2 { *y1 } else { *y2 });
                }
            }
            None
        })
        .collect();
    assert!(!spine_ys.is_empty(), "Expected hairpin diagonal lines");
    spine_ys.sort_by(|a, b| a.partial_cmp(b).unwrap());
    let spine_y = spine_ys[0];

    // Spine should sit ~0.5sp above the dynamic baseline (the optical midline).
    let expected = dyn_baseline - 0.5 * sp;
    assert!(
        (spine_y - expected).abs() < 0.5,
        "Hairpin spine y={:.2} should align to dynamic optical midline {:.2} \
         (baseline {:.2} - 0.5sp)",
        spine_y,
        expected,
        dyn_baseline
    );
}

#[test]
fn mahler_bass_clef_hairpin_clears_the_accent_and_aligns_with_piano() {
    let score = crate::parse::parse_mnx_strict(include_str!(
        "../../../../../mnx/fixtures/issue-773/Mahler-DerAbschied-Patterson-p1-2.mnx"
    ))
    .unwrap();
    let page = LayoutConfig {
        page_width: Some(2400.0),
        ..LayoutConfig::default()
    };
    let horizon = LayoutConfig::default();
    let views = [(0, "p2/"), (1, "p2/"), (4, "p2/"), (5, "p3/")];
    for (config, (view, prefix)) in [&horizon, &page]
        .into_iter()
        .flat_map(|config| views.map(|view| (config, view)))
    {
        let display = layout_with_mnx_scores_cached(&score, config, view, None);
        let marking = |kind: &str| {
            &display
                .element_bboxes
                .iter()
                .find(|bbox| {
                    bbox.element_id.starts_with(prefix)
                        && bbox.element_id[prefix.len()..].starts_with("m14/")
                        && bbox.element_id.contains(kind)
                })
                .unwrap_or_else(|| panic!("missing {kind} in view {view}"))
                .bbox
        };
        let wedge = marking("/hairpin");
        let piano = marking("/dyn");
        let accent = display
            .element_shapes
            .iter()
            .filter(|shape| {
                shape.kind == ElementKind::Articulation
                    && shape.element_id.starts_with(prefix)
                    && shape.element_id.contains("ev2425")
            })
            .filter_map(|shape| {
                shape.span_extent(&display.commands, wedge.x, wedge.x + wedge.width)
            })
            .map(|(_, bottom)| bottom)
            .reduce(f64::max)
            .unwrap_or_else(|| panic!("missing accent at the hairpin start in view {view}"));
        let spine = wedge.y + wedge.height * 0.5;
        let dynamic_center = piano.y + piano.height * 0.5;
        assert!(
            wedge.y - accent >= 0.3 * config.sp,
            "view {view}: wedge top {} must clear the accent at {accent}",
            wedge.y
        );
        assert!(
            (spine - dynamic_center).abs() < 0.3 * config.sp,
            "view {view}: wedge spine {spine} must align with the p at {dynamic_center}"
        );
    }
}

#[test]
fn hairpin_after_crowding_dynamic_stays_on_its_line_in_part_and_score() {
    // Mahler oboe bar 16: sfp on beat 1, crescendo from beat 2 of the same
    // whole note. In the narrow part extract the wedge starts inside the sfp's
    // footprint; it must continue after the letters on their line, as it does
    // in the wider full score.
    let score = crate::parse::parse_mnx(include_str!(
        "../../../../../mnx/fixtures/issue-773/Mahler-DerAbschied-Patterson-p1-2.mnx"
    ))
    .unwrap();
    let oboe_part = score
        .scores
        .iter()
        .position(|definition| definition.name.as_deref() == Some("OBOE/ENGLISH HORN in F"))
        .unwrap();
    let page = LayoutConfig {
        page_width: Some(2400.0),
        ..LayoutConfig::default()
    };
    for config in [page, LayoutConfig::default()] {
        for index in [0, oboe_part] {
            let display = layout_with_mnx_scores_cached(&score, &config, index, None);
            let bbox = |kind: &str| {
                display
                    .element_bboxes
                    .iter()
                    .find(|bbox| {
                        bbox.element_id.starts_with("p1/m15/") && bbox.element_id.contains(kind)
                    })
                    .map(|bbox| bbox.bbox.clone())
                    .unwrap_or_else(|| panic!("missing oboe bar 16 {kind} in view {index}"))
            };
            let sfp = bbox("/dyn");
            let wedge = bbox("/hairpin");
            let sp = config.sp;
            assert!(
                wedge.x >= sfp.x + sfp.width + 0.2 * sp,
                "view {index}: wedge ({:.1}) must start after the sfp ink ({:.1})",
                wedge.x,
                sfp.x + sfp.width
            );
            let spine = wedge.y + wedge.height * 0.5;
            let letters = sfp.y + sfp.height * 0.5;
            assert!(
                (spine - letters).abs() < 0.5 * sp,
                "view {index}: wedge spine ({spine:.1}) must align with the sfp ({letters:.1})"
            );
        }
    }
}

#[test]
fn test_hairpin_clears_colocated_dynamics() {
    // When a dynamic and hairpin share the same rhythmic position,
    // the hairpin must be offset so it doesn't overlap the dynamic glyph.
    // Score: p < f (crescendo from beat 0 to beat 2, with p at beat 0 and f at beat 2)
    let json = r#"{
        "mnx": {"version": 1},
        "global": {"measures": [{"id": "m1", "time": {"count": 4, "unit": 4}}]},
        "parts": [{"measures": [{
            "clefs": [{"clef": {"sign": "G", "staffPosition": -2}}],
            "dynamics": [
                {"type": "immediate", "position": {"fraction": [0, 1]}, "value": "p"},
                {"type": "immediate", "position": {"fraction": [2, 4]}, "value": "f"},
                {"type": "gradual",
                "position": {"fraction": [0, 1]},
                "end": {"measure": "m1", "position": {"fraction": [2, 4]}},
                "wedgeType": "increasing"}
            ],
            "sequences": [{"content": [
                {"duration": {"base": "half"}, "notes": [{"pitch": {"step": "C", "octave": 4}}]},
                {"duration": {"base": "half"}, "notes": [{"pitch": {"step": "E", "octave": 4}}]}
            ]}]
        }]}]
    }"#;

    let score = crate::parse::parse_mnx(json).unwrap();
    let config = LayoutConfig::default();
    let dl = layout_score(&score, 0, &config);

    // Find dynamic bboxes and hairpin bbox
    let dyn_bboxes: Vec<_> = dl
        .element_bboxes
        .iter()
        .filter(|eb| eb.element_id.contains("/dyn"))
        .collect();
    let hairpin_bboxes: Vec<_> = dl
        .element_bboxes
        .iter()
        .filter(|eb| eb.element_id.contains("/hairpin"))
        .collect();

    assert_eq!(dyn_bboxes.len(), 2, "Expected 2 dynamic bboxes");
    assert_eq!(hairpin_bboxes.len(), 1, "Expected 1 hairpin bbox");

    let p_dyn = &dyn_bboxes[0]; // "p" at beat 0
    let f_dyn = &dyn_bboxes[1]; // "f" at beat 2
    let hp = &hairpin_bboxes[0];

    // Hairpin should not overlap with either dynamic's advance-width extent.
    // The visual bbox may extend slightly beyond the advance width due to italic glyph
    // overhangs, but the hairpin avoidance uses advance widths for cleaner results.
    // Just verify the hairpin doesn't start before the p dynamic's center
    // and doesn't end after the f dynamic's center.
    let p_center = p_dyn.bbox.x + p_dyn.bbox.width * 0.5;
    assert!(
        hp.bbox.x > p_center,
        "Hairpin start ({:.1}) must be after 'p' dynamic center ({:.1})",
        hp.bbox.x,
        p_center
    );

    let hp_right = hp.bbox.x + hp.bbox.width;
    let f_center = f_dyn.bbox.x + f_dyn.bbox.width * 0.5;
    assert!(
        hp_right < f_center,
        "Hairpin end ({:.1}) must be before 'f' dynamic center ({:.1})",
        hp_right,
        f_center
    );
    assert!(
        f_dyn.bbox.x - hp_right >= 0.3 * config.sp - 0.01,
        "Hairpin end ({hp_right:.1}) must clear actual f ink ({:.1}) by 0.3sp",
        f_dyn.bbox.x
    );
}

#[test]
fn test_hairpin_ending_at_measure_end_extends_to_barline() {
    // Rhapsody Violin I measure 13: dotted-half + 3:2 eighth triplet, p dynamic
    // at [3,4], crescendo hairpin [3,4] -> [1,1] (measure end). The crescendo
    // leads into the next bar's downbeat, so it must extend close to the right
    // barline (standard engraving practice), NOT snap onto the last tuplet note.
    // Regression: the nominal-duration beat cursor overshot inside the tuplet
    // and falsely matched the measure-end target onto the final triplet note,
    // leaving a ~3.4sp gap to the barline.
    let json = r#"{
        "mnx": {"version": 1},
        "global": {"measures": [{"id": "m1", "time": {"count": 4, "unit": 4}}]},
        "parts": [{"measures": [{
            "clefs": [{"clef": {"sign": "G", "staffPosition": -2}}],
                        "dynamics": [
                            {"type": "immediate", "position": {"fraction": [3, 4]}, "value": "p"},
                            {"type": "gradual",
                "position": {"fraction": [3, 4]},
                                "end": {"measure": "m1", "position": {"fraction": [1, 1]}},
                                "wedgeType": "increasing"}
                        ],
            "sequences": [{"content": [
                {"duration": {"base": "half", "dots": 1}, "notes": [{"pitch": {"step": "E", "octave": 4, "alter": -1}}]},
                {"type": "tuplet", "inner": {"multiple": 3, "duration": {"base": "eighth"}},
                 "outer": {"multiple": 2, "duration": {"base": "eighth"}}, "bracket": "no", "content": [
                    {"duration": {"base": "eighth"}, "notes": [{"pitch": {"step": "B", "octave": 3, "alter": -1}}]},
                    {"duration": {"base": "eighth"}, "notes": [{"pitch": {"step": "B", "octave": 3}}]},
                    {"duration": {"base": "eighth"}, "notes": [{"pitch": {"step": "C", "octave": 4}}]}
                ]}
            ]}]
        }]}]
    }"#;
    let score = crate::parse::parse_mnx(json).unwrap();
    let config = LayoutConfig::default();
    let dl = layout_score(&score, 0, &config);
    let sp = config.sp;
    let mb = &dl.measure_bounds[0];
    let barline_x = mb.x + mb.width;

    // Collect the wedge's two diagonal lines (non-horizontal, non-vertical).
    let diag: Vec<(f64, f64, f64, f64)> = dl
        .commands
        .iter()
        .filter_map(|cmd| {
            if let RenderCommand::DrawLine { x1, y1, x2, y2, .. } = cmd {
                let not_horiz = (*y1 - *y2).abs() > 0.1;
                let not_vert = (*x1 - *x2).abs() > 0.1;
                if not_horiz && not_vert {
                    return Some((*x1, *y1, *x2, *y2));
                }
            }
            None
        })
        .collect();
    assert_eq!(
        diag.len(),
        2,
        "crescendo wedge should be two diagonal lines"
    );

    // Wide (open) end is at the larger x; gap to the barline must be small
    // (~1sp), not the ~3.4sp gap produced by snapping to the last triplet note.
    let wide_x = diag[0].0.max(diag[0].2);
    let gap = barline_x - wide_x;
    assert!(
        gap < 1.6 * sp,
        "crescendo ending at measure end should reach near the barline; \
         gap={:.2} ({:.2}sp)",
        gap,
        gap / sp
    );

    // Aperture (total opening at the wide end) should be ~1.25sp, not 2sp.
    let open_ys: Vec<f64> = diag
        .iter()
        .map(|(x1, y1, x2, y2)| if x1 > x2 { *y1 } else { *y2 })
        .collect();
    let aperture = (open_ys[0] - open_ys[1]).abs();
    assert!(
        (aperture - 1.25 * sp).abs() < 0.3 * sp,
        "crescendo aperture should be ~1.25sp, got {:.2}sp",
        aperture / sp
    );
}

/// `p < f` where the wedge stops on the barline and the `f` sits on the next
/// downbeat under a low note that pushes it away from the staff.
fn barline_chain_score(systems: serde_json::Value) -> crate::model::Score {
    let note = |step: &str, octave: u8| {
        serde_json::json!({"duration": {"base": "quarter"},
            "notes": [{"pitch": {"step": step, "octave": octave}}]})
    };
    let document = serde_json::json!({
        "mnx": {"version": 1},
        "global": {"measures": [
            {"id": "m0", "time": {"count": 4, "unit": 4}},
            {"id": "m1"}
        ]},
        "layouts": [{"id": "L", "content": [{"type": "staff", "sources": [{"part": "solo"}]}]}],
        "scores": [{"name": "Solo", "layout": "L", "pages": [{"systems": systems}]}],
        "parts": [{"id": "solo", "measures": [
            {
                "clefs": [{"clef": {"sign": "G", "staffPosition": -2}}],
                "dynamics": [
                    {"id": "start", "type": "immediate", "value": "p",
                     "position": {"fraction": [0, 1]}},
                    {"id": "cresc", "type": "gradual", "wedgeType": "increasing",
                     "position": {"fraction": [0, 1]},
                     "end": {"measure": "m0", "position": {"fraction": [1, 1]}}}
                ],
                "sequences": [{"content": [note("G", 4), note("A", 4), note("B", 4), note("C", 5)]}]
            },
            {
                "dynamics": [
                    {"id": "arrive", "type": "immediate", "value": "f",
                     "position": {"fraction": [0, 1]}}
                ],
                "sequences": [{"content": [note("E", 3), note("G", 4), note("G", 4), note("G", 4)]}]
            }
        ]}]
    });
    crate::parse::parse_mnx(&document.to_string()).unwrap()
}

fn dynamic_midline(dl: &DisplayList, eid: &str, sp: f64) -> f64 {
    dl.commands
        .iter()
        .zip(&dl.element_ids)
        .find_map(|(command, id)| match command {
            RenderCommand::DrawGlyph { y, .. } if id.as_deref() == Some(eid) => Some(y - 0.5 * sp),
            _ => None,
        })
        .unwrap_or_else(|| panic!("{eid} glyph"))
}

fn hairpin_spine_y(dl: &DisplayList, eid: &str) -> f64 {
    let starts: Vec<f64> = dl
        .commands
        .iter()
        .zip(&dl.element_ids)
        .filter_map(|(command, id)| match command {
            RenderCommand::DrawLine { y1, .. } if id.as_deref() == Some(eid) => Some(*y1),
            _ => None,
        })
        .collect();
    assert_eq!(starts.len(), 2, "{eid} wedge lines");
    (starts[0] + starts[1]) * 0.5
}

#[test]
fn chained_dynamics_align_across_a_barline_within_one_system() {
    let config = LayoutConfig::default();
    let sp = config.sp;
    let score = barline_chain_score(serde_json::json!([{"measure": "m0"}]));
    let dl = crate::layout::layout_with_mnx_scores(&score, &config, 0);
    let p = dynamic_midline(&dl, "p0/m0/dynstart", sp);
    let wedge = hairpin_spine_y(&dl, "p0/m0/hairpincresc");
    let f = dynamic_midline(&dl, "p0/m1/dynarrive", sp);
    assert!(
        (p - f).abs() < 1e-6 && (wedge - f).abs() < 1e-6,
        "p, wedge, and f must share one dynamics line: p={p:.2} wedge={wedge:.2} f={f:.2}"
    );
}

#[test]
fn dynamic_chains_do_not_align_across_a_system_break() {
    let config = LayoutConfig {
        page_width: Some(800.0),
        ..LayoutConfig::default()
    };
    let sp = config.sp;
    let score = barline_chain_score(serde_json::json!([{"measure": "m0"}, {"measure": "m1"}]));
    let dl = crate::layout::layout_with_mnx_scores(&score, &config, 0);
    let staff_top = |index: usize| {
        dl.measure_bounds
            .iter()
            .find(|bounds| bounds.index == index)
            .expect("measure bounds")
            .y
    };
    assert_ne!(
        dl.measure_bounds[0].system_index,
        dl.measure_bounds[1].system_index
    );
    let p = dynamic_midline(&dl, "p0/m0/dynstart", sp) - staff_top(0);
    let wedge = hairpin_spine_y(&dl, "p0/m0/hairpincresc") - staff_top(0);
    let f = dynamic_midline(&dl, "p0/m1/dynarrive", sp) - staff_top(1);
    assert!(
        (wedge - p).abs() < 1e-6,
        "wedge stays on its p: p={p:.2} wedge={wedge:.2}"
    );
    assert!(
        f - p > 0.5 * sp,
        "the next system's f keeps its own line: p={p:.2} f={f:.2}"
    );
}

fn signature_chain_score(key_change: bool, clef_change: bool) -> crate::model::Score {
    let mut score = barline_chain_score(serde_json::json!([{"measure": "m0"}]));
    if key_change {
        score.global.measures[1].key = Some(crate::model::KeySignature {
            fifths: 4,
            color: None,
            atonal: None,
        });
    }
    if clef_change {
        let mut clef = score.parts[0].measures[0].clefs.as_ref().unwrap()[0].clone();
        clef.clef.sign = crate::model::ClefSign::F;
        clef.clef.staff_position = 2;
        score.parts[0].measures[1].clefs = Some(vec![clef]);
    }
    score
}

#[test]
fn barline_hairpin_connects_through_signature_spacing() {
    let config = LayoutConfig::default();
    for (key_change, clef_change) in [(true, false), (false, true), (true, true)] {
        let mut score = signature_chain_score(key_change, clef_change);
        for end_on_next_downbeat in [false, true] {
            if end_on_next_downbeat {
                let end = score.parts[0].measures[0].dynamics.as_mut().unwrap()[1]
                    .end
                    .as_mut()
                    .unwrap();
                end.measure = "m1".into();
                end.position.fraction = (0, 1);
            }
            for dl in [
                layout_score(&score, 0, &config),
                crate::layout::layout_with_mnx_scores(&score, &config, 0),
            ] {
                let arrival = dl
                    .element_bboxes
                    .iter()
                    .find(|bbox| bbox.element_id == "p0/m1/dynarrive")
                    .expect("arrival dynamic");
                let lines: Vec<_> = dl
                    .commands
                    .iter()
                    .zip(&dl.element_ids)
                    .filter_map(|(command, id)| match command {
                        RenderCommand::DrawLine { x2, .. }
                            if id.as_deref() == Some("p0/m0/hairpincresc") =>
                        {
                            Some(*x2)
                        }
                        _ => None,
                    })
                    .collect();
                assert_eq!(lines.len(), 2);
                for end_x in lines {
                    let gap = arrival.bbox.x - end_x;
                    assert!(
                        (gap - 0.3 * config.sp).abs() < 1e-6,
                        "hairpin must reach the arrival through signatures: \
                         key={key_change}, clef={clef_change}, next={end_on_next_downbeat}, gap={gap:.2}"
                    );
                }
            }
        }
    }
}

#[test]
fn barline_hairpin_does_not_bridge_a_musical_gap_or_another_voice() {
    let config = LayoutConfig::default();
    for different_voice in [false, true] {
        let mut score = signature_chain_score(true, true);
        let arrival = &mut score.parts[0].measures[1].dynamics.as_mut().unwrap()[0];
        if different_voice {
            arrival.voice = Some("v2".into());
        } else {
            arrival.position.fraction = (1, 4);
        }
        let dl = crate::layout::layout_with_mnx_scores(&score, &config, 0);
        let arrival = dl
            .element_bboxes
            .iter()
            .find(|bbox| bbox.element_id == "p0/m1/dynarrive")
            .expect("arrival dynamic");
        for (command, id) in dl.commands.iter().zip(&dl.element_ids) {
            if let RenderCommand::DrawLine { x2, .. } = command {
                if id.as_deref() == Some("p0/m0/hairpincresc") {
                    assert!(
                        arrival.bbox.x - x2 > 2.0 * config.sp,
                        "an unrelated dynamic must not extend the hairpin"
                    );
                }
            }
        }
    }
}
