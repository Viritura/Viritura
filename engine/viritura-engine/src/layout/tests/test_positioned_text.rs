use crate::layout::config::LayoutConfig;
use crate::layout::{layout_full_score, layout_score, layout_with_mnx_scores};
use crate::parse::parse_mnx;
use crate::render::{DisplayList, RenderCommand};
use serde_json::{json, Value};

fn staff_source(part: &str, staff: u32) -> Value {
    json!({"type": "staff", "sources": [{"part": part, "staff": staff}]})
}

fn text_document(text: Value, content: Value) -> Value {
    json!({
        "mnx": {"version": 1},
        "global": {"measures": [{
            "time": {"count": 4, "unit": 4},
            "_x": {"viritura": {"systemText": [{
                "id": "system", "text": [{"text": "System"}], "placement": "above",
                "position": {"fraction": [0, 1]}
            }]}}
        }]},
        "parts": [{
            "id": "organ", "staves": 3,
            "measures": [{
                "text": [text],
                "sequences": [
                    {"staff": 1, "voice": "upper", "content": [{"duration": {"base": "whole"}, "notes": [{"pitch": {"step": "C", "octave": 5}}]}]},
                    {"staff": 2, "voice": "middle", "content": [{"duration": {"base": "whole"}, "notes": [{"pitch": {"step": "C", "octave": 4}}]}]},
                    {"staff": 3, "voice": "lower", "content": [{"duration": {"base": "whole"}, "notes": [{"pitch": {"step": "C", "octave": 3}}]}]}
                ]
            }]
        }, {
            "id": "other", "measures": [{"sequences": [{
                "content": [{"duration": {"base": "whole"}, "notes": [{"pitch": {"step": "E", "octave": 4}}]}]
            }]}]
        }],
        "layouts": [{"id": "view", "content": content}],
        "scores": [{"name": "View", "layout": "view"}]
    })
}

fn text_baselines(display: &DisplayList, text: &str) -> Vec<f64> {
    display
        .commands
        .iter()
        .filter_map(|command| match command {
            RenderCommand::DrawText { text: run, y, .. } if run == text => Some(*y),
            _ => None,
        })
        .collect()
}

fn staff_tops(display: &DisplayList) -> Vec<f64> {
    let mut result: Vec<_> = display
        .measure_bounds
        .iter()
        .filter(|bounds| bounds.index == 0)
        .map(|bounds| bounds.y)
        .collect();
    result.sort_by(f64::total_cmp);
    result.dedup_by(|a, b| (*a - *b).abs() < 0.01);
    result
}

#[test]
fn part_text_uses_one_staff_or_gap_within_its_owning_part() {
    let content = json!([
        staff_source("organ", 1), staff_source("organ", 2), staff_source("organ", 3),
        {"type": "staff", "sources": [{"part": "other"}]}
    ]);
    let cases = [
        (None, None, None, 1),
        (Some("auto"), None, None, 1),
        (Some("above"), None, None, 0),
        (Some("below"), None, None, 4),
        (Some("between"), None, None, 1),
        (Some("between"), Some(2), None, 3),
        (Some("between"), Some(3), None, 3),
        (Some("above"), Some(2), None, 1),
        (Some("below"), Some(1), None, 1),
        (Some("below"), None, Some("middle"), 3),
    ];
    let config = LayoutConfig::default();
    for (placement, staff, voice, region) in cases {
        let mut text = json!({
            "id": "part-text", "type": "expression", "text": [{"text": "Dolce"}],
            "position": {"fraction": [0, 1]}
        });
        if let Some(placement) = placement {
            text["placement"] = json!(placement);
        }
        if let Some(staff) = staff {
            text["staff"] = json!(staff);
        }
        if let Some(voice) = voice {
            text["voice"] = json!(voice);
        }
        let score = parse_mnx(&text_document(text, content.clone()).to_string()).unwrap();
        for display in [
            layout_score(&score, 0, &config),
            layout_with_mnx_scores(&score, &config, 0),
        ] {
            let ys = staff_tops(&display);
            assert!(ys.len() >= 3);
            let text_ys = text_baselines(&display, "Dolce");
            assert_eq!(
                text_ys.len(),
                1,
                "{placement:?} staff={staff:?} voice={voice:?}"
            );
            let y = text_ys[0];
            let inside = match region {
                0 => y < ys[0],
                1 => y > ys[0] + 4.0 * config.sp && y < ys[1],
                3 => y > ys[1] + 4.0 * config.sp && y < ys[2],
                4 => y > ys[2] + 4.0 * config.sp && (ys.len() == 3 || y < ys[3]),
                _ => unreachable!(),
            };
            assert!(
                inside,
                "{placement:?} staff={staff:?} voice={voice:?}: text={y}, staves={ys:?}"
            );
        }
    }
}

#[test]
fn part_text_follows_visible_staff_subsets_without_becoming_system_text() {
    let config = LayoutConfig::default();
    for (visible_staff, placement) in [(1, "below"), (3, "above")] {
        let text = json!({
            "id": "part-text", "type": "expression", "text": [{"text": "Dolce"}],
            "position": {"fraction": [0, 1]}, "placement": placement
        });
        let score = parse_mnx(
            &text_document(text, json!([staff_source("organ", visible_staff)])).to_string(),
        )
        .unwrap();
        let display = layout_with_mnx_scores(&score, &config, 0);
        assert_eq!(
            text_baselines(&display, "Dolce").len(),
            1,
            "visible staff {visible_staff}"
        );
        assert_eq!(text_baselines(&display, "System").len(), 1);
    }

    let text = json!({
        "id": "part-text", "text": [{"text": "Dolce"}],
        "position": {"fraction": [0, 1]}
    });
    let score = parse_mnx(
        &text_document(
            text,
            json!([{"type": "staff", "sources": [{"part": "other"}]}]),
        )
        .to_string(),
    )
    .unwrap();
    let display = layout_with_mnx_scores(&score, &config, 0);
    assert!(text_baselines(&display, "Dolce").is_empty());
    assert_eq!(text_baselines(&display, "System").len(), 1);
    let full = layout_full_score(&score, &config);
    assert_eq!(text_baselines(&full, "Dolce").len(), 1);
    assert_eq!(text_baselines(&full, "System").len(), 1);
}

#[test]
fn condensed_text_uses_the_source_parts_own_gap() {
    let text = json!({
        "id": "part-text", "type": "expression", "text": [{"text": "Dolce"}],
        "position": {"fraction": [0, 1]}, "placement": "between"
    });
    let content = json!([
        {"type": "staff", "sources": [{"part": "other"}, {"part": "organ", "staff": 1}]},
        staff_source("organ", 2),
        staff_source("organ", 3)
    ]);
    let score = parse_mnx(&text_document(text, content).to_string()).unwrap();
    let config = LayoutConfig::default();
    let display = layout_with_mnx_scores(&score, &config, 0);
    let ys = staff_tops(&display);
    assert_eq!(ys.len(), 3);
    let baselines = text_baselines(&display, "Dolce");
    assert_eq!(baselines.len(), 1);
    let center = baselines[0]
        - crate::layout::text_styles::lowercase_center_offset_from_baseline(
            crate::layout::text_styles::FontFamily::Serif,
            2.0 * config.sp,
        );
    let gap_center = (ys[0] + 4.0 * config.sp + ys[1]) * 0.5;
    assert!(
        (center - gap_center).abs() < 0.01,
        "text center={center}, owning gap center={gap_center}"
    );
}

#[test]
fn condensed_text_with_different_placement_is_not_merged() {
    let text = json!({
        "id": "part-text", "type": "expression", "text": [{"text": "Dolce"}],
        "position": {"fraction": [0, 1]}, "placement": "above", "staff": 1
    });
    let content = json!([
        {"type": "staff", "sources": [{"part": "organ", "staff": 1}, {"part": "other"}]}
    ]);
    let mut document = text_document(text, content);
    document["parts"][1]["measures"][0]["text"] = json!([{
        "id": "other-text", "type": "expression", "text": [{"text": "Dolce"}],
        "position": {"fraction": [0, 1]}, "placement": "below", "staff": 1
    }]);
    let score = parse_mnx(&document.to_string()).unwrap();
    let display = layout_with_mnx_scores(&score, &LayoutConfig::default(), 0);
    let ys = text_baselines(&display, "Dolce");
    assert_eq!(ys.len(), 2);
    let staff_y = staff_tops(&display)[0];
    assert!(ys.iter().any(|y| *y < staff_y));
    assert!(ys
        .iter()
        .any(|y| *y > staff_y + 4.0 * LayoutConfig::default().sp));
}

#[test]
fn condensed_text_from_a_resting_source_remains_visible() {
    let content = json!([
        {"type": "staff", "sources": [{"part": "other"}, {"part": "organ", "staff": 1}]}
    ]);
    let text = json!({
        "id": "part-text", "type": "general", "text": [{"text": "Dolce"}],
        "position": {"fraction": [0, 1]}, "placement": "above"
    });
    let mut document = text_document(text, content);
    document["parts"][0]["measures"][0]["sequences"] = json!([{
        "staff": 1, "content": [{"duration": {"base": "whole"}, "rest": {}}]
    }]);
    for override_mode in [None, Some("solo1"), Some("unison")] {
        if let Some(mode) = override_mode {
            document["parts"][1]["measures"][0]["_x"] =
                json!({"viritura": {"condensingOverride": mode}});
        }
        let score = parse_mnx(&document.to_string()).unwrap();
        let display = layout_with_mnx_scores(&score, &LayoutConfig::default(), 0);
        assert_eq!(
            text_baselines(&display, "Dolce").len(),
            1,
            "{override_mode:?}"
        );
    }
}
