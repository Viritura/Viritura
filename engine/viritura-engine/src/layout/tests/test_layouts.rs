// Auto-generated from tests.rs — test_layouts
// 17 test(s)

use crate::layout::config::LayoutConfig;
use crate::layout::resolve::*;
use crate::layout::staff_brace::is_brace_glyph;
use crate::layout::{layout_full_score, layout_with_mnx_scores};
use crate::model::*;
use crate::parse::parse_mnx;
use crate::render::smufl::smufl;
use crate::render::*;

#[test]
fn mahler_horns_render_as_parts_and_in_both_full_scores() {
    let score = crate::parse::parse_mnx_strict(include_str!(
        "../../../../../mnx/fixtures/issue-773/Mahler-DerAbschied-Patterson-p1-2.mnx"
    ))
    .unwrap();
    let page_config = LayoutConfig {
        page_width: Some(2400.0),
        ..LayoutConfig::default()
    };

    for (index, part_id, slur_id) in [
        (4, "P3", "slur/ev2286/ev2287"),
        (5, "P4", "slur/ev2286-hn2/ev2287-hn2"),
    ] {
        let part = layout_with_mnx_scores(&score, &page_config, index);
        assert!(part
            .measure_bounds
            .iter()
            .all(|bounds| bounds.part_id == part_id));
        assert_eq!(
            part.element_shapes
                .iter()
                .filter(|shape| shape.kind == ElementKind::Notehead)
                .count(),
            20,
            "{part_id} should have one note at each horn onset"
        );
        assert!(part
            .slur_geometries
            .iter()
            .any(|slur| slur.element_id == slur_id));
    }

    for config in [page_config, LayoutConfig::default()] {
        let full_score = layout_with_mnx_scores(&score, &config, 0);
        let condensed = layout_with_mnx_scores(&score, &config, 1);
        for (part_id, source_index) in [("P3", 2), ("P4", 3)] {
            let horns: Vec<_> = full_score
                .measure_bounds
                .iter()
                .filter(|bounds| bounds.part_id == part_id)
                .collect();
            assert_eq!(horns.len(), 16, "one staff per player in the full score");
            assert!(horns.iter().all(|bounds| {
                bounds.part_index == source_index
                    && (bounds.source_part_indices.is_empty()
                        || bounds.source_part_indices == [source_index])
            }));
        }
        let non_horn_staves = |display: &DisplayList| {
            display
                .measure_bounds
                .iter()
                .filter(|bounds| !matches!(bounds.part_id.as_str(), "P3" | "P4"))
                .map(|bounds| bounds.part_id.clone())
                .collect::<Vec<_>>()
        };
        assert_eq!(non_horn_staves(&condensed), non_horn_staves(&full_score));
        let horns: Vec<_> = condensed
            .measure_bounds
            .iter()
            .filter(|bounds| matches!(bounds.part_id.as_str(), "P3" | "P4"))
            .collect();
        assert_eq!(horns.len(), 16, "one horn staff per bar");
        assert!(horns
            .iter()
            .all(|bounds| bounds.source_part_indices == [2, 3]));
        for prefix in ["p2/", "p3/"] {
            assert_eq!(
                condensed
                    .element_shapes
                    .iter()
                    .filter(|shape| {
                        shape.kind == ElementKind::Notehead && shape.element_id.starts_with(prefix)
                    })
                    .count(),
                20,
                "both players should retain their noteheads on the shared staff"
            );
        }
        assert_eq!(
            condensed
                .slur_geometries
                .iter()
                .filter(|slur| slur.element_id.starts_with("slur/ev2286"))
                .count(),
            1,
            "two matching phrases should draw one slur on the condensed staff"
        );
    }
}

#[test]
fn mahler_extra_parts_render_only_their_own_staves() {
    let score = crate::parse::parse_mnx_strict(include_str!(
        "../../../../../mnx/fixtures/issue-773/Mahler-DerAbschied-Patterson-p1-2.mnx"
    ))
    .unwrap();
    for (name, part_id, staff_count, has_notes) in [
        ("UNLABELED STAFF", "P6", 1, false),
        ("ALTO", "P7", 1, false),
        ("PIANO", "P8", 2, true),
    ] {
        let index = score
            .scores
            .iter()
            .position(|definition| definition.name.as_deref() == Some(name))
            .unwrap_or_else(|| panic!("missing {name} extract"));
        let part = layout_with_mnx_scores(&score, &LayoutConfig::default(), index);
        assert!(part
            .measure_bounds
            .iter()
            .all(|bounds| bounds.part_id == part_id));
        assert_eq!(
            part.measure_bounds
                .iter()
                .filter(|bounds| bounds.index == 0)
                .count(),
            staff_count,
            "{name}"
        );
        assert_eq!(
            part.element_shapes
                .iter()
                .any(|shape| shape.kind == ElementKind::Notehead),
            has_notes,
            "{name}"
        );
    }
}

#[test]
fn mahler_print_layouts_repeat_instrument_labels_and_name_the_horns() {
    use crate::layout::cache::LayoutCache;
    use crate::layout::layout_with_mnx_scores_cached;

    let mut score = parse_mnx(include_str!(
        "../../../../../mnx/fixtures/issue-773/Mahler-DerAbschied-Patterson-p1-2.mnx"
    ))
    .unwrap();
    let config = LayoutConfig {
        page_width: Some(2400.0),
        ..LayoutConfig::default()
    };
    let mut cache = LayoutCache::new();
    for pass in 0..3 {
        let display =
            layout_with_mnx_scores_cached(&score, &config, 1, (pass != 0).then_some(&mut cache));
        for (name, count_expected) in [
            ("Flute", 1),
            ("Fl.", 3),
            ("Oboe", 1),
            ("Ob.", 3),
            ("Cello", 1),
            ("Vc.", 3),
            ("Piano", 1),
            ("Pno.", 3),
        ] {
            let count = display.commands.iter().filter(|command| {
                matches!(command, RenderCommand::DrawText { text, align: TextAlign::Right, .. } if text == name)
            }).count();
            assert_eq!(count, count_expected, "{name}, pass {pass}");
        }
        assert_eq!(display.commands.iter().filter(|command| {
            matches!(command, RenderCommand::DrawText { text, align: TextAlign::Right, .. } if text == "Horns")
        }).count(), 4);
    }
    score.scores[1].instrument_name_display = Some(InstrumentNameDisplaySettings {
        first_system: InstrumentNameDisplayPolicy::Hidden,
        subsequent_systems: InstrumentNameDisplayPolicy::Hidden,
    });
    let hidden = layout_with_mnx_scores(&score, &config, 1);
    assert!(!hidden.commands.iter().any(|command| {
        matches!(command, RenderCommand::DrawText { text, align: TextAlign::Right, .. }
            if ["Flute", "Fl.", "Oboe", "Ob.", "Cello", "Vc.", "Piano", "Pno.", "Horns"].contains(&text.as_str()))
    }));
}

#[test]
fn horizon_uses_the_score_layout_without_authored_breaks() {
    let score = parse_mnx(
        r#"{
            "mnx": {"version": 1},
            "global": {"measures": [
                {"id": "m1", "time": {"count": 4, "unit": 4}, "key": {"fifths": 7}},
                {"id": "m2"}
            ]},
            "parts": [{"id": "oboe", "name": "Oboe", "shortName": "Ob.",
                "measures": [
                {"clefs": [{"clef": {"sign": "G", "staffPosition": -2}}],
                 "sequences": [{"content": [
                    {"id": "from", "duration": {"base": "whole"},
                     "notes": [{"pitch": {"step": "C", "octave": 4}}],
                     "slurs": [{"target": "to"}]}
                 ]}]},
                {"sequences": [{"content": [
                    {"id": "to", "duration": {"base": "whole"},
                     "notes": [{"pitch": {"step": "D", "octave": 4}}]}
                ]}]}
            ]}, {"id": "flute", "name": "Flute", "shortName": "Fl.",
                "measures": [
                {"clefs": [{"clef": {"sign": "G", "staffPosition": -2}}],
                 "sequences": [{"fullMeasure": {"visualDuration": {"base": "whole"}}}]},
                {"sequences": [{"fullMeasure": {"visualDuration": {"base": "whole"}}}]}
            ]}],
            "layouts": [
                {"id": "scroll", "content": [
                    {"type": "staff", "labelRef": {"ref": "auto"},
                     "sources": [{"part": "oboe"}]},
                    {"type": "staff", "labelRef": {"ref": "auto"},
                     "sources": [{"part": "flute"}]}
                ]},
                {"id": "print", "content": [
                    {"type": "staff", "id": "print-staff", "labelRef": {"ref": "auto"},
                     "sources": [{"part": "oboe"}]}
                ]}
            ],
            "scores": [{"name": "Score", "layout": "scroll", "pages": [
                {"layout": "print", "systems": [
                    {"measure": "m1"},
                    {"measure": "m2", "staffChanges": [{
                        "staff": "print-staff",
                        "start": {"measure": "m2", "position": {"fraction": [0, 1]}},
                        "sources": [{"part": "flute"}]
                    }]}
                ]}
            ]}]
        }"#,
    )
    .unwrap();
    let horizon = layout_with_mnx_scores(&score, &LayoutConfig::default(), 0);
    let page = layout_with_mnx_scores(
        &score,
        &LayoutConfig {
            page_width: Some(1000.0),
            ..LayoutConfig::default()
        },
        0,
    );
    let first = horizon
        .measure_bounds
        .iter()
        .find(|b| b.part_id == "oboe" && b.index == 0)
        .unwrap();
    let second = horizon
        .measure_bounds
        .iter()
        .find(|b| b.part_id == "oboe" && b.index == 1)
        .unwrap();
    assert_eq!(
        horizon
            .measure_bounds
            .iter()
            .filter(|b| b.part_id == "flute")
            .count(),
        2,
        "the print-only layout and staff change must not affect Horizon"
    );
    let labels: Vec<_> = horizon
        .commands
        .iter()
        .filter_map(|command| match command {
            RenderCommand::DrawText { text, .. } if ["Oboe", "Flute"].contains(&text.as_str()) => {
                Some(text.as_str())
            }
            _ => None,
        })
        .collect();
    assert_eq!(labels, ["Oboe", "Flute"]);
    assert_eq!(
        horizon
            .commands
            .iter()
            .filter(|command| matches!(
                command,
                RenderCommand::DrawGlyph { codepoint, .. } if *codepoint == smufl::G_CLEF
            ))
            .count(),
        2,
        "each visible staff should render its own treble clef"
    );
    assert_eq!(first.system_index, second.system_index);
    assert_eq!(first.y, second.y);
    assert!(second.x >= first.x + first.width - 1e-6);
    assert!(horizon.width >= second.x + second.width);
    assert_eq!(horizon.slur_geometries.len(), 1);
    assert_eq!(horizon.slur_geometries[0].element_id, "slur/from/to");
    assert_eq!(page.measure_bounds.len(), 2);
    assert_eq!(page.measure_bounds[0].part_id, "oboe");
    assert_eq!(page.measure_bounds[1].part_id, "flute");
    assert_ne!(
        page.measure_bounds[0].system_index,
        page.measure_bounds[1].system_index
    );
}

fn v57_label_document() -> serde_json::Value {
    let measure = serde_json::json!({"sequences":[{"content":[
        {"duration":{"base":"whole"},"notes":[{"pitch":{"step":"C","octave":4}}]}
    ]}]});
    serde_json::json!({
        "mnx":{"version":1},
        "global":{"measures":[
            {"id":"m1","time":{"count":4,"unit":4}},
            {"id":"m2"}
        ]},
        "parts":[
            {"id":"p1","name":"Oboe","shortName":"Ob.",
             "measures":[measure.clone(),measure.clone()]},
            {"id":"p2","name":"Clarinet","shortName":"Cl.",
             "measures":[measure.clone(),measure]}
        ],
        "layouts":[{"id":"L","content":[
            {"type":"staff","sources":[{"part":"p1"}]}
        ]}],
        "scores":[{"name":"Score","layout":"L"}]
    })
}

#[test]
fn cached_setup_tracks_structural_layout_and_config_changes() {
    use super::test_helpers::{assert_cached_mnx_matches_fresh, setup_cache_with_scoped_reuse};
    use crate::layout::cache::{DirtyRegion, LayoutCache, ScorePatchChanges};
    use serde_json::{json, Value};
    use std::sync::Arc;

    fn check_structure(value: &Value, config: &LayoutConfig, cache: &mut LayoutCache) {
        let score = parse_mnx(&value.to_string()).unwrap();
        let previous = Arc::clone(cache.score_setup.as_ref().unwrap());
        cache.set_pending_dirty_region(Some(DirtyRegion::local_part_measures(
            0,
            0,
            vec![true; score.parts.len()],
        )));
        assert_cached_mnx_matches_fresh(&score, config, cache);
        assert!(!Arc::ptr_eq(&previous, cache.score_setup.as_ref().unwrap()));
    }

    for page_width in [None, Some(360.0)] {
        let config = LayoutConfig {
            page_width,
            horizon_chunk_width: page_width.is_none().then_some(200.0),
            ..LayoutConfig::default()
        };
        let mut value = v57_label_document();
        let score = parse_mnx(&value.to_string()).unwrap();
        let mut cache = setup_cache_with_scoped_reuse();
        assert_cached_mnx_matches_fresh(&score, &config, &mut cache);

        value["global"]["measures"]
            .as_array_mut()
            .unwrap()
            .insert(1, json!({"id":"inserted"}));
        for part in value["parts"].as_array_mut().unwrap() {
            let measure = part["measures"][0].clone();
            part["measures"].as_array_mut().unwrap().insert(1, measure);
        }
        check_structure(&value, &config, &mut cache);

        value["global"]["measures"]
            .as_array_mut()
            .unwrap()
            .remove(1);
        for part in value["parts"].as_array_mut().unwrap() {
            part["measures"].as_array_mut().unwrap().remove(1);
        }
        check_structure(&value, &config, &mut cache);

        let mut part = value["parts"][0].clone();
        part["id"] = json!("p3");
        part["name"] = json!("Bassoon");
        value["parts"].as_array_mut().unwrap().push(part);
        value["layouts"][0]["content"]
            .as_array_mut()
            .unwrap()
            .push(json!({"type":"staff","sources":[{"part":"p3"}]}));
        check_structure(&value, &config, &mut cache);

        value["parts"].as_array_mut().unwrap().pop();
        value["layouts"][0]["content"].as_array_mut().unwrap().pop();
        check_structure(&value, &config, &mut cache);

        value["layouts"][0]["content"][0]["label"] = json!("Lead");
        check_structure(&value, &config, &mut cache);
        value["scores"][0]["multimeasureRests"] = json!([{"start":"m1","duration":2}]);
        check_structure(&value, &config, &mut cache);

        let score = parse_mnx(&value.to_string()).unwrap();
        let setup = Arc::clone(cache.score_setup.as_ref().unwrap());
        let timeline = cache.instrument_timeline().unwrap();
        let repeat = cache.repeat_glissandos().unwrap();
        cache.set_pending_classified_dirty_region(
            DirtyRegion::unchanged(score.parts.len()),
            ScorePatchChanges::default(),
        );
        let changed_config = LayoutConfig {
            sp: config.sp + 2.0,
            ..config
        };
        assert_cached_mnx_matches_fresh(&score, &changed_config, &mut cache);
        assert!(Arc::ptr_eq(&setup, cache.score_setup.as_ref().unwrap()));
        assert!(Arc::ptr_eq(
            &timeline,
            &cache.instrument_timeline().unwrap()
        ));
        assert_eq!(repeat, cache.repeat_glissandos().unwrap());

        let switched_config = LayoutConfig {
            page_width: page_width.is_none().then_some(360.0),
            horizon_chunk_width: page_width.is_some().then_some(200.0),
            ..changed_config
        };
        cache.set_pending_classified_dirty_region(
            DirtyRegion::unchanged(score.parts.len()),
            ScorePatchChanges::default(),
        );
        assert_cached_mnx_matches_fresh(&score, &switched_config, &mut cache);
        assert!(!Arc::ptr_eq(&setup, cache.score_setup.as_ref().unwrap()));
    }
}

#[test]
fn cached_authored_setup_matches_fresh_after_note_edit() {
    use super::test_helpers::{
        assert_cached_mnx_matches_fresh, set_classified_measure_edit, setup_cache_with_scoped_reuse,
    };
    use serde_json::json;
    use std::sync::Arc;

    for page_width in [None, Some(360.0)] {
        let config = LayoutConfig {
            page_width,
            ..LayoutConfig::default()
        };
        let mut value = v57_label_document();
        value["scores"][0]["layout"].take();
        value["scores"][0]["pages"] =
            json!([{"layout":"L","systems":[{"measure":"m1"},{"measure":"m2"}]}]);
        // The oboist doubles on piccolo in m2, so per-part identity
        // fingerprints exist for p1 and p3 but not for the clarinet.
        let rest = json!({"sequences":[{"content":[{"duration":{"base":"whole"},"rest":{}}]}]});
        let note = value["parts"][0]["measures"][0].clone();
        value["parts"][0]["measures"][1] = rest.clone();
        value["parts"].as_array_mut().unwrap().push(json!({
            "id":"p3","name":"Piccolo","shortName":"Picc.","measures":[rest, note]
        }));
        value["performers"] = json!([{"id":"ob","parts":["p1","p3"],"instrumentChanges":[
            {"location":{"measure":"m1","position":{"fraction":[0,1]}},"part":"p1"},
            {"location":{"measure":"m2","position":{"fraction":[0,1]}},"part":"p3"}
        ]}]);
        let mut score = parse_mnx(&value.to_string()).unwrap();
        let mut cache = setup_cache_with_scoped_reuse();
        assert_cached_mnx_matches_fresh(&score, &config, &mut cache);
        let setup = Arc::clone(cache.score_setup.as_ref().unwrap());
        let timeline = setup.authored_part_timeline(0).unwrap();
        assert!(setup.authored_part_timeline(1).is_none());
        assert!(setup.authored_part_timeline(2).is_some());

        let previous = score.parts[0].measures[0].clone();
        value["parts"][0]["measures"][0]["sequences"][0]["content"][0]["notes"][0]["pitch"]
            ["octave"] = json!(5);
        score = parse_mnx(&value.to_string()).unwrap();
        let changes = set_classified_measure_edit(&mut cache, &score, 0, 0, &previous);
        assert!(!changes.staff_topology);
        assert_cached_mnx_matches_fresh(&score, &config, &mut cache);
        assert!(Arc::ptr_eq(&setup, cache.score_setup.as_ref().unwrap()));
        assert!(std::ptr::eq(
            timeline,
            cache
                .score_setup
                .as_ref()
                .unwrap()
                .authored_part_timeline(0)
                .unwrap()
        ));
    }
}

#[test]
fn v57_label_ref_modes_and_targets_render_on_single_staff_in_both_layout_paths() {
    use serde_json::json;

    for explicit in [false, true] {
        for (reference, target, expected) in [
            (json!({}), None, ["Oboe", "Ob."]),
            (json!({"ref":"auto"}), Some("p2"), ["Clarinet", "Cl."]),
            (json!({"ref":"name"}), Some("p2"), ["Clarinet", "Clarinet"]),
            (json!({"ref":"shortName"}), None, ["Ob.", "Ob."]),
        ] {
            let mut value = v57_label_document();
            let mut reference = reference;
            if let Some(target) = target {
                reference["target"] = json!(target);
            }
            value["layouts"][0]["content"][0]["labelRef"] = reference;
            if explicit {
                value["scores"][0]["pages"] =
                    json!([{"systems":[{"measure":"m1"},{"measure":"m2"}]}]);
            } else {
                value["scores"][0]["_x"] = json!({"viritura":{"layoutBreaks":[
                    {"measure":"m2","kind":"system"}
                ]}});
            }
            let display = layout_with_mnx_scores(
                &parse_mnx(&value.to_string()).unwrap(),
                &LayoutConfig {
                    page_width: Some(800.0),
                    ..LayoutConfig::default()
                },
                0,
            );
            let labels: Vec<_> = display
                .commands
                .iter()
                .filter_map(|command| match command {
                    RenderCommand::DrawText { text, .. }
                        if ["Oboe", "Ob.", "Clarinet", "Cl."].contains(&text.as_str()) =>
                    {
                        Some(text.as_str())
                    }
                    _ => None,
                })
                .collect();
            assert_eq!(labels, expected, "explicit={explicit}, target={target:?}");
        }
    }
}

#[test]
fn root_instrument_label_defaults_apply_without_becoming_view_overrides() {
    use serde_json::json;

    for explicit in [false, true] {
        let mut value = v57_label_document();
        value["_x"] = json!({"viritura":{"instrumentNameDisplayDefaults":{
            "part":{"firstSystem":"hidden","subsequentSystems":"hidden"}
        }}});
        if explicit {
            value["scores"][0]["pages"] = json!([{"systems":[{"measure":"m1"},{"measure":"m2"}]}]);
        } else {
            value["scores"][0]["_x"] = json!({"viritura":{"layoutBreaks":[
                {"measure":"m2","kind":"system"}
            ]}});
        }

        let score = parse_mnx(&value.to_string()).unwrap();
        assert_eq!(score.scores[0].instrument_name_display, None);
        assert_eq!(
            score.instrument_name_display_for_score(0),
            Some(crate::model::InstrumentNameDisplaySettings {
                first_system: crate::model::InstrumentNameDisplayPolicy::Hidden,
                subsequent_systems: crate::model::InstrumentNameDisplayPolicy::Hidden,
            })
        );
        let display = layout_with_mnx_scores(
            &score,
            &LayoutConfig {
                page_width: Some(800.0),
                ..LayoutConfig::default()
            },
            0,
        );
        let labels: Vec<_> = display
            .commands
            .iter()
            .filter_map(|command| match command {
                RenderCommand::DrawText { text, .. }
                    if ["Oboe", "Ob.", "Clarinet", "Cl."].contains(&text.as_str()) =>
                {
                    Some(text.as_str())
                }
                _ => None,
            })
            .collect();
        assert!(labels.is_empty(), "explicit={explicit}, labels={labels:?}");
    }
}

#[test]
fn section_names_are_hidden_by_default_and_opt_in_to_vertical_labels() {
    use serde_json::json;

    for explicit in [false, true] {
        let mut value = v57_label_document();
        value["layouts"][0]["content"] = json!([{
            "type":"group", "symbol":"bracket", "label":"Woodwinds",
            "content":[
                {"type":"staff","labelRef":{},"sources":[{"part":"p1"}]},
                {"type":"staff","labelRef":{},"sources":[{"part":"p2"}]}
            ]
        }]);
        if explicit {
            value["scores"][0]["pages"] = json!([{"systems":[{"measure":"m1"},{"measure":"m2"}]}]);
        } else {
            value["scores"][0]["_x"] =
                json!({"viritura":{"layoutBreaks":[{"measure":"m2","kind":"system"}]}});
        }
        let render = |document: &serde_json::Value| {
            layout_with_mnx_scores(
                &parse_mnx(&document.to_string()).unwrap(),
                &LayoutConfig {
                    page_width: Some(800.0),
                    ..LayoutConfig::default()
                },
                0,
            )
        };
        let hidden = render(&value);
        let mut unnamed = value.clone();
        unnamed["layouts"][0]["content"][0]
            .as_object_mut()
            .unwrap()
            .remove("label");
        assert_eq!(
            serde_json::to_value(&hidden.commands).unwrap(),
            serde_json::to_value(&render(&unnamed).commands).unwrap(),
            "a hidden section name must reserve no extra gutter, explicit={explicit}"
        );
        value["layouts"][0]["content"][0]["_x"] = json!({"viritura":{"showGroupName":true}});
        let shown = render(&value);
        let labels: Vec<_> = shown
            .commands
            .iter()
            .filter_map(|command| match command {
                RenderCommand::DrawRotatedText {
                    text,
                    rotation,
                    align,
                    x,
                    ..
                } if text == "Woodwinds" => {
                    assert_eq!(*rotation, -std::f64::consts::FRAC_PI_2);
                    assert!(matches!(align, TextAlign::Center));
                    assert!(*x > 0.0, "vertical label must stay on the page");
                    Some(text)
                }
                _ => None,
            })
            .collect();
        assert_eq!(labels.len(), 2, "explicit={explicit}");
        assert!(!shown.commands.iter().any(|command| matches!(command,
            RenderCommand::DrawText { text, .. } if text == "Woodwinds"
        )));
        assert!(shown.commands.iter().any(|command| matches!(command,
            RenderCommand::DrawText { text, .. } if text == "Oboe"
        )));
    }
}

#[test]
fn nested_group_labels_keep_instrument_and_family_columns_distinct() {
    let score = parse_mnx(include_str!(
        "../../../../../mnx/fixtures/notation/nested-group-labels.mnx"
    ))
    .unwrap();
    let config = LayoutConfig {
        page_width: Some(800.0),
        ..LayoutConfig::default()
    };
    for index in 0..score.scores.len() {
        let display = layout_with_mnx_scores(&score, &config, index);
        let position = |wanted: &str, vertical: bool| {
            display.commands.iter().find_map(|command| match command {
                RenderCommand::DrawText { text, x, .. } if text == wanted && !vertical => Some(*x),
                RenderCommand::DrawRotatedText { text, x, .. } if text == wanted && vertical => {
                    Some(*x)
                }
                _ => None,
            })
        };
        let layout = score.scores[index].layout.as_deref().unwrap();
        match layout {
            "shared" | "family-shared" => {
                assert!(
                    (position("Flutes", false).unwrap() - position("Oboe", false).unwrap()).abs()
                        < 0.001
                );
                assert!(position("Flutes", true).is_none());
            }
            "family-individual" | "family-nested-individual" => {
                let flute = position("Flute 1", false).unwrap();
                assert!((flute - position("Flute 2", false).unwrap()).abs() < 0.001);
                assert!((flute - position("Oboe", false).unwrap()).abs() < 0.001);
                if layout == "family-nested-individual" {
                    let group = position("Flutes", true).unwrap();
                    assert!(position("Winds", true).unwrap() < group && group < flute);
                }
            }
            "family-collapsed" => {
                assert!(
                    (position("Fl.", false).unwrap() - position("Ob.", false).unwrap()).abs()
                        < 0.001
                );
            }
            _ => panic!("unexpected example layout: {layout}"),
        }
        if layout == "shared" {
            assert!(position("Winds", true).is_none());
        } else {
            let staff = position(
                if layout == "family-collapsed" {
                    "Ob."
                } else {
                    "Oboe"
                },
                false,
            )
            .unwrap();
            let family = position("Winds", true).unwrap();
            assert!(family > 0.0 && family < staff, "{layout}");
        }
    }
}

#[test]
fn shared_group_labels_align_with_staff_names_across_system_layouts() {
    let fixture = include_str!("../../../../../mnx/fixtures/notation/shared-group-labels.mnx");
    for (page_width, use_references) in [
        (None, false),
        (Some(800.0), false),
        (None, true),
        (Some(800.0), true),
    ] {
        for symbol in ["noSymbol", "bracket", "brace"] {
            let mut value: serde_json::Value = serde_json::from_str(fixture).unwrap();
            value["layouts"][0]["content"][0]["symbol"] = symbol.into();
            value["layouts"][1]["content"][0]["symbol"] = symbol.into();
            if use_references {
                for layout in value["layouts"].as_array_mut().unwrap() {
                    let oboe = layout["content"][1].as_object_mut().unwrap();
                    oboe.remove("label");
                    oboe.insert("labelRef".into(), serde_json::json!({"ref":"auto"}));
                }
            }
            let config = LayoutConfig {
                page_width,
                ..LayoutConfig::default()
            };
            let display =
                layout_with_mnx_scores(&parse_mnx(&value.to_string()).unwrap(), &config, 0);
            let position = |wanted: &str| {
                let labels: Vec<_> = display
                    .commands
                    .iter()
                    .filter_map(|command| match command {
                        RenderCommand::DrawText { text, x, y, .. } if text == wanted => {
                            Some((*x, *y))
                        }
                        _ => None,
                    })
                    .collect();
                assert_eq!(
                    labels.len(),
                    1,
                    "{wanted}, {symbol}, {page_width:?}, use_references={use_references}"
                );
                labels[0]
            };
            let (full_x, full_y) = position("Flutes");
            let (short_x, short_y) = position("Fl.");
            assert!((full_x - position("Oboe").0).abs() < 0.001);
            assert!((short_x - position("Ob.").0).abs() < 0.001);
            let mut staff_lines: Vec<_> = display
                .commands
                .iter()
                .filter_map(|command| match command {
                    RenderCommand::DrawLine { x1, x2, y1, y2, .. }
                        if (y1 - y2).abs() < 0.001 && x2 - x1 > 10.0 * config.sp =>
                    {
                        Some(*y1)
                    }
                    _ => None,
                })
                .collect();
            staff_lines.sort_by(f64::total_cmp);
            staff_lines.dedup_by(|a, b| (*a - *b).abs() < 0.001);
            assert_eq!(staff_lines.len(), 25);
            let style = config
                .text_styles
                .resolve(crate::layout::text_styles::TextRole::StaffLabel);
            let cap_offset = crate::layout::text_styles::cap_center_offset_from_baseline(
                style.family,
                style.size_px(config.sp),
            );
            assert!((full_y - (staff_lines[0] + staff_lines[9]) * 0.5 - cap_offset).abs() < 0.001);
            assert!(
                (short_y - (staff_lines[15] + staff_lines[19]) * 0.5 - cap_offset).abs() < 0.001
            );
            assert!(!display.commands.iter().any(|command| matches!(command,
                RenderCommand::DrawRotatedText { text, .. } if text == "Flutes" || text == "Fl."
            )));
        }
    }
}

#[test]
fn shared_group_labels_respect_descendant_names_and_explicit_visibility() {
    use serde_json::json;
    for explicit in [false, true] {
        for descendant in ["none", "staff", "source", "group"] {
            for visibility in [None, Some(false), Some(true)] {
                let mut value = v57_label_document();
                let mut first = json!({"type":"staff","sources":[{"part":"p1"}]});
                match descendant {
                    "staff" => first["label"] = json!("Player"),
                    "source" => first["sources"][0]["label"] = json!("Player"),
                    "group" => {
                        first = json!({
                            "type":"group","label":"Player","content":[first]
                        })
                    }
                    _ => {}
                }
                let mut group = json!({
                    "type":"group","label":"Winds","symbol":"bracket",
                    "content":[first,{"type":"staff","sources":[{"part":"p2"}]}]
                });
                if let Some(shown) = visibility {
                    group["_x"] = json!({"viritura":{"showGroupName":shown}});
                }
                value["layouts"][0]["content"] = json!([
                    group, {"type":"staff","label":"Neighbor","sources":[{"part":"p2"}]}
                ]);
                if explicit {
                    value["scores"][0]["pages"] = json!([{"systems":[{"measure":"m1"}]}]);
                }
                let config = LayoutConfig {
                    page_width: Some(800.0),
                    ..LayoutConfig::default()
                };
                let render = |document: &serde_json::Value| {
                    layout_with_mnx_scores(&parse_mnx(&document.to_string()).unwrap(), &config, 0)
                };
                let display = render(&value);
                let context = format!(
                    "explicit={explicit}, descendant={descendant}, visibility={visibility:?}"
                );
                let horizontal_x = |wanted: &str| {
                    display.commands.iter().find_map(|command| match command {
                        RenderCommand::DrawText { text, x, .. } if text == wanted => Some(*x),
                        _ => None,
                    })
                };
                let vertical = display.commands.iter().find_map(|command| match command {
                    RenderCommand::DrawRotatedText { text, x, .. } if text == "Winds" => Some(*x),
                    _ => None,
                });
                let shared = descendant == "none";
                let shown = visibility != Some(false) && (shared || visibility == Some(true));
                assert_eq!(
                    horizontal_x("Winds").is_some(),
                    shown && shared,
                    "{context}"
                );
                assert_eq!(vertical.is_some(), shown && !shared, "{context}");
                if shown && shared {
                    assert!(
                        (horizontal_x("Winds").unwrap() - horizontal_x("Neighbor").unwrap()).abs()
                            < 0.001,
                        "{context}"
                    );
                } else if let Some(x) = vertical {
                    assert!(x > 0.0 && x < horizontal_x("Player").unwrap(), "{context}");
                }
                if !shown {
                    value["layouts"][0]["content"][0]
                        .as_object_mut()
                        .unwrap()
                        .remove("label");
                    assert_eq!(
                        serde_json::to_value(&display.commands).unwrap(),
                        serde_json::to_value(&render(&value).commands).unwrap(),
                        "hidden group must reserve no space: {context}",
                    );
                }
            }
        }
    }
}

#[test]
fn shared_group_labels_follow_instrument_name_policy_and_cache_visibility_changes() {
    use super::test_helpers::{assert_cached_mnx_matches_fresh, setup_cache_with_scoped_reuse};
    use serde_json::json;
    let mut value: serde_json::Value = serde_json::from_str(include_str!(
        "../../../../../mnx/fixtures/notation/shared-group-labels.mnx"
    ))
    .unwrap();
    let config = LayoutConfig::default();
    let mut cache = setup_cache_with_scoped_reuse();
    for visibility in [None, Some(false), Some(true), None] {
        if let Some(shown) = visibility {
            value["layouts"][0]["content"][0]["_x"] = json!({"viritura":{"showGroupName":shown}});
        } else {
            value["layouts"][0]["content"][0]
                .as_object_mut()
                .unwrap()
                .remove("_x");
        }
        let score = parse_mnx(&value.to_string()).unwrap();
        assert_cached_mnx_matches_fresh(&score, &config, &mut cache);
    }
    value["scores"][0]["_x"] = json!({"viritura":{"instrumentNameDisplay":{
        "firstSystem":"hidden","subsequentSystems":"hidden"
    }}});
    let display = layout_with_mnx_scores(&parse_mnx(&value.to_string()).unwrap(), &config, 0);
    assert!(!display.commands.iter().any(|command| match command {
        RenderCommand::DrawText { text, .. } | RenderCommand::DrawRotatedText { text, .. } =>
            ["Flutes", "Fl.", "Oboe", "Ob."].contains(&text.as_str()),
        _ => false,
    }));
    value["layouts"][0]["content"][0]["_x"] = json!({"viritura":{"showGroupName":true}});
    let display = layout_with_mnx_scores(&parse_mnx(&value.to_string()).unwrap(), &config, 0);
    assert!(display.commands.iter().any(|command| matches!(command,
        RenderCommand::DrawText { text, .. } if text == "Flutes"
    )));
}

#[test]
fn v57_group_staff_and_source_labels_are_all_rendered() {
    use serde_json::json;

    for symbol in [None, Some("bracket"), Some("brace"), Some("noSymbol")] {
        let mut value = v57_label_document();
        let mut group = json!({
            "type":"group","label":"Group literal","labelRef":{"ref":"name","target":"p2"},
            "content":[{
                "type":"staff","label":"Staff literal","labelRef":{"ref":"name"},
                "sources":[{
                    "part":"p1","label":"Source literal",
                    "labelRef":{"ref":"shortName","target":"p2"}
                }]
            }]
        });
        if let Some(symbol) = symbol {
            group["symbol"] = json!(symbol);
        }
        value["layouts"][0]["content"] = json!([group]);
        let display = layout_with_mnx_scores(
            &parse_mnx(&value.to_string()).unwrap(),
            &LayoutConfig::default(),
            0,
        );
        let labels: Vec<_> = display
            .commands
            .iter()
            .filter_map(|command| match command {
                RenderCommand::DrawText { text, .. } => Some(text.as_str()),
                _ => None,
            })
            .collect();
        for expected in [
            "Group literal",
            "Clarinet",
            "Staff literal",
            "Oboe",
            "Source literal",
            "Cl.",
        ] {
            assert!(
                labels.contains(&expected),
                "symbol={symbol:?}, missing {expected}: {labels:?}"
            );
        }
        let label_x = |wanted: &str| {
            display
                .commands
                .iter()
                .find_map(|command| match command {
                    RenderCommand::DrawText { text, x, .. } if text == wanted => Some(*x),
                    _ => None,
                })
                .unwrap()
        };
        assert!(label_x("Group literal") < label_x("Staff literal"));
    }
}

#[test]
fn v57_nested_group_labels_have_separate_reserved_columns() {
    for explicit in [false, true] {
        let mut value = v57_label_document();
        value["layouts"][0]["content"] = serde_json::json!([{
            "type":"group","label":"Outer",
            "content":[{
                "type":"group","label":"Inner","symbol":"bracket",
                "content":[{
                    "type":"staff","label":"Staff",
                    "sources":[{"part":"p1"}]
                }]
            }]
        }]);
        if explicit {
            value["scores"][0]["pages"] = serde_json::json!([{"systems":[{"measure":"m1"}]}]);
        }
        let display = layout_with_mnx_scores(
            &parse_mnx(&value.to_string()).unwrap(),
            &LayoutConfig::default(),
            0,
        );
        let label_x = |wanted: &str| {
            display
                .commands
                .iter()
                .find_map(|command| match command {
                    RenderCommand::DrawText { text, x, .. } if text == wanted => Some(*x),
                    _ => None,
                })
                .unwrap()
        };
        assert!(label_x("Outer") > 0.0 && label_x("Outer") < label_x("Inner"));
        assert!(label_x("Inner") < label_x("Staff"));
        assert!(display.commands.iter().any(|command| matches!(command,
            RenderCommand::DrawGlyph { codepoint, .. } if *codepoint == smufl::BRACKET_TOP
        )));
    }
}

#[test]
fn v57_separate_source_references_are_rendered_on_the_same_staff() {
    let mut value = v57_label_document();
    value["layouts"][0]["content"][0]["sources"] = serde_json::json!([
        {"part":"p1","labelRef":{}},
        {"part":"p2","labelRef":{"ref":"name"}}
    ]);
    let display = layout_with_mnx_scores(
        &parse_mnx(&value.to_string()).unwrap(),
        &LayoutConfig::default(),
        0,
    );
    let labels: Vec<_> = display
        .commands
        .iter()
        .filter_map(|command| match command {
            RenderCommand::DrawText { text, .. } => Some(text.as_str()),
            _ => None,
        })
        .collect();
    assert!(labels.contains(&"Oboe"), "{labels:?}");
    assert!(labels.contains(&"Clarinet"), "{labels:?}");
}

#[test]
fn v57_explicit_target_is_not_rewritten_as_a_condensed_source_label() {
    let mut value = v57_label_document();
    let mut extra_oboe = value["parts"][0].clone();
    extra_oboe["id"] = serde_json::json!("p3");
    value["parts"].as_array_mut().unwrap().push(extra_oboe);
    value["layouts"][0]["content"][0]["sources"] = serde_json::json!([{"part":"p1"},{"part":"p3"}]);
    value["layouts"][0]["content"][0]["labelRef"] = serde_json::json!({"ref":"name","target":"p2"});
    let display = layout_with_mnx_scores(
        &parse_mnx(&value.to_string()).unwrap(),
        &LayoutConfig::default(),
        0,
    );
    let labels: Vec<_> = display
        .commands
        .iter()
        .filter_map(|command| match command {
            RenderCommand::DrawText { text, .. } => Some(text.as_str()),
            _ => None,
        })
        .collect();
    assert!(labels.contains(&"Clarinet"), "{labels:?}");
    assert!(
        !labels.contains(&"1") && !labels.contains(&"2"),
        "{labels:?}"
    );
}

#[test]
fn v57_label_target_changes_invalidate_cached_layout() {
    let mut value = v57_label_document();
    value["layouts"][0]["content"][0]["labelRef"] = serde_json::json!({"ref":"name","target":"p2"});
    let mut score = parse_mnx(&value.to_string()).unwrap();
    let config = LayoutConfig {
        page_width: Some(800.0),
        ..LayoutConfig::default()
    };
    let mut cache = crate::layout::cache::LayoutCache::new();
    let initial =
        crate::layout::layout_with_mnx_scores_cached(&score, &config, 0, Some(&mut cache));
    assert!(initial.commands.iter().any(|command| matches!(command,
        RenderCommand::DrawText { text, .. } if text == "Clarinet"
    )));
    score.parts[1].name = "Bassoon".into();
    cache.set_pending_dirty_region(Some(
        crate::layout::cache::DirtyRegion::local_part_measures(0, 0, vec![false, true]),
    ));
    let cached = crate::layout::layout_with_mnx_scores_cached(&score, &config, 0, Some(&mut cache));
    let fresh = layout_with_mnx_scores(&score, &config, 0);
    assert!(cached.commands.iter().any(|command| matches!(command,
        RenderCommand::DrawText { text, .. } if text == "Bassoon"
    )));
    assert_eq!(
        serde_json::to_value(cached).unwrap(),
        serde_json::to_value(fresh).unwrap()
    );
}

fn auto_hide_fixture() -> serde_json::Value {
    let rest = serde_json::json!({"duration": {"base": "whole"}, "rest": {}});
    let note = serde_json::json!({"duration": {"base": "whole"}, "notes": [{"pitch": {"step": "C", "octave": 4}}]});
    serde_json::json!({
        "mnx": {"version": 1},
        "global": {"measures": [
            {"id": "m0", "time": {"count": 4, "unit": 4}}, {"id": "m1"}, {"id": "m2"}, {"id": "m3"}
        ]},
        "parts": [
            {"id": "keeper", "name": "Flute", "measures": (0..4).map(|_| serde_json::json!({
                "sequences": [{"content": [note.clone()]}]
            })).collect::<Vec<_>>()},
            {"id": "piano", "name": "Piano", "staves": 2, "measures": (0..4).map(|index| serde_json::json!({
                "sequences": [
                    {"staff": 1, "content": [rest.clone()]},
                    {"staff": 2, "content": [if index == 2 { note.clone() } else { rest.clone() }]}
                ]
            })).collect::<Vec<_>>()}
        ],
        "layouts": [{"id": "L", "content": [
            {"type": "staff", "sources": [{"part": "keeper"}]},
            {"type": "group", "symbol": "brace", "content": [
                {"type": "staff", "sources": [{"part": "piano", "staff": 1}]},
                {"type": "staff", "sources": [{"part": "piano", "staff": 2}]}
            ]}
        ]}],
        "scores": [
            {"name": "Auto", "layout": "L", "_x": {"viritura": {
                "autoHideEmptyParts": ["piano"], "layoutBreaks": [{"measure": "m2", "kind": "system"}]
            }}},
            {"name": "Unchanged", "layout": "L"}
        ]
    })
}

fn auto_hide_config() -> LayoutConfig {
    LayoutConfig {
        sp: 10.0,
        page_width: Some(1000.0),
        ..LayoutConfig::default()
    }
}

#[test]
fn test_auto_hide_empty_parts_are_per_score_and_restore_whole_instruments() {
    let source = auto_hide_fixture();
    let score = parse_mnx(&source.to_string()).unwrap();
    let display = layout_with_mnx_scores(&score, &auto_hide_config(), 0);
    assert!(!display
        .measure_bounds
        .iter()
        .any(|bound| bound.part_index == 1 && bound.index < 2));
    let piano_bounds: Vec<_> = display
        .measure_bounds
        .iter()
        .filter(|bound| bound.part_index == 1 && bound.index == 2)
        .collect();
    assert_eq!(
        piano_bounds.len(),
        2,
        "one sounding piano staff keeps both visible"
    );
    let other = layout_with_mnx_scores(&score, &auto_hide_config(), 1);
    assert!(other
        .measure_bounds
        .iter()
        .any(|bound| bound.part_index == 1 && bound.index == 0));
    let horizon = LayoutConfig {
        page_width: None,
        ..auto_hide_config()
    };
    let horizon_display = layout_with_mnx_scores(&score, &horizon, 0);
    assert!(horizon_display
        .measure_bounds
        .iter()
        .any(|bound| bound.part_index == 1 && bound.index == 0));
}

#[test]
fn test_auto_hide_first_system_and_keep_visible_exemptions() {
    let piano_on_first_system = |options: serde_json::Value| {
        let mut fixture = auto_hide_fixture();
        fixture["scores"][0]["_x"]["viritura"]["autoHideEmptyStaves"] = options;
        let score = parse_mnx(&fixture.to_string()).unwrap();
        let display = layout_with_mnx_scores(&score, &auto_hide_config(), 0);
        display
            .measure_bounds
            .iter()
            .filter(|bound| bound.part_index == 1 && bound.index < 2)
            .count()
    };
    assert_eq!(
        piano_on_first_system(serde_json::json!({"firstSystem": "hide"})),
        0
    );
    assert_eq!(
        piano_on_first_system(serde_json::json!({"firstSystem": "show"})),
        4,
        "both piano staves stay on both first-system measures"
    );
    assert_eq!(
        piano_on_first_system(serde_json::json!({
            "keepVisible": [{"measure": "m1", "parts": ["piano"]}]
        })),
        4,
        "a decision at any measure of the system keeps the part visible"
    );
    assert_eq!(
        piano_on_first_system(serde_json::json!({
            "keepVisible": [{"measure": "m3", "parts": ["piano"]}]
        })),
        0,
        "a decision on another system does not leak"
    );
}

#[test]
fn test_auto_hide_keeps_rest_markings_and_spanner_continuations() {
    let mut fixtures = Vec::new();
    let mut fermata = auto_hide_fixture();
    fermata["parts"][1]["measures"][0]["sequences"][0]["content"][0]["fermata"] =
        serde_json::json!({});
    fixtures.push(fermata);
    let mut expression = auto_hide_fixture();
    expression["parts"][1]["measures"][0]["text"] = serde_json::json!([
        {
            "type": "expression",
            "text": [{"text": "tacet"}],
            "position": {"fraction": [0, 1]}
        }
    ]);
    fixtures.push(expression);
    let mut hairpin = auto_hide_fixture();
    hairpin["parts"][1]["measures"][0]["dynamics"] = serde_json::json!([{
        "id": "crescendo", "type": "gradual", "wedgeType": "increasing",
        "position": {"fraction": [0, 1]}, "end": {"measure": "m3", "position": {"fraction": [1, 1]}}
    }]);
    hairpin["scores"][0]["_x"]["viritura"]["layoutBreaks"] = serde_json::json!([
        {"measure": "m1", "kind": "system"}, {"measure": "m2", "kind": "system"}
    ]);
    fixtures.push(hairpin);
    let mut enclosed_rest = auto_hide_fixture();
    enclosed_rest["parts"][1]["measures"][0]["sequences"][0]["content"][0]["rest"]["markings"] =
        serde_json::json!({"enclosure": {"symbol": "parentheses"}});
    fixtures.push(enclosed_rest);
    let mut enclosed_full_rest = auto_hide_fixture();
    enclosed_full_rest["parts"][1]["measures"][0]["sequences"][0] = serde_json::json!({
        "staff": 1, "content": [], "fullMeasure": {
            "visualDuration": {"base": "whole"},
            "markings": {"enclosure": {"symbol": "brackets"}}
        }
    });
    fixtures.push(enclosed_full_rest);
    for (index, fixture) in fixtures.iter().enumerate() {
        let score = parse_mnx(&fixture.to_string()).unwrap();
        let display = layout_with_mnx_scores(&score, &auto_hide_config(), 0);
        assert!(
            display
                .measure_bounds
                .iter()
                .any(|bound| bound.part_index == 1 && bound.index == 0),
            "fixture {index}"
        );
        if index == 2 {
            assert!(
                display
                    .measure_bounds
                    .iter()
                    .any(|bound| bound.part_index == 1 && bound.index == 1),
                "a continuing hairpin keeps a rest-only system visible"
            );
        }
    }
}

#[test]
fn test_auto_hide_keeps_slurs_and_glissandos_across_rest_only_systems() {
    for glissando in [false, true] {
        let mut fixture = auto_hide_fixture();
        let note = fixture["parts"][0]["measures"][0]["sequences"][0]["content"][0].clone();
        fixture["parts"][1]["measures"][0]["sequences"][0]["content"][0] = note.clone();
        fixture["parts"][1]["measures"][3]["sequences"][0]["content"][0] = note;
        fixture["parts"][1]["measures"][3]["sequences"][0]["content"][0]["id"] =
            serde_json::json!("span-end");
        let start = &mut fixture["parts"][1]["measures"][0]["sequences"][0]["content"][0];
        if glissando {
            start["_x"] = serde_json::json!({"viritura": {
                "glissandos": [{"target": "span-end", "style": "straight"}]
            }});
        } else {
            start["slurs"] = serde_json::json!([{"target": "span-end"}]);
        }
        fixture["scores"][0]["_x"]["viritura"]["layoutBreaks"] = serde_json::json!([
            {"measure": "m1", "kind": "system"}, {"measure": "m2", "kind": "system"}
        ]);
        let score = parse_mnx(&fixture.to_string()).unwrap();
        let display = layout_with_mnx_scores(&score, &auto_hide_config(), 0);
        assert!(
            display
                .measure_bounds
                .iter()
                .any(|bound| bound.part_index == 1 && bound.index == 1),
            "a continuing {} keeps the rest-only system visible",
            if glissando { "glissando" } else { "slur" }
        );
    }
}

#[test]
fn test_auto_hide_keeps_an_instrument_on_fully_silent_systems() {
    let mut fixture = auto_hide_fixture();
    fixture["parts"][0]["measures"] = fixture["parts"][1]["measures"].clone();
    fixture["scores"][0]["_x"]["viritura"]["autoHideEmptyParts"] =
        serde_json::json!(["keeper", "piano"]);
    let score = parse_mnx(&fixture.to_string()).unwrap();
    let display = layout_with_mnx_scores(&score, &auto_hide_config(), 0);
    assert!(display.measure_bounds.iter().any(|bound| bound.index == 0));
}

#[test]
fn test_auto_hide_cached_layout_restores_an_instrument_after_a_note_edit() {
    use super::test_helpers::{assert_cached_mnx_matches_fresh, set_classified_measure_edit};
    use std::sync::Arc;

    let mut score = parse_mnx(&auto_hide_fixture().to_string()).unwrap();
    let mut cache = crate::layout::cache::LayoutCache::new();
    let config = auto_hide_config();
    let initial =
        crate::layout::layout_with_mnx_scores_cached(&score, &config, 0, Some(&mut cache));
    assert!(!initial
        .measure_bounds
        .iter()
        .any(|bound| bound.part_index == 1 && bound.index == 0));
    let setup = Arc::clone(cache.score_setup.as_ref().unwrap());
    let previous = score.parts[1].measures[0].clone();
    score.parts[1].measures[0].sequences[1].content =
        score.parts[1].measures[2].sequences[1].content.clone();
    let changes = set_classified_measure_edit(&mut cache, &score, 1, 0, &previous);
    assert!(!changes.staff_topology);
    let actual = assert_cached_mnx_matches_fresh(&score, &config, &mut cache);
    assert!(Arc::ptr_eq(&setup, cache.score_setup.as_ref().unwrap()));
    assert!(actual
        .measure_bounds
        .iter()
        .any(|bound| bound.part_index == 1 && bound.index == 0));
}

#[test]
fn test_tier5_system_layouts_parse() {
    let json = include_str!("../../../../../mnx/fixtures/notation/system-layouts.mnx");
    let score = parse_mnx(json).unwrap();

    assert_eq!(
        score.global.measures.len(),
        4,
        "excerpt should contain bars 1-4"
    );
    assert_eq!(score.layouts.len(), 1);
    assert_eq!(score.layouts[0].id, "condensed-score");
    assert_eq!(
        score.parts.len(),
        18,
        "condensed score should retain all source parts"
    );
    assert!(
        score.parts.iter().all(|part| part.measures.len() == 4),
        "every source part should contain exactly four bars"
    );
    assert_eq!(score.scores.len(), 1);
    assert_eq!(score.scores[0].name.as_deref(), Some("Condensed"));
    assert_eq!(score.scores[0].layout.as_deref(), Some("condensed-score"));
    assert_eq!(score.scores[0].use_written, Some(true));
    assert!(
        score.scores[0].pages.is_empty(),
        "excerpt should use automatic flow"
    );
}

#[test]
fn test_tier5_system_layouts_render() {
    let json = include_str!("../../../../../mnx/fixtures/notation/system-layouts.mnx");
    let score = parse_mnx(json).unwrap();
    let config = LayoutConfig {
        page_width: Some(800.0),
        ..LayoutConfig::default()
    };

    let dl = layout_with_mnx_scores(&score, &config, 0);

    // Should produce render commands
    assert!(!dl.commands.is_empty(), "Should produce render commands");
    assert!(dl.width > 0.0, "Width should be positive");
    assert!(dl.height > 0.0, "Height should be positive");

    let staff_lines = dl
        .commands
        .iter()
        .filter(|cmd| {
            matches!(cmd, RenderCommand::DrawLine { x1, x2, y1, y2, .. }
                if (y1 - y2).abs() < 0.01 && (x2 - x1).abs() > 50.0)
        })
        .count();
    assert!(
        staff_lines >= 60,
        "12 condensed staves should render at least 60 staff lines, got {staff_lines}"
    );

    let noteheads = dl
        .commands
        .iter()
        .filter(|cmd| {
            matches!(cmd, RenderCommand::DrawGlyph { codepoint, .. }
            if *codepoint == smufl::NOTEHEAD_BLACK
                || *codepoint == smufl::NOTEHEAD_HALF
                || *codepoint == smufl::NOTEHEAD_WHOLE)
        })
        .count();
    assert!(
        noteheads > 0,
        "condensed Beethoven excerpt should render noteheads"
    );

    let bracket_lines = dl
        .commands
        .iter()
        .filter(|cmd| {
            matches!(cmd, RenderCommand::DrawLine { x1, x2, y1, y2, .. }
            if (x1 - x2).abs() < 0.01 && (y2 - y1).abs() > 20.0)
        })
        .count();
    assert!(
        bracket_lines > 0,
        "condensed score should render group brackets"
    );
}

#[test]
fn test_tier5_multiple_layouts_parse() {
    let json = include_str!("../../../../../mnx/fixtures/notation/multiple-layouts.mnx");
    let score = parse_mnx(json).unwrap();

    assert_eq!(score.layouts.len(), 3);
    let layout_ids: std::collections::HashSet<&str> =
        score.layouts.iter().map(|l| l.id.as_str()).collect();
    assert_eq!(layout_ids.len(), 3);

    // Should have 3 score definitions
    assert_eq!(score.scores.len(), 3);
    assert_eq!(score.scores[0].name.as_deref(), Some("FourStaff"));
    assert_eq!(score.scores[1].name.as_deref(), Some("TwoStaffSplit"));
    assert_eq!(score.scores[2].name.as_deref(), Some("TwoStaffChord"));
    let system = &score.scores[2].pages[0].systems[0];
    assert_eq!(system.staff_changes.len(), 1);
    let change = &system.staff_changes[0];
    assert_eq!(change.staff, "chordedTB");
    assert_eq!(
        change.start.measure,
        score.global.measures[1].id.as_deref().unwrap()
    );
    assert_eq!(change.start.position.fraction, (0, 1));
    assert_eq!(change.sources.len(), 2);

    // Should have 4 parts
    assert_eq!(score.parts.len(), 4);
    assert!(score.parts[0].id.is_some());
    assert!(score.parts[3].id.is_some());

    // Each part should have sequences with actual music
    assert!(!score.parts[0].measures.is_empty());
    assert!(!score.parts[0].measures[0].sequences.is_empty());
}

#[test]
fn test_tier5_multiple_layouts_render_four_staff() {
    let json = include_str!("../../../../../mnx/fixtures/notation/multiple-layouts.mnx");
    let score = parse_mnx(json).unwrap();
    let config = LayoutConfig {
        page_width: Some(800.0),
        ..LayoutConfig::default()
    };

    // Render the FourStaff score (index 0) — should have 4 staves
    let dl = layout_with_mnx_scores(&score, &config, 0);
    assert!(!dl.commands.is_empty());

    // Count staff line groups (horizontal lines)
    let staff_lines: Vec<_> = dl
        .commands
        .iter()
        .filter(
            |cmd| matches!(cmd, RenderCommand::DrawLine { y1, y2, .. } if (y1 - y2).abs() < 0.01),
        )
        .collect();
    // 4 staves × 5 lines = 20 staff lines
    assert!(
        staff_lines.len() >= 20,
        "FourStaff should have at least 20 staff lines, got {}",
        staff_lines.len()
    );

    // Should have bracket
    let brackets: Vec<_> = dl.commands.iter().filter(|cmd| {
        matches!(cmd, RenderCommand::DrawLine { x1, x2, y1, y2, .. } if (x1 - x2).abs() < 0.01 && (y2 - y1).abs() > 10.0)
    }).collect();
    assert!(!brackets.is_empty(), "Should have vertical bracket lines");
}

#[test]
fn test_tier5_multiple_layouts_render_two_staff_split() {
    let json = include_str!("../../../../../mnx/fixtures/notation/multiple-layouts.mnx");
    let score = parse_mnx(json).unwrap();
    let config = LayoutConfig {
        page_width: Some(800.0),
        ..LayoutConfig::default()
    };

    // Render the TwoStaffSplit score (index 1) — 2 staves with stem-split parts
    let dl = layout_with_mnx_scores(&score, &config, 1);
    assert!(!dl.commands.is_empty());

    // Should have noteheads (music is rendered)
    let glyphs: Vec<_> = dl.commands.iter().filter(|cmd| {
        matches!(cmd, RenderCommand::DrawGlyph { codepoint, .. } if *codepoint == smufl::NOTEHEAD_BLACK)
    }).collect();
    assert!(!glyphs.is_empty(), "TwoStaffSplit should render noteheads");
}

#[test]
fn test_multiple_layouts_chunked_horizon_bounds_are_not_clipped() {
    let json = include_str!("../../../../../mnx/fixtures/notation/multiple-layouts.mnx");
    let score = parse_mnx(json).unwrap();
    let config = LayoutConfig {
        sp: 8.0,
        page_width: None,
        horizon_chunk_width: Some(3000.0),
        ..LayoutConfig::default()
    };

    for (score_index, name) in [
        (0, "Four Staff"),
        (1, "Two Staff Split"),
        (2, "Two Staff Chord"),
    ] {
        let dl = layout_with_mnx_scores(&score, &config, score_index);
        let min_bbox_y = dl
            .element_bboxes
            .iter()
            .map(|element| element.bbox.y)
            .fold(f64::INFINITY, f64::min);
        let max_bbox_y = dl
            .element_bboxes
            .iter()
            .map(|element| element.bbox.y + element.bbox.height)
            .fold(f64::NEG_INFINITY, f64::max);

        assert!(
            min_bbox_y >= 0.0 && max_bbox_y <= dl.height,
            "{name} Horizon element bounds {min_bbox_y}..{max_bbox_y} exceed display height {}",
            dl.height
        );
    }
}

#[test]
fn test_tier5_orchestral_layout_parse() {
    let json = include_str!("../../../../../mnx/fixtures/notation/orchestral-layout.mnx");
    let score = parse_mnx(json).unwrap();

    assert_eq!(
        score.global.measures.len(),
        4,
        "excerpt should contain bars 1-4"
    );
    assert_eq!(score.layouts.len(), 1);
    assert_eq!(score.layouts[0].id, "full-score");
    assert_eq!(
        score.parts.len(),
        18,
        "Beethoven full score should retain all 18 parts"
    );
    assert!(
        score.parts.iter().all(|part| part.measures.len() == 4),
        "every orchestral part should contain exactly four bars"
    );
    assert_eq!(score.scores.len(), 1);
    assert_eq!(score.scores[0].name.as_deref(), Some("Full score"));
    assert_eq!(score.scores[0].layout.as_deref(), Some("full-score"));
    assert!(
        score.scores[0].pages.is_empty(),
        "excerpt should use automatic flow"
    );
}

#[test]
fn test_tier5_orchestral_layout_render() {
    let json = include_str!("../../../../../mnx/fixtures/notation/orchestral-layout.mnx");
    let score = parse_mnx(json).unwrap();
    let config = LayoutConfig {
        page_width: Some(800.0),
        ..LayoutConfig::default()
    };

    let dl = layout_with_mnx_scores(&score, &config, 0);

    // The excerpt should render orchestral staves, grouping, and actual music.
    assert!(!dl.commands.is_empty(), "Should produce render commands");
    assert!(dl.width > 0.0);
    assert!(dl.height > 0.0);

    let staff_lines = dl
        .commands
        .iter()
        .filter(|cmd| {
            matches!(cmd, RenderCommand::DrawLine { x1, x2, y1, y2, .. }
                if (y1 - y2).abs() < 0.01 && (x2 - x1).abs() > 50.0)
        })
        .count();
    assert!(
        staff_lines >= 90,
        "18 orchestral staves should render at least 90 staff lines, got {staff_lines}"
    );

    let noteheads = dl
        .commands
        .iter()
        .filter(|cmd| {
            matches!(cmd, RenderCommand::DrawGlyph { codepoint, .. }
            if *codepoint == smufl::NOTEHEAD_BLACK
                || *codepoint == smufl::NOTEHEAD_HALF
                || *codepoint == smufl::NOTEHEAD_WHOLE)
        })
        .count();
    assert!(noteheads > 0, "Beethoven excerpt should render noteheads");

    // Should have bracket lines
    let bracket_lines: Vec<_> = dl
        .commands
        .iter()
        .filter(|cmd| {
            matches!(cmd, RenderCommand::DrawLine { x1, x2, y1, y2, .. }
            if (x1 - x2).abs() < 0.01 && (y2 - y1).abs() > 20.0)
        })
        .collect();
    assert!(
        !bracket_lines.is_empty(),
        "Should have bracket vertical lines"
    );
}

#[test]
fn test_grand_staff_part_uses_one_centered_instrument_label() {
    let json = r#"{
      "mnx": { "version": 1 },
      "global": { "measures": [
        { "id": "m1", "time": { "count": 4, "unit": 4 } }
      ] },
      "parts": [
        { "id": "harp", "name": "Harp", "shortName": "Hp.", "staves": 2,
          "measures": [{ "sequences": [] }]
        }
      ],
      "layouts": [
        { "id": "full-score", "content": [
          { "type": "group", "symbol": "brace", "content": [
            { "type": "staff", "sources": [
              { "part": "harp", "staff": 1, "labelRef": { "ref": "auto" } }
            ] },
            { "type": "staff", "sources": [
              { "part": "harp", "staff": 2, "labelRef": { "ref": "auto" } }
            ] }
          ] }
        ] }
      ],
      "scores": [
        { "name": "Full score", "layout": "full-score",
          "pages": [{ "systems": [{ "measure": "m1" }] }]
        }
      ]
    }"#;

    let score = parse_mnx(json).unwrap();
    let config = LayoutConfig {
        page_width: Some(800.0),
        ..LayoutConfig::default()
    };
    let dl = layout_with_mnx_scores(&score, &config, 0);
    let labels: Vec<f64> = dl
        .commands
        .iter()
        .filter_map(|command| match command {
            RenderCommand::DrawText { text, y, .. } if text == "Harp" => Some(*y),
            _ => None,
        })
        .collect();
    assert_eq!(
        labels.len(),
        1,
        "a grand staff instrument name must be rendered only once"
    );

    let mut staff_line_ys: Vec<f64> = dl
        .commands
        .iter()
        .filter_map(|command| match command {
            RenderCommand::DrawLine { y1, y2, .. } if (y1 - y2).abs() < 0.01 => Some(*y1),
            _ => None,
        })
        .collect();
    staff_line_ys.sort_by(|a, b| a.partial_cmp(b).unwrap());
    staff_line_ys.dedup_by(|a, b| (*a - *b).abs() < 0.5);
    let group_center = (staff_line_ys.first().unwrap() + staff_line_ys.last().unwrap()) * 0.5;
    let style = config
        .text_styles
        .resolve(crate::layout::text_styles::TextRole::StaffLabel);
    let expected_baseline = group_center
        + crate::layout::text_styles::cap_center_offset_from_baseline(
            style.family,
            style.size_px(config.sp),
        );
    assert!(
        (labels[0] - expected_baseline).abs() < 0.01,
        "grand staff label baseline {} should be centered at {}",
        labels[0],
        expected_baseline
    );
}

#[test]
fn test_same_part_brace_preserves_distinct_staff_labels() {
    let json = r#"{
      "mnx": { "version": 1 },
      "global": { "measures": [{ "id": "m1", "time": { "count": 4, "unit": 4 } }] },
      "parts": [{ "id": "organ", "name": "Organ", "staves": 2,
        "measures": [{ "sequences": [
          { "staff": 1, "content": [] },
          { "staff": 2, "content": [] }
        ] }]
      }],
      "layouts": [{ "id": "score", "content": [
        { "type": "group", "symbol": "brace", "content": [
          { "type": "staff", "label": "Manual I", "sources": [{ "part": "organ", "staff": 1 }] },
          { "type": "staff", "label": "Manual II", "sources": [{ "part": "organ", "staff": 2 }] }
        ] }
      ] }],
      "scores": [{ "name": "Score", "layout": "score",
        "pages": [{ "systems": [{ "measure": "m1" }] }]
      }]
    }"#;
    let score = parse_mnx(json).unwrap();
    let dl = layout_with_mnx_scores(&score, &LayoutConfig::default(), 0);
    let labels: Vec<&str> = dl
        .commands
        .iter()
        .filter_map(|command| match command {
            RenderCommand::DrawText { text, .. } if text.starts_with("Manual") => {
                Some(text.as_str())
            }
            _ => None,
        })
        .collect();
    assert_eq!(labels, ["Manual I", "Manual II"]);
}

#[test]
fn test_tier5_organ_layout_parse() {
    let json = include_str!("../../../../../mnx/fixtures/notation/organ-layout.mnx");
    let score = parse_mnx(json).unwrap();

    assert_eq!(score.layouts.len(), 1);
    let changes = &score.scores[0].pages[0].systems[0].staff_changes;
    assert_eq!(
        changes
            .iter()
            .map(|change| (change.staff.as_str(), change.start.position.fraction))
            .collect::<Vec<_>>(),
        [("organUpper", (3, 8)), ("organMiddle", (3, 8))]
    );

    // Organ should have 3 staves
    assert_eq!(score.parts.len(), 1);
    assert!(score.parts[0].id.is_some());
    assert_eq!(score.parts[0].staves, 3);

    // Should have sequences with staff assignments
    let sequences = &score.parts[0].measures[0].sequences;
    assert!(sequences.len() >= 3, "Organ should have multiple sequences");

    // Check staff assignments
    let staff_1_seqs: Vec<_> = sequences.iter().filter(|s| s.staff == Some(1)).collect();
    let staff_2_seqs: Vec<_> = sequences.iter().filter(|s| s.staff == Some(2)).collect();
    let staff_3_seqs: Vec<_> = sequences.iter().filter(|s| s.staff == Some(3)).collect();
    assert!(!staff_1_seqs.is_empty(), "Should have staff 1 sequences");
    assert!(!staff_2_seqs.is_empty(), "Should have staff 2 sequences");
    assert!(!staff_3_seqs.is_empty(), "Should have staff 3 sequences");

    // Check voice names
    let voice_names: Vec<_> = sequences
        .iter()
        .filter_map(|s| s.voice.as_deref())
        .collect();
    assert!(voice_names.contains(&"Main"), "Should have Main voice");
    assert!(
        voice_names.contains(&"Oberwerk"),
        "Should have Oberwerk voice"
    );
    assert!(
        voice_names.contains(&"Hauptwerk"),
        "Should have Hauptwerk voice"
    );
    assert!(voice_names.contains(&"Pedal"), "Should have Pedal voice");
}

#[test]
fn test_tier5_organ_layout_render() {
    let json = include_str!("../../../../../mnx/fixtures/notation/organ-layout.mnx");
    let score = parse_mnx(json).unwrap();
    let config = LayoutConfig {
        page_width: Some(800.0),
        ..LayoutConfig::default()
    };

    let dl = layout_with_mnx_scores(&score, &config, 0);

    // Should produce commands
    assert!(!dl.commands.is_empty(), "Should produce render commands");

    // Should have brace glyph (for the manual staves)
    let brace_glyphs: Vec<_> = dl
        .commands
        .iter()
        .filter(|cmd| {
            matches!(
                cmd,
                RenderCommand::DrawStretchedGlyph { codepoint, .. } if is_brace_glyph(*codepoint)
            )
        })
        .collect();
    assert!(
        !brace_glyphs.is_empty(),
        "Should have brace glyph for organ manual staves"
    );

    // Should have noteheads (organ has actual music)
    let noteheads: Vec<_> = dl.commands.iter().filter(|cmd| {
        matches!(cmd, RenderCommand::DrawGlyph { codepoint, .. } if *codepoint == smufl::NOTEHEAD_BLACK)
    }).collect();
    assert!(!noteheads.is_empty(), "Should render organ noteheads");
}

#[test]
fn test_tier5_layout_fallback_no_layouts() {
    // When no layouts/scores defined, should fall back to regular layout
    let json = include_str!("../../../../../mnx/fixtures/notation/parts.mnx");
    let score = parse_mnx(json).unwrap();
    let config = LayoutConfig::default();

    let dl = layout_with_mnx_scores(&score, &config, 0);
    let dl_regular = layout_full_score(&score, &config);

    // Should produce same number of commands (falls back to layout_full_score)
    assert_eq!(
        dl.commands.len(),
        dl_regular.commands.len(),
        "Fallback should produce identical output"
    );
}

#[test]
fn test_tier5_system_layouts_system_breaks() {
    let json = include_str!("../../../../../mnx/fixtures/notation/system-layouts.mnx");
    let score = parse_mnx(json).unwrap();
    let config = LayoutConfig {
        page_width: Some(800.0),
        ..LayoutConfig::default()
    };

    let dl = layout_with_mnx_scores(&score, &config, 0);

    // System breaks should produce 2 distinct Y-level groups of staff lines
    let mut staff_line_ys: Vec<f64> = dl
        .commands
        .iter()
        .filter_map(|cmd| match cmd {
            RenderCommand::DrawLine { y1, y2, .. } if (y1 - y2).abs() < 0.01 => Some(*y1),
            _ => None,
        })
        .collect();
    staff_line_ys.sort_by(|a, b| a.partial_cmp(b).unwrap());
    staff_line_ys.dedup_by(|a, b| (*a - *b).abs() < 0.5);

    // With 2 systems, each having multiple staves, there should be many distinct Y levels
    assert!(
        staff_line_ys.len() >= 10,
        "Should have multiple Y levels for 2 multi-staff systems, got {}",
        staff_line_ys.len()
    );
}

#[test]
fn test_split_part_measure_default_clef_for_unassigned_staff() {
    // Simulate organ-like part: clefs defined without staff field (defaults to staff 1)
    let pm = PartMeasure {
        clefs: Some(vec![PositionedClef {
            clef: Clef {
                sign: ClefSign::G,
                staff_position: -2,
                color: None,
                glyph: None,
                octave: None,
                show_octave: None,
                hide: None,
            },
            position: None,
            staff: None,
        }]),
        sequences: vec![
            Sequence {
                content: vec![],
                full_measure: None,
                staff: Some(1),
                voice: Some("Main".into()),
                direction_hint: None,
                forced_stem_up: None,
                source_part_index: None,
                source_seq_index: None,
            },
            Sequence {
                content: vec![],
                full_measure: None,
                staff: Some(2),
                voice: Some("Pedal".into()),
                direction_hint: None,
                forced_stem_up: None,
                source_part_index: None,
                source_seq_index: None,
            },
        ],
        arpeggios: None,
        non_arpeggios: None,
        beams: None,
        dynamics: None,
        ottavas: None,
        measure_repeat: None,
        staff_configs: None,
        string_configs: None,
        projected_string_configs: Vec::new(),
        pedals: None,
        harp_pedals: None,
        expressions: None,
        condensing_override: None,
        grouping_display_overrides: None,
        staff_meters: None,
        condensing_labels: None,
    };

    // Staff 1 should get the G clef (matched via unwrap_or(1))
    let s1 = split_part_measure_by_staff(&pm, 1);
    let s1_clefs = s1.clefs.as_ref().unwrap();
    assert_eq!(s1_clefs.len(), 1);
    assert_eq!(s1_clefs[0].clef.sign, ClefSign::G);

    // Staff 2 has no explicitly assigned clef — split returns an empty clef list.
    // (Default clef assignment happens downstream in resolve_measures_for_staff.)
    let s2 = split_part_measure_by_staff(&pm, 2);
    let s2_clefs = s2.clefs.as_ref().unwrap();
    assert_eq!(
        s2_clefs.len(),
        0,
        "Staff 2 should have no explicitly assigned clefs"
    );

    // Staff 3 similarly has no explicitly assigned clef.
    let s3 = split_part_measure_by_staff(&pm, 3);
    let s3_clefs = s3.clefs.as_ref().unwrap();
    assert_eq!(
        s3_clefs.len(),
        0,
        "Staff 3 should have no explicitly assigned clefs"
    );
}

#[test]
fn test_multiple_layouts_parse() {
    let json = include_str!("../../../../../mnx/fixtures/notation/multiple-layouts.mnx");
    let score = parse_mnx(json).unwrap();

    assert_eq!(score.layouts.len(), 3, "Should have 3 layouts");

    // 3 score definitions
    assert_eq!(score.scores.len(), 3, "Should have 3 score definitions");
    assert_eq!(score.scores[0].name.as_deref(), Some("FourStaff"));
    assert_eq!(score.scores[1].name.as_deref(), Some("TwoStaffSplit"));
    assert_eq!(score.scores[2].name.as_deref(), Some("TwoStaffChord"));

    // TwoStaffChord changes the sources of its lower staff.
    let sys = &score.scores[2].pages[0].systems[0];
    assert_eq!(
        sys.staff_changes.len(),
        1,
        "TwoStaffChord should have 1 staff change"
    );
    assert_eq!(sys.staff_changes[0].staff, "chordedTB");
    assert_eq!(
        sys.staff_changes[0].start.measure,
        score.global.measures[1].id.clone().unwrap()
    );
}

#[test]
fn test_multiple_layouts_four_staff_render() {
    let json = include_str!("../../../../../mnx/fixtures/notation/multiple-layouts.mnx");
    let score = parse_mnx(json).unwrap();
    let config = LayoutConfig {
        page_width: Some(800.0),
        ..LayoutConfig::default()
    };

    // Score index 0 = FourStaff (4 staves)
    let dl = layout_with_mnx_scores(&score, &config, 0);
    assert!(!dl.commands.is_empty(), "Should produce render commands");

    // Count distinct staff Y levels → should have at least 4 staves × 5 lines
    let mut staff_line_ys: Vec<f64> = dl
        .commands
        .iter()
        .filter_map(|cmd| match cmd {
            RenderCommand::DrawLine { y1, y2, .. } if (y1 - y2).abs() < 0.01 => Some(*y1),
            _ => None,
        })
        .collect();
    staff_line_ys.sort_by(|a, b| a.partial_cmp(b).unwrap());
    staff_line_ys.dedup_by(|a, b| (*a - *b).abs() < 0.5);
    // 4 staves = 20 staff lines, but with dedup by Y we should get >= 20 distinct Y values
    assert!(
        staff_line_ys.len() >= 20,
        "FourStaff should have at least 20 distinct staff line Y levels, got {}",
        staff_line_ys.len()
    );
}

#[test]
fn test_multiple_layouts_two_staff_render() {
    let json = include_str!("../../../../../mnx/fixtures/notation/multiple-layouts.mnx");
    let score = parse_mnx(json).unwrap();
    let config = LayoutConfig {
        page_width: Some(800.0),
        ..LayoutConfig::default()
    };

    // Score index 1 = TwoStaffSplit (2 staves with stem direction)
    let dl = layout_with_mnx_scores(&score, &config, 1);
    assert!(!dl.commands.is_empty(), "Should produce render commands");

    // Count distinct staff Y levels → 2 staves × 5 lines = 10 distinct Y
    let mut staff_line_ys: Vec<f64> = dl
        .commands
        .iter()
        .filter_map(|cmd| match cmd {
            RenderCommand::DrawLine { y1, y2, .. } if (y1 - y2).abs() < 0.01 => Some(*y1),
            _ => None,
        })
        .collect();
    staff_line_ys.sort_by(|a, b| a.partial_cmp(b).unwrap());
    staff_line_ys.dedup_by(|a, b| (*a - *b).abs() < 0.5);
    assert!(
        staff_line_ys.len() >= 10,
        "TwoStaffSplit should have at least 10 distinct staff line Y levels, got {}",
        staff_line_ys.len()
    );
}

#[test]
fn test_multiple_layouts_layout_change_render() {
    let json = include_str!("../../../../../mnx/fixtures/notation/multiple-layouts.mnx");
    let score = parse_mnx(json).unwrap();
    let config = LayoutConfig {
        page_width: Some(800.0),
        ..LayoutConfig::default()
    };

    // Score index 2 = TwoStaffChord (with layout change at measure m2)
    let dl = layout_with_mnx_scores(&score, &config, 2);
    assert!(!dl.commands.is_empty(), "Should produce render commands");
    assert!(dl.width > 0.0, "Width should be positive");
    assert!(dl.height > 0.0, "Height should be positive");

    // Should have noteheads (DrawGlyph with notehead codepoints)
    let noteheads: Vec<_> = dl.commands.iter().filter(|cmd| {
        matches!(cmd, RenderCommand::DrawGlyph { codepoint, .. } if *codepoint == smufl::NOTEHEAD_BLACK || *codepoint == smufl::NOTEHEAD_HALF || *codepoint == smufl::NOTEHEAD_WHOLE)
    }).collect();
    assert!(!noteheads.is_empty(), "Should render noteheads");
}

/// Engrave-mode hide-staff use case: per-system layout swap that REDUCES
/// the staff count. The base layout shows all 3 parts; after a forced
/// system break at m2, the second system swaps to a layout that hides
/// part P2. Staff count on the second system must be smaller than the first.
#[test]
fn test_per_system_layout_reduces_staff_count() {
    let json = r#"{
      "mnx": { "version": 1 },
      "global": { "measures": [
        { "id": "m1", "time": { "count": 4, "unit": 4 } },
        { "id": "m2" }
      ] },
      "parts": [
        { "id": "P1", "name": "Violin",
          "measures": [
            { "sequences": [{ "content": [
              { "type": "event", "duration": { "base": "whole" },
                "notes": [{ "pitch": { "step": "G", "octave": 4 } }] }
            ] }] },
            { "sequences": [{ "content": [
              { "type": "event", "duration": { "base": "whole" },
                "notes": [{ "pitch": { "step": "A", "octave": 4 } }] }
            ] }] }
          ]
        },
        { "id": "P2", "name": "Viola",
          "measures": [
            { "clefs": [{ "clef": { "sign": "C", "staffPosition": 0 } }],
              "sequences": [{ "content": [
              { "type": "event", "duration": { "base": "whole" },
                "notes": [{ "pitch": { "step": "C", "octave": 4 } }] }
            ] }] },
            { "sequences": [{ "content": [
              { "type": "event", "duration": { "base": "whole" },
                "notes": [{ "pitch": { "step": "D", "octave": 4 } }] }
            ] }] }
          ]
        },
        { "id": "P3", "name": "Cello",
          "measures": [
            { "clefs": [{ "clef": { "sign": "F", "staffPosition": 2 } }],
              "sequences": [{ "content": [
              { "type": "event", "duration": { "base": "whole" },
                "notes": [{ "pitch": { "step": "C", "octave": 3 } }] }
            ] }] },
            { "sequences": [{ "content": [
              { "type": "event", "duration": { "base": "whole" },
                "notes": [{ "pitch": { "step": "D", "octave": 3 } }] }
            ] }] }
          ]
        }
      ],
      "layouts": [
        { "id": "all-three", "content": [
          { "type": "staff", "sources": [{ "part": "P1" }] },
          { "type": "staff", "sources": [{ "part": "P2" }] },
          { "type": "staff", "sources": [{ "part": "P3" }] }
        ] },
        { "id": "hide-viola", "content": [
          { "type": "staff", "sources": [{ "part": "P1" }] },
          { "type": "staff", "sources": [{ "part": "P3" }] }
        ] }
      ],
      "scores": [
        { "name": "Engraved",
          "layout": "all-three",
          "pages": [{ "systems": [
            { "measure": "m1", "layout": "all-three" },
            { "measure": "m2", "layout": "hide-viola" }
          ] }]
        }
      ]
    }"#;

    let score = parse_mnx(json).unwrap();
    let config = LayoutConfig {
        page_width: Some(800.0),
        ..LayoutConfig::default()
    };
    let dl = layout_with_mnx_scores(&score, &config, 0);
    assert!(!dl.commands.is_empty());

    // Count distinct staff-line Y positions per system. We use the
    // y-coordinate of staff lines as a proxy for "how many staves
    // are visible". With staff-line spacing of `sp`, a 5-line staff
    // occupies 5 distinct Y positions.
    let staff_lines: Vec<f64> = dl
        .commands
        .iter()
        .filter_map(|cmd| match cmd {
            RenderCommand::DrawLine { x1, x2, y1, y2, .. }
                if (y1 - y2).abs() < 0.01 && (x2 - x1).abs() > 50.0 =>
            {
                Some(*y1)
            }
            _ => None,
        })
        .collect();

    // System 1 should have 3 staves * 5 lines = 15 distinct Y values.
    // System 2 should have 2 staves * 5 lines = 10 distinct Y values.
    let mut unique_ys: Vec<f64> = staff_lines.clone();
    unique_ys.sort_by(|a, b| a.partial_cmp(b).unwrap());
    unique_ys.dedup_by(|a, b| (*a - *b).abs() < 0.5);

    // 3 staves system 1 + 2 staves system 2 = 5 staff total = 25 lines
    assert!(
        unique_ys.len() >= 25,
        "Expected ≥25 distinct staff-line Y values (3+2 staves × 5 lines), got {}: {:?}",
        unique_ys.len(),
        unique_ys
    );
}

#[test]
fn test_multiple_layouts_stem_direction_forced() {
    let json = include_str!("../../../../../mnx/fixtures/notation/multiple-layouts.mnx");
    let score = parse_mnx(json).unwrap();
    let config = LayoutConfig {
        page_width: Some(800.0),
        ..LayoutConfig::default()
    };

    // Score index 1 = TwoStaffSplit uses Choral2StaffStemSplit layout
    // Staff 1: soprano (stem:up) + alto (stem:down)
    // Staff 2: tenor (stem:up) + bass (stem:down)
    let dl = layout_with_mnx_scores(&score, &config, 1);

    // Find stems (vertical lines with stem-typical width)
    let sp = config.sp;
    let stem_w = config.stem_width * sp;
    let stems: Vec<(f64, f64, f64)> = dl
        .commands
        .iter()
        .filter_map(|cmd| match cmd {
            RenderCommand::DrawLine {
                x1,
                y1,
                x2,
                y2,
                width,
                ..
            } if (x1 - x2).abs() < 0.01
                && (y1 - y2).abs() > 1.0
                && (*width - stem_w).abs() < 0.5 =>
            {
                Some((*x1, *y1, *y2))
            }
            _ => None,
        })
        .collect();

    // We should have stems — with forced directions from both up and down sources
    assert!(
        stems.len() >= 4,
        "Should have stems from multiple voices, got {}",
        stems.len()
    );

    // With 2 staves and 2 sources each, there should be noteheads from all 4 parts
    let noteheads: Vec<_> = dl.commands.iter().filter(|cmd| {
        matches!(cmd, RenderCommand::DrawGlyph { codepoint, .. }
            if *codepoint == smufl::NOTEHEAD_BLACK || *codepoint == smufl::NOTEHEAD_HALF || *codepoint == smufl::NOTEHEAD_WHOLE)
        || matches!(cmd, RenderCommand::DrawEllipse { filled: true, .. })
    }).collect();
    assert!(
        noteheads.len() >= 8,
        "Should have noteheads from all 4 parts (S/A/T/B), got {}",
        noteheads.len()
    );
}

#[test]
fn test_clef_inherited_after_staff_unhidden() {
    // Regression: viola is hidden on system 2 (m2), then re-shown on system 3 (m3).
    // The re-shown system should still display the viola's alto clef from m1.
    let json = r#"{
      "mnx": { "version": 1 },
      "global": { "measures": [
        { "id": "m1", "time": { "count": 4, "unit": 4 } },
        { "id": "m2" },
        { "id": "m3" }
      ] },
      "parts": [
        { "id": "P1", "name": "Violin",
          "measures": [
            { "sequences": [{ "content": [
              { "type": "event", "duration": { "base": "whole" },
                "notes": [{ "pitch": { "step": "G", "octave": 4 } }] }
            ] }] },
            { "sequences": [{ "content": [
              { "type": "event", "duration": { "base": "whole" },
                "notes": [{ "pitch": { "step": "A", "octave": 4 } }] }
            ] }] },
            { "sequences": [{ "content": [
              { "type": "event", "duration": { "base": "whole" },
                "notes": [{ "pitch": { "step": "B", "octave": 4 } }] }
            ] }] }
          ]
        },
        { "id": "P2", "name": "Viola",
          "measures": [
            { "clefs": [{ "clef": { "sign": "C", "staffPosition": 0 } }],
              "sequences": [{ "content": [
              { "type": "event", "duration": { "base": "whole" },
                "notes": [{ "pitch": { "step": "C", "octave": 4 } }] }
            ] }] },
            { "sequences": [{ "content": [
              { "type": "event", "duration": { "base": "whole" },
                "notes": [{ "pitch": { "step": "D", "octave": 4 } }] }
            ] }] },
            { "sequences": [{ "content": [
              { "type": "event", "duration": { "base": "whole" },
                "notes": [{ "pitch": { "step": "E", "octave": 4 } }] }
            ] }] }
          ]
        }
      ],
      "layouts": [
        { "id": "both", "content": [
          { "type": "staff", "sources": [{ "part": "P1" }] },
          { "type": "staff", "sources": [{ "part": "P2" }] }
        ] },
        { "id": "hide-viola", "content": [
          { "type": "staff", "sources": [{ "part": "P1" }] }
        ] }
      ],
      "scores": [
        { "name": "Engraved",
          "layout": "both",
          "pages": [{ "systems": [
            { "measure": "m1", "layout": "both" },
            { "measure": "m2", "layout": "hide-viola" },
            { "measure": "m3", "layout": "both" }
          ] }]
        }
      ]
    }"#;

    let score = parse_mnx(json).unwrap();
    let config = LayoutConfig {
        page_width: Some(800.0),
        ..LayoutConfig::default()
    };
    let dl = layout_with_mnx_scores(&score, &config, 0);

    // Find every C-clef glyph (alto clef = U+E05C). Bravura's cClef is E05C.
    let c_clef_glyph = smufl::C_CLEF;
    let c_clefs: Vec<(f64, f64)> = dl
        .commands
        .iter()
        .filter_map(|cmd| match cmd {
            RenderCommand::DrawGlyph {
                codepoint, x, y, ..
            } if *codepoint == c_clef_glyph => Some((*x, *y)),
            _ => None,
        })
        .collect();

    // Expect alto clef on system 1 (m1) AND system 3 (m3 = re-shown).
    // System 2 has viola hidden, so no clef there.
    assert!(
        c_clefs.len() >= 2,
        "Expected ≥2 alto clefs (system 1 and re-shown system 3), found {}: {:?}",
        c_clefs.len(),
        c_clefs
    );
}

#[test]
fn test_clef_inherited_when_hidden_from_start() {
    // Regression: viola is HIDDEN on system 1 (m1), then re-shown on system 2 (m2).
    // The re-shown system must still display the viola's alto clef declared on m1.
    let json = r#"{
      "mnx": { "version": 1 },
      "global": { "measures": [
        { "id": "m1", "time": { "count": 4, "unit": 4 } },
        { "id": "m2" }
      ] },
      "parts": [
        { "id": "P1", "name": "Violin",
          "measures": [
            { "sequences": [{ "content": [
              { "type": "event", "duration": { "base": "whole" },
                "notes": [{ "pitch": { "step": "G", "octave": 4 } }] }
            ] }] },
            { "sequences": [{ "content": [
              { "type": "event", "duration": { "base": "whole" },
                "notes": [{ "pitch": { "step": "A", "octave": 4 } }] }
            ] }] }
          ]
        },
        { "id": "P2", "name": "Viola",
          "measures": [
            { "clefs": [{ "clef": { "sign": "C", "staffPosition": 0 } }],
              "sequences": [{ "content": [
              { "type": "event", "duration": { "base": "whole" },
                "notes": [{ "pitch": { "step": "C", "octave": 4 } }] }
            ] }] },
            { "sequences": [{ "content": [
              { "type": "event", "duration": { "base": "whole" },
                "notes": [{ "pitch": { "step": "D", "octave": 4 } }] }
            ] }] }
          ]
        }
      ],
      "layouts": [
        { "id": "both", "content": [
          { "type": "staff", "sources": [{ "part": "P1" }] },
          { "type": "staff", "sources": [{ "part": "P2" }] }
        ] },
        { "id": "hide-viola", "content": [
          { "type": "staff", "sources": [{ "part": "P1" }] }
        ] }
      ],
      "scores": [
        { "name": "Engraved",
          "layout": "both",
          "pages": [{ "systems": [
            { "measure": "m1", "layout": "hide-viola" },
            { "measure": "m2", "layout": "both" }
          ] }]
        }
      ]
    }"#;

    let score = parse_mnx(json).unwrap();
    let config = LayoutConfig {
        page_width: Some(800.0),
        ..LayoutConfig::default()
    };
    let dl = layout_with_mnx_scores(&score, &config, 0);

    let c_clef_glyph = smufl::C_CLEF;
    let c_clefs: Vec<(f64, f64)> = dl
        .commands
        .iter()
        .filter_map(|cmd| match cmd {
            RenderCommand::DrawGlyph {
                codepoint, x, y, ..
            } if *codepoint == c_clef_glyph => Some((*x, *y)),
            _ => None,
        })
        .collect();

    assert!(
        !c_clefs.is_empty(),
        "Expected viola alto clef on system 2 (re-shown after hidden-from-start), found {} clefs",
        c_clefs.len()
    );
}

#[test]
fn test_explicit_part_omits_repeated_label_and_indents_first_system() {
    // Adding a manual break switches a part from the auto-flow path to the
    // explicit-pages path. That path must still honour SINGLE-PART engraving
    // conventions, not full-score ones:
    //   * no instrument label restated on every system (a one-staff part has
    //     only one instrument — repeating "D. B." each system reads like a
    //     score), and
    //   * the first system is indented ~one staff height to signal the start.
    // Regression for the "manual breaks make a part look like a score" report.
    let measures: Vec<String> = (0..6)
        .map(|i| {
            if i == 0 {
                r#"{"id":"m0","index":0,"time":{"count":4,"unit":4}}"#.to_string()
            } else {
                format!(r#"{{"id":"m{i}"}}"#)
            }
        })
        .collect();
    let part_measures: Vec<String> = (0..6)
        .map(|i| {
            if i == 0 {
                r#"{"clefs":[{"clef":{"sign":"F","staffPosition":2}}],"sequences":[{"content":[{"type":"event","duration":{"base":"whole"},"notes":[{"pitch":{"step":"C","octave":3}}]}]}]}"#.to_string()
            } else {
                r#"{"sequences":[{"content":[{"type":"event","duration":{"base":"whole"},"notes":[{"pitch":{"step":"C","octave":3}}]}]}]}"#.to_string()
            }
        })
        .collect();
    let with_pages = |pages: &str| {
        format!(
            r#"{{
                "mnx": {{"version": 1}},
                "global": {{"measures": [{}]}},
                "layouts": [{{"id": "part-P1", "content": [{{"type": "staff", "sources": [{{"part": "P1"}}]}}]}}],
                "scores": [{{"name": "Double Bass", "layout": "part-P1"{}}}],
                "parts": [{{"id": "P1", "name": "Double Bass", "shortName": "D. B.", "measures": [{}]}}]
            }}"#,
            measures.join(","),
            pages,
            part_measures.join(",")
        )
    };

    let config = LayoutConfig {
        page_width: Some(800.0),
        ..LayoutConfig::default()
    };

    let label_count = |dl: &DisplayList| {
        dl.commands
            .iter()
            .filter(|c| {
                matches!(c, RenderCommand::DrawText { text, .. }
                    if text.contains("D. B.") || text.contains("Double Bass"))
            })
            .count()
    };
    let first_system_min_x = |dl: &DisplayList| {
        dl.measure_bounds
            .iter()
            .filter(|mb| mb.system_index == 0)
            .map(|mb| mb.x)
            .fold(f64::MAX, f64::min)
    };

    // Auto-flow (no manual breaks) — the reference for part conventions.
    let auto = layout_with_mnx_scores(&parse_mnx(&with_pages("")).unwrap(), &config, 0);
    let auto_x = first_system_min_x(&auto);
    assert_eq!(
        label_count(&auto),
        0,
        "auto-flow part must not draw an instrument label"
    );

    // Explicit-pages (a manual system break seeded as two systems on one page).
    let pages = r#","pages":[{"systems":[{"measure":"m0"},{"measure":"m3"}]}]"#;
    let exp = layout_with_mnx_scores(&parse_mnx(&with_pages(pages)).unwrap(), &config, 0);

    assert_eq!(
        label_count(&exp),
        0,
        "explicit-pages part must NOT restate the instrument label on every system"
    );
    let exp_x = first_system_min_x(&exp);
    let sp = config.sp;
    assert!(
        (exp_x - auto_x).abs() < 0.5,
        "explicit first-system start x ({exp_x:.1}) must match the auto-flow indent ({auto_x:.1})"
    );
    // And the indent must be a real one-staff-height shift past the bare margin.
    let base_margin = config.page_margin_left * sp;
    assert!(
        exp_x > base_margin + 3.0 * sp,
        "explicit first system ({exp_x:.1}) must be indented past the base margin ({base_margin:.1})"
    );
}

#[test]
fn test_condensed_staff_respects_short_and_hidden_label_policies() {
    use crate::layout::mnx_layout::layout_with_mnx_scores;
    use crate::parse::parse_mnx;
    use crate::render::RenderCommand;

    let document = |label_ref: &str| {
        format!(
            r#"{{
                "mnx": {{"version": 1}},
                "global": {{"measures": [{{"time": {{"count": 4, "unit": 4}}}}]}},
                "layouts": [{{"id": "L", "content": [
                    {{"type": "staff"{label_ref}, "sources": [{{"part": "fl1"}}, {{"part": "fl2"}}]}},
                    {{"type": "staff"{label_ref}, "sources": [{{"part": "ob"}}]}}
                ]}}],
                "scores": [{{"name": "Score", "layout": "L"}}],
                "parts": [
                    {{"id": "fl1", "name": "Flute", "shortName": "Fl.", "measures": [{{"sequences": []}}]}},
                    {{"id": "fl2", "name": "Flute", "shortName": "Fl.", "measures": [{{"sequences": []}}]}},
                    {{"id": "ob", "name": "Oboe", "shortName": "Ob.", "measures": [{{"sequences": []}}]}}
                ]
            }}"#
        )
    };
    let labels = |json: String| {
        let score = parse_mnx(&json).unwrap();
        layout_with_mnx_scores(&score, &LayoutConfig::default(), 0)
            .commands
            .into_iter()
            .filter_map(|command| match command {
                RenderCommand::DrawText { text, .. } => Some(text),
                _ => None,
            })
            .collect::<Vec<_>>()
    };

    let short = labels(document(r#", "labelRef": {"ref": "shortName"}"#));
    assert!(short.iter().any(|text| text == "Fl."));
    assert!(!short.iter().any(|text| text == "Flute"));

    let hidden = labels(document(""));
    assert!(!hidden.iter().any(|text| text == "Flute" || text == "Fl."));
}

#[test]
fn test_score_override_controls_first_and_subsequent_system_labels_independently() {
    use crate::layout::mnx_layout::layout_with_mnx_scores;
    use crate::parse::parse_mnx;
    use crate::render::RenderCommand;

    let document = |first: &str, subsequent: &str| {
        format!(
            r#"{{
                "mnx": {{"version": 1}},
                "global": {{"measures": [
                    {{"id": "m1", "time": {{"count": 4, "unit": 4}}}},
                    {{"id": "m2"}}
                ]}},
                "layouts": [{{"id": "L", "content": [
                    {{"type": "staff", "labelRef": {{"ref": "auto"}}, "sources": [{{"part": "fl"}}]}},
                    {{"type": "staff", "labelRef": {{"ref": "auto"}}, "sources": [{{"part": "ob"}}]}}
                ]}}],
                "scores": [{{
                    "name": "Score",
                    "layout": "L",
                    "pages": [{{"systems": [{{"measure": "m1"}}, {{"measure": "m2"}}]}}],
                    "_x": {{"viritura": {{"instrumentNameDisplay": {{
                        "firstSystem": "{first}",
                        "subsequentSystems": "{subsequent}"
                    }}}}}}
                }}],
                "parts": [
                    {{"id": "fl", "name": "Flute", "shortName": "Fl.", "measures": [{{"sequences": []}}, {{"sequences": []}}]}},
                    {{"id": "ob", "name": "Oboe", "shortName": "Ob.", "measures": [{{"sequences": []}}, {{"sequences": []}}]}}
                ]
            }}"#
        )
    };
    let config = LayoutConfig {
        page_width: Some(1000.0),
        ..LayoutConfig::default()
    };
    let labels = |json: String| {
        layout_with_mnx_scores(&parse_mnx(&json).unwrap(), &config, 0)
            .commands
            .into_iter()
            .filter_map(|command| match command {
                RenderCommand::DrawText { text, .. }
                    if ["Flute", "Fl.", "Oboe", "Ob."].contains(&text.as_str()) =>
                {
                    Some(text)
                }
                _ => None,
            })
            .collect::<Vec<_>>()
    };

    assert_eq!(labels(document("hidden", "short")), vec!["Fl.", "Ob."]);
    assert_eq!(labels(document("full", "hidden")), vec!["Flute", "Oboe"]);

    let hidden_first = layout_with_mnx_scores(
        &parse_mnx(&document("hidden", "short")).unwrap(),
        &config,
        0,
    );
    let full_first =
        layout_with_mnx_scores(&parse_mnx(&document("full", "short")).unwrap(), &config, 0);
    let first_x = |dl: &crate::render::DisplayList| {
        dl.measure_bounds
            .iter()
            .filter(|bound| bound.system_index == 0)
            .map(|bound| bound.x)
            .fold(f64::INFINITY, f64::min)
    };
    assert!(
        first_x(&hidden_first) < first_x(&full_first),
        "a hidden first-system policy must not retain an empty label gutter"
    );
}

#[test]
fn test_score_override_recovers_names_and_hides_group_labels() {
    use crate::layout::mnx_layout::layout_with_mnx_scores;
    use crate::parse::parse_mnx;
    use crate::render::RenderCommand;

    let document = |label_ref: &str, group_label: &str, first: &str| {
        format!(
            r#"{{
                "mnx": {{"version": 1}},
                "global": {{"measures": [{{"id": "m1", "time": {{"count": 4, "unit": 4}}}}]}},
                "layouts": [{{"id": "L", "content": [{{
                    "type": "group", "symbol": "brace"{group_label}, "content": [
                        {{"type": "staff"{label_ref}, "sources": [{{"part": "fl"}}]}},
                        {{"type": "staff"{label_ref}, "sources": [{{"part": "ob"}}]}}
                    ]
                }}]}}],
                "scores": [{{
                    "name": "Score", "layout": "L",
                    "_x": {{"viritura": {{"instrumentNameDisplay": {{
                        "firstSystem": "{first}", "subsequentSystems": "hidden"
                    }}}}}}
                }}],
                "parts": [
                    {{"id": "fl", "name": "Flute", "shortName": "Fl.", "measures": [{{"sequences": []}}]}},
                    {{"id": "ob", "name": "Oboe", "shortName": "Ob.", "measures": [{{"sequences": []}}]}}
                ]
            }}"#
        )
    };
    let labels = |json: String| {
        layout_with_mnx_scores(&parse_mnx(&json).unwrap(), &LayoutConfig::default(), 0)
            .commands
            .into_iter()
            .filter_map(|command| match command {
                RenderCommand::DrawText { text, .. }
                    if ["Winds", "Flute", "Fl.", "Oboe", "Ob."].contains(&text.as_str()) =>
                {
                    Some(text)
                }
                _ => None,
            })
            .collect::<Vec<_>>()
    };

    assert_eq!(
        labels(document(
            r#", "labelRef": {"ref": "shortName"}"#,
            "",
            "full"
        )),
        vec!["Flute", "Oboe"]
    );
    assert_eq!(labels(document("", "", "full")), vec!["Flute", "Oboe"]);
    assert!(
        labels(document(
            r#", "labelRef": {"ref": "auto"}"#,
            r#", "label": "Winds""#,
            "hidden"
        ))
        .is_empty(),
        "hidden instrument labels must include labelled brace groups"
    );
}

#[test]
fn test_explicit_part_seeded_from_autoflow_keeps_same_system_membership() {
    // Regression for "note spacing gets significantly wider when a system break
    // is inserted." Adding a break seeds `pages` from the live auto-flow layout
    // (mirroring the editor's `defaultSystemStarts`) and re-renders via the
    // explicit-pages path. A phantom single-part label gutter used to shrink the
    // explicit `content_width`, so `expand_oversized_systems_explicit`
    // over-broke systems that auto-flow had fit — fewer measures per system,
    // each justified to full width → visibly wider note spacing. The two paths
    // must agree on system membership (no spurious sub-breaks) so the layout is
    // stable across the auto→manual transition.
    use std::collections::BTreeMap;

    let qbar = r#"{"sequences":[{"content":[
        {"type":"event","duration":{"base":"quarter"},"notes":[{"pitch":{"step":"D","octave":3}}]},
        {"type":"event","duration":{"base":"quarter"},"notes":[{"pitch":{"step":"E","octave":3}}]},
        {"type":"event","duration":{"base":"quarter"},"notes":[{"pitch":{"step":"F","octave":3}}]},
        {"type":"event","duration":{"base":"quarter"},"notes":[{"pitch":{"step":"G","octave":3}}]}
    ]}]}"#;
    let first = r#"{"clefs":[{"clef":{"sign":"F","staffPosition":2}}],"sequences":[{"content":[
        {"type":"event","duration":{"base":"quarter"},"notes":[{"pitch":{"step":"D","octave":3}}]},
        {"type":"event","duration":{"base":"quarter"},"notes":[{"pitch":{"step":"E","octave":3}}]},
        {"type":"event","duration":{"base":"quarter"},"notes":[{"pitch":{"step":"F","octave":3}}]},
        {"type":"event","duration":{"base":"quarter"},"notes":[{"pitch":{"step":"G","octave":3}}]}
    ]}]}"#;
    let measures: Vec<String> = (0..20)
        .map(|i| {
            if i == 0 {
                first.to_string()
            } else {
                qbar.to_string()
            }
        })
        .collect();
    let global: Vec<String> = (0..20)
        .map(|i| {
            if i == 0 {
                r#"{"id":"m0","index":0,"time":{"count":4,"unit":4},"key":{"fifths":2}}"#
                    .to_string()
            } else {
                format!(r#"{{"id":"m{i}"}}"#)
            }
        })
        .collect();
    let make = |pages: &str| {
        format!(
            r#"{{
                "mnx": {{"version": 1}},
                "global": {{"measures": [{}]}},
                "layouts": [{{"id": "part-P1", "content": [{{"type": "staff", "sources": [{{"part": "P1"}}]}}]}}],
                "scores": [{{"name": "Double Bass", "layout": "part-P1"{}}}],
                "parts": [{{"id": "P1", "name": "Double Bass", "shortName": "D. B.", "measures": [{}]}}]
            }}"#,
            global.join(","),
            pages,
            measures.join(",")
        )
    };

    let config = LayoutConfig {
        page_width: Some(800.0),
        ..LayoutConfig::default()
    };

    // 1. Auto-flow layout (no manual breaks).
    let auto = layout_with_mnx_scores(&parse_mnx(&make("")).unwrap(), &config, 0);

    // Per-system measure membership = the set of measure ids whose bounds carry
    // that system index.
    let membership = |dl: &DisplayList| -> Vec<Vec<String>> {
        let mut by_sys: BTreeMap<usize, Vec<(f64, String)>> = BTreeMap::new();
        for mb in &dl.measure_bounds {
            if let Some(id) = &mb.measure_id {
                by_sys
                    .entry(mb.system_index)
                    .or_default()
                    .push((mb.x, id.clone()));
            }
        }
        by_sys
            .into_values()
            .map(|mut v| {
                v.sort_by(|a, b| a.0.partial_cmp(&b.0).unwrap());
                v.into_iter().map(|(_, id)| id).collect()
            })
            .collect()
    };

    let auto_membership = membership(&auto);
    assert!(
        auto_membership.len() >= 2,
        "test needs a multi-system auto layout"
    );

    // 2. Seed `pages` from the auto layout — exactly what `defaultSystemStarts`
    //    does: the first measure id of each system, all on one page here.
    let starts: Vec<String> = auto_membership
        .iter()
        .map(|sys| format!(r#"{{"measure":"{}"}}"#, sys[0]))
        .collect();
    let pages = format!(r#","pages":[{{"systems":[{}]}}]"#, starts.join(","));

    // 3. Explicit-pages layout from that seed.
    let exp = layout_with_mnx_scores(&parse_mnx(&make(&pages)).unwrap(), &config, 0);
    let exp_membership = membership(&exp);

    // The explicit path must NOT sub-break the seeded systems: identical system
    // count and identical per-system measure membership.
    assert_eq!(
        exp_membership, auto_membership,
        "seeded explicit-pages layout must preserve auto-flow's system membership \
         (no spurious sub-breaks that would widen note spacing)"
    );

    // 4. Keep only the implicit first-system anchor and one authored page
    //    break. The wide prefix must auto-flow into as many systems as needed,
    //    while the authored measure remains the first system on page 2.
    let sparse_pages =
        r#","pages":[{"systems":[{"measure":"m0"}]},{"systems":[{"measure":"m10"}]}]"#;
    let sparse = layout_with_mnx_scores(&parse_mnx(&make(sparse_pages)).unwrap(), &config, 0);
    let sparse_membership = membership(&sparse);
    let rendered_measures: Vec<&str> = sparse_membership
        .iter()
        .flatten()
        .map(String::as_str)
        .collect();
    let expected_measures: Vec<String> = (0..20).map(|index| format!("m{index}")).collect();
    assert_eq!(
        rendered_measures,
        expected_measures
            .iter()
            .map(String::as_str)
            .collect::<Vec<_>>(),
        "sparse authored anchors must preserve every measure while auto-flowing between them"
    );

    let forced_system_index = sparse_membership
        .iter()
        .position(|system| system.first().is_some_and(|measure| measure == "m10"))
        .expect("authored page-break measure should start a system");
    assert_eq!(
        sparse.pages.len(),
        2,
        "one authored page break should produce two pages"
    );
    assert_eq!(
        sparse.pages[1].system_indices.first().copied(),
        Some(forced_system_index),
        "the authored measure, not an auto-generated prefix system, must start page 2"
    );

    // A lone sparse MNX anchor intentionally defines an excerpt and must not
    // acquire an automatic prefix.
    let lone_anchor_pages = r#","pages":[{"systems":[{"measure":"m10"}]}]"#;
    let lone_anchor =
        layout_with_mnx_scores(&parse_mnx(&make(lone_anchor_pages)).unwrap(), &config, 0);
    let lone_anchor_measures: Vec<String> =
        membership(&lone_anchor).into_iter().flatten().collect();
    assert_eq!(
        lone_anchor_measures.first().map(String::as_str),
        Some("m10")
    );

    // 5. Viritura layout locks stay on the automatic-flow path. The forced
    //    measure starts page 2, while every non-final system still justifies
    //    to the normal right margin instead of collapsing to natural width.
    let locked = layout_with_mnx_scores(
        &parse_mnx(&make(
            r#","_x":{"viritura":{"layoutBreaks":[{"measure":"m10","kind":"page"}]}}"#,
        ))
        .unwrap(),
        &config,
        0,
    );
    let locked_membership = membership(&locked);
    let locked_system_index = locked_membership
        .iter()
        .position(|system| system.first().is_some_and(|measure| measure == "m10"))
        .expect("page lock measure should start an automatic system");
    assert_eq!(
        locked.pages[1].system_indices.first().copied(),
        Some(locked_system_index),
        "page lock measure should start page 2"
    );

    let expected_right = config.page_width.unwrap() - config.page_margin_right * config.sp;
    for system_index in 0..locked_membership.len().saturating_sub(1) {
        let actual_right = locked
            .measure_bounds
            .iter()
            .filter(|bound| bound.system_index == system_index)
            .map(|bound| bound.x + bound.width)
            .fold(f64::NEG_INFINITY, f64::max);
        assert!(
            (actual_right - expected_right).abs() < 0.1,
            "locked auto-flow system {system_index} should justify to {expected_right}, got {actual_right}"
        );
    }

    // 6. Per-system layout overrides require the explicit path. Locks must be
    //    merged into that anchor plan rather than silently ignored.
    let mixed = layout_with_mnx_scores(
        &parse_mnx(&make(
            r#","pages":[{"systems":[{"measure":"m0"},{"measure":"m10","layout":"part-P1"}]}],"_x":{"viritura":{"layoutBreaks":[{"measure":"m5","kind":"page"}]}}"#,
        ))
        .unwrap(),
        &config,
        0,
    );
    let mixed_membership = membership(&mixed);
    let locked_system_index = mixed_membership
        .iter()
        .position(|system| system.first().is_some_and(|measure| measure == "m5"))
        .expect("layout lock should become an explicit-path system anchor");
    assert_eq!(
        mixed.pages[1].system_indices.first().copied(),
        Some(locked_system_index),
        "explicit layout overrides must not suppress page locks"
    );
    assert!(
        mixed_membership
            .iter()
            .any(|system| system.first().is_some_and(|measure| measure == "m10")),
        "the original layout-override anchor must remain present"
    );
}

#[test]
fn test_explicit_part_spacing_ignores_other_parts_widths() {
    // Regression for "note spacing doubles when a system break is inserted on a
    // sparse part." The explicit-pages path resolved ALL parts in the document
    // and took the cross-part MAX width per measure, so a lone sparse part (a
    // Double Bass with a few notes/bar) inherited the spacing of the BUSIEST
    // instrument at every measure and ballooned to ~2× its page count. A
    // single-part layout must be spaced for its OWN notes only.
    //
    // Differential test: lay out the SAME sparse part B via the explicit-pages
    // path in two documents that differ ONLY in part A's note density (busy vs
    // sparse). If B is correctly scoped to its own notes, A's content cannot
    // affect B's layout — identical system membership both ways.
    let busy_content = r#"[{"content":[
        {"type":"event","duration":{"base":"eighth"},"notes":[{"pitch":{"step":"C","octave":5}}]},
        {"type":"event","duration":{"base":"eighth"},"notes":[{"pitch":{"step":"D","octave":5}}]},
        {"type":"event","duration":{"base":"eighth"},"notes":[{"pitch":{"step":"E","octave":5}}]},
        {"type":"event","duration":{"base":"eighth"},"notes":[{"pitch":{"step":"F","octave":5}}]},
        {"type":"event","duration":{"base":"eighth"},"notes":[{"pitch":{"step":"G","octave":5}}]},
        {"type":"event","duration":{"base":"eighth"},"notes":[{"pitch":{"step":"A","octave":5}}]},
        {"type":"event","duration":{"base":"eighth"},"notes":[{"pitch":{"step":"B","octave":5}}]},
        {"type":"event","duration":{"base":"eighth"},"notes":[{"pitch":{"step":"C","octave":6}}]}
    ]}]"#;
    let sparse_content = r#"[{"content":[{"type":"event","duration":{"base":"whole"},"notes":[{"pitch":{"step":"C","octave":5}}]}]}]"#;
    let b_bar = r#"{"sequences":[{"content":[{"type":"event","duration":{"base":"whole"},"notes":[{"pitch":{"step":"C","octave":3}}]}]}]}"#;
    let b_first = r#"{"clefs":[{"clef":{"sign":"F","staffPosition":2}}],"sequences":[{"content":[{"type":"event","duration":{"base":"whole"},"notes":[{"pitch":{"step":"C","octave":3}}]}]}]}"#;
    let n = 12;
    let b_measures: Vec<String> = (0..n)
        .map(|i| {
            if i == 0 {
                b_first.to_string()
            } else {
                b_bar.to_string()
            }
        })
        .collect();
    let global: Vec<String> = (0..n)
        .map(|i| {
            if i == 0 {
                r#"{"id":"m0","index":0,"time":{"count":4,"unit":4}}"#.to_string()
            } else {
                format!(r#"{{"id":"m{i}"}}"#)
            }
        })
        .collect();

    let make = |a_content: &str| {
        let a_first = format!(
            r#"{{"clefs":[{{"clef":{{"sign":"G","staffPosition":-2}}}}],"sequences":{a_content}}}"#
        );
        let a_bar = format!(r#"{{"sequences":{a_content}}}"#);
        let a_measures: Vec<String> = (0..n)
            .map(|i| {
                if i == 0 {
                    a_first.clone()
                } else {
                    a_bar.clone()
                }
            })
            .collect();
        format!(
            r#"{{
                "mnx": {{"version": 1}},
                "global": {{"measures": [{}]}},
                "layouts": [
                    {{"id": "L-A", "content": [{{"type": "staff", "sources": [{{"part": "A"}}]}}]}},
                    {{"id": "L-B", "content": [{{"type": "staff", "sources": [{{"part": "B"}}]}}]}}
                ],
                "scores": [
                    {{"name": "A", "layout": "L-A"}},
                    {{"name": "B", "layout": "L-B", "pages": [{{"systems": [{{"measure": "m0"}}]}}]}}
                ],
                "parts": [
                    {{"id": "A", "name": "Busy", "measures": [{}]}},
                    {{"id": "B", "name": "Bass", "measures": [{}]}}
                ]
            }}"#,
            global.join(","),
            a_measures.join(","),
            b_measures.join(",")
        )
    };

    let config = LayoutConfig {
        page_width: Some(800.0),
        ..LayoutConfig::default()
    };
    let bars_per_system = |a_content: &str| -> std::collections::BTreeMap<usize, usize> {
        let score = parse_mnx(&make(a_content)).unwrap();
        let dl = layout_with_mnx_scores(&score, &config, 1); // score 1 = part B
        let mut m: std::collections::BTreeMap<usize, usize> = std::collections::BTreeMap::new();
        for mb in &dl.measure_bounds {
            *m.entry(mb.system_index).or_default() += 1;
        }
        m
    };

    let with_busy_a = bars_per_system(busy_content);
    let with_sparse_a = bars_per_system(sparse_content);

    assert_eq!(
        with_busy_a, with_sparse_a,
        "part B's single-part explicit layout must be identical regardless of part \
         A's note density — B must be spaced for its OWN notes, not the cross-part \
         maximum (busy-A={with_busy_a:?} vs sparse-A={with_sparse_a:?})"
    );

    // Also assert no notehead spills past the right page margin. The merged
    // rhythmic spacing (which places notes WITHIN a measure) must be scoped to
    // the shown part too; if it stayed sized for the busy part A while the
    // measure width is scoped to sparse B, B's notes would distribute over the
    // wider profile and overflow their barlines ("farlands").
    let score = parse_mnx(&make(busy_content)).unwrap();
    let dl = layout_with_mnx_scores(&score, &config, 1); // part B
    let max_note_x = dl
        .commands
        .iter()
        .filter_map(|c| match c {
            RenderCommand::DrawGlyph { x, codepoint, .. } if smufl::is_notehead(*codepoint) => {
                Some(*x)
            }
            _ => None,
        })
        .fold(0.0_f64, f64::max);
    assert!(
        max_note_x <= dl.width,
        "part B noteheads must stay within the page width ({:.0}px); rightmost note \
         at {max_note_x:.0}px indicates spacing scoped to part A, not B",
        dl.width
    );
}

#[test]
fn test_explicit_no_empty_system_from_trailing_mmr_skip() {
    // Regression: a wide authored system that the engine sub-breaks for width
    // must not emit a system made of ONLY multimeasure-rest interior (skipped)
    // measures. When the visible bars filled a sub-system exactly and a run of
    // collapsed MMR bars trailed them, the width breaker put those zero-width
    // skipped bars in their own sub-system → a blank staff with no music drawn
    // between two real systems (Double Bass after the m222–226 MMR).
    //
    // Build a single authored system covering busy bars followed by an MMR; the
    // narrow page forces sub-breaks. Assert every drawn staff band corresponds
    // to a system that actually has measures (no empty staff).
    let busy = r#"{"sequences":[{"content":[
        {"type":"event","duration":{"base":"eighth"},"notes":[{"pitch":{"step":"C","octave":5}}]},
        {"type":"event","duration":{"base":"eighth"},"notes":[{"pitch":{"step":"D","octave":5}}]},
        {"type":"event","duration":{"base":"eighth"},"notes":[{"pitch":{"step":"E","octave":5}}]},
        {"type":"event","duration":{"base":"eighth"},"notes":[{"pitch":{"step":"F","octave":5}}]},
        {"type":"event","duration":{"base":"eighth"},"notes":[{"pitch":{"step":"G","octave":5}}]},
        {"type":"event","duration":{"base":"eighth"},"notes":[{"pitch":{"step":"A","octave":5}}]},
        {"type":"event","duration":{"base":"eighth"},"notes":[{"pitch":{"step":"B","octave":5}}]},
        {"type":"event","duration":{"base":"eighth"},"notes":[{"pitch":{"step":"C","octave":6}}]}
    ]}]}"#;
    let rest =
        r#"{"sequences":[{"content":[{"type":"event","duration":{"base":"whole"},"rest":{}}]}]}"#;
    let first = r#"{"clefs":[{"clef":{"sign":"G","staffPosition":-2}}],"sequences":[{"content":[
        {"type":"event","duration":{"base":"eighth"},"notes":[{"pitch":{"step":"C","octave":5}}]},
        {"type":"event","duration":{"base":"eighth"},"notes":[{"pitch":{"step":"D","octave":5}}]},
        {"type":"event","duration":{"base":"eighth"},"notes":[{"pitch":{"step":"E","octave":5}}]},
        {"type":"event","duration":{"base":"eighth"},"notes":[{"pitch":{"step":"F","octave":5}}]},
        {"type":"event","duration":{"base":"eighth"},"notes":[{"pitch":{"step":"G","octave":5}}]},
        {"type":"event","duration":{"base":"eighth"},"notes":[{"pitch":{"step":"A","octave":5}}]},
        {"type":"event","duration":{"base":"eighth"},"notes":[{"pitch":{"step":"B","octave":5}}]},
        {"type":"event","duration":{"base":"eighth"},"notes":[{"pitch":{"step":"C","octave":6}}]}
    ]}]}"#;
    // 4 busy bars, then 4 rest bars collapsed into one MMR (m4 start, dur 4).
    // At page width 700 the last busy bar overflows its system, so the breaker
    // starts a fresh system whose only members are the trailing skipped MMR
    // bars — exactly the empty-staff trigger.
    let n = 8;
    let measures: Vec<String> = (0..n)
        .map(|i| {
            if i == 0 {
                first.to_string()
            } else if i >= 4 {
                rest.to_string()
            } else {
                busy.to_string()
            }
        })
        .collect();
    let global: Vec<String> = (0..n)
        .map(|i| {
            if i == 0 {
                r#"{"id":"m0","index":0,"time":{"count":4,"unit":4}}"#.to_string()
            } else {
                format!(r#"{{"id":"m{i}"}}"#)
            }
        })
        .collect();
    let json = format!(
        r#"{{
            "mnx": {{"version": 1}},
            "global": {{"measures": [{}]}},
            "layouts": [{{"id": "part-P1", "content": [{{"type": "staff", "sources": [{{"part": "P1"}}]}}]}}],
            "scores": [{{"name": "Solo", "layout": "part-P1",
                "multimeasureRests": [{{"start": "m4", "duration": 4}}],
                "pages": [{{"systems": [{{"measure": "m0"}}]}}]}}],
            "parts": [{{"id": "P1", "name": "Solo", "measures": [{}]}}]
        }}"#,
        global.join(","),
        measures.join(",")
    );

    let score = parse_mnx(&json).unwrap();
    let config = LayoutConfig {
        page_width: Some(700.0),
        ..LayoutConfig::default()
    };
    let dl = layout_with_mnx_scores(&score, &config, 0);

    // Systems that carry at least one measure.
    let systems_with_measures: std::collections::BTreeSet<usize> =
        dl.measure_bounds.iter().map(|mb| mb.system_index).collect();

    // Count drawn staff bands (groups of 5 horizontal staff lines).
    let sp = config.sp;
    let mut ys: Vec<f64> = dl
        .commands
        .iter()
        .filter_map(|c| match c {
            RenderCommand::DrawLine { x1, x2, y1, y2, .. }
                if (y1 - y2).abs() < 0.01 && (x2 - x1).abs() > 100.0 =>
            {
                Some(*y1)
            }
            _ => None,
        })
        .collect();
    ys.sort_by(|a, b| a.partial_cmp(b).unwrap());
    let mut bands = 0;
    let mut last = f64::MIN;
    for y in &ys {
        if *y - last > 6.0 * sp {
            bands += 1;
        }
        last = *y;
    }

    assert!(
        bands > 1,
        "test must produce a multi-system sub-broken layout, got {bands} band(s)"
    );
    assert_eq!(
        bands,
        systems_with_measures.len(),
        "every drawn staff band must be a real system with measures — a band count \
         ({bands}) exceeding systems-with-measures ({}) means a blank staff was \
         drawn for an all-skipped (MMR-interior) range",
        systems_with_measures.len()
    );
}
