use crate::layout::config::LayoutConfig;
use crate::layout::{layout_full_score, layout_score, layout_with_mnx_scores};
use crate::model::Score;
use crate::parse::parse_mnx;
use crate::render::{DisplayList, RenderCommand};
use serde_json::{json, Value};

fn staff(part: &str, number: Option<u32>) -> Value {
    let mut source = json!({"part": part});
    if let Some(number) = number {
        source["staff"] = json!(number);
    }
    json!({"type": "staff", "sources": [source]})
}

fn document(dynamics: Value, content: Value) -> Value {
    json!({
        "mnx": {"version": 1},
        "global": {"measures": [{"id": "m0", "time": {"count": 4, "unit": 4}}]},
        "parts": [{
            "id": "piano", "staves": 2, "measures": [{
                "dynamics": dynamics,
                "sequences": [
                    {"staff": 1, "voice": "upper", "content": [
                        {"duration": {"base": "whole"}, "notes": [{"pitch": {"step": "C", "octave": 5}}]}
                    ]},
                    {"staff": 2, "voice": "lower", "content": [
                        {"duration": {"base": "whole"}, "notes": [{"pitch": {"step": "C", "octave": 3}}]}
                    ]}
                ]
            }]
        }, {
            "id": "flute", "measures": [{
                "sequences": [{"content": [
                    {"duration": {"base": "whole"}, "notes": [{"pitch": {"step": "E", "octave": 5}}]}
                ]}]
            }]
        }],
        "layouts": [{"id": "view", "content": content}],
        "scores": [{"name": "View", "layout": "view"}]
    })
}

fn score(document: &Value) -> Score {
    parse_mnx(&document.to_string()).expect("parse dynamic placement fixture")
}

fn dynamic_groups(placement: Option<&str>, staff_number: Option<u32>) -> Value {
    let mut groups = json!([
        {"id": "mark", "type": "immediate", "value": "mf", "position": {"fraction": [0, 1]}},
        {"id": "wedge", "type": "gradual", "wedgeType": "increasing",
         "position": {"fraction": [1, 4]}, "end": {"measure": "m0", "position": {"fraction": [3, 4]}}}
    ]);
    for group in groups.as_array_mut().unwrap() {
        if let Some(placement) = placement {
            group["placement"] = json!(placement);
        }
        if let Some(number) = staff_number {
            group["staff"] = json!(number);
        }
    }
    groups
}

fn staff_tops(display: &DisplayList, part: usize) -> Vec<f64> {
    let mut tops: Vec<_> = display
        .measure_bounds
        .iter()
        .filter(|bounds| bounds.part_index == part && bounds.index == 0 && !bounds.is_hidden)
        .map(|bounds| bounds.y)
        .collect();
    tops.sort_by(f64::total_cmp);
    tops.dedup_by(|a, b| (*a - *b).abs() < 0.01);
    tops
}

fn dynamic_center(display: &DisplayList, id: &str) -> f64 {
    let glyphs: Vec<_> = display
        .commands
        .iter()
        .zip(&display.element_ids)
        .filter(|(command, element_id)| {
            element_id.as_deref() == Some(id) && matches!(command, RenderCommand::DrawGlyph { .. })
        })
        .collect();
    assert_eq!(glyphs.len(), 1, "{id} must render exactly once");
    let bbox = &display
        .element_bboxes
        .iter()
        .find(|bbox| bbox.element_id == id)
        .expect("dynamic bbox")
        .bbox;
    bbox.y + bbox.height * 0.5
}

fn wedge_spine(display: &DisplayList, id: &str) -> f64 {
    let lines: Vec<_> = display
        .commands
        .iter()
        .zip(&display.element_ids)
        .filter_map(|(command, element_id)| match command {
            RenderCommand::DrawLine { y1, y2, .. } if element_id.as_deref() == Some(id) => {
                Some((*y1, *y2))
            }
            _ => None,
        })
        .collect();
    assert_eq!(lines.len(), 2, "{id} must render exactly one wedge");
    assert!(((lines[0].0 + lines[1].0) - (lines[0].1 + lines[1].1)).abs() < 0.01);
    (lines[0].0 + lines[1].0) * 0.5
}

fn displays(score: &Score, config: &LayoutConfig) -> Vec<DisplayList> {
    vec![
        layout_score(score, 0, config),
        layout_full_score(score, config),
        layout_with_mnx_scores(score, config, 0),
    ]
}

#[test]
fn shared_auto_dynamics_and_wedges_match_between_in_each_layout() {
    let content = json!([
        staff("piano", Some(1)),
        staff("piano", Some(2)),
        staff("flute", None)
    ]);
    let config = LayoutConfig {
        staff_spacing: 3.0,
        ..LayoutConfig::default()
    };
    for staff_number in [None, Some(1), Some(2)] {
        let between = score(&document(
            dynamic_groups(Some("between"), staff_number),
            content.clone(),
        ));
        let references = displays(&between, &config);
        for placement in [None, Some("auto")] {
            let automatic = score(&document(
                dynamic_groups(placement, staff_number),
                content.clone(),
            ));
            for (display, reference) in displays(&automatic, &config).iter().zip(&references) {
                let tops = staff_tops(display, 0);
                let reference_tops = staff_tops(reference, 0);
                assert_eq!(tops.len(), 2);
                assert_eq!(reference_tops.len(), 2);
                let gap_center = (tops[0] + 4.0 * config.sp + tops[1]) * 0.5;
                let dynamic = dynamic_center(display, "p0/m0/dynmark");
                let wedge = wedge_spine(display, "p0/m0/hairpinwedge");
                assert!(
                    (dynamic - gap_center).abs() < 0.01 && (wedge - gap_center).abs() < 0.01,
                    "{placement:?} staff={staff_number:?}: dynamic={dynamic} wedge={wedge} gap={gap_center}"
                );
                assert!(
                    ((tops[1] - tops[0]) - (reference_tops[1] - reference_tops[0])).abs() < 0.01
                );
                assert!(
                    ((dynamic - tops[0])
                        - (dynamic_center(reference, "p0/m0/dynmark") - reference_tops[0]))
                        .abs()
                        < 0.01
                );
                assert!(
                    ((wedge - tops[0])
                        - (wedge_spine(reference, "p0/m0/hairpinwedge") - reference_tops[0]))
                        .abs()
                        < 0.01
                );
            }
        }
    }
}

#[test]
fn shared_auto_respects_explicit_sides_and_voice_specific_dynamics() {
    let groups = json!([
        {"id": "above", "type": "immediate", "value": "p", "staff": 1, "placement": "above", "position": {"fraction": [0, 1]}},
        {"id": "below", "type": "immediate", "value": "p", "staff": 2, "placement": "below", "position": {"fraction": [1, 4]}},
        {"id": "voice", "type": "immediate", "value": "p", "voice": "lower", "placement": "auto", "position": {"fraction": [1, 2]}},
        {"id": "voice-omitted", "type": "immediate", "value": "p", "voice": "lower", "position": {"fraction": [3, 4]}}
    ]);
    let content = json!([
        staff("piano", Some(1)),
        staff("piano", Some(2)),
        staff("flute", None)
    ]);
    let score = score(&document(groups, content));
    let config = LayoutConfig::default();
    for display in displays(&score, &config) {
        let tops = staff_tops(&display, 0);
        assert!(dynamic_center(&display, "p0/m0/dynabove") < tops[0]);
        assert!(dynamic_center(&display, "p0/m0/dynbelow") > tops[1] + 4.0 * config.sp);
        let voice = dynamic_center(&display, "p0/m0/dynvoice");
        let omitted = dynamic_center(&display, "p0/m0/dynvoice-omitted");
        assert!(voice > tops[1] + 4.0 * config.sp);
        assert!((voice - omitted).abs() < 0.01);
    }
}

#[test]
fn shared_auto_falls_back_when_only_one_part_staff_is_visible() {
    let config = LayoutConfig::default();
    for (content, owner) in [
        (json!([staff("piano", Some(2)), staff("flute", None)]), None),
        (
            json!([
                staff("piano", Some(1)),
                staff("flute", None),
                staff("piano", Some(2))
            ]),
            Some(1),
        ),
    ] {
        let automatic = score(&document(dynamic_groups(None, owner), content.clone()));
        let below = score(&document(dynamic_groups(Some("below"), owner), content));
        let display = layout_with_mnx_scores(&automatic, &config, 0);
        let reference = layout_with_mnx_scores(&below, &config, 0);
        let top = staff_tops(&display, 0)[0];
        let ref_top = staff_tops(&reference, 0)[0];
        assert!(
            ((dynamic_center(&display, "p0/m0/dynmark") - top)
                - (dynamic_center(&reference, "p0/m0/dynmark") - ref_top))
                .abs()
                < 0.01
        );
        assert!(
            ((wedge_spine(&display, "p0/m0/hairpinwedge") - top)
                - (wedge_spine(&reference, "p0/m0/hairpinwedge") - ref_top))
                .abs()
                < 0.01
        );
    }
}

#[test]
fn single_staff_auto_does_not_center_between_unrelated_parts() {
    let content = json!([
        staff("flute", None),
        staff("piano", Some(1)),
        staff("piano", Some(2))
    ]);
    let mut document = document(json!([]), content);
    document["parts"][1]["measures"][0]["dynamics"] = dynamic_groups(None, None);
    let automatic = score(&document);
    document["parts"][1]["measures"][0]["dynamics"] = dynamic_groups(Some("below"), None);
    let below = score(&document);
    let config = LayoutConfig::default();
    for (display, reference) in [
        (
            layout_full_score(&automatic, &config),
            layout_full_score(&below, &config),
        ),
        (
            layout_with_mnx_scores(&automatic, &config, 0),
            layout_with_mnx_scores(&below, &config, 0),
        ),
    ] {
        let flute_y = staff_tops(&display, 1)[0];
        let ref_y = staff_tops(&reference, 1)[0];
        assert!(
            ((dynamic_center(&display, "p1/m0/dynmark") - flute_y)
                - (dynamic_center(&reference, "p1/m0/dynmark") - ref_y))
                .abs()
                < 0.01
        );
        assert!(
            ((wedge_spine(&display, "p1/m0/hairpinwedge") - flute_y)
                - (wedge_spine(&reference, "p1/m0/hairpinwedge") - ref_y))
                .abs()
                < 0.01
        );
    }
}

#[test]
fn shared_auto_matches_between_on_each_system() {
    let content = json!([
        staff("piano", Some(1)),
        staff("piano", Some(2)),
        staff("flute", None)
    ]);
    let mut document = document(dynamic_groups(None, None), content);
    document["global"]["measures"] = json!([
        {"id": "m0", "time": {"count": 4, "unit": 4}},
        {"id": "m1"},
        {"id": "m2"}
    ]);
    document["scores"][0]["pages"] = json!([{"systems": [
        {"measure": "m0"}, {"measure": "m1"}, {"measure": "m2"}
    ]}]);
    for (part_index, part) in document["parts"]
        .as_array_mut()
        .unwrap()
        .iter_mut()
        .enumerate()
    {
        let template = part["measures"][0].clone();
        part["measures"] = (0..3)
            .map(|index| {
                let mut measure = template.clone();
                if part_index == 0 {
                    measure["dynamics"][0]["id"] = json!(format!("mark{index}"));
                    measure["dynamics"][1]["id"] = json!(format!("wedge{index}"));
                    measure["dynamics"][1]["end"]["measure"] = json!(format!("m{index}"));
                }
                measure
            })
            .collect();
    }

    let automatic = score(&document);
    for measure in document["parts"][0]["measures"].as_array_mut().unwrap() {
        for group in measure["dynamics"].as_array_mut().unwrap() {
            group["placement"] = json!("between");
        }
    }
    let between = score(&document);
    let config = LayoutConfig {
        page_width: Some(240.0),
        page_margin_left: 2.0,
        page_margin_right: 2.0,
        staff_spacing: 3.0,
        ..LayoutConfig::default()
    };
    for (display, reference) in displays(&automatic, &config)
        .iter()
        .zip(displays(&between, &config))
    {
        let mut systems = Vec::new();
        for measure in 0..3 {
            let mut bounds: Vec<_> = display
                .measure_bounds
                .iter()
                .filter(|bounds| {
                    bounds.part_index == 0 && bounds.index == measure && !bounds.is_hidden
                })
                .collect();
            bounds.sort_by(|a, b| a.y.total_cmp(&b.y));
            assert_eq!(bounds.len(), 2);
            systems.push(bounds[0].system_index);
            let center = (bounds[0].y + 4.0 * config.sp + bounds[1].y) * 0.5;
            let dynamic_id = format!("p0/m{measure}/dynmark{measure}");
            let wedge_id = format!("p0/m{measure}/hairpinwedge{measure}");
            let reference_top = reference
                .measure_bounds
                .iter()
                .filter(|bounds| {
                    bounds.part_index == 0 && bounds.index == measure && !bounds.is_hidden
                })
                .map(|bounds| bounds.y)
                .min_by(f64::total_cmp)
                .unwrap();
            let dynamic = dynamic_center(display, &dynamic_id);
            let wedge = wedge_spine(display, &wedge_id);
            assert!((dynamic - center).abs() < 0.01 && (wedge - center).abs() < 0.01);
            assert!(
                ((dynamic - bounds[0].y)
                    - (dynamic_center(&reference, &dynamic_id) - reference_top))
                    .abs()
                    < 0.01
            );
            assert!(
                ((wedge - bounds[0].y) - (wedge_spine(&reference, &wedge_id) - reference_top))
                    .abs()
                    < 0.01
            );
        }
        assert!(
            systems.windows(2).any(|pair| pair[0] != pair[1]),
            "expected multiple systems: {systems:?}"
        );
    }
}
