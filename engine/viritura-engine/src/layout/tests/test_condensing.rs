// Condensing tests — multi-source staff rendering with divisi and merge modes.
//
// Test MNX has 4 measures:
//   m0: Both flutes play C-D-E-F (identical → A2)
//   m1: Flute 1 plays half notes, Flute 2 plays quarters (different rhythm → Divisi)
//   m2: Same rhythm, different pitches (→ Amalgamate)
//   m3: Both rest (→ AllRest)
//
// Scores:
//   0 = Full Score (2 staves)
//   1 = Condensed (divisi) — explicit stem up/down
//   2 = Condensed (no stems) — chord merge fallback
//   3 = Condensed (auto) — multiple sources, uses merge mode analysis

use crate::layout::cache::LayoutCache;
use crate::layout::config::LayoutConfig;
use crate::layout::{layout_with_mnx_scores, layout_with_mnx_scores_cached};
use crate::model::{StaffMeter, StaffMeterChange, StaffMeterSynchronization};
use crate::parse::parse_mnx;
use crate::render::smufl::smufl;
use crate::render::*;

fn trailers_after_sources_len(dl: &DisplayList) -> usize {
    let has_clef_positions = dl.measure_bounds.iter().any(|bounds| {
        bounds.clef_staff_position.is_some()
            || bounds
                .clef_changes
                .iter()
                .any(|change| change.staff_position.is_some())
    });
    let clef_context_len = if has_clef_positions
        || dl
            .measure_bounds
            .iter()
            .any(|bounds| bounds.clef_sign.is_some() || !bounds.clef_changes.is_empty())
    {
        1 + dl
            .measure_bounds
            .iter()
            .map(|bounds| 2 + 2 * bounds.clef_changes.len())
            .sum::<usize>()
    } else {
        0
    };
    let clef_position_len = if has_clef_positions {
        2 + dl
            .measure_bounds
            .iter()
            .map(|bounds| 2 + 2 * bounds.clef_changes.len())
            .sum::<usize>()
    } else {
        0
    };
    clef_context_len
        + clef_position_len
        + 2
        + dl.parts
            .iter()
            .map(|p| 3 + p.id.chars().count() + p.name.chars().count())
            .sum::<usize>()
        + dl.measure_bounds
            .iter()
            .map(|b| 1 + b.part_id.chars().count())
            .sum::<usize>()
}

fn default_config() -> LayoutConfig {
    LayoutConfig {
        page_width: Some(800.0),
        ..LayoutConfig::default()
    }
}

#[test]
fn condensed_divisi_preserves_tuplet_voices_with_rests() {
    use crate::layout::condensing::{analyze_merge_mode, MergeMode};
    use serde_json::json;

    let triplets = |octave, group| {
        json!({
            "type":"tuplet",
            "inner":{"multiple":3,"duration":{"base":"eighth"}},
            "outer":{"multiple":2,"duration":{"base":"eighth"}},
            "content":(["C","D","E"].map(|step| json!({
                "id":format!("triplet-{octave}-{group}-{step}"),
                "duration":{"base":"eighth"},
                "notes":[{"pitch":{"step":step,"octave":octave}}]
            })))
        })
    };
    let rest = json!({"duration":{"base":"half"},"rest":{}});
    let first = json!({"sequences":[{"content":[triplets(5,0),triplets(5,1),rest]}]});
    let second = json!({"sequences":[{"content":[rest,triplets(4,0),triplets(4,1)]}]});
    let resting = json!({"sequences":[{"content":[
        {"duration":{"base":"whole"},"rest":{}}
    ]}]});
    let document = json!({
        "mnx":{"version":1},
        "global":{"measures":[{"id":"m1","time":{"count":4,"unit":4}}]},
        "parts":[
            {"id":"cl1","measures":[first]},
            {"id":"cl2","measures":[second]},
            {"id":"cl3","measures":[resting]}
        ],
        "layouts":[{"id":"condensed","content":[{
            "type":"staff","sources":[{"part":"cl1"},{"part":"cl2"},{"part":"cl3"}]
        }]}],
        "scores":[{"name":"Condensed","layout":"condensed"}]
    });
    let score = parse_mnx(&document.to_string()).unwrap();
    assert_eq!(
        analyze_merge_mode(
            &score
                .parts
                .iter()
                .map(|part| &part.measures[0])
                .collect::<Vec<_>>()
        ),
        MergeMode::SplitStems
    );
    let mut cache = LayoutCache::new();
    for display in [
        layout_with_mnx_scores(&score, &default_config(), 0),
        layout_with_mnx_scores_cached(&score, &default_config(), 0, Some(&mut cache)),
        layout_with_mnx_scores_cached(&score, &default_config(), 0, Some(&mut cache)),
    ] {
        assert_eq!(count_noteheads(&display), 12);
        assert!(!display.commands.iter().any(|command| matches!(
            command,
            RenderCommand::DrawGlyph { codepoint, .. } if *codepoint == smufl::REST_WHOLE
        )));
    }
}

#[test]
fn doubling_oboes_condense_split_for_english_horn_and_rejoin() {
    use serde_json::json;

    let measure = json!({"sequences":[{"content":[{
        "duration":{"base":"whole"},"notes":[{"pitch":{"step":"C","octave":5}}]
    }]}]});
    let rest = json!({"sequences":[{"content":[{"duration":{"base":"whole"},"rest":{}}]}]});
    let mut document = json!({
        "mnx":{"version":1},
        "global":{"measures":[
            {"id":"m1","time":{"count":4,"unit":4},"key":{"fifths":0}},
            {"id":"m2"},{"id":"m3"},{"id":"m4"}
        ]},
        "parts":[
            {"id":"ob1","name":"Oboe","_x":{"viritura":{"instrumentId":"wind.reed.oboe"}},
             "measures":[measure.clone(),measure.clone(),measure.clone(),measure.clone()]},
            {"id":"ob2","name":"Oboe","_x":{"viritura":{"instrumentId":"wind.reed.oboe"}},
             "measures":[measure.clone(),rest.clone(),rest.clone(),measure.clone()]},
            {"id":"eh2","name":"English Horn","shortName":"E.H.",
             "transposition":{"interval":{"halfSteps":7,"staffDistance":4}},
             "_x":{"viritura":{"instrumentId":"wind.reed.english-horn"}},
             "measures":[rest.clone(),measure.clone(),measure.clone(),rest]}
        ],
        "performers":[{"id":"player2","parts":["ob2","eh2"],"instrumentChanges":[
            {"location":{"measure":"m1","position":{"fraction":[0,1]}},"part":"ob2"},
            {"location":{"measure":"m2","position":{"fraction":[0,1]}},"part":"eh2"},
            {"location":{"measure":"m4","position":{"fraction":[0,1]}},"part":"ob2"}
        ]}],
        "layouts":[{"id":"condensed","content":[{
            "type":"group","symbol":"bracket","content":[
                {"type":"staff","sources":[{"part":"ob1"},{"part":"ob2"},{"part":"eh2"}],"labelRef":{"ref":"auto"}}
            ]
        }]}],
        "scores":[{"name":"Condensed","layout":"condensed"}]
    });
    for authored in [false, true] {
        document["scores"][0]["pages"] = if authored {
            json!([{"systems":[{"measure":"m1"},{"measure":"m2"},{"measure":"m4"}]}])
        } else {
            json!([])
        };
        for written in [false, true] {
            document["scores"][0]["useWritten"] = json!(written);
            let score = parse_mnx(&document.to_string()).unwrap();
            let mut cache = LayoutCache::new();
            for display in [
                layout_with_mnx_scores(&score, &default_config(), 0),
                layout_with_mnx_scores_cached(&score, &default_config(), 0, Some(&mut cache)),
                layout_with_mnx_scores_cached(&score, &default_config(), 0, Some(&mut cache)),
            ] {
                for (index, expected) in [(0, 1), (1, 2), (2, 2), (3, 1)] {
                    let bounds: Vec<_> = display
                        .measure_bounds
                        .iter()
                        .filter(|bounds| bounds.index == index)
                        .collect();
                    assert_eq!(
                        bounds.len(),
                        expected,
                        "measure {index}, authored={authored}, written={written}"
                    );
                    if expected == 1 {
                        assert_eq!(bounds[0].source_part_indices, vec![0, 1, 2]);
                    } else {
                        // Oboe 1 takes its own staff; the doubling player keeps
                        // both of its parts on the other.
                        assert!(bounds[0].source_part_indices.is_empty());
                        assert_eq!(bounds[1].source_part_indices, vec![1, 2]);
                        assert_ne!(bounds[0].part_index, bounds[1].part_index);
                    }
                }
            }
            let mut edited = score.clone();
            edited.performers[0].changes[1].part = 1;
            edited.parts[2].measures[1] = edited.parts[2].measures[0].clone();
            edited.parts[2].measures[2] = edited.parts[2].measures[0].clone();
            edited.parts[1].measures[1] = edited.parts[1].measures[0].clone();
            edited.parts[1].measures[2] = edited.parts[1].measures[0].clone();
            let fresh = layout_with_mnx_scores(&edited, &default_config(), 0);
            let cached =
                layout_with_mnx_scores_cached(&edited, &default_config(), 0, Some(&mut cache));
            assert_eq!(cached.measure_bounds.len(), 4);
            assert!(cached
                .measure_bounds
                .iter()
                .all(|bounds| bounds.source_part_indices == vec![0, 1, 2]));
            assert_eq!(cached.to_binary(), fresh.to_binary());
        }
    }
    document["scores"][0]["pages"] = json!([{"systems":[{"measure":"m1"}]}]);
    let score = parse_mnx(&document.to_string()).unwrap();
    let display = layout_with_mnx_scores(&score, &default_config(), 0);
    for index in 0..4 {
        assert_eq!(
            display
                .measure_bounds
                .iter()
                .filter(|bounds| bounds.index == index)
                .count(),
            2
        );
    }
    document["scores"][0]["pages"] = json!([]);
    document["parts"][0].as_object_mut().unwrap().remove("_x");
    document["parts"][0]["name"] = json!("Oboe 1");
    let score = parse_mnx(&document.to_string()).unwrap();
    let display = layout_with_mnx_scores(&score, &default_config(), 0);
    assert_eq!(display.measure_bounds.len(), 6);
    for index in [0, 3] {
        assert!(display
            .measure_bounds
            .iter()
            .any(|bounds| bounds.index == index && bounds.source_part_indices == vec![0, 1, 2]));
    }
}

#[test]
fn condensed_note_slides_preserve_conflicting_sources() {
    use crate::layout::condensing::{analyze_merge_mode, MergeMode};

    for (steps, slides, expected) in [
        (
            ["C", "C", "C"],
            [None, Some("scoop"), None],
            MergeMode::SplitStems,
        ),
        (["C", "C", "C"], [Some("scoop"); 3], MergeMode::Unison),
        (
            ["C", "E", "E"],
            [None, Some("scoop"), Some("plop")],
            MergeMode::SplitStems,
        ),
        (
            ["G", "E", "C"],
            [None, Some("scoop"), Some("plop")],
            MergeMode::SharedStem,
        ),
    ] {
        let parts: Vec<_> = steps
            .iter()
            .zip(slides)
            .enumerate()
            .map(|(index, (step, slide))| {
                let mut note = serde_json::json!({"pitch": {"step": step, "octave": 4}});
                if let Some(slide) = slide {
                    note["markings"] = serde_json::json!({
                        "slideIn": {"type": slide, "id": format!("slide-{index}")}
                    });
                }
                serde_json::json!({"measures": [{"sequences": [{"content": [{
                    "duration": {"base": "whole"}, "notes": [note]
                }]}]}]})
            })
            .collect();
        let score = parse_mnx(
            &serde_json::json!({
                "mnx": {"version": 1},
                "global": {"measures": [{"time": {"count": 4, "unit": 4}}]},
                "parts": parts
            })
            .to_string(),
        )
        .unwrap();
        let measures: Vec<_> = score.parts.iter().map(|part| &part.measures[0]).collect();
        assert_eq!(analyze_merge_mode(&measures), expected);
    }
}

fn load_condensing_test() -> crate::model::Score {
    let json = include_str!("../../../../../mnx/fixtures/notation/condensing-test.mnx");
    parse_mnx(json).unwrap()
}

#[test]
fn condensing_layout_keeps_piano_staves_separate() {
    let mut value: serde_json::Value = serde_json::from_str(include_str!(
        "../../../../../mnx/fixtures/notation/condensing-test.mnx"
    ))
    .unwrap();
    let part_id = value["parts"][0]["id"].as_str().unwrap().to_owned();
    value["parts"][0]["name"] = serde_json::json!("Piano");
    value["parts"][0]["staves"] = serde_json::json!(2);
    let sequence = value["parts"][0]["measures"][0]["sequences"][0].clone();
    let mut upper = sequence.clone();
    upper["staff"] = serde_json::json!(1);
    let mut lower = sequence;
    lower["staff"] = serde_json::json!(2);
    value["parts"][0]["measures"][0]["sequences"] = serde_json::json!([upper, lower]);
    value["layouts"][0]["content"] = serde_json::json!([{
        "type": "staff",
        "sources": [
            {"part": part_id, "staff": 1},
            {"part": part_id, "staff": 2}
        ]
    }]);
    let score = parse_mnx(&value.to_string()).unwrap();

    let display = layout_with_mnx_scores(&score, &default_config(), 0);
    let staff_indices: std::collections::HashSet<_> = display
        .measure_bounds
        .iter()
        .map(|bounds| bounds.staff_index)
        .collect();

    assert_eq!(staff_indices, [0, 1].into_iter().collect());
}

fn count_noteheads(dl: &DisplayList) -> usize {
    dl.commands
        .iter()
        .filter(|cmd| {
            matches!(cmd, RenderCommand::DrawGlyph { codepoint, .. }
            if *codepoint == smufl::NOTEHEAD_BLACK
                || *codepoint == smufl::NOTEHEAD_HALF
                || *codepoint == smufl::NOTEHEAD_WHOLE)
        })
        .count()
}

fn count_stems(dl: &DisplayList, config: &LayoutConfig) -> usize {
    let sp = config.sp;
    let stem_w = config.stem_width * sp;
    dl.commands
        .iter()
        .filter(|cmd| {
            matches!(cmd, RenderCommand::DrawLine { x1, x2, y1, y2, width, .. }
            if (x1 - x2).abs() < 0.01 && (y1 - y2).abs() > 1.0 && (*width - stem_w).abs() < 0.5)
        })
        .count()
}

fn count_fermatas(dl: &DisplayList) -> usize {
    dl.commands
        .iter()
        .filter(|cmd| {
            matches!(
                cmd,
                RenderCommand::DrawGlyph { codepoint, .. } if (0xE4C0..=0xE4CD).contains(codepoint)
            )
        })
        .count()
}

fn count_measure_fermatas(dl: &DisplayList, measure_index: usize) -> usize {
    let measure_token = format!("/m{measure_index}/");
    dl.commands
        .iter()
        .zip(&dl.element_ids)
        .filter(|(command, element_id)| {
            matches!(
                command,
                RenderCommand::DrawGlyph { codepoint, .. } if (0xE4C0..=0xE4CD).contains(codepoint)
            ) && element_id
                .as_deref()
                .is_some_and(|id| id.contains(&measure_token) && id.ends_with("/ferm"))
        })
        .count()
}

fn find_text_labels(dl: &DisplayList) -> Vec<String> {
    dl.commands
        .iter()
        .filter_map(|cmd| {
            if let RenderCommand::DrawText { text, .. } = cmd {
                Some(text.clone())
            } else {
                None
            }
        })
        .collect()
}

// ────── Full Score tests ──────

#[test]
fn test_full_score_renders_two_staves() {
    let score = load_condensing_test();
    let config = default_config();
    let dl = layout_with_mnx_scores(&score, &config, 0);
    assert!(!dl.commands.is_empty());
    let nh = count_noteheads(&dl);
    // 4 measures × 2 parts, m0: 4+4=8, m1: 2+4=6, m2: 4+4=8, m3: 0+0=0 → 22
    assert!(
        nh >= 20,
        "Full score should have at least 20 noteheads, got {}",
        nh
    );
}

// ────── Explicit divisi tests ──────

#[test]
fn test_condensed_divisi_renders_on_one_staff() {
    let score = load_condensing_test();
    let config = default_config();
    let dl = layout_with_mnx_scores(&score, &config, 1);
    assert!(!dl.commands.is_empty());
    let nh = count_noteheads(&dl);
    // With shared noteheads for unison positions, fewer glyphs are rendered.
    assert!(
        nh >= 16,
        "Condensed divisi should have at least 16 noteheads, got {}",
        nh
    );
}

#[test]
fn test_condensed_divisi_has_stems() {
    let score = load_condensing_test();
    let config = default_config();
    let dl_full = layout_with_mnx_scores(&score, &config, 0);
    let dl_divisi = layout_with_mnx_scores(&score, &config, 1);
    let stems_full = count_stems(&dl_full, &config);
    let stems_divisi = count_stems(&dl_divisi, &config);
    assert!(stems_full > 0, "Full score should have stems");
    assert!(stems_divisi > 0, "Condensed divisi should have stems");
}

// ────── Chord merge tests ──────

#[test]
fn test_condensed_no_stems_uses_chord_merge() {
    let score = load_condensing_test();
    let config = default_config();
    let dl_divisi = layout_with_mnx_scores(&score, &config, 1);
    let dl_chorded = layout_with_mnx_scores(&score, &config, 2);
    let stems_divisi = count_stems(&dl_divisi, &config);
    let stems_chorded = count_stems(&dl_chorded, &config);
    // Chord merge has fewer stems (notes merged) than divisi (separate voices)
    assert!(
        stems_chorded < stems_divisi,
        "Chord merge ({}) should have fewer stems than divisi ({})",
        stems_chorded,
        stems_divisi
    );
}

// ────── Auto condensing (merge mode analysis) tests ──────

#[test]
fn test_condensed_auto_renders_without_panic() {
    let score = load_condensing_test();
    let config = default_config();
    let dl = layout_with_mnx_scores(&score, &config, 3);
    assert!(
        !dl.commands.is_empty(),
        "Auto condensing should produce render commands"
    );
}

#[test]
fn condensed_measure_bounds_include_silent_sources_in_explicit_and_auto_layouts() {
    let mut score = load_condensing_test();
    let rests = score.parts[1].measures[3].sequences.clone();
    for measure in &mut score.parts[1].measures {
        measure.sequences.clone_from(&rests);
    }
    for auto_flow in [false, true] {
        for score_index in 1..4 {
            if auto_flow {
                score.scores[score_index].layout = Some(score.layouts[score_index].id.clone());
                score.scores[score_index].pages.clear();
            }
            let dl = layout_with_mnx_scores(&score, &default_config(), score_index);
            assert!(!dl.measure_bounds.is_empty());
            assert!(dl.measure_bounds.iter().any(|bounds| bounds.index == 3));
            for bounds in &dl.measure_bounds {
                assert_eq!(bounds.part_index, 0);
                assert_eq!(bounds.source_part_indices, vec![0, 1]);
            }
        }
    }
}

#[test]
fn source_trailer_boundary_is_independent_of_optional_clef_contexts() {
    let score = load_condensing_test();
    let mut dl = layout_with_mnx_scores(&score, &default_config(), 3);
    assert!(dl
        .measure_bounds
        .iter()
        .any(|bounds| bounds.clef_sign.is_some()));
    let source_end = dl.to_binary().len() - trailers_after_sources_len(&dl);

    dl.measure_bounds[0].clef_changes.push(StaffClefChange {
        x: 150.0,
        sign: crate::model::ClefSign::F,
        staff_position: Some(2),
    });
    assert_eq!(
        dl.to_binary().len() - trailers_after_sources_len(&dl),
        source_end
    );

    for bounds in &mut dl.measure_bounds {
        bounds.clef_sign = None;
        bounds.clef_changes.clear();
    }
    assert_eq!(
        dl.to_binary().len() - trailers_after_sources_len(&dl),
        source_end
    );
}

#[test]
fn condensed_source_identity_survives_json_and_binary_transport() {
    let score = load_condensing_test();
    let dl = layout_with_mnx_scores(&score, &default_config(), 3);
    assert!(!dl.measure_bounds.is_empty());
    let json = serde_json::to_value(&dl).unwrap();
    assert_eq!(
        json["measure_bounds"][0]["source_part_indices"],
        serde_json::json!([0, 1])
    );
    let roundtrip: DisplayList = serde_json::from_value(json).unwrap();
    assert_eq!(roundtrip.measure_bounds[0].source_part_indices, vec![0, 1]);

    let mut legacy = dl.clone();
    for bounds in &mut legacy.measure_bounds {
        bounds.source_part_indices.clear();
    }
    let legacy_json = serde_json::to_value(&legacy).unwrap();
    assert!(legacy_json["measure_bounds"][0]
        .get("source_part_indices")
        .is_none());
    let legacy_roundtrip: DisplayList = serde_json::from_value(legacy_json).unwrap();
    assert!(legacy_roundtrip.measure_bounds[0]
        .source_part_indices
        .is_empty());

    let binary = dl.to_binary();
    let legacy_binary = legacy.to_binary();
    let source_start = legacy_binary.len() - trailers_after_sources_len(&legacy) - 1;
    assert_eq!(
        binary[..source_start]
            .iter()
            .map(|f| f.to_bits())
            .collect::<Vec<_>>(),
        legacy_binary[..source_start]
            .iter()
            .map(|f| f.to_bits())
            .collect::<Vec<_>>()
    );
    let mut expected = vec![dl.measure_bounds.len() as f32];
    for index in 0..dl.measure_bounds.len() {
        expected.extend([index as f32, 2.0, 0.0, 1.0]);
    }
    assert_eq!(
        &binary[source_start..binary.len() - trailers_after_sources_len(&dl)],
        expected
    );
}

#[test]
fn explicit_staff_changes_preserve_per_measure_source_identity() {
    use serde_json::json;

    for (initial_sources, changed_sources) in [
        (vec![0, 1], vec![0, 2]),
        (vec![0], vec![2]),
        (vec![0, 1], vec![2]),
        (vec![0], vec![2, 1]),
    ] {
        let part_ids = ["flute", "cello", "oboe"];
        let layout = |id: &str, sources: &[usize]| {
            json!({
                "id": id,
                "content": [{
                    "type": "staff",
                    "id": "changing-staff",
                    "sources": sources.iter().map(|&index| json!({
                        "part": part_ids[index]
                    })).collect::<Vec<_>>()
                }]
            })
        };
        let parts: Vec<_> = part_ids
            .iter()
            .enumerate()
            .map(|(index, id)| {
                json!({
                    "id": id,
                    "measures": (0..3).map(|_| json!({
                        "sequences": [{"content": [{
                            "type": "event",
                            "duration": {"base": "whole"},
                            "notes": [{"pitch": {
                                "step": (["G", "C", "E"][index]), "octave": 4
                            }}]
                        }]}]
                    })).collect::<Vec<_>>()
                })
            })
            .collect();
        let replacement_sources: Vec<_> = changed_sources
            .iter()
            .map(|&index| json!({"part": part_ids[index]}))
            .collect();
        let score = parse_mnx(
            &json!({
                "mnx": {"version": 1},
                "global": {"measures": [
                    {"id": "m0", "time": {"count": 4, "unit": 4}},
                    {"id": "m1"}, {"id": "m2"}
                ]},
                "parts": parts,
                "layouts": [layout("initial", &initial_sources)],
                "scores": [{"name": "Changing sources", "pages": [{"systems": [{
                    "measure": "m0",
                    "layout": "initial",
                    "staffChanges": [{
                        "staff": "changing-staff",
                        "start": {"measure": "m1", "position": {"fraction": [0, 1]}},
                        "sources": replacement_sources
                    }]
                }]}]}]
            })
            .to_string(),
        )
        .unwrap();
        let config = LayoutConfig {
            page_width: Some(3_000.0),
            ..default_config()
        };
        let stateless = layout_with_mnx_scores(&score, &config, 0);
        let mut cache = LayoutCache::new();
        cache.set_patch_frame_enabled(true);
        for dl in [
            stateless.clone(),
            layout_with_mnx_scores_cached(&score, &config, 0, Some(&mut cache)),
            layout_with_mnx_scores_cached(&score, &config, 0, Some(&mut cache)),
        ] {
            assert!(
                dl.element_ids
                    .iter()
                    .flatten()
                    .any(|id| id.starts_with("p2/m1/s0/") && id.ends_with("/n0")),
                "{initial_sources:?} -> {changed_sources:?}"
            );
            if changed_sources == [0, 2] {
                assert!(dl
                    .element_ids
                    .iter()
                    .any(|id| id.as_deref() == Some("p2/m1/s0/e0/n0")));
            }
            assert_eq!(dl.measure_bounds.len(), 3);
            for bounds in &dl.measure_bounds {
                let sources = if bounds.index == 0 {
                    &initial_sources
                } else {
                    &changed_sources
                };
                assert_eq!(bounds.system_index, 0);
                assert_eq!(bounds.staff_index, 0);
                assert_eq!(bounds.part_index, sources[0]);
                assert_eq!(
                    bounds.source_part_indices,
                    if sources.len() > 1 { &sources[..] } else { &[] }
                );
            }
            let roundtrip: DisplayList =
                serde_json::from_value(serde_json::to_value(&dl).unwrap()).unwrap();
            assert_eq!(
                serde_json::to_value(&roundtrip.measure_bounds).unwrap(),
                serde_json::to_value(&dl.measure_bounds).unwrap()
            );
            let bits = |display_list: &DisplayList| {
                display_list
                    .to_binary()
                    .iter()
                    .map(|value| value.to_bits())
                    .collect::<Vec<_>>()
            };
            assert_eq!(bits(&dl), bits(&stateless));
            let mut legacy = dl.clone();
            let mut expected = Vec::new();
            let mut count = 0;
            for (index, bounds) in legacy.measure_bounds.iter_mut().enumerate() {
                if !bounds.source_part_indices.is_empty() {
                    count += 1;
                    expected.extend([index as f32, bounds.source_part_indices.len() as f32]);
                    expected.extend(bounds.source_part_indices.iter().map(|&part| part as f32));
                    bounds.source_part_indices.clear();
                }
            }
            if count > 0 {
                expected.insert(0, count as f32);
            }
            let binary = dl.to_binary();
            let legacy_binary = legacy.to_binary();
            let source_start = legacy_binary.len() - trailers_after_sources_len(&legacy) - 1;
            let actual = &binary[source_start..binary.len() - trailers_after_sources_len(&dl)];
            assert_eq!(
                actual,
                if count > 0 {
                    expected.as_slice()
                } else {
                    &[0.0]
                }
            );
        }
        assert!(
            cache.take_pending_patch().is_none(),
            "explicit pages use full frames"
        );
    }
}

#[test]
fn staff_changes_keep_flattened_staff_slots_when_sources_are_reordered() {
    use serde_json::json;

    let measure = || {
        json!({"sequences": [
            {"staff": 1, "content": [{"duration": {"base": "whole"}, "notes": [{"pitch": {"step": "C", "octave": 5}}]}]},
            {"staff": 2, "content": [{"duration": {"base": "whole"}, "notes": [{"pitch": {"step": "C", "octave": 3}}]}]}
        ]})
    };
    let parts: Vec<_> = ["p", "q"]
        .iter()
        .map(|id| {
            json!({
                "id": id, "staves": 2, "measures": [measure(), measure(), measure()]
            })
        })
        .collect();
    let mut document = json!({
        "mnx": {"version": 1},
        "global": {"measures": [{"id": "m0", "time": {"count": 4, "unit": 4}}, {"id": "m1"}, {"id": "m2"}]},
        "parts": parts,
        "layouts": [{"id": "L", "content": [{
            "type": "staff", "id": "combined", "sources": [{"part": "p"}, {"part": "p", "staff": 2}]
        }]}],
        "scores": [{"name": "Score", "layout": "L", "pages": [{"systems": [{
            "measure": "m0", "staffChanges": [{
                "staff": "combined",
                "start": {"measure": "m1", "position": {"fraction": [0, 1]}},
                "end": {"measure": "m2", "position": {"fraction": [0, 1]}},
                "sources": [{"part": "q", "staff": 2}, {"part": "q", "staff": 1}]
            }]
        }]}]}]
    });
    for (sources, includes_lower_staff) in [
        (
            json!([{"part": "q", "staff": 2}, {"part": "q", "staff": 1}]),
            true,
        ),
        (json!([{"part": "q"}]), false),
    ] {
        document["scores"][0]["pages"][0]["systems"][0]["staffChanges"][0]["sources"] = sources;
        let score = parse_mnx(&document.to_string()).unwrap();
        let dl = layout_with_mnx_scores(&score, &default_config(), 0);
        assert_eq!(dl.measure_bounds.len(), 6);
        let note_y = |id: &str| {
            dl.commands.iter().zip(&dl.element_ids).find_map(
                |(command, element_id)| match command {
                    RenderCommand::DrawGlyph { codepoint, y, .. }
                        if *codepoint == smufl::NOTEHEAD_WHOLE
                            && element_id.as_deref() == Some(id) =>
                    {
                        Some(*y)
                    }
                    _ => None,
                },
            )
        };
        let upper = note_y("p1/m1/s0/__auto_m1_v0_e0/n0").expect("missing upper staff note");
        let lower = note_y("p1/m1/s1/__auto_m1_v1_e0/n0");
        assert_eq!(lower.is_some(), includes_lower_staff);
        assert!(lower.is_none_or(|lower| upper < lower));
        assert!(
            note_y("p0/m2/s0/__auto_m2_v0_e0/n0").unwrap()
                < note_y("p0/m2/s1/__auto_m2_v1_e0/n0").unwrap()
        );
    }
}

#[test]
fn staff_changes_route_events_at_mid_measure_start_and_end() {
    use serde_json::json;
    use std::collections::HashSet;

    let quarter = |part: &str, index: usize| {
        json!({"id": format!("{part}-{index}"), "duration": {"base": "quarter"}, "notes": [{
            "pitch": {"step": "C", "octave": 4}
        }]})
    };
    let parts: Vec<_> = ["a", "b"].iter().map(|id| json!({
        "id": id, "measures": [{"sequences": [{"content": (0..4).map(|index| quarter(id, index)).collect::<Vec<_>>()}]}]
    })).collect();
    let document = json!({
        "mnx": {"version": 1},
        "global": {"measures": [{"id": "m0", "time": {"count": 4, "unit": 4}}]},
        "parts": parts,
        "layouts": [{"id": "L", "content": [{"type": "staff", "id": "s", "sources": [{"part": "a"}]}]}],
        "scores": [{"name": "Score", "layout": "L", "pages": [{"systems": [{
            "measure": "m0", "staffChanges": [{
                "staff": "s", "start": {"measure": "m0", "position": {"fraction": [1, 4]}},
                "end": {"measure": "m0", "position": {"fraction": [3, 4]}}, "sources": [{"part": "b"}]
            }]
        }]}]}]
    });
    let score = parse_mnx(&document.to_string()).unwrap();
    let dl = layout_with_mnx_scores(&score, &default_config(), 0);
    let visible: HashSet<_> = dl
        .commands
        .iter()
        .zip(&dl.element_ids)
        .filter_map(|(command, id)| match command {
            RenderCommand::DrawGlyph { codepoint, .. } if *codepoint == smufl::NOTEHEAD_BLACK => {
                id.as_deref()
            }
            _ => None,
        })
        .collect();
    assert_eq!(
        visible,
        [
            "p0/m0/s0/a-0/n0",
            "p1/m0/s0/b-1/n0",
            "p1/m0/s0/b-2/n0",
            "p0/m0/s0/a-3/n0",
        ]
        .into_iter()
        .collect()
    );
}

#[test]
fn staff_change_uses_incoming_clef_and_source_written_pitch() {
    use serde_json::json;

    let part = |id: &str, sign, staff_position| {
        json!({
            "id": id,
            "measures": [{
                "clefs": [{"clef": {"sign": sign, "staffPosition": staff_position}}],
                "sequences": [{"content": (0..4).map(|index| json!({
                    "id": format!("{id}-{index}"), "duration": {"base": "quarter"},
                    "notes": [{"pitch": {"step": "C", "octave": 4}}]
                })).collect::<Vec<_>>()}]
            }]
        })
    };
    let mut clarinet = part("b", "F", 2);
    clarinet["transposition"] = json!({"interval": {"staffDistance": 1, "halfSteps": 2}});
    let mut document = json!({
        "mnx": {"version": 1},
        "global": {"measures": [{"id": "m"}]},
        "parts": [part("a", "G", -2), clarinet],
        "layouts": [{"id": "L", "content": [{"type": "staff", "id": "s", "sources": [{"part": "a"}]}]}],
        "scores": [{"name": "Score", "layout": "L", "pages": [{"systems": [{"measure": "m", "staffChanges": [{
            "staff": "s", "start": {"measure": "m", "position": {"fraction": [1, 4]}},
            "end": {"measure": "m", "position": {"fraction": [3, 4]}}, "sources": [{"part": "b"}]
        }]}]}]}]
    });
    let render = |document: &serde_json::Value| {
        layout_with_mnx_scores(
            &parse_mnx(&document.to_string()).unwrap(),
            &default_config(),
            0,
        )
    };
    let concert = render(&document);
    document["scores"][0]["useWritten"] = json!(true);
    let written = render(&document);
    let y = |dl: &DisplayList, needle: &str| {
        dl.commands
            .iter()
            .zip(&dl.element_ids)
            .find_map(|(cmd, id)| match cmd {
                RenderCommand::DrawGlyph { codepoint, y, .. }
                    if *codepoint == smufl::NOTEHEAD_BLACK && id.as_deref() == Some(needle) =>
                {
                    Some(*y)
                }
                _ => None,
            })
            .unwrap()
    };
    let first = "p0/m0/s0/a-0/n0";
    let incoming = "p1/m0/s0/b-1/n0";
    let reverted = "p0/m0/s0/a-3/n0";
    assert_eq!(y(&concert, first), y(&concert, reverted));
    assert_ne!(y(&concert, incoming), y(&concert, first));
    assert!(
        y(&written, incoming) - y(&written, first) < y(&concert, incoming) - y(&concert, first)
    );
}

#[test]
fn staff_change_routes_chord_symbols_to_the_active_staff() {
    use serde_json::json;
    let part = |id| {
        json!({
            "id": id, "measures": [{"sequences": [{
                "content": [{"duration": {"base": "whole"}, "notes": [{"pitch": {"step": "C", "octave": 4}}]}]
            }]}]
        })
    };
    let mut guitar = part("guitar");
    guitar["_x"] = json!({"viritura": {"chordSymbolVisibility": "show"}});
    let document = json!({
        "mnx": {"version": 1},
        "global": {"measures": [{"id": "m", "_x": {"viritura": {"chordSymbols": [
            {"position": {"fraction": [0, 1]}, "root": {"step": "C"}, "quality": "major"},
            {"position": {"fraction": [1, 2]}, "root": {"step": "C"}, "quality": "major"}
        ]}}}]},
        "parts": [guitar, part("piano")],
        "layouts": [{"id": "L", "content": [
            {"type": "staff", "id": "s1", "sources": [{"part": "guitar"}]},
            {"type": "staff", "id": "s2", "sources": [{"part": "piano"}]}
        ]}],
        "scores": [{"name": "Score", "layout": "L", "pages": [{"systems": [{"measure": "m", "staffChanges": [
            {"staff": "s1", "start": {"measure": "m", "position": {"fraction": [1, 2]}}, "sources": [{"part": "piano"}]},
            {"staff": "s2", "start": {"measure": "m", "position": {"fraction": [1, 2]}}, "sources": [{"part": "guitar"}]}
        ]}]}]}]
    });
    let score = parse_mnx(&document.to_string()).unwrap();
    let dl = layout_with_mnx_scores(&score, &default_config(), 0);
    let chord_y = |needle: &str| {
        dl.commands
            .iter()
            .zip(&dl.element_ids)
            .find_map(|(cmd, id)| match cmd {
                RenderCommand::DrawText { y, .. } if id.as_deref() == Some(needle) => Some(*y),
                _ => None,
            })
            .unwrap()
    };
    assert!(chord_y("m0/chord0") < chord_y("m0/chord1"));
}

#[test]
fn staff_change_at_principal_onset_selects_incoming_full_measure_rest() {
    use serde_json::json;
    let part = |id| {
        json!({"id": id, "measures": [{"sequences": [{
            "fullMeasure": {"id": format!("{id}-rest"), "visualDuration": {"base": "whole"}}
        }]}]})
    };
    let document = json!({
        "mnx": {"version": 1},
        "global": {"measures": [{"id": "m"}]},
        "parts": [part("a"), part("b")],
        "layouts": [{"id": "L", "content": [{"type": "staff", "id": "s", "sources": [{"part": "a"}]}]}],
        "scores": [{"name": "Score", "layout": "L", "pages": [{"systems": [{"measure": "m", "staffChanges": [{
            "staff": "s", "start": {"measure": "m", "position": {"fraction": [0, 1], "graceIndex": 0}},
            "sources": [{"part": "b"}]
        }]}]}]}]
    });
    let score = parse_mnx(&document.to_string()).unwrap();
    let dl = layout_with_mnx_scores(&score, &default_config(), 0);
    let rests: Vec<_> = dl
        .commands
        .iter()
        .zip(&dl.element_ids)
        .filter_map(|(cmd, id)| match cmd {
            RenderCommand::DrawGlyph { codepoint, .. } if *codepoint == smufl::REST_WHOLE => {
                id.as_deref()
            }
            _ => None,
        })
        .collect();
    assert_eq!(rests, ["p1/m0/s0/b-rest"]);
}

#[test]
fn staff_changes_route_inside_tuplets_and_preserve_grace_anchors() {
    use serde_json::json;

    let event = |id: &str| json!({"id": id, "duration": {"base": "eighth"}, "notes": [{"pitch": {"step": "C", "octave": 4}}]});
    let part = |id: &str| {
        json!({"id": id, "measures": [{"sequences": [{"content": [{
            "type": "tuplet",
            "inner": {"duration": {"base": "eighth"}, "multiple": 3},
            "outer": {"duration": {"base": "eighth"}, "multiple": 2},
            "content": [
                event(&format!("{id}-0")),
                {"type": "grace", "content": [event(&format!("{id}-grace"))]},
                event(&format!("{id}-1")),
                event(&format!("{id}-2"))
            ]
        }]}]}]})
    };
    let document = json!({
        "mnx": {"version": 1},
        "global": {"measures": [{"id": "m0"}]},
        "parts": [part("a"), part("b")],
        "layouts": [{"id": "L", "content": [{"type": "staff", "id": "s", "sources": [{"part": "a"}]}]}],
        "scores": [{"name": "Score", "layout": "L", "pages": [{"systems": [{
            "measure": "m0", "staffChanges": [{
                "staff": "s",
                "start": {"measure": "m0", "position": {"fraction": [1, 12], "graceIndex": 0}},
                "end": {"measure": "m0", "position": {"fraction": [1, 6]}},
                "sources": [{"part": "b"}]
            }]
        }]}]}]
    });
    let score = parse_mnx(&document.to_string()).unwrap();
    let dl = layout_with_mnx_scores(&score, &default_config(), 0);
    let x_at = |needle: &str| {
        dl.commands
            .iter()
            .zip(&dl.element_ids)
            .find_map(|(command, id)| match command {
                RenderCommand::DrawGlyph { codepoint, x, .. }
                    if *codepoint == smufl::NOTEHEAD_BLACK
                        && id.as_deref().is_some_and(|id| id.contains(needle)) =>
                {
                    Some(*x)
                }
                _ => None,
            })
    };
    let first = x_at("p0/m0/s0/a-0/n0").unwrap();
    let grace = x_at("a-grace").unwrap();
    let replacement = x_at("p1/m0/s0/b-1/n0").unwrap();
    let reverted = x_at("p0/m0/s0/a-2/n0").unwrap();
    assert!(first < grace && grace < replacement && replacement < reverted);
    assert!(x_at("b-grace").is_none());
    assert!(x_at("p0/m0/s0/a-1/n0").is_none());
}

#[test]
fn staff_change_grace_boundaries_count_backward_from_the_target_note() {
    use serde_json::json;

    let event = |id: String| {
        json!({
            "id": id, "duration": {"base": "quarter"}, "notes": [{"pitch": {"step": "C", "octave": 4}}]
        })
    };
    let part = |id: &str| {
        json!({
            "id": id, "measures": [{"sequences": [{"content": [
                {"type": "grace", "content": (1..=3).rev().map(|i| event(format!("{id}-grace-{i}"))).collect::<Vec<_>>()},
                event(format!("{id}-target"))
            ]}]}]
        })
    };
    let position = |grace: Option<u32>| {
        let mut position = json!({"fraction": [0, 1]});
        if let Some(grace) = grace {
            position["graceIndex"] = json!(grace);
        }
        json!({"measure": "m", "position": position})
    };
    for (start, end, replacement) in [
        (None, Some(2), [true, false, false, false]),
        (Some(2), Some(1), [false, true, false, false]),
        (Some(1), Some(0), [false, false, true, false]),
        (Some(0), None, [false, false, false, true]),
    ] {
        let mut change =
            json!({"staff": "s", "start": position(start), "sources": [{"part": "b"}]});
        if let Some(end) = end {
            change["end"] = position(Some(end));
        }
        let document = json!({
            "mnx": {"version": 1}, "global": {"measures": [{"id": "m"}]},
            "parts": [part("a"), part("b")],
            "layouts": [{"id": "L", "content": [{"type": "staff", "id": "s", "sources": [{"part": "a"}]}]}],
            "scores": [{"name": "Score", "layout": "L", "pages": [{"systems": [{
                "measure": "m", "staffChanges": [change]
            }]}]}]
        });
        let score = parse_mnx(&document.to_string()).unwrap();
        let dl = layout_with_mnx_scores(&score, &default_config(), 0);
        for (name, replaced) in ["grace-3", "grace-2", "grace-1", "target"]
            .into_iter()
            .zip(replacement)
        {
            for (source, expected) in [("a", !replaced), ("b", replaced)] {
                let needle = format!("/{source}-{name}");
                let shown = dl.commands.iter().zip(&dl.element_ids).any(|(cmd, id)| {
                    matches!(cmd, RenderCommand::DrawGlyph { codepoint, .. } if *codepoint == smufl::NOTEHEAD_BLACK)
                        && id.as_deref().is_some_and(|id| id.strip_suffix("/n0").unwrap_or(id).ends_with(&needle))
                });
                assert_eq!(shown, expected, "{start:?}..{end:?}: {needle}");
            }
        }
    }
}

#[test]
fn staff_change_end_at_default_meter_barline_reverts_next_measure() {
    use serde_json::json;

    let parts: Vec<_> = ["a", "b"]
        .iter()
        .map(|id| {
            json!({
                "id": id, "measures": (0..2).map(|_| json!({
                    "sequences": [{"content": [{
                        "duration": {"base": "whole"},
                        "notes": [{"pitch": {"step": "C", "octave": 4}}]
                    }]}]
                })).collect::<Vec<_>>()
            })
        })
        .collect();
    let document = json!({
        "mnx": {"version": 1},
        "global": {"measures": [{"id": "m0"}, {"id": "m1"}]},
        "parts": parts,
        "layouts": [{"id": "L", "content": [{"type": "staff", "id": "s", "sources": [{"part": "a"}]}]}],
        "scores": [{"name": "Score", "layout": "L", "pages": [{"systems": [{
            "measure": "m0", "staffChanges": [{
                "staff": "s", "start": {"measure": "m0", "position": {"fraction": [0, 1]}},
                "end": {"measure": "m0", "position": {"fraction": [1, 1]}}, "sources": [{"part": "b"}]
            }]
        }]}]}]
    });
    let score = parse_mnx(&document.to_string()).unwrap();
    let dl = layout_with_mnx_scores(&score, &default_config(), 0);
    let sources: Vec<_> = dl
        .measure_bounds
        .iter()
        .map(|bounds| (bounds.index, bounds.part_index))
        .collect();
    assert_eq!(sources, [(0, 1), (1, 0)]);
}

#[test]
fn open_measure_nominal_meter_is_not_treated_as_bar_end() {
    use serde_json::json;

    let part = |id| {
        json!({"id": id, "measures": [{"sequences": [{"content": [
            {"id": format!("{id}-0"), "duration": {"base": "whole"}, "notes": [{"pitch": {"step": "C", "octave": 4}}]},
            {"id": format!("{id}-1"), "duration": {"base": "whole"}, "notes": [{"pitch": {"step": "D", "octave": 4}}]}
        ]}]}]})
    };
    let document = json!({
        "mnx": {"version": 1},
        "global": {"measures": [{"id": "m0", "_x": {"viritura": {"senzaMisura": true}}}]},
        "parts": [part("a"), part("b")],
        "layouts": [{"id": "L", "content": [{"type": "staff", "id": "s", "sources": [{"part": "a"}]}]}],
        "scores": [{"name": "Score", "layout": "L", "pages": [{"systems": [{
            "measure": "m0", "staffChanges": [{
                "staff": "s", "start": {"measure": "m0", "position": {"fraction": [0, 1]}},
                "end": {"measure": "m0", "position": {"fraction": [1, 1]}}, "sources": [{"part": "b"}]
            }]
        }]}]}]
    });
    let score = parse_mnx(&document.to_string()).unwrap();
    let dl = layout_with_mnx_scores(&score, &default_config(), 0);
    let ids: Vec<_> = dl.commands.iter().zip(&dl.element_ids).filter_map(|(command, id)| {
        matches!(command, RenderCommand::DrawGlyph { codepoint, .. } if *codepoint == smufl::NOTEHEAD_WHOLE)
            .then_some(id.as_deref()).flatten()
    }).collect();
    assert_eq!(ids, ["p1/m0/s0/b-0/n0", "p0/m0/s0/a-1/n0"]);
}

#[test]
fn staff_changes_preserve_artificial_breaks_but_end_at_authored_systems() {
    use serde_json::json;

    let measure = || {
        json!({"sequences": [{"content": [{
            "duration": {"base": "whole"}, "notes": [{"pitch": {"step": "C", "octave": 4}}]
        }]}]})
    };
    let parts: Vec<_> = ["a", "b"]
        .iter()
        .map(|id| {
            json!({
                "id": id, "measures": [measure(), measure(), measure()]
            })
        })
        .collect();
    let document = json!({
        "mnx": {"version": 1},
        "global": {"measures": [{"id": "m0", "time": {"count": 4, "unit": 4}}, {"id": "m1"}, {"id": "m2"}]},
        "parts": parts,
        "layouts": [{"id": "L", "content": [{"type": "staff", "id": "s", "sources": [{"part": "a"}]}]}],
        "scores": [{"name": "Score", "layout": "L", "_x": {"viritura": {
            "layoutBreaks": [{"measure": "m1", "kind": "system"}]
        }}, "pages": [{"systems": [
            {"measure": "m0", "staffChanges": [{
                "staff": "s", "start": {"measure": "m0", "position": {"fraction": [0, 1]}},
                "sources": [{"part": "b"}]
            }]},
            {"measure": "m2"}
        ]}]}]
    });
    let score = parse_mnx(&document.to_string()).unwrap();
    let dl = layout_with_mnx_scores(&score, &default_config(), 0);
    let sources: Vec<_> = dl
        .measure_bounds
        .iter()
        .map(|bounds| (bounds.index, bounds.system_index, bounds.part_index))
        .collect();
    assert_eq!(sources, [(0, 0, 1), (1, 1, 1), (2, 2, 0)]);

    let horizon = layout_with_mnx_scores(&score, &LayoutConfig::default(), 0);
    let sources: Vec<_> = horizon
        .measure_bounds
        .iter()
        .map(|bounds| (bounds.index, bounds.system_index, bounds.part_index))
        .collect();
    assert_eq!(sources, [(0, 0, 1), (1, 0, 1), (2, 0, 0)]);
}

#[test]
fn authored_systems_use_only_their_own_page_and_score_layouts() {
    use serde_json::json;

    let measure = || {
        json!({"sequences": [{"content": [{
            "duration": {"base": "whole"}, "notes": [{"pitch": {"step": "C", "octave": 4}}]
        }]}]})
    };
    let parts: Vec<_> = ["a", "b", "c"]
        .iter()
        .map(|id| {
            json!({
                "id": id, "measures": [measure(), measure(), measure(), measure()]
            })
        })
        .collect();
    let layouts: Vec<_> = ["a", "b", "c"]
        .iter()
        .map(|id| {
            json!({
                "id": id, "content": [{"type": "staff", "sources": [{"part": id}]}]
            })
        })
        .collect();
    let document = json!({
        "mnx": {"version": 1},
        "global": {"measures": [
            {"id": "m0", "time": {"count": 4, "unit": 4}}, {"id": "m1"}, {"id": "m2"}, {"id": "m3"}
        ]},
        "parts": parts, "layouts": layouts,
        "scores": [{"name": "Score", "layout": "a", "pages": [
            {"layout": "b", "systems": [{"measure": "m0", "layout": "c"}, {"measure": "m1"}]},
            {"systems": [{"measure": "m2"}, {"measure": "m3", "layout": "c"}]}
        ]}]
    });
    let score = parse_mnx(&document.to_string()).unwrap();
    let dl = layout_with_mnx_scores(&score, &default_config(), 0);
    assert_eq!(
        dl.measure_bounds
            .iter()
            .map(|bounds| bounds.part_index)
            .collect::<Vec<_>>(),
        [2, 1, 0, 2]
    );
}

#[test]
fn test_condensed_auto_has_noteheads() {
    let score = load_condensing_test();
    let config = default_config();
    let dl = layout_with_mnx_scores(&score, &config, 3);
    let nh = count_noteheads(&dl);
    // m0 (Unison): 4 noteheads (merged unison), m1 (Divisi): 2+4=6, m2 (Amalg): 4+4=8, m3: 0
    assert!(
        nh >= 14,
        "Auto condensing should have at least 14 noteheads, got {}",
        nh
    );
}

#[test]
fn incompatible_staff_local_meters_render_on_distinct_staves_with_their_own_timing() {
    let mut score = load_condensing_test();
    let config = default_config();
    score.parts[0].measures[0].staff_meters = Some(vec![StaffMeterChange::Set {
        staff: 1,
        meter: StaffMeter {
            count: 6,
            unit: 8,
            beat_structure: None,
        },
        synchronization: StaffMeterSynchronization::FitMeasure,
    }]);
    score.scores[3].layout = Some(score.layouts[3].id.clone());
    score.scores[3].pages.clear();

    let mut cache = LayoutCache::new();
    cache.set_range_scope(crate::layout::cache::RangeScope {
        scoped_resolve: true,
        ..Default::default()
    });
    let with_local_meter = layout_with_mnx_scores_cached(&score, &config, 3, Some(&mut cache));
    let glyphs: Vec<(u32, f64)> = with_local_meter
        .commands
        .iter()
        .filter_map(|command| match command {
            RenderCommand::DrawGlyph { codepoint, y, .. } => Some((*codepoint, *y)),
            _ => None,
        })
        .collect();
    let six_y = glyphs
        .iter()
        .find_map(|(codepoint, y)| (*codepoint == smufl::TIME_SIG_6).then_some(*y))
        .expect("the local 6/8 signature must be retained");
    let eight_y = glyphs
        .iter()
        .find_map(|(codepoint, y)| (*codepoint == smufl::TIME_SIG_8).then_some(*y))
        .expect("the local 6/8 signature denominator must be retained");
    assert!(
        (six_y - eight_y).abs() > 1.0,
        "6/8 numerator and denominator must occupy one staff's stacked signature"
    );
    assert_eq!(
        cache.resolved_staff_count(),
        2,
        "incompatible source meters must produce separate layout staves"
    );
    let local_meter = cache
        .resolved_staff_meter(0, 0)
        .expect("the first source retains its local meter");
    assert_eq!(local_meter.time_signature.count, 6);
    assert_eq!(local_meter.time_signature.unit, 8);
    assert_eq!(
        local_meter.ratio_to_global,
        crate::model::staff_meter::Fraction::new(4, 3),
        "the local source must retain its fitMeasure timing ratio"
    );
    assert!(cache.resolved_staff_meter(1, 0).is_none());
    for part_index in 0..2 {
        let bounds: Vec<_> = with_local_meter
            .measure_bounds
            .iter()
            .filter(|bounds| bounds.staff_index == part_index)
            .collect();
        assert!(!bounds.is_empty());
        assert!(bounds.iter().all(|bounds| {
            bounds.part_index == part_index && bounds.source_part_indices.is_empty()
        }));
    }
}

#[test]
fn cached_setup_tracks_condensed_staff_meter_topology() {
    use super::test_helpers::{
        assert_cached_mnx_matches_fresh, set_classified_measure_edit, setup_cache_with_scoped_reuse,
    };
    use crate::layout::cache::DirtyRegion;
    use std::sync::Arc;

    for page_width in [None, Some(360.0)] {
        for classified in [false, true] {
            let mut score = load_condensing_test();
            score.scores[3].layout = Some(score.layouts[3].id.clone());
            score.scores[3].pages.clear();
            score.scores[0] = score.scores[3].clone();
            let config = LayoutConfig {
                page_width,
                horizon_chunk_width: page_width.is_none().then_some(200.0),
                ..LayoutConfig::default()
            };
            let mut cache = setup_cache_with_scoped_reuse();
            assert_cached_mnx_matches_fresh(&score, &config, &mut cache);

            for (measure, split) in [(0, true), (0, false), (2, true), (2, false)] {
                let timeline = cache.instrument_timeline().unwrap();
                let previous = score.parts[0].measures[measure].clone();
                score.parts[0].measures[measure].staff_meters = split.then(|| {
                    vec![StaffMeterChange::Set {
                        staff: 1,
                        meter: StaffMeter {
                            count: 6,
                            unit: 8,
                            beat_structure: None,
                        },
                        synchronization: StaffMeterSynchronization::FitMeasure,
                    }]
                });
                if classified {
                    let changes =
                        set_classified_measure_edit(&mut cache, &score, 0, measure, &previous);
                    assert!(changes.staff_topology);
                } else {
                    cache.set_pending_dirty_region(Some(DirtyRegion::local_part_measures(
                        measure,
                        measure,
                        vec![true, false],
                    )));
                }
                assert_cached_mnx_matches_fresh(&score, &config, &mut cache);
                if classified {
                    assert!(Arc::ptr_eq(
                        &timeline,
                        &cache.instrument_timeline().unwrap()
                    ));
                }
                assert_eq!(cache.resolved_staff_count(), if split { 2 } else { 1 });
                if classified {
                    assert!(
                        cache.last_meter_state_measures() > 0,
                        "a staff-meter change must rebuild the setup's meter states"
                    );
                }

                // Later note edits must not reuse staves cached before the
                // topology change. The second one finds the staff's meter
                // states already retained by the setup.
                let note_measure = 1;
                for repeat in 0..2 {
                    let previous = score.parts[1].measures[note_measure].clone();
                    let note = score.parts[1].measures[note_measure].sequences[0]
                        .content
                        .iter_mut()
                        .find_map(|content| match content {
                            crate::model::SequenceContent::Event(event) => {
                                event.notes.as_mut().and_then(|notes| notes.first_mut())
                            }
                            _ => None,
                        })
                        .expect("condensing fixture has a note in every bar");
                    note.pitch.octave += if repeat == 0 { 1 } else { -1 };
                    if classified {
                        set_classified_measure_edit(&mut cache, &score, 1, note_measure, &previous);
                    } else {
                        cache.set_pending_dirty_region(Some(DirtyRegion::local_part_measures(
                            note_measure,
                            note_measure,
                            vec![false, true],
                        )));
                    }
                    assert_cached_mnx_matches_fresh(&score, &config, &mut cache);
                    if classified && repeat == 1 {
                        assert_eq!(
                            cache.last_meter_state_measures(),
                            0,
                            "note edits must reuse the setup's staff meter states"
                        );
                    }
                }
            }
        }
    }
}

#[test]
fn manual_divisi_with_incompatible_staff_meters_uses_distinct_layout_staves() {
    let mut score = load_condensing_test();
    let config = default_config();
    score.parts[0].measures[0].staff_meters = Some(vec![StaffMeterChange::Set {
        staff: 1,
        meter: StaffMeter {
            count: 6,
            unit: 8,
            beat_structure: None,
        },
        synchronization: StaffMeterSynchronization::FitMeasure,
    }]);

    let display_list = layout_with_mnx_scores(&score, &config, 1);
    let time_signature_y = |codepoint| {
        display_list
            .commands
            .iter()
            .find_map(|command| match command {
                RenderCommand::DrawGlyph {
                    codepoint: actual,
                    y,
                    ..
                } if *actual == codepoint => Some(*y),
                _ => None,
            })
    };
    let local_y = time_signature_y(smufl::TIME_SIG_6)
        .expect("the first manual-divisi source retains its local 6/8 signature");
    let global_y = time_signature_y(smufl::TIME_SIG_4)
        .expect("the second manual-divisi source retains the global 4/4 signature");
    assert!(
        (local_y - global_y).abs() > 4.0 * config.sp,
        "incompatible manual-divisi meters must render on distinct layout staves"
    );
}

#[test]
fn identical_staff_local_meters_remain_condensable_and_render_the_common_signature() {
    let mut score = load_condensing_test();
    for part in &mut score.parts {
        part.measures[0].staff_meters = Some(vec![StaffMeterChange::Set {
            staff: 1,
            meter: StaffMeter {
                count: 6,
                unit: 8,
                beat_structure: None,
            },
            synchronization: StaffMeterSynchronization::FitMeasure,
        }]);
    }

    let display_list = layout_with_mnx_scores(&score, &default_config(), 3);
    let glyphs: Vec<u32> = display_list
        .commands
        .iter()
        .filter_map(|command| match command {
            RenderCommand::DrawGlyph { codepoint, .. } => Some(*codepoint),
            _ => None,
        })
        .collect();
    assert!(glyphs.contains(&smufl::TIME_SIG_6));
    assert!(glyphs.contains(&smufl::TIME_SIG_8));
}

#[test]
fn test_condensed_amalgamate_shares_fermatas() {
    let mut value: serde_json::Value = serde_json::from_str(include_str!(
        "../../../../../mnx/fixtures/notation/condensing-test.mnx"
    ))
    .unwrap();
    for part in value["parts"].as_array_mut().expect("parts") {
        for event in part["measures"][2]["sequences"][0]["content"]
            .as_array_mut()
            .expect("events")
        {
            event["fermata"] = serde_json::json!({"symbol": "square"});
        }
    }
    let score = parse_mnx(&serde_json::to_string(&value).unwrap()).unwrap();
    let dl = layout_with_mnx_scores(&score, &default_config(), 3);

    assert_eq!(
        count_fermatas(&dl),
        4,
        "each amalgamated onset should render one shared fermata"
    );
}

#[test]
fn test_beethoven_condensed_opening_shares_rest_fermatas() {
    let json = include_str!("../../../../../mnx/scores/beethoven-symphony-5-movement-1.mnx");
    let score = parse_mnx(json).unwrap();
    let dl = layout_with_mnx_scores(&score, &default_config(), 0);

    assert_eq!(
        count_measure_fermatas(&dl, 1),
        12,
        "each condensed staff should render one shared opening fermata"
    );
}

#[test]
fn test_condensed_auto_produces_player_labels() {
    let score = load_condensing_test();
    let config = default_config();
    let dl = layout_with_mnx_scores(&score, &config, 3);
    let labels = find_text_labels(&dl);
    // Should contain "a 2" label for measure 0 (identical notes)
    assert!(
        labels.iter().any(|l| l == "a 2"),
        "Auto condensing should produce 'a 2' label, found: {:?}",
        labels
    );
    assert!(!dl
        .commands
        .iter()
        .any(|cmd| matches!(cmd, RenderCommand::EraseRect { .. })));
}

#[test]
fn shared_staff_instrument_label_erases_the_barline_behind_it() {
    use serde_json::json;

    let note = json!({"duration":{"base":"whole"},"notes":[{"pitch":{"step":"C","octave":4}}]});
    let whole = json!({"sequences":[{"content":[note]}]});
    let rest = json!({"sequences":[]});
    let late_entry = json!({"sequences":[{"content":[
        {"duration":{"base":"half","dots":1},"rest":{}},
        {"duration":{"base":"quarter"},"notes":[{"pitch":{"step":"C","octave":4}}]}
    ]}]});
    let mut document = json!({
        "mnx":{"version":1},
        "global":{"measures":[{"id":"m1","time":{"count":4,"unit":4}},{"id":"m2"}]},
        "parts":[
            {"id":"ob","name":"Oboe","measures":[whole,whole]},
            {"id":"cl","name":"Clarinet in B♭","measures":[late_entry,rest],
             "transposition":{"interval":{"staffDistance":1,"halfSteps":2}}},
            {"id":"bcl","name":"Bass Clarinet","measures":[rest,whole],
             "transposition":{"interval":{"staffDistance":8,"halfSteps":14}}}
        ],
        "layouts":[{"id":"grouped","content":[{"type":"group","symbol":"bracket","content":[
            {"type":"staff","sources":[{"part":"ob"}]},
            {"type":"staff","label":"Clarinets","sources":[{"part":"cl"},{"part":"bcl"}]}
        ]}]}],
        "scores":[{"name":"Score","layout":"grouped","useWritten":true}]
    });
    for page_width in [None, Some(300.0)] {
        if page_width.is_some() {
            document["scores"][0]["pages"] = json!([{"systems":[{"measure":"m1"}]}]);
        }
        let score = parse_mnx(&document.to_string()).unwrap();
        let config = LayoutConfig {
            sp: 5.0,
            page_width,
            ..LayoutConfig::default()
        };
        let dl = layout_with_mnx_scores(&score, &config, 0);
        let text_index = dl.commands.iter().position(|cmd| {
            matches!(cmd, RenderCommand::DrawText { text, .. } if text == "Clarinet in B♭")
        }).expect("missing instrument label");
        let (mask_index, bounds) = dl
            .commands
            .iter()
            .enumerate()
            .find_map(|(index, cmd)| match cmd {
                RenderCommand::EraseRect { x, y, w, h }
                    if dl.element_ids[index] == dl.element_ids[text_index] =>
                {
                    Some((index, BoundingBox::new(*x, *y, *w, *h)))
                }
                _ => None,
            })
            .expect("instrument label must erase its background");
        assert!(mask_index < text_index, "the mask must not erase the label");
        let barlines = dl
            .commands
            .iter()
            .enumerate()
            .filter(|(index, _)| dl.element_ids[*index].as_deref() == Some("m1/barline"));
        if page_width.is_none() {
            assert!(
                barlines.clone().any(|(_, cmd)| matches!(cmd,
                    RenderCommand::DrawLine { x1, y1, y2, .. } if
                        *x1 > bounds.x && *x1 < bounds.x + bounds.width
                        && y1.min(*y2) < bounds.y + bounds.height && y1.max(*y2) > bounds.y
                )),
                "the Horizon fixture must actually cross the barline"
            );
        }
        assert!(barlines.into_iter().all(|(index, _)| index < mask_index));
    }
}

#[test]
fn shared_staff_uses_the_sounding_instruments_written_context() {
    use crate::model::ClefSign;
    use serde_json::json;

    let note = |id| {
        json!({"sequences":[{"content":[
            {"id":id,"duration":{"base":"whole"},"notes":[{"pitch":{"step":"C","octave":4}}]}
        ]}]})
    };
    let rest = json!({"sequences":[{"content":[{"duration":{"base":"whole"},"rest":{}}]}]});
    let mut bass_rest = rest.clone();
    bass_rest["clefs"] = json!([{"clef":{"sign":"F","staffPosition":2}}]);
    let mut annotated_rest = rest.clone();
    annotated_rest["text"] = json!([{"placement":"above","text":[{"text":"Cue"}]}]);
    let mut document = json!({
        "mnx":{"version":1},
        "global":{"measures":[{"id":"m1","key":{"fifths":0},"time":{"count":4,"unit":4}},
            {"id":"m2"},{"id":"m3"},{"id":"m4"},{"id":"m5"}]},
        "parts":[
            {"id":"fl","name":"Flute","shortName":"Fl.","measures":[note("fl-in"),rest,rest,rest,note("fl-back")]},
            {"id":"bcl","name":"Bass Clarinet",
             "transposition":{"interval":{"staffDistance":8,"halfSteps":14}},
             "measures":[bass_rest,note("bcl-in"),annotated_rest,note("bcl-back"),rest]}
        ],
        "layouts":[{"id":"shared","content":[{
            "type":"staff","label":"Winds","sources":[{"part":"fl"},{"part":"bcl"}]
        }]}],
        "scores":[{"name":"Score","layout":"shared"}]
    });
    for (authored, width) in [(false, None), (false, Some(1200.0)), (true, Some(1200.0))] {
        if authored {
            document["scores"][0]["pages"] = json!([{"systems":[{"measure":"m1"}]}]);
        } else {
            document["scores"][0]
                .as_object_mut()
                .unwrap()
                .remove("pages");
        }
        let config = LayoutConfig {
            page_width: width,
            ..LayoutConfig::default()
        };
        let mut render = |written| {
            document["scores"][0]["useWritten"] = json!(written);
            let score = parse_mnx(&document.to_string()).unwrap();
            layout_with_mnx_scores(&score, &config, 0)
        };
        let concert = render(false);
        let written = render(true);
        let labels = find_text_labels(&written);
        let entries = labels
            .iter()
            .filter(|label| matches!(label.as_str(), "Fl." | "Bass Clarinet"))
            .map(String::as_str)
            .collect::<Vec<_>>();
        assert_eq!(entries, ["Fl.", "Bass Clarinet", "Fl."], "{labels:?}");
        assert!(labels.iter().any(|label| label == "Cue"), "{labels:?}");
        assert!(!labels.iter().any(|label| label == "1." || label == "2."));
        let bounds = |dl: &DisplayList, index| {
            let bounds = dl
                .measure_bounds
                .iter()
                .filter(|b| b.index == index && !b.ghost_staff)
                .collect::<Vec<_>>();
            assert_eq!(bounds.len(), 1);
            (bounds[0].y, bounds[0].height, bounds[0].clef_sign)
        };
        assert_eq!(bounds(&written, 1).2, Some(ClefSign::F));
        assert_eq!(bounds(&written, 3).2, Some(ClefSign::F));
        assert_eq!(bounds(&written, 4).2, Some(ClefSign::G));
        let head = |dl: &DisplayList, measure, id: &str| {
            let (top, height, _) = bounds(dl, measure);
            dl.commands
                .iter()
                .zip(&dl.element_ids)
                .find_map(|(command, tag)| match command {
                    RenderCommand::DrawGlyph { y, codepoint, .. }
                        if smufl::is_notehead(*codepoint)
                            && tag.as_ref().is_some_and(|tag| tag.contains(id)) =>
                    {
                        Some((y - top) / (height / 8.0))
                    }
                    _ => None,
                })
                .unwrap()
        };
        for (index, id, shift) in [
            (0, "fl-in", 0.0),
            (1, "bcl-in", 8.0),
            (3, "bcl-back", 8.0),
            (4, "fl-back", 0.0),
        ] {
            assert!(
                (head(&concert, index, id) - head(&written, index, id) - shift).abs() < 0.01,
                "written note displacement for {id}, authored={authored}, width={width:?}"
            );
        }
        let count = |codepoint| {
            written.commands.iter().filter(|command| {
            matches!(command, RenderCommand::DrawGlyph { codepoint: glyph, .. } if *glyph == codepoint)
        }).count()
        };
        assert_eq!(count(smufl::ACCIDENTAL_SHARP), 2);
        assert_eq!(count(smufl::ACCIDENTAL_NATURAL), 2);

        // An overlapping edit cannot leave both parts on the first source's written staff.
        let before = parse_mnx(&document.to_string()).unwrap();
        let mut cache = LayoutCache::new();
        layout_with_mnx_scores_cached(&before, &config, 0, Some(&mut cache));
        let mut overlap = document.clone();
        overlap["parts"][0]["measures"][1] = note("fl-overlap");
        let overlap = parse_mnx(&overlap.to_string()).unwrap();
        let mut changes = crate::layout::cache::ScorePatchChanges::default();
        changes.include_part_measure(
            &before.parts[0].measures[1],
            &overlap.parts[0].measures[1],
            1,
            &overlap.global.measures,
        );
        cache.set_pending_classified_dirty_region(
            crate::layout::cache::DirtyRegion::local_part_measures(1, 1, vec![true, false]),
            changes,
        );
        let split = layout_with_mnx_scores_cached(&overlap, &config, 0, Some(&mut cache));
        assert_eq!(
            split.to_binary(),
            layout_with_mnx_scores(&overlap, &config, 0).to_binary()
        );
        assert_eq!(
            split
                .measure_bounds
                .iter()
                .filter(|b| b.index == 1 && !b.ghost_staff)
                .count(),
            2
        );
    }
}

#[test]
fn condensed_player_labels_follow_the_first_sounding_note() {
    use serde_json::json;

    let note = |base| json!({"duration":{"base":base},"notes":[{"pitch":{"step":"C","octave":5}}]});
    for (count, unit, content, entry_beat, silent_duration) in [
        (4, 4, json!([note("whole")]), 0.0, json!({"base":"whole"})),
        (
            4,
            4,
            json!([{"duration":{"base":"quarter"},"rest":{}}, note("half"),
                {"duration":{"base":"quarter"},"rest":{}}]),
            1.0,
            json!({"base":"whole"}),
        ),
        (
            3,
            8,
            json!([{"duration":{"base":"eighth"},"rest":{}}, note("quarter")]),
            0.5,
            json!({"base":"quarter","dots":1}),
        ),
        (
            1,
            4,
            json!([{
                "type":"tuplet",
                "inner":{"multiple":3,"duration":{"base":"eighth"}},
                "outer":{"multiple":2,"duration":{"base":"eighth"}},
                "content":[{"duration":{"base":"eighth"},"rest":{}}, note("eighth"), note("eighth")]
            }]),
            1.0 / 3.0,
            json!({"base":"quarter"}),
        ),
    ] {
        for (playing, expected) in [(0, "1."), (1, "2."), (2, "a 2")] {
            for authored in [false, true] {
                let measures = |source| {
                    if playing == source || playing == 2 {
                        json!([{"sequences":[{"content":content}]}])
                    } else {
                        json!([{"sequences":[{"content":[{"duration":silent_duration,"rest":{}}]}]}])
                    }
                };
                let mut document = json!({
                    "mnx":{"version":1},
                    "global":{"measures":[{"id":"m1","time":{"count":count,"unit":unit}}]},
                    "parts":[
                        {"id":"fl1","name":"Flute","measures":measures(0)},
                        {"id":"fl2","name":"Flute","measures":measures(1)}
                    ],
                    "layouts":[{"id":"condensed","content":[{
                        "type":"staff","sources":[{"part":"fl1"},{"part":"fl2"}]
                    }]}],
                    "scores":[{"name":"Condensed","layout":"condensed"}]
                });
                if authored {
                    document["scores"][0]["pages"] = json!([{"systems":[{"measure":"m1"}]}]);
                }
                let score = parse_mnx(&document.to_string()).unwrap();
                let config = default_config();
                let mut cache = LayoutCache::new();
                for display in [
                    layout_with_mnx_scores(&score, &config, 0),
                    layout_with_mnx_scores_cached(&score, &config, 0, Some(&mut cache)),
                    layout_with_mnx_scores_cached(&score, &config, 0, Some(&mut cache)),
                ] {
                    let labels: Vec<_> = display
                        .commands
                        .iter()
                        .filter_map(|command| match command {
                            RenderCommand::DrawText { x, text, .. } if text == expected => Some(*x),
                            _ => None,
                        })
                        .collect();
                    assert_eq!(labels.len(), 1, "{expected}, authored={authored}");
                    let first_note_x = display
                        .commands
                        .iter()
                        .filter_map(|command| match command {
                            RenderCommand::DrawGlyph { x, codepoint, .. }
                                if smufl::is_notehead(*codepoint) =>
                            {
                                Some(*x)
                            }
                            _ => None,
                        })
                        .min_by(f64::total_cmp)
                        .expect("first sounding note");
                    assert!(
                        (labels[0] - first_note_x).abs() < 0.01,
                        "{expected}, authored={authored}, entry={entry_beat}: label x={} \
                         must match first note x={first_note_x}",
                        labels[0]
                    );
                    assert!(display.measure_bounds[0]
                        .beat_anchors
                        .iter()
                        .any(|(beat, x)| (beat - entry_beat).abs() < 1e-6
                            && (x - first_note_x).abs() < 0.01));
                }
            }
        }
    }
}

#[test]
fn test_condensing_player_label_clears_actual_notehead_ink() {
    let mut value: serde_json::Value = serde_json::from_str(include_str!(
        "../../../../../mnx/fixtures/notation/condensing-test.mnx"
    ))
    .unwrap();
    let parts = value["parts"].as_array_mut().expect("parts");
    for part in parts {
        part["measures"][0]["sequences"][0]["content"] = serde_json::json!([{
            "duration": {"base": "whole"},
            "notes": [{"pitch": {"step": "C", "octave": 6}}]
        }]);
    }
    let score = parse_mnx(&serde_json::to_string(&value).unwrap()).unwrap();
    let config = default_config();
    let sp = config.sp;
    let dl = layout_with_mnx_scores(&score, &config, 3);
    let (label_x, label_bottom, label_width) = dl
        .commands
        .iter()
        .find_map(|command| match command {
            RenderCommand::DrawText {
                x, y, text, size, ..
            } if text == "a 2" => Some((
                *x,
                *y,
                crate::layout::text_styles::text_width(
                    text,
                    *size,
                    crate::layout::text_styles::FontFamily::Serif,
                    false,
                ),
            )),
            _ => None,
        })
        .expect("a 2 player label");
    let nearest_ink_top = dl
        .commands
        .iter()
        .filter_map(|command| match command {
            RenderCommand::DrawGlyph {
                x,
                y,
                codepoint,
                size,
                ..
            } if smufl::is_notehead(*codepoint) => {
                let scale = *size / 4.0;
                let (bbox_x, bbox_y, bbox_w, _) = smufl::glyph_bbox(*codepoint);
                let left = *x + bbox_x * scale;
                let right = left + bbox_w * scale;
                (right >= label_x && left <= label_x + label_width).then_some(*y + bbox_y * scale)
            }
            _ => None,
        })
        .min_by(f64::total_cmp)
        .expect("notehead ink below player label");

    assert!(
        label_bottom <= nearest_ink_top - 0.5 * sp + 0.01,
        "player-label bottom {label_bottom:.3} must clear nearest notehead ink top \
         {nearest_ink_top:.3} by at least 0.5sp"
    );
}

#[test]
fn test_condensed_auto_unison_uses_single_voice() {
    // m0 = Unison mode: identical notes → chord merge into single voice
    // m1 = Divisi: different rhythms → separate voices (more stems)
    // Compare stems: auto condensing m0 should behave like chord merge,
    // while m1 should behave like divisi.
    let score = load_condensing_test();
    let config = default_config();
    let dl_auto = layout_with_mnx_scores(&score, &config, 3);
    let dl_divisi = layout_with_mnx_scores(&score, &config, 1);
    let stems_auto = count_stems(&dl_auto, &config);
    let stems_divisi = count_stems(&dl_divisi, &config);

    // Auto should have fewer stems than full divisi because m0 merges into single voice
    assert!(
        stems_auto < stems_divisi,
        "Auto condensing ({}) should have fewer stems than full divisi ({})",
        stems_auto,
        stems_divisi
    );
}

#[test]
fn test_condensed_auto_all_scores_render() {
    let score = load_condensing_test();
    let config = default_config();
    for score_idx in 0..4 {
        let dl = layout_with_mnx_scores(&score, &config, score_idx);
        let nh = count_noteheads(&dl);
        assert!(
            nh > 0,
            "Score index {} should have noteheads, got 0",
            score_idx
        );
    }
}

#[test]
fn test_condensed_clarinet_label_includes_in() {
    // Beethoven 5 finale Condensed Score: Clarinets in B♭ should show "in B♭" on the label
    let json = include_str!("../../../../../mnx/scores/beethoven-5-finale.mnx");
    let score = parse_mnx(json).unwrap();
    let config = default_config();
    // Score index 1 = Condensed Score
    let dl = layout_with_mnx_scores(&score, &config, 1);
    let labels: Vec<String> = dl
        .commands
        .iter()
        .filter_map(|cmd| {
            if let RenderCommand::DrawText { text, .. } = cmd {
                if text.contains("in B") {
                    Some(text.clone())
                } else {
                    None
                }
            } else {
                None
            }
        })
        .collect();
    assert!(
        !labels.is_empty(),
        "Condensed score should have labels containing 'in B♭'"
    );
}

// ────── Two-column condensed label tests ──────

/// Helper: extract all DrawText commands with their x, y, and text content.
fn find_text_commands(dl: &DisplayList) -> Vec<(f64, f64, String)> {
    dl.commands
        .iter()
        .filter_map(|cmd| {
            if let RenderCommand::DrawText { x, y, text, .. } = cmd {
                Some((*x, *y, text.clone()))
            } else {
                None
            }
        })
        .collect()
}

#[test]
fn test_condensed_non_transposing_two_column_label() {
    // Non-transposing condensed staves (e.g. Bassoon 1,2) should render:
    //   - Name ("Bassoon") as a DrawText at one x position
    //   - Numbers ("1", "2") as separate DrawText commands at a different (rightward) x
    let json = include_str!("../../../../../mnx/scores/beethoven-5-finale.mnx");
    let score = parse_mnx(json).unwrap();
    let config = default_config();
    let dl = layout_with_mnx_scores(&score, &config, 1);
    let texts = find_text_commands(&dl);

    // Find "Bassoon" label and its number companions "1" and "2"
    let bassoon = texts.iter().find(|(_, _, t)| t == "Bassoon");
    assert!(
        bassoon.is_some(),
        "Should have a 'Bassoon' label. Labels found: {:?}",
        texts.iter().map(|(_, _, t)| t.as_str()).collect::<Vec<_>>()
    );

    let (bsn_x, bsn_y, _) = bassoon.unwrap();

    // Find number labels near the Bassoon label (within a few spatia vertically)
    let sp = config.sp;
    let nearby_nums: Vec<&(f64, f64, String)> = texts
        .iter()
        .filter(|(_, y, t)| (t == "1" || t == "2") && (y - bsn_y).abs() < 4.0 * sp)
        .collect();

    assert!(
        nearby_nums.len() >= 2,
        "Should have at least 2 number labels near Bassoon, got {}: {:?}",
        nearby_nums.len(),
        nearby_nums
    );

    // Numbers should be at a different x than the name (separate column)
    for (nx, _, nt) in &nearby_nums {
        assert!(
            (nx - bsn_x).abs() > 0.5 * sp,
            "Number '{}' (x={:.1}) should be in a different column than 'Bassoon' (x={:.1})",
            nt,
            nx,
            bsn_x
        );
    }
}

#[test]
fn test_condensed_non_transposing_numbers_vertically_centered() {
    // The numbers column should be vertically centered on the staff,
    // i.e. "1" and "2" should be equidistant from the name's y position.
    let json = include_str!("../../../../../mnx/scores/beethoven-5-finale.mnx");
    let score = parse_mnx(json).unwrap();
    let config = default_config();
    let dl = layout_with_mnx_scores(&score, &config, 1);
    let texts = find_text_commands(&dl);

    let bassoon = texts.iter().find(|(_, _, t)| t == "Bassoon");
    assert!(bassoon.is_some());
    let (_, bsn_y, _) = bassoon.unwrap();

    let sp = config.sp;
    let num1: Vec<&(f64, f64, String)> = texts
        .iter()
        .filter(|(_, y, t)| t == "1" && (y - bsn_y).abs() < 4.0 * sp)
        .collect();
    let num2: Vec<&(f64, f64, String)> = texts
        .iter()
        .filter(|(_, y, t)| t == "2" && (y - bsn_y).abs() < 4.0 * sp)
        .collect();

    assert!(!num1.is_empty(), "Should find '1' near Bassoon");
    assert!(!num2.is_empty(), "Should find '2' near Bassoon");

    let (_, y1, _) = num1[0];
    let (_, y2, _) = num2[0];
    let center = (y1 + y2) / 2.0;

    // The center of "1" and "2" should be close to the Bassoon label's y
    assert!(
        (center - bsn_y).abs() < 1.0 * sp,
        "Number center ({:.1}) should match Bassoon center ({:.1})",
        center,
        bsn_y
    );
}

#[test]
fn test_condensed_transposing_number_column() {
    // Standard engraving practice: a transposing condensed staff shows one
    // shared name ("Clarinet" / "in B♭") with the player numbers stacked in a
    // separate column to its right, exactly like non-transposing labels.
    let json = include_str!("../../../../../mnx/scores/beethoven-5-finale.mnx");
    let score = parse_mnx(json).unwrap();
    let config = default_config();
    let dl = layout_with_mnx_scores(&score, &config, 1);
    let texts = find_text_commands(&dl);
    let sp = config.sp;

    assert!(
        !texts
            .iter()
            .any(|(_, _, t)| t == "Clarinet 1" || t.ends_with("B\u{266d} 2")),
        "player numbers must not be merged into the name lines"
    );
    let (name_x, name_y, _) = texts
        .iter()
        .find(|(_, _, t)| t == "Clarinet")
        .expect("shared Clarinet name");
    let (trans_x, trans_y, _) = texts
        .iter()
        .find(|(_, y, t)| t == "in B\u{266d}" && (y - name_y).abs() < 4.0 * sp)
        .expect("transposition line under the shared name");
    assert!(
        (name_x - trans_x).abs() < 0.01,
        "name lines share one right edge"
    );

    let number = |label: &str| {
        texts
            .iter()
            .find(|(x, y, t)| t == label && *x > *name_x && (y - name_y).abs() < 4.0 * sp)
            .unwrap_or_else(|| panic!("number {label} beside the Clarinet name"))
    };
    let (x1, y1, _) = number("1");
    let (x2, y2, _) = number("2");
    assert!((x1 - x2).abs() < 0.01, "numbers form one column");
    assert!(
        x1 - name_x >= 0.5 * sp,
        "number column is separated from the name by a gutter"
    );
    let numbers_center = (y1 + y2) / 2.0;
    let name_center = (name_y + trans_y) / 2.0;
    assert!(
        (numbers_center - name_center).abs() < 0.5 * sp,
        "number column is centred on the name block"
    );
}

fn condensing_label_texts(display: &DisplayList) -> Vec<(String, String)> {
    display
        .commands
        .iter()
        .zip(&display.element_ids)
        .filter_map(|(command, id)| match (command, id.as_deref()) {
            (RenderCommand::DrawText { text, .. }, Some(id)) if id.contains("/expr-condlabel-") => {
                Some((id.to_string(), text.clone()))
            }
            _ => None,
        })
        .collect()
}

fn performer_condensing_document() -> serde_json::Value {
    use serde_json::json;
    let bar = |id, step| {
        json!({"sequences":[{"content":[
            {"id":id,"duration":{"base":"whole"},"notes":[{"pitch":{"step":step,"octave":5}}]}
        ]}]})
    };
    let rest = json!({"sequences":[{"content":[{"duration":{"base":"whole"},"rest":{}}]}]});
    json!({
        "mnx":{"version":1},
        "global":{"measures":[{"id":"m1","time":{"count":4,"unit":4}},{"id":"m2"},{"id":"m3"}]},
        "parts":[
            {"id":"a","name":"Flute","measures":[bar("a1","C"),rest.clone(),rest.clone()]},
            {"id":"b","name":"Flute","measures":[bar("b1","C"),bar("b2","D"),bar("b3","C")]},
            {"id":"alt","name":"Flute","measures":[rest,bar("alt2","E"),bar("alt3","C")]}
        ],
        "performers":[{"id":"player","parts":["a","alt"],"_x":{"viritura":{
            "showChangeLabel":false,"showAdvanceReminder":false
        }},"instrumentChanges":[
            {"location":{"measure":"m1","position":{"fraction":[0,1]}},"part":"a"},
            {"location":{"measure":"m2","position":{"fraction":[0,1]}},"part":"alt"}
        ]}],
        "layouts":[{"id":"L","content":[{"type":"staff","id":"s","sources":[
            {"part":"a"},{"part":"b"},{"part":"alt"}
        ]}]}],
        "scores":[{"name":"Condensed","layout":"L"}]
    })
}

#[test]
fn condensing_counts_performers_and_uses_the_active_parts_override() {
    use serde_json::json;
    let mut document = performer_condensing_document();
    document["parts"][0]["measures"][1]["_x"] = json!({"viritura":{"condensingOverride":"solo1"}});
    document["parts"][2]["measures"][1]["_x"] = json!({"viritura":{"condensingOverride":"solo2"}});
    document["parts"][1]["measures"][1]["_x"] = json!({"viritura":{"condensingOverride":"divisi"}});
    for authored in [false, true] {
        if authored {
            document["scores"][0]["pages"] = json!([{"systems":[{"measure":"m1"}]}]);
        }
        let score = parse_mnx(&document.to_string()).unwrap();
        let display = layout_with_mnx_scores(&score, &default_config(), 0);
        assert_eq!(
            condensing_label_texts(&display),
            [
                ("p0/m0/expr-condlabel-entry".into(), "a 2".into()),
                ("p1/m1/expr-condlabel-entry".into(), "2.".into()),
                ("p2/m2/expr-condlabel-entry".into(), "a 2".into()),
            ],
            "authored={authored}"
        );
        assert!(display
            .element_ids
            .iter()
            .flatten()
            .any(|id| id.contains("/b2/")));
        assert!(!display
            .element_ids
            .iter()
            .flatten()
            .any(|id| id.contains("/alt2/")));
    }
}

#[test]
fn condensing_keeps_the_other_players_number_when_the_first_has_no_measure() {
    let mut score = parse_mnx(&performer_condensing_document().to_string()).unwrap();
    score.parts[2].measures.truncate(2);
    let display = layout_with_mnx_scores(&score, &default_config(), 0);
    assert!(condensing_label_texts(&display)
        .contains(&("p1/m2/expr-condlabel-entry".into(), "2.".into())));
    assert!(display
        .element_ids
        .iter()
        .flatten()
        .any(|id| id.contains("/b3/")));
}

#[test]
fn condensing_restates_unison_when_the_players_change() {
    use serde_json::json;
    let mut document = performer_condensing_document();
    document.as_object_mut().unwrap().remove("performers");
    document["parts"][2]["measures"][0] = document["parts"][0]["measures"][0].clone();
    document["parts"][2]["measures"][0]["sequences"][0]["content"][0]["id"] = json!("alt1");
    for (part, prefix) in [(1, "b"), (2, "alt")] {
        document["parts"][part]["measures"][1]["sequences"][0]["content"] = json!((0..4)
            .map(
                |index| json!({"id":format!("{prefix}-q{index}"),"duration":{"base":"quarter"},
                "notes":[{"pitch":{"step":"C","octave":5}}]})
            )
            .collect::<Vec<_>>());
    }
    let score = parse_mnx(&document.to_string()).unwrap();
    let display = layout_with_mnx_scores(&score, &default_config(), 0);
    let labels = condensing_label_texts(&display);
    assert!(labels.contains(&("p0/m0/expr-condlabel-entry".into(), "a 3".into())));
    assert!(labels.contains(&("p1/m1/expr-condlabel-entry".into(), "2.3 a 2".into())));
    assert!(display
        .element_ids
        .iter()
        .flatten()
        .any(|id| id.contains("/b-q3/")));
}

#[test]
fn condensing_falls_back_to_player_grouping_in_a_separate_full_score_layout() {
    use serde_json::json;
    let mut document = performer_condensing_document();
    document.as_object_mut().unwrap().remove("performers");
    document["layouts"].as_array_mut().unwrap().push(json!({
        "id":"full","content":[
            {"type":"staff","sources":[{"part":"a"},{"part":"alt"}]},
            {"type":"staff","sources":[{"part":"b"}]}
        ]
    }));
    document["scores"]
        .as_array_mut()
        .unwrap()
        .insert(0, json!({"name":"Full Score","layout":"full"}));
    let mut score = parse_mnx(&document.to_string()).unwrap();
    score.parts[2].measures.truncate(2);
    let display = layout_with_mnx_scores(&score, &default_config(), 1);
    assert!(condensing_label_texts(&display)
        .contains(&("p1/m2/expr-condlabel-entry".into(), "2.".into())));
}

#[test]
fn condensing_preserves_simultaneous_parts_played_by_one_performer() {
    use serde_json::json;
    let mut document = performer_condensing_document();
    document["performers"][0]
        .as_object_mut()
        .unwrap()
        .remove("instrumentChanges");
    document["parts"][0]["measures"][1] = json!({"sequences":[{"content":[
        {"id":"a2","duration":{"base":"whole"},"notes":[{"pitch":{"step":"C","octave":5}}]}
    ]}]});
    let score = parse_mnx(&document.to_string()).unwrap();
    let display = layout_with_mnx_scores(&score, &default_config(), 0);
    let ids = display.element_ids.iter().flatten().collect::<Vec<_>>();
    for expected in ["/a2/", "/b2/", "/alt2/"] {
        assert!(
            ids.iter().any(|id| id.contains(expected)),
            "missing {expected}"
        );
    }
}

#[test]
fn condensing_tracks_the_same_player_through_a_mid_bar_staff_change() {
    use serde_json::json;
    let mut document = performer_condensing_document();
    let half = |id, step| json!({"id":id,"duration":{"base":"half"},"notes":[{"pitch":{"step":step,"octave":5}}]});
    let rest = json!({"duration":{"base":"half"},"rest":{}});
    document["parts"][0]["measures"][0]["sequences"][0]["content"] =
        json!([half("out", "G"), rest.clone()]);
    document["parts"][1]["measures"][0]["sequences"][0]["content"] =
        json!([rest.clone(), rest.clone()]);
    document["parts"][2]["measures"][0]["sequences"][0]["content"] = json!([rest, half("in", "C")]);
    let switch = json!({"measure":"m1","position":{"fraction":[1,2]}});
    document["performers"][0]["instrumentChanges"][1]["location"] = switch.clone();
    document["layouts"][0]["content"][0]["sources"] = json!([{"part":"a"},{"part":"b"}]);
    document["scores"][0]["pages"] = json!([{"systems":[{"measure":"m1","staffChanges":[{
        "staff":"s","start":switch,"sources":[{"part":"b"},{"part":"alt"}]
    }]}]}]);
    let score = parse_mnx(&document.to_string()).unwrap();
    let display = layout_with_mnx_scores(&score, &default_config(), 0);
    assert_eq!(
        condensing_label_texts(&display)
            .into_iter()
            .filter(|(id, _)| id.contains("/m0/"))
            .collect::<Vec<_>>(),
        [("p0/m0/expr-condlabel-entry".into(), "1.".into())]
    );
    assert!(display
        .element_ids
        .iter()
        .flatten()
        .any(|id| id.contains("p0/m0/s0/out/")));
    assert!(display
        .element_ids
        .iter()
        .flatten()
        .any(|id| id.contains("p2/m0/s0/in/")));
}

#[test]
fn generated_condensing_labels_take_part_measure_overrides() {
    use serde_json::json;

    let whole =
        |step| json!({"duration":{"base":"whole"},"notes":[{"pitch":{"step":step,"octave":5}}]});
    let half =
        |step| json!({"duration":{"base":"half"},"notes":[{"pitch":{"step":step,"octave":5}}]});
    let whole_rest = json!({"duration":{"base":"whole"},"rest":{}});
    let bar = |content: serde_json::Value| json!({"sequences":[{"content":content}]});
    let document = |labels: serde_json::Value, authored: bool| {
        let mut fl1 = vec![
            bar(json!([whole("C")])),
            bar(json!([whole_rest.clone()])),
            bar(json!([half("B"), half("E")])),
        ];
        let fl2 = vec![
            bar(json!([whole("C")])),
            bar(json!([whole("D")])),
            bar(json!([half("A"), half("E")])),
        ];
        for (measure, part, extension) in labels.as_array().unwrap().iter().map(|entry| {
            (
                entry[0].as_u64().unwrap() as usize,
                entry[1].as_u64().unwrap(),
                entry[2].clone(),
            )
        }) {
            assert_eq!(part, 0, "fixture overrides target fl1 or fl2 by measure");
            fl1[measure]["_x"] = json!({"viritura":{"condensingLabels":extension}});
        }
        let mut document = json!({
            "mnx":{"version":1},
            "global":{"measures":[{"id":"m1","time":{"count":4,"unit":4}},{"id":"m2"},{"id":"m3"}]},
            "parts":[
                {"id":"fl1","name":"Flute","measures":fl1},
                {"id":"fl2","name":"Flute","measures":fl2}
            ],
            "layouts":[{"id":"condensed","content":[{
                "type":"staff","sources":[{"part":"fl1"},{"part":"fl2"}]
            }]}],
            "scores":[{"name":"Condensed","layout":"condensed"}]
        });
        if authored {
            document["scores"][0]["pages"] = json!([{"systems":[{"measure":"m1"}]}]);
        }
        parse_mnx(&document.to_string()).unwrap()
    };
    let config = default_config();

    for authored in [false, true] {
        let generated = condensing_label_texts(&layout_with_mnx_scores(
            &document(json!([]), authored),
            &config,
            0,
        ));
        assert_eq!(
            generated,
            [
                ("p0/m0/expr-condlabel-entry".to_string(), "a 2".to_string()),
                ("p1/m1/expr-condlabel-entry".to_string(), "2.".to_string()),
                ("p0/m2/expr-condlabel-entry".to_string(), "+2".to_string()),
                ("p0/m2/expr-condlabel-unison".to_string(), "a 2".to_string()),
            ],
            "authored={authored}: labels carry stable owner-measure addresses"
        );

        let overridden = document(
            json!([
                [0, 0, [{"slot":"entry","text":"unis."}]],
                [2, 0, [{"slot":"unison","hidden":true}]]
            ]),
            authored,
        );
        let mut cache = LayoutCache::new();
        for display in [
            layout_with_mnx_scores(&overridden, &config, 0),
            layout_with_mnx_scores_cached(&overridden, &config, 0, Some(&mut cache)),
        ] {
            assert_eq!(
                condensing_label_texts(&display),
                [
                    (
                        "p0/m0/expr-condlabel-entry".to_string(),
                        "unis.".to_string()
                    ),
                    ("p1/m1/expr-condlabel-entry".to_string(), "2.".to_string()),
                    ("p0/m2/expr-condlabel-entry".to_string(), "+2".to_string()),
                ],
                "authored={authored}: text replaces and hidden removes the generated label"
            );
        }
    }
}

#[test]
fn condensing_label_overrides_reject_repeated_slots() {
    let document = serde_json::json!({
        "mnx":{"version":1},
        "global":{"measures":[{"time":{"count":4,"unit":4}}]},
        "parts":[{"measures":[{"sequences":[],"_x":{"viritura":{"condensingLabels":[
            {"slot":"entry","text":"a 2"},
            {"slot":"entry","hidden":true}
        ]}}}]}]
    });
    let error = parse_mnx(&document.to_string()).unwrap_err().to_string();
    assert!(error.contains("appears more than once"), "{error}");
}

// ────── Trevi low-brass regressions ──────

#[test]
fn trevi_octave_triplet_preserves_both_players_on_one_beam() {
    let score = parse_mnx(include_str!(
        "../../../../../mnx/fixtures/notation/trevi-low-brass.mnx"
    ))
    .unwrap();
    let dl = layout_with_mnx_scores(&score, &LayoutConfig::default(), 1);
    for event in 4..=6 {
        for part in 2..=3 {
            assert!(
                dl.element_shapes.iter().any(|shape| {
                    shape.kind == ElementKind::Notehead
                        && shape.element_id == format!("p{part}/m18/s0/e{event}/n0")
                }),
                "source {part} must keep its notehead in triplet event {event}"
            );
        }
    }
    assert!(dl.selection_groups.iter().any(|group| {
        group.element_id.starts_with("p2/m18/beam")
            && (4..=6).all(|event| {
                (2..=3).all(|part| {
                    group
                        .member_ids
                        .contains(&format!("p{part}/m18/s0/e{event}"))
                })
            })
    }));
    let triplets: std::collections::HashSet<_> = dl
        .element_shapes
        .iter()
        .filter(|shape| {
            shape.kind == ElementKind::Tuplet && shape.element_id.starts_with("p2/m18/")
        })
        .map(|shape| &shape.element_id)
        .collect();
    assert_eq!(triplets.len(), 1, "the shared triplet is marked once");
    assert!(
        !dl.element_shapes.iter().any(|shape| {
            shape.kind == ElementKind::Notehead
                && (0..=3).any(|event| shape.element_id == format!("p3/m18/s0/e{event}/n0"))
        }),
        "the opening unison still has only one notehead per event"
    );
}

#[test]
fn trevi_bass_trombone_and_tuba_share_the_marcato_octaves() {
    let score = parse_mnx(include_str!(
        "../../../../../mnx/fixtures/notation/trevi-low-brass.mnx"
    ))
    .unwrap();
    let dl = layout_with_mnx_scores(&score, &LayoutConfig::default(), 1);
    for measure in [30, 34] {
        let beams: Vec<_> = dl
            .selection_groups
            .iter()
            .filter(|group| group.element_id.starts_with(&format!("p2/m{measure}/beam")))
            .collect();
        assert_eq!(beams.len(), 1, "the repeated octave figure shares one beam");
        for part in 2..=3 {
            assert!(beams[0]
                .member_ids
                .contains(&format!("p{part}/m{measure}/s0/e1")));
            assert!(dl.element_shapes.iter().any(|shape| {
                shape.kind == ElementKind::Notehead
                    && shape.element_id == format!("p{part}/m{measure}/s0/e0/n0")
            }));
        }
    }
}

#[test]
fn trevi_bass_trombone_joins_tuba_on_one_beam_on_beat_three() {
    let score = parse_mnx(include_str!(
        "../../../../../mnx/fixtures/notation/trevi-low-brass.mnx"
    ))
    .unwrap();
    let dl = layout_with_mnx_scores(&score, &LayoutConfig::default(), 1);
    let beams: Vec<_> = dl
        .selection_groups
        .iter()
        .filter(|group| group.element_id.starts_with("p2/m36/beam"))
        .collect();
    assert_eq!(beams.len(), 1, "beat 3 uses one beam for both players");
    for part in 2..=3 {
        for event in 2..=3 {
            assert!(beams[0]
                .member_ids
                .contains(&format!("p{part}/m36/s0/e{event}")));
            assert!(dl.element_shapes.iter().any(|shape| {
                shape.kind == ElementKind::Notehead
                    && shape.element_id == format!("p{part}/m36/s0/e{event}/n0")
            }));
        }
    }
    for event in 0..=1 {
        assert!(dl.element_shapes.iter().any(|shape| {
            shape.kind == ElementKind::Rest
                && shape.element_id == format!("p2/m36/s0/__auto_m36_v0_e{event}")
        }));
        assert!(dl.element_shapes.iter().any(|shape| {
            shape.kind == ElementKind::Notehead
                && shape.element_id == format!("p3/m36/s0/__auto_m36_v0_e{event}/n0")
        }));
    }
}

#[test]
fn trevi_condensed_tuba_keeps_its_quarter_rest_in_the_third_displayed_bar() {
    let score = parse_mnx(include_str!(
        "../../../../../mnx/fixtures/notation/trevi-low-brass.mnx"
    ))
    .unwrap();
    let dl = layout_with_mnx_scores(&score, &LayoutConfig::default(), 1);
    let tuba_rest = dl
        .commands
        .iter()
        .zip(&dl.element_ids)
        .find_map(|(command, id)| match command {
            RenderCommand::DrawGlyph { codepoint, .. }
                if *codepoint == smufl::REST_QUARTER
                    && id.as_deref() == Some("p3/m2/s0/__auto_m2_v0_e3") =>
            {
                command.bbox()
            }
            _ => None,
        })
        .expect("Tuba's beat-3 quarter rest must be drawn on the condensed staff");
    let bass_trombone_note = dl
        .element_shapes
        .iter()
        .find(|shape| {
            shape.kind == ElementKind::Notehead && shape.element_id == "p2/m2/s0/__auto_m2_v0_e3/n0"
        })
        .and_then(|shape| shape.bbox(&dl.commands))
        .expect("Bass Trombone's beat-3 quarter note must be drawn");
    assert!(tuba_rest.y > bass_trombone_note.y + bass_trombone_note.height);
}

#[test]
fn trevi_trombones_keep_the_unison_until_beat_three_before_rehearsal_13() {
    let score = parse_mnx(include_str!(
        "../../../../../mnx/fixtures/notation/trevi-low-brass.mnx"
    ))
    .unwrap();
    let dl = layout_with_mnx_scores(&score, &LayoutConfig::default(), 1);
    let noteheads = |part, first, last| {
        dl.element_shapes
            .iter()
            .filter(|shape| {
                shape.kind == ElementKind::Notehead
                    && (first..=last).any(|event| {
                        shape
                            .element_id
                            .starts_with(&format!("p{part}/m26/s0/__auto_m26_v0_e{event}/"))
                    })
            })
            .count()
    };
    assert_eq!(noteheads(0, 0, 4), 5, "one voice through the triplet");
    assert_eq!(noteheads(1, 0, 4), 0, "no doubled opening");
    assert!(noteheads(0, 5, 5) > 0, "Trombone 1 has its beat-3 eighth");
    assert_eq!(noteheads(1, 6, 7), 2, "Trombone 2 keeps its sixteenths");
    assert!(
        dl.selection_groups.iter().any(|group| {
            group.element_id.starts_with("p0/m26/beam")
                && group
                    .member_ids
                    .iter()
                    .any(|id| id == "p1/m26/s0/__auto_m26_v0_e5")
                && group.member_ids.iter().all(|id| id.starts_with("p1/"))
        }),
        "Trombone 2 starts its own beam on beat 3"
    );
    assert_eq!(
        dl.element_shapes
            .iter()
            .filter(|shape| {
                shape.kind == ElementKind::Tuplet
                    && shape.element_id.contains("/m26/s0/tuplet")
                    && (shape.element_id.starts_with("p0/") || shape.element_id.starts_with("p1/"))
            })
            .map(|shape| &shape.element_id)
            .collect::<std::collections::HashSet<_>>()
            .len(),
        1,
        "only one triplet marking"
    );
    assert!(
        dl.element_shapes.iter().any(|shape| {
            shape.kind == ElementKind::Tie && shape.element_id.ends_with("/trombone-1-31-1")
        }),
        "the common opening retains its incoming tie"
    );
}

#[test]
fn trevi_bass_trombone_and_tuba_share_beat_one_before_rehearsal_13() {
    let score = parse_mnx(include_str!(
        "../../../../../mnx/fixtures/notation/trevi-low-brass.mnx"
    ))
    .unwrap();
    let dl = layout_with_mnx_scores(&score, &LayoutConfig::default(), 1);
    let on_beat_one = |part, group: &crate::render::SelectionGroup| {
        group.member_ids.iter().any(|id| {
            id == &format!("p{part}/m26/s0/__auto_m26_v0_e0")
                || id == &format!("p{part}/m26/s0/__auto_m26_v0_e1")
        })
    };
    let beams: Vec<_> = dl
        .selection_groups
        .iter()
        .filter(|group| {
            group.element_id.starts_with("p2/m26/beam")
                && (on_beat_one(2, group) || on_beat_one(3, group))
        })
        .collect();
    assert_eq!(beams.len(), 1, "both players use the same opening beam");
    assert!(
        dl.element_shapes.iter().any(|shape| {
            shape.kind == ElementKind::Notehead
                && shape.element_id == "p3/m26/s0/__auto_m26_v0_e4/n0"
        }),
        "the Tuba's diverging triplet still addresses its original note"
    );
    for (part, target) in [(0, "trombone-1-31-1"), (2, "trombone-3-31-1")] {
        assert!(
            dl.element_shapes.iter().any(|shape| {
                shape.kind == ElementKind::Tie && shape.element_id.ends_with(target)
            }),
            "the shared opening retains its incoming tie"
        );
        assert!(
            !dl.element_shapes.iter().any(|shape| {
                shape.kind == ElementKind::Accidental
                    && shape
                        .element_id
                        .starts_with(&format!("p{part}/m26/s0/__auto_m26_v0_e0/"))
            }),
            "the tied F does not repeat the natural sign"
        );
    }
}

/// The editor assigns an ID to every event and note when it opens a file.
#[test]
fn trevi_condensing_ignores_editor_assigned_ids() {
    fn assign_ids(value: &mut serde_json::Value, next: &mut usize) {
        match value {
            serde_json::Value::Object(map) => {
                let kind = map.get("type").and_then(|kind| kind.as_str());
                if (kind == Some("event") || map.contains_key("pitch")) && !map.contains_key("id") {
                    *next += 1;
                    map.insert("id".into(), format!("editor-{next}").into());
                }
                map.values_mut().for_each(|child| assign_ids(child, next));
            }
            serde_json::Value::Array(items) => {
                items.iter_mut().for_each(|child| assign_ids(child, next))
            }
            _ => {}
        }
    }
    let mut document: serde_json::Value = serde_json::from_str(include_str!(
        "../../../../../mnx/fixtures/notation/trevi-low-brass.mnx"
    ))
    .unwrap();
    assign_ids(&mut document["parts"], &mut 0);
    let score = parse_mnx(&document.to_string()).unwrap();
    let dl = layout_with_mnx_scores(&score, &LayoutConfig::default(), 1);
    let shapes = |kind: ElementKind, measure: usize, parts: &[usize]| {
        dl.element_shapes
            .iter()
            .filter(|shape| {
                shape.kind == kind
                    && parts.iter().any(|part| {
                        shape
                            .element_id
                            .starts_with(&format!("p{part}/m{measure}/"))
                    })
            })
            .map(|shape| shape.element_id.clone())
            .collect::<std::collections::HashSet<_>>()
    };
    let beams = |prefix: &str| {
        dl.selection_groups
            .iter()
            .filter(|group| group.element_id.starts_with(prefix))
            .count()
    };
    // Before rehearsal 13: one shared voice until beat 3.
    assert_eq!(shapes(ElementKind::Tuplet, 26, &[0, 1]).len(), 1);
    assert_eq!(shapes(ElementKind::Articulation, 26, &[1]).len(), 1);
    // The Bass Trombone's late entry joins the Tuba's beam.
    assert_eq!(beams("p2/m36/beam"), 1);
}

fn condensed_pair_document(
    first: &[serde_json::Value],
    second: &[serde_json::Value],
    explicit_sources: bool,
) -> crate::model::Score {
    use serde_json::json;
    let measures = |all: &[serde_json::Value]| all.to_vec();
    let globals: Vec<_> = (0..first.len())
        .map(|index| {
            if index == 0 {
                json!({"id":"m0","time":{"count":3,"unit":4}})
            } else {
                json!({"id":format!("m{index}")})
            }
        })
        .collect();
    let mut staves = vec![json!({"type":"staff","sources":[{"part":"a"},{"part":"b"}]})];
    if explicit_sources {
        staves.push(json!({"type":"staff","sources":[{"part":"a"}]}));
        staves.push(json!({"type":"staff","sources":[{"part":"b"}]}));
    }
    let document = json!({
        "mnx":{"version":1},
        "global":{"measures":globals},
        "parts":[
            {"id":"a","measures":measures(first)},
            {"id":"b","measures":measures(second)}
        ],
        "layouts":[{"id":"condensed","content":staves}],
        "scores":[{"name":"Condensed","layout":"condensed",
            "pages":[{"systems":[{"measure":"m0","layout":"condensed"}]}]}]
    });
    parse_mnx(&document.to_string()).unwrap()
}

fn note_event(step: &str, octave: i32, alter: i32, base: &str, dots: u32) -> serde_json::Value {
    serde_json::json!({
        "type":"event",
        "duration":{"base":base,"dots":dots},
        "notes":[{"pitch":{"step":step,"octave":octave,"alter":alter}}]
    })
}

fn dynamic_glyphs(dl: &DisplayList) -> Vec<(f64, f64)> {
    dl.commands
        .iter()
        .filter_map(|command| match command {
            RenderCommand::DrawGlyph {
                x, y, codepoint, ..
            } if (0xE520..0xE540).contains(codepoint) => Some((*x, *y)),
            _ => None,
        })
        .collect()
}

fn rest_event(base: &str) -> serde_json::Value {
    serde_json::json!({"type":"event","duration":{"base":base},"rest":{}})
}

#[test]
fn condensed_crossing_keeps_player_stems_split() {
    let bar = |step| {
        serde_json::json!({"sequences":[{"content":[
            note_event(step, 4, 0, "half", 1)
        ]}]})
    };
    for (second, expected) in [("C", 1), ("E", 2), ("D", 1)] {
        let score = condensed_pair_document(&[bar("D")], &[bar(second)], false);
        let dl = layout_with_mnx_scores(&score, &default_config(), 0);
        let stems: Vec<_> = dl
            .element_shapes
            .iter()
            .filter(|shape| shape.kind == ElementKind::Stem)
            .collect();
        assert_eq!(stems.len(), expected, "player 1 on D, player 2 on {second}");
        if expected == 2 {
            for (player, up) in [("p0/", true), ("p1/", false)] {
                let note = dl
                    .element_shapes
                    .iter()
                    .find(|shape| {
                        shape.kind == ElementKind::Notehead && shape.element_id.starts_with(player)
                    })
                    .and_then(|shape| shape.bbox(&dl.commands))
                    .unwrap();
                assert!(
                    stems.iter().any(|shape| {
                        shape.bbox(&dl.commands).is_some_and(|stem| {
                            let (note_edge, stem_end) = if up {
                                (note.x + note.width, stem.y + stem.height)
                            } else {
                                (note.x, stem.y)
                            };
                            (stem.x - note_edge).abs() < note.width * 0.3
                                && (stem_end - note.y).abs() < note.height
                        })
                    }),
                    "{player} must keep its own {} stem",
                    if up { "up" } else { "down" }
                );
            }
        }
    }
}

#[test]
fn condensed_split_bar_marks_the_new_opening_solo_player() {
    let bar = |notes: Vec<serde_json::Value>| serde_json::json!({"sequences":[{"content":notes}]});
    let score = condensed_pair_document(
        &[
            bar(vec![rest_event("quarter"), rest_event("half")]),
            bar(vec![
                note_event("D", 4, 0, "quarter", 0),
                note_event("C", 4, 0, "half", 0),
            ]),
        ],
        &[
            bar(vec![note_event("C", 4, 0, "half", 1)]),
            bar(vec![
                rest_event("quarter"),
                note_event("E", 4, 0, "half", 0),
            ]),
        ],
        false,
    );
    let dl = layout_with_mnx_scores(&score, &default_config(), 0);
    let labels = condensing_label_texts(&dl);
    for (id, number) in [
        ("p1/m0/expr-condlabel-entry", "2."),
        ("p0/m1/expr-condlabel-entry", "1."),
    ] {
        assert!(
            labels
                .iter()
                .any(|(actual_id, text)| actual_id == id && text == number),
            "{labels:?}"
        );
    }
}

/// Bar 34 of the Trevi excerpt: an auto-beamed dotted rhythm over a tuba
/// eighth and rest. Both sources use unnamed events, so their generated IDs
/// must stay distinct, and the lower voice's rest must stay clear of the
/// upper voice's beamed group.
#[test]
fn condensed_lower_voice_rest_clears_upper_beamed_group() {
    use serde_json::json;
    let upper = json!({"clefs":[{"clef":{"sign":"F","staffPosition":2}}],"sequences":[{"content":[
        note_event("F", 2, 1, "eighth", 1),
        note_event("G", 2, 1, "16th", 0),
        note_event("F", 2, 1, "quarter", 0),
        note_event("C", 3, 1, "quarter", 0)
    ]}]});
    let lower = json!({"clefs":[{"clef":{"sign":"F","staffPosition":2}}],"sequences":[{"content":[
        note_event("F", 1, 1, "eighth", 0),
        rest_event("eighth"),
        note_event("F", 1, 1, "quarter", 0),
        note_event("C", 2, 1, "quarter", 0)
    ]}]});
    let score = condensed_pair_document(&[upper], &[lower], false);
    let config = default_config();
    let dl = layout_with_mnx_scores(&score, &config, 0);
    let rest = dl
        .commands
        .iter()
        .find(|command| {
            matches!(command, RenderCommand::DrawGlyph { codepoint, .. }
                if *codepoint == smufl::REST_8TH)
        })
        .and_then(RenderCommand::bbox)
        .expect("the tuba rest is visible");
    let stem_w = config.stem_width * config.sp;
    let crossing_stems: Vec<_> = dl
        .commands
        .iter()
        .filter_map(|command| match command {
            RenderCommand::DrawLine {
                x1,
                x2,
                y1,
                y2,
                width,
                ..
            } if (x1 - x2).abs() < 0.01
                && (y1 - y2).abs() > 1.0
                && (*width - stem_w).abs() < 0.5 =>
            {
                Some((*x1, y1.min(*y2), y1.max(*y2)))
            }
            _ => None,
        })
        .filter(|&(_, top, bottom)| top < rest.y + rest.height && bottom > rest.y)
        .collect();
    let left = crossing_stems.iter().any(|&(x, _, _)| x < rest.x);
    let right = crossing_stems
        .iter()
        .any(|&(x, _, _)| x > rest.x + rest.width && x < rest.x + 5.0 * config.sp);
    assert!(
        !(left && right),
        "rest {rest:?} sits between beamed stems {crossing_stems:?}"
    );
}

#[test]
fn condensed_divisi_merges_identical_source_dynamics() {
    use serde_json::json;
    let measure = |notes: Vec<serde_json::Value>| {
        json!({
            "dynamics":[{"type":"immediate","value":"fff","position":{"fraction":[0,1]}}],
            "sequences":[{"content":notes}]
        })
    };
    let score = condensed_pair_document(
        &[measure(vec![note_event("C", 4, 0, "half", 1)])],
        &[measure(vec![
            note_event("A", 3, 0, "quarter", 0),
            note_event("G", 3, 0, "half", 0),
        ])],
        false,
    );
    let dl = layout_with_mnx_scores(&score, &default_config(), 0);
    let glyphs = dynamic_glyphs(&dl);
    let first_x = glyphs.first().expect("fff is drawn").0;
    assert_eq!(
        glyphs
            .iter()
            .filter(|(x, _)| (x - first_x).abs() < 0.01)
            .count(),
        1,
        "one fff for both players: {glyphs:?}"
    );
}

#[test]
fn condensed_and_source_staff_dynamics_keep_their_own_lanes() {
    use serde_json::json;
    let measure = |step: &str| {
        json!({
            "dynamics":[{"type":"immediate","value":"fff","position":{"fraction":[0,1]}}],
            "sequences":[{"content":[note_event(step, 4, 0, "half", 1)]}]
        })
    };
    let score = condensed_pair_document(&[measure("C")], &[measure("A")], true);
    let dl = layout_with_mnx_scores(&score, &default_config(), 0);
    let glyphs = dynamic_glyphs(&dl);
    for (index, (x, y)) in glyphs.iter().enumerate() {
        for (other_x, other_y) in &glyphs[index + 1..] {
            assert!(
                (x - other_x).abs() > 0.01 || (y - other_y).abs() > 1.0,
                "two dynamics are stacked at ({x}, {y}): {glyphs:?}"
            );
        }
    }
}

#[test]
fn explicit_system_unison_continuing_over_barline_keeps_one_a2() {
    use serde_json::json;
    let first = vec![
        json!({"sequences":[{"content":[
            note_event("C", 4, 0, "quarter", 0),
            note_event("D", 4, 0, "half", 0)
        ]}]}),
        json!({"sequences":[{"content":[note_event("D", 4, 0, "half", 1)]}]}),
    ];
    let second = vec![
        json!({"sequences":[{"content":[
            note_event("A", 3, 0, "quarter", 0),
            note_event("D", 4, 0, "half", 0)
        ]}]}),
        json!({"sequences":[{"content":[note_event("D", 4, 0, "half", 1)]}]}),
    ];
    let score = condensed_pair_document(&first, &second, true);
    let labels = find_text_labels(&layout_with_mnx_scores(&score, &default_config(), 0));
    assert_eq!(
        labels
            .iter()
            .filter(|label| label.as_str() == "a 2")
            .count(),
        1,
        "{labels:?}"
    );
}

#[test]
fn trevi_mid_bar_unison_labels_align_with_their_notes_in_three_four() {
    let score = parse_mnx(include_str!(
        "../../../../../mnx/fixtures/notation/trevi-low-brass.mnx"
    ))
    .unwrap();
    let dl = layout_with_mnx_scores(&score, &LayoutConfig::default(), 1);
    for (label, note) in [
        ("p0/m8/expr-condlabel-unison", "p0/m8/s0/e1/n0"),
        ("p0/m19/expr-condlabel-unison", "p0/m19/s0/e1/n0"),
        ("p2/m24/expr-condlabel-unison", "p2/m24/s0/e3/n0"),
    ] {
        let label_x = dl
            .commands
            .iter()
            .zip(&dl.element_ids)
            .find_map(|(command, id)| match command {
                RenderCommand::DrawText { x, .. } if id.as_deref() == Some(label) => Some(*x),
                _ => None,
            })
            .unwrap_or_else(|| panic!("{label} must be drawn"));
        let note_x = dl
            .element_shapes
            .iter()
            .find(|shape| shape.kind == ElementKind::Notehead && shape.element_id == note)
            .and_then(|shape| shape.bbox(&dl.commands))
            .unwrap_or_else(|| panic!("{note} must be drawn"))
            .x;
        assert!(
            (label_x - note_x).abs() < 1.0,
            "{label} at {label_x} must start at its note {note_x}"
        );
    }
}

#[test]
fn trevi_second_trombone_solo_and_rejoin_are_written_as_one_voice() {
    let mut score = parse_mnx(include_str!(
        "../../../../../mnx/fixtures/notation/trevi-low-brass.mnx"
    ))
    .unwrap();
    for measure in [2, 3, 16] {
        score.parts[0].measures[measure].condensing_override = None;
    }
    let dl = layout_with_mnx_scores(&score, &LayoutConfig::default(), 1);
    let labels: Vec<_> = dl
        .commands
        .iter()
        .zip(&dl.element_ids)
        .filter_map(|(command, id)| match (command, id) {
            (RenderCommand::DrawText { text, .. }, Some(id))
                if id.contains("/expr-condlabel-")
                    && (id.contains("/m2/") || id.contains("/m3/")) =>
            {
                Some((id.clone(), text.clone()))
            }

            _ => None,
        })
        .collect();
    assert_eq!(
        labels,
        [
            ("p0/m2/expr-condlabel-unison".to_string(), "a 2".to_string()),
            ("p1/m2/expr-condlabel-entry".to_string(), "2.".to_string()),
            ("p0/m3/expr-condlabel-unison".to_string(), "a 2".to_string()),
        ]
    );
    assert!(
        !dl.element_shapes.iter().any(|shape| {
            matches!(shape.kind, ElementKind::Notehead | ElementKind::Rest)
                && (shape.element_id.starts_with("p0/m2/")
                    || shape.element_id.starts_with("p0/m3/"))
        }),
        "the first trombone's rests and doubled notes are implied by the labels"
    );
}

#[test]
fn trevi_stemmed_solo_keeps_shared_stems_and_unison_labels() {
    let score = parse_mnx(include_str!(
        "../../../../../mnx/fixtures/notation/trevi-low-brass.mnx"
    ))
    .unwrap();
    let dl = layout_with_mnx_scores(&score, &LayoutConfig::default(), 1);
    for (measure, note_count, solos, unison_labels, upper_rests) in [
        (2, 4, &[3][..], 1, 1),
        (3, 2, &[0][..], 1, 2),
        (16, 2, &[0, 1][..], 0, 1),
    ] {
        let prefixes = [format!("p0/m{measure}/"), format!("p1/m{measure}/")];
        let on_staff = |id: &str| prefixes.iter().any(|prefix| id.starts_with(prefix));
        let rests = dl
            .element_shapes
            .iter()
            .filter(|shape| {
                shape.kind == ElementKind::Rest && shape.element_id.starts_with(&prefixes[0])
            })
            .count();
        assert_eq!(rests, upper_rests, "Trombone 1 rests in measure {measure}");
        let noteheads: Vec<_> = dl
            .element_shapes
            .iter()
            .filter(|shape| shape.kind == ElementKind::Notehead && on_staff(&shape.element_id))
            .filter_map(|shape| shape.bbox(&dl.commands))
            .collect();
        assert_eq!(
            noteheads.len(),
            note_count,
            "noteheads in measure {measure}"
        );

        let labels: Vec<_> = dl
            .commands
            .iter()
            .zip(&dl.element_ids)
            .filter_map(|(command, id)| match (command, id) {
                (RenderCommand::DrawText { text, .. }, Some(id))
                    if on_staff(id) && id.contains("/expr-condlabel-") =>
                {
                    Some(text.as_str())
                }
                _ => None,
            })
            .collect();
        assert_eq!(
            labels,
            vec!["a 2"; unison_labels],
            "labels in measure {measure}"
        );

        for &index in solos {
            let note = &noteheads[index];
            assert!(
                dl.element_shapes.iter().any(|shape| {
                    shape.kind == ElementKind::Stem
                        && shape.bbox(&dl.commands).is_some_and(|stem| {
                            (stem.x - note.x).abs() < note.width * 0.3
                                && (stem.y - note.y).abs() < note.height
                                && stem.height > note.height * 2.0
                        })
                }),
                "note {index} in measure {measure} must have a down-stem"
            );
        }
    }
}
