// wasm-bindgen generates code containing `unsafe` blocks; allow at crate root.
#![allow(unsafe_code)]

use std::sync::atomic::{AtomicBool, Ordering};
use viritura_engine::layout::cache::{DirtyRegion, LayoutCache, RangeScope, ScorePatchChanges};
use viritura_engine::layout::{
    compute_key_signature_positions as compute_engine_key_signature_positions,
    compute_key_signature_positions_for_clef as compute_engine_key_signature_positions_for_clef,
    compute_note_preview as compute_engine_note_preview,
    compute_slur_preview as compute_engine_slur_preview, layout_full_score,
    layout_full_score_cached, layout_score, layout_score_cached, layout_with_mnx_scores,
    layout_with_mnx_scores_cached, LayoutConfig, NotePreviewInput, SlurPreviewInput,
};
use viritura_engine::model::{ClefSign, PartMeasure, Score, SequenceContent};
use viritura_engine::parse::parse_mnx;
use viritura_engine::promote::{promote_global_measure_json, promote_part_measure_json};
use viritura_engine::reconcile::{reconcile_score, reconcile_score_range};
use viritura_engine::render::svg::{
    display_list_to_svg_pages, display_score_as_svg_excerpt, SvgExcerptOptions, SvgExportConfig,
};
use viritura_engine::render::DisplayList;
use viritura_engine::validator::validate_multimeasure_rest_ranges;
use wasm_bindgen::prelude::*;

#[cfg(any(target_arch = "wasm32", test))]
mod heap_growth;
mod patch_cache;

#[cfg(test)]
mod clef_paste_tests;
#[cfg(test)]
mod harp_pedal_patch_tests;

/// Recursively collect slur target event ids and tie target note ids referenced
/// by events in `content` (descending into tuplet/tremolo/grace containers).
fn collect_connector_targets(content: &[SequenceContent], out: &mut Vec<String>) {
    fn collect_event_targets(event: &viritura_engine::model::Event, out: &mut Vec<String>) {
        if let Some(slurs) = &event.slurs {
            out.extend(slurs.iter().map(|slur| slur.target.clone()));
        }
        for note in event.notes() {
            for tie in note.ties.as_deref().unwrap_or_default() {
                if let Some(target) = &tie.target {
                    out.push(target.clone());
                }
            }
        }
    }

    for item in content {
        match item {
            SequenceContent::Event(event) => collect_event_targets(event, out),
            SequenceContent::Tuplet(tuplet) => collect_connector_targets(&tuplet.content, out),
            SequenceContent::MultiNoteTremolo(t) => {
                for event in &t.content {
                    collect_event_targets(event, out);
                }
            }
            SequenceContent::Grace(grace) => {
                for event in &grace.content {
                    collect_event_targets(event, out);
                }
            }
            SequenceContent::Space(_) | SequenceContent::Other(_) => {}
        }
    }
}

fn include_measure(start: &mut Option<usize>, end: &mut Option<usize>, index: usize) {
    *start = Some(start.map_or(index, |s| s.min(index)));
    *end = Some(end.map_or(index, |e| e.max(index)));
}

/// Replaces one part measure from a patch and widens the dirty range to every
/// measure whose layout depends on it.
fn replace_part_measure(
    measures: &mut [PartMeasure],
    (pi, mi): (usize, usize),
    pm_json: &serde_json::Value,
    global_measure_indices: &[(String, usize)],
    global_measures: &[viritura_engine::model::GlobalMeasure],
    score_changes: &mut ScorePatchChanges,
    (changed_start, changed_end): (&mut Option<usize>, &mut Option<usize>),
) -> Result<(), JsValue> {
    let repeat_span = |measure: &PartMeasure| {
        measure
            .measure_repeat
            .as_ref()
            .map_or(1, |repeat| repeat.number.max(1)) as usize
    };
    // A slur or tie target may live in a different measure. Collect both old
    // and new targets so adding, retargeting, or removing a connector
    // refreshes both endpoint measures.
    let mut connector_target_ids: Vec<String> = Vec::new();
    for seq in &measures[mi].sequences {
        collect_connector_targets(&seq.content, &mut connector_target_ids);
    }
    let pm = promote_part_measure_json(pm_json).map_err(|e| {
        JsValue::from_str(&format!("Part {} measure {} parse error: {}", pi, mi, e))
    })?;
    for seq in &pm.sequences {
        collect_connector_targets(&seq.content, &mut connector_target_ids);
    }
    let staff_spanner_end_indices =
        staff_spanner_dependency_indices(&measures[mi], &pm, global_measure_indices);
    let repeat_end =
        (mi + repeat_span(&measures[mi]).max(repeat_span(&pm)) - 1).min(measures.len() - 1);
    let harp_pedals_changed = measures[mi].harp_pedals != pm.harp_pedals;
    score_changes.include_part_measure(&measures[mi], &pm, mi, global_measures);
    measures[mi] = pm;

    include_measure(changed_start, changed_end, mi);
    include_measure(changed_start, changed_end, repeat_end);
    if let Some(next) = harp_pedals_changed
        .then(|| next_harp_pedal_measure(measures, mi))
        .flatten()
    {
        include_measure(changed_start, changed_end, next);
    }
    for target_mi in staff_spanner_end_indices {
        include_measure(changed_start, changed_end, target_mi);
    }
    for target_id in &connector_target_ids {
        if let Some(target_mi) = find_connector_target_measure_index(measures, target_id) {
            include_measure(changed_start, changed_end, target_mi);
        }
    }
    Ok(())
}

/// A "changes" pedal marking is printed relative to the preceding setting, so
/// editing one setting must re-render the next measure that carries one.
fn next_harp_pedal_measure(measures: &[PartMeasure], after: usize) -> Option<usize> {
    measures[after + 1..]
        .iter()
        .position(|measure| measure.harp_pedals.as_ref().is_some_and(|s| !s.is_empty()))
        .map(|offset| after + 1 + offset)
}

/// Find the index of the measure containing a connector target event or note.
fn find_connector_target_measure_index(measures: &[PartMeasure], target_id: &str) -> Option<usize> {
    fn event_has_id(event: &viritura_engine::model::Event, target_id: &str) -> bool {
        event.id.as_deref() == Some(target_id)
            || event
                .notes()
                .iter()
                .any(|note| note.id.as_deref() == Some(target_id))
    }

    fn content_has_id(content: &[SequenceContent], target_id: &str) -> bool {
        content.iter().any(|item| match item {
            SequenceContent::Event(event) => event_has_id(event, target_id),
            SequenceContent::Tuplet(tuplet) => content_has_id(&tuplet.content, target_id),
            SequenceContent::MultiNoteTremolo(t) => {
                t.content.iter().any(|event| event_has_id(event, target_id))
            }
            SequenceContent::Grace(g) => {
                g.content.iter().any(|event| event_has_id(event, target_id))
            }
            SequenceContent::Space(_) | SequenceContent::Other(_) => false,
        })
    }
    measures.iter().position(|m| {
        m.sequences
            .iter()
            .any(|seq| content_has_id(&seq.content, target_id))
    })
}

fn collect_staff_spanner_end_measure_indices(
    measure: &PartMeasure,
    global_measure_indices: &[(String, usize)],
    out: &mut Vec<usize>,
) {
    let mut collect = |measure_id: &str| {
        if let Some((_, index)) = global_measure_indices
            .iter()
            .find(|(id, _)| id == measure_id)
        {
            out.push(*index);
        }
    };
    for ottava in measure.ottavas.iter().flatten() {
        collect(&ottava.end.measure);
    }
    for pedal in measure.pedals.iter().flatten() {
        collect(&pedal.end.measure);
    }
}

fn staff_spanner_dependency_indices(
    old_measure: &PartMeasure,
    new_measure: &PartMeasure,
    global_measure_indices: &[(String, usize)],
) -> Vec<usize> {
    let mut indices = Vec::new();
    collect_staff_spanner_end_measure_indices(old_measure, global_measure_indices, &mut indices);
    collect_staff_spanner_end_measure_indices(new_measure, global_measure_indices, &mut indices);
    indices
}

#[cfg(test)]
mod connector_dirty_range_tests {
    use super::*;

    fn two_measure_score_with_cross_measure_slur() -> Score {
        let json = r#"{
            "mnx": {"version": 1},
            "global": {"measures": [{"time": {"count": 4, "unit": 4}}, {}]},
            "parts": [{"measures": [
                {"sequences": [{"content": [
                    {"duration": {"base": "whole"}, "id": "ev-src",
                     "slurs": [{"target": "ev-tgt"}],
                     "notes": [{"pitch": {"step": "C", "octave": 4}}]}
                ]}]},
                {"sequences": [{"content": [
                    {"duration": {"base": "whole"}, "id": "ev-tgt",
                     "notes": [{"pitch": {"step": "D", "octave": 4}}]}
                ]}]}
            ]}]
        }"#;
        parse_mnx(json).expect("parse")
    }

    #[test]
    fn collect_connector_targets_finds_cross_measure_slur_target() {
        let score = two_measure_score_with_cross_measure_slur();
        let mut ids = Vec::new();
        for seq in &score.parts[0].measures[0].sequences {
            collect_connector_targets(&seq.content, &mut ids);
        }
        assert_eq!(ids, vec!["ev-tgt".to_string()]);
    }

    #[test]
    fn collect_connector_targets_finds_cross_measure_tie_target() {
        let score = parse_mnx(
            r#"{
                "mnx": {"version": 1},
                "global": {"measures": [{"time": {"count": 4, "unit": 4}}, {}]},
                "parts": [{"measures": [
                    {"sequences": [{"content": [{
                        "duration": {"base": "whole"},
                        "notes": [{
                            "id": "source-note",
                            "pitch": {"step": "C", "octave": 4},
                            "ties": [{"target": "target-note"}]
                        }]
                    }]}]},
                    {"sequences": [{"content": [{
                        "duration": {"base": "whole"},
                        "notes": [{"id": "target-note", "pitch": {"step": "C", "octave": 4}}]
                    }]}]}
                ]}]
            }"#,
        )
        .expect("parse");
        let mut ids = Vec::new();
        for sequence in &score.parts[0].measures[0].sequences {
            collect_connector_targets(&sequence.content, &mut ids);
        }
        assert_eq!(ids, vec!["target-note".to_string()]);
        assert_eq!(
            find_connector_target_measure_index(&score.parts[0].measures, "target-note"),
            Some(1)
        );
    }

    #[test]
    fn find_connector_target_measure_index_locates_event_in_later_measure() {
        let score = two_measure_score_with_cross_measure_slur();
        let idx = find_connector_target_measure_index(&score.parts[0].measures, "ev-tgt");
        assert_eq!(idx, Some(1));
    }

    #[test]
    fn find_connector_target_measure_index_returns_none_for_unknown_id() {
        let score = two_measure_score_with_cross_measure_slur();
        let idx = find_connector_target_measure_index(&score.parts[0].measures, "nonexistent");
        assert_eq!(idx, None);
    }

    #[test]
    fn collect_staff_spanner_ends_finds_ottava_and_pedal_targets() {
        let score = parse_mnx(
            r#"{
                "mnx": {"version": 1},
                "global": {"measures": [
                    {"id": "m1", "time": {"count": 4, "unit": 4}},
                    {"id": "m2"},
                    {"id": "m3"}
                ]},
                "parts": [{"measures": [
                    {
                        "ottavas": [{
                            "value": -1,
                            "position": {"fraction": [0, 1]},
                            "end": {"measure": "m3", "position": {"fraction": [1, 1]}}
                        }],
                        "_x": {"viritura": {"pedals": [{
                            "type": "sustain",
                            "position": {"fraction": [0, 1]},
                            "end": {"measure": "m2", "position": {"fraction": [1, 1]}}
                        }]}},
                        "sequences": [{"content": [{"duration": {"base": "whole"}, "rest": {}}]}]
                    },
                    {"sequences": [{"content": [{"duration": {"base": "whole"}, "rest": {}}]}]},
                    {"sequences": [{"content": [{"duration": {"base": "whole"}, "rest": {}}]}]}
                ]}]
            }"#,
        )
        .expect("parse");
        let indices = vec![
            ("m1".to_string(), 0),
            ("m2".to_string(), 1),
            ("m3".to_string(), 2),
        ];
        let mut ends = Vec::new();
        collect_staff_spanner_end_measure_indices(&score.parts[0].measures[0], &indices, &mut ends);
        ends.sort_unstable();
        assert_eq!(ends, vec![1, 2]);
    }

    #[test]
    fn source_only_patch_renders_three_measure_slur_immediately() {
        let json = r#"{
            "mnx": {"version": 1},
            "global": {"measures": [
                {"time": {"count": 4, "unit": 4}}, {}, {}, {}
            ]},
            "parts": [{"id": "P1", "name": "Flute", "measures": [
                {"sequences": [{"content": [{"id": "source", "duration": {"base": "whole"}, "notes": [{"pitch": {"step": "C", "octave": 4}}]}]}]},
                {"sequences": [{"content": [{"id": "middle-1", "duration": {"base": "whole"}, "notes": [{"pitch": {"step": "D", "octave": 4}}]}]}]},
                {"sequences": [{"content": [{"id": "middle-2", "duration": {"base": "whole"}, "notes": [{"pitch": {"step": "E", "octave": 4}}]}]}]},
                {"sequences": [{"content": [{"id": "target", "duration": {"base": "whole"}, "notes": [{"pitch": {"step": "F", "octave": 4}}]}]}]}
            ]}],
            "layouts": [{"id": "full", "content": [{"type": "staff", "sources": [{"part": "P1"}]}]}],
            "scores": [{"name": "Full Score", "layout": "full"}]
        }"#;
        let patch = r#"{
            "partMeasures": {"0": {"0": {
                "sequences": [{"content": [{
                    "id": "source", "duration": {"base": "whole"},
                    "notes": [{"pitch": {"step": "C", "octave": 4}}],
                    "slurs": [{"target": "target"}]
                }]}]
            }}}
        }"#;

        let mut engine = LayoutEngine::default();
        engine
            .compute_full_score_layout_cached_dl(json, 10.0, 160.0, None, Some(0))
            .expect("initial cached layout");
        let display_list = engine
            .apply_patch_and_layout_display_list(patch, 10.0, 160.0, None, Some(0))
            .expect("source-only slur patch");

        assert!(
            display_list
                .element_ids
                .iter()
                .any(|id| id.as_deref() == Some("slur/source/target")),
            "The first incremental frame must render the three-measure slur"
        );
    }

    #[test]
    fn source_only_patch_renders_cross_measure_tie_immediately() {
        let json = r#"{
            "mnx": {"version": 1},
            "global": {"measures": [{"time": {"count": 4, "unit": 4}}, {}, {}]},
            "parts": [{"id": "P1", "name": "Flute", "measures": [
                {"sequences": [{"content": [{
                    "id": "source-event", "duration": {"base": "whole"},
                    "notes": [{"id": "source-note", "pitch": {"step": "C", "octave": 4}}]
                }]}]},
                {"sequences": [{"content": [{
                    "id": "target-event", "duration": {"base": "whole"},
                    "notes": [{"id": "target-note", "pitch": {"step": "C", "octave": 4}}]
                }]}]},
                {"sequences": [{"content": [{
                    "id": "unrelated-event", "duration": {"base": "whole"},
                    "notes": [{"id": "unrelated-note", "pitch": {"step": "D", "octave": 4}}]
                }]}]}
            ]}],
            "layouts": [{"id": "full", "content": [{"type": "staff", "sources": [{"part": "P1"}]}]}],
            "scores": [{"name": "Full Score", "layout": "full"}]
        }"#;
        let patch = r#"{
            "partMeasures": {"0": {"0": {
                "sequences": [{"content": [{
                    "id": "source-event", "duration": {"base": "whole"},
                    "notes": [{
                        "id": "source-note", "pitch": {"step": "C", "octave": 4},
                        "ties": [{"target": "target-note"}]
                    }]
                }]}]
            }}}
        }"#;

        let mut engine = LayoutEngine::default();
        engine
            .compute_full_score_layout_cached_dl(json, 10.0, 160.0, None, Some(0))
            .expect("initial cached layout");
        let display_list = engine
            .apply_patch_and_layout_display_list(patch, 10.0, 160.0, None, Some(0))
            .expect("source-only tie patch");
        let metrics: serde_json::Value =
            serde_json::from_str(&engine.layout_metrics_json()).expect("layout metrics parse");
        assert!(
            metrics["resolvedCells"].as_u64().unwrap_or_default() >= 2,
            "the tie target measure must be included in the scoped resolve range"
        );
        assert!(
            metrics["resolvedCells"].as_u64().unwrap_or_default()
                < metrics["resolvedFullCells"].as_u64().unwrap_or_default(),
            "the unrelated third measure must remain outside the scoped resolve range"
        );

        assert!(
            display_list
                .element_ids
                .iter()
                .flatten()
                .any(|id| id.starts_with("tie/source-note/target-note")),
            "The first incremental frame must render the cross-measure tie"
        );
    }

    #[test]
    fn ottava_patch_relayouts_lower_staff_notes_through_end_measure() {
        let json = r#"{
            "mnx": {"version": 1},
            "global": {"measures": [
                {"id": "m1", "time": {"count": 4, "unit": 4}},
                {"id": "m2"},
                {"id": "m3"}
            ]},
            "parts": [{"id": "piano", "name": "Piano", "staves": 2, "measures": [
                {
                    "clefs": [
                        {"clef": {"sign": "G", "staffPosition": -2}, "staff": 1},
                        {"clef": {"sign": "F", "staffPosition": 2}, "staff": 2}
                    ],
                    "sequences": [
                        {"staff": 1, "content": [{"id": "upper-1", "duration": {"base": "whole"}, "notes": [{"pitch": {"step": "C", "octave": 5}}]}]},
                        {"staff": 2, "content": [{"id": "lower-1", "duration": {"base": "whole"}, "notes": [{"pitch": {"step": "C", "octave": 3}}]}]}
                    ]
                },
                {"sequences": [
                    {"staff": 1, "content": [{"id": "upper-2", "duration": {"base": "whole"}, "notes": [{"pitch": {"step": "D", "octave": 5}}]}]},
                    {"staff": 2, "content": [{"id": "lower-2", "duration": {"base": "whole"}, "notes": [{"pitch": {"step": "D", "octave": 3}}]}]}
                ]},
                {"sequences": [
                    {"staff": 1, "content": [{"id": "upper-3", "duration": {"base": "whole"}, "notes": [{"pitch": {"step": "E", "octave": 5}}]}]},
                    {"staff": 2, "content": [{"id": "lower-3", "duration": {"base": "whole"}, "notes": [{"pitch": {"step": "E", "octave": 3}}]}]}
                ]}
            ]}],
            "layouts": [{"id": "piano-layout", "content": [
                {"type": "staff", "sources": [{"part": "piano", "staff": 1}]},
                {"type": "staff", "sources": [{"part": "piano", "staff": 2}]}
            ]}],
            "scores": [{"name": "Piano", "layout": "piano-layout"}]
        }"#;
        let patch = r#"{
            "partMeasures": {"0": {"0": {
                "clefs": [
                    {"clef": {"sign": "G", "staffPosition": -2}, "staff": 1},
                    {"clef": {"sign": "F", "staffPosition": 2}, "staff": 2}
                ],
                "ottavas": [{
                    "value": -1,
                    "staff": 2,
                    "position": {"fraction": [0, 1]},
                    "end": {"measure": "m3", "position": {"fraction": [1, 1]}}
                }],
                "sequences": [
                    {"staff": 1, "content": [{"id": "upper-1", "duration": {"base": "whole"}, "notes": [{"pitch": {"step": "C", "octave": 5}}]}]},
                    {"staff": 2, "content": [{"id": "lower-1", "duration": {"base": "whole"}, "notes": [{"pitch": {"step": "C", "octave": 3}}]}]}
                ]
            }}}
        }"#;

        let event_staff_y = |display_list: &DisplayList, suffix: &str, measure_index: usize| {
            let event_y = display_list
                .element_bboxes
                .iter()
                .find(|entry| entry.element_id.ends_with(suffix))
                .map(|entry| entry.bbox.y)
                .unwrap_or_else(|| panic!("missing event bbox for {suffix}"));
            let staff_y = display_list
                .measure_bounds
                .iter()
                .find(|bound| bound.index == measure_index && bound.staff_index == 1)
                .map(|bound| bound.y)
                .unwrap_or_else(|| {
                    panic!("missing lower-staff bounds for measure {measure_index}")
                });
            event_y - staff_y
        };

        let mut engine = LayoutEngine::default();
        let initial = engine
            .compute_full_score_layout_cached_dl(json, 10.0, 280.0, None, Some(0))
            .expect("initial cached layout");
        let initial_second_measure_y = event_staff_y(&initial, "/lower-2", 1);
        let patched = engine
            .apply_patch_and_layout_display_list(patch, 10.0, 280.0, None, Some(0))
            .expect("ottava patch");
        let patched_second_measure_y = event_staff_y(&patched, "/lower-2", 1);
        let patched_third_measure_y = event_staff_y(&patched, "/lower-3", 2);

        assert_ne!(
            patched_second_measure_y, initial_second_measure_y,
            "the warm-cache frame must transpose the second measure immediately"
        );
        assert!(
            patched_third_measure_y.is_finite(),
            "the end measure must remain present after range invalidation"
        );
        let metrics: serde_json::Value =
            serde_json::from_str(&engine.layout_metrics_json()).expect("layout metrics parse");
        assert!(
            metrics["resolvedCells"].as_u64().unwrap_or_default() >= 6,
            "both grand staves through the ottava end measure must be re-resolved"
        );

        let remove_patch = r#"{
            "partMeasures": {"0": {"0": {
                "clefs": [
                    {"clef": {"sign": "G", "staffPosition": -2}, "staff": 1},
                    {"clef": {"sign": "F", "staffPosition": 2}, "staff": 2}
                ],
                "sequences": [
                    {"staff": 1, "content": [{"id": "upper-1", "duration": {"base": "whole"}, "notes": [{"pitch": {"step": "C", "octave": 5}}]}]},
                    {"staff": 2, "content": [{"id": "lower-1", "duration": {"base": "whole"}, "notes": [{"pitch": {"step": "C", "octave": 3}}]}]}
                ]
            }}}
        }"#;
        let restored = engine
            .apply_patch_and_layout_display_list(remove_patch, 10.0, 280.0, None, Some(0))
            .expect("remove ottava patch");
        assert_eq!(
            event_staff_y(&restored, "/lower-2", 1),
            initial_second_measure_y,
            "removing the start-measure ottava must restore later cached measures"
        );
    }
}

#[cfg(test)]
mod arpeggio_patch_tests {
    use super::*;
    use viritura_engine::render::{smufl::smufl, RenderCommand};

    fn has_arpeggio_glyph(display_list: &DisplayList) -> bool {
        display_list.commands.iter().any(|command| {
            matches!(
                command,
                RenderCommand::DrawGlyph { codepoint, .. }
                    if matches!(
                        *codepoint,
                        smufl::WIGGLE_ARPEGGIATO_UP
                            | smufl::WIGGLE_ARPEGGIATO_DOWN
                            | smufl::WIGGLE_ARPEGGIATO_UP_ARROW
                            | smufl::WIGGLE_ARPEGGIATO_DOWN_ARROW
                    )
            )
        })
    }

    #[test]
    fn part_measure_patch_renders_new_arpeggio_immediately() {
        let json = r#"{
            "mnx": {"version": 1},
            "global": {"measures": [{"time": {"count": 4, "unit": 4}}]},
            "parts": [{"id": "P1", "name": "Piano", "measures": [{
                "sequences": [{"content": [{
                    "id": "chord", "duration": {"base": "whole"},
                    "notes": [
                        {"id": "low", "pitch": {"step": "C", "octave": 4}},
                        {"id": "high", "pitch": {"step": "G", "octave": 5}}
                    ]
                }]}]
            }]}],
            "layouts": [{"id": "full", "content": [{"type": "staff", "sources": [{"part": "P1"}]}]}],
            "scores": [{"name": "Full Score", "layout": "full"}]
        }"#;
        let patch = r#"{
            "partMeasures": {"0": {"0": {
                "arpeggios": [{
                    "position": {"fraction": [0, 1]},
                    "span": {"start": "low", "end": "high"},
                    "direction": "down", "arrow": true
                }],
                "sequences": [{"content": [{
                    "id": "chord", "duration": {"base": "whole"},
                    "notes": [
                        {"id": "low", "pitch": {"step": "C", "octave": 4}},
                        {"id": "high", "pitch": {"step": "G", "octave": 5}}
                    ]
                }]}]
            }}}
        }"#;
        let patched_json = r#"{
            "mnx": {"version": 1},
            "global": {"measures": [{"time": {"count": 4, "unit": 4}}]},
            "parts": [{"id": "P1", "name": "Piano", "measures": [{
                "arpeggios": [{
                    "position": {"fraction": [0, 1]},
                    "span": {"start": "low", "end": "high"},
                    "direction": "down", "arrow": true
                }],
                "sequences": [{"content": [{
                    "id": "chord", "duration": {"base": "whole"},
                    "notes": [
                        {"id": "low", "pitch": {"step": "C", "octave": 4}},
                        {"id": "high", "pitch": {"step": "G", "octave": 5}}
                    ]
                }]}]
            }]}],
            "layouts": [{"id": "full", "content": [{"type": "staff", "sources": [{"part": "P1"}]}]}],
            "scores": [{"name": "Full Score", "layout": "full"}]
        }"#;

        let parsed = parse_mnx(patched_json).expect("parse full arpeggio fixture");
        let measure = &parsed.parts[0].measures[0];
        assert_eq!(measure.arpeggios.as_ref().map(Vec::len), Some(1));
        let event = match &measure.sequences[0].content[0] {
            SequenceContent::Event(event) => event,
            _ => panic!("fixture chord must be an event"),
        };
        assert_eq!(
            event
                .notes
                .as_ref()
                .and_then(|notes| notes[0].id.as_deref()),
            Some("low")
        );
        assert_eq!(
            event
                .notes
                .as_ref()
                .and_then(|notes| notes[1].id.as_deref()),
            Some("high")
        );
        let direct = layout_score(&parsed, 0, &LayoutConfig::default());
        assert!(
            has_arpeggio_glyph(&direct),
            "direct part layout must render an arpeggio"
        );

        let mut control_engine = LayoutEngine::default();
        let full = control_engine
            .compute_full_score_layout_cached_dl(patched_json, 10.0, 800.0, None, Some(0))
            .expect("full arpeggio layout");
        assert!(
            has_arpeggio_glyph(&full),
            "the full layout fixture must render an arpeggio"
        );

        let mut engine = LayoutEngine::default();
        let initial = engine
            .compute_full_score_layout_cached_dl(json, 10.0, 800.0, None, Some(0))
            .expect("initial cached layout");
        assert!(!has_arpeggio_glyph(&initial));

        let patched = engine
            .apply_patch_and_layout_display_list(patch, 10.0, 800.0, None, Some(0))
            .expect("arpeggio patch layout");
        assert!(
            has_arpeggio_glyph(&patched),
            "the first incremental frame must include the new arpeggio"
        );
    }
}

#[cfg(test)]
mod grouping_display_patch_tests {
    use super::*;
    use viritura_engine::render::RenderCommand;

    fn has_grouping_annotation(display_list: &DisplayList) -> bool {
        display_list.commands.iter().any(|command| {
            matches!(command, RenderCommand::DrawText { text, font, .. } if text == "3+2+2" && font == "serif bold")
        })
    }

    #[test]
    fn part_measure_patch_refreshes_grouping_display_without_cold_cache_fallback() {
        let json = r#"{
            "mnx": {"version": 1},
            "global": {"measures": [
                {"time": {"count": 7, "unit": 8, "_x": {"viritura": {"beatStructure": [3, 2, 2]}}}},
                {},
                {}
            ]},
            "parts": [{"id": "P1", "name": "Flute", "measures": [
                {"sequences": [{"content": [{"duration": {"base": "whole"}, "notes": [{"pitch": {"step": "C", "octave": 5}}]}]}]},
                {"sequences": [{"content": [{"duration": {"base": "whole"}, "notes": [{"pitch": {"step": "D", "octave": 5}}]}]}]},
                {"sequences": [{"content": [{"duration": {"base": "whole"}, "notes": [{"pitch": {"step": "E", "octave": 5}}]}]}]}
            ]}],
            "layouts": [{"id": "full", "content": [{"type": "staff", "sources": [{"part": "P1"}]}]}],
            "scores": [{"name": "Full score", "layout": "full"}]
        }"#;
        let patch = r#"{
            "partMeasures": {"0": {"0": {
                "sequences": [{"content": [{"duration": {"base": "whole"}, "notes": [{"pitch": {"step": "C", "octave": 5}}]}]}],
                "_x": {"viritura": {"groupingDisplayOverrides": [
                    {"staff": 1, "groupingDisplay": "annotation"}
                ]}}
            }}}
        }"#;

        let mut engine = LayoutEngine::default();
        let initial = engine
            .compute_full_score_layout_cached_dl(json, 10.0, 3_000.0, None, Some(0))
            .expect("initial cached layout");
        assert!(!has_grouping_annotation(&initial));

        let patched = engine
            .apply_patch_and_layout_display_list(patch, 10.0, 3_000.0, None, Some(0))
            .expect("grouping-display patch layout");
        assert!(
            has_grouping_annotation(&patched),
            "the incremental display list must contain the updated grouping annotation"
        );

        let width_span = engine.cache.last_width_span();
        let full_width_span = engine.cache.last_width_full_span();
        assert!(
            engine.cache.last_mmr_plan_reused()
                && full_width_span > 0
                && width_span < full_width_span,
            "unaffected measures must retain their width budget (recomputed {width_span}/{full_width_span})"
        );
    }
}

#[cfg(test)]
mod layout_structure_cache_tests {
    use super::*;
    use viritura_engine::render::{smufl::smufl, RenderCommand};

    fn bracket_terminal_count(display_list: &DisplayList) -> usize {
        display_list
            .commands
            .iter()
            .filter(|command| {
                matches!(
                    command,
                    RenderCommand::DrawGlyph { codepoint, .. }
                        if *codepoint == smufl::BRACKET_TOP || *codepoint == smufl::BRACKET_BOTTOM
                )
            })
            .count()
    }

    fn score_json(grouped: bool) -> String {
        let content = if grouped {
            r#"[{"type":"group","symbol":"bracket","content":[
                {"type":"staff","sources":[{"part":"P1"}]},
                {"type":"staff","sources":[{"part":"P2"}]}
            ]}]"#
        } else {
            r#"[
                {"type":"staff","sources":[{"part":"P1"}]},
                {"type":"staff","sources":[{"part":"P2"}]}
            ]"#
        };
        format!(
            r#"{{
                "mnx": {{"version": 1}},
                "global": {{"measures": [{{"time": {{"count": 4, "unit": 4}}}}]}},
                "parts": [
                    {{"id":"P1","measures":[{{"sequences":[{{"content":[{{"duration":{{"base":"whole"}},"notes":[{{"pitch":{{"step":"C","octave":5}}}}]}}]}}]}}]}},
                    {{"id":"P2","measures":[{{"sequences":[{{"content":[{{"duration":{{"base":"whole"}},"notes":[{{"pitch":{{"step":"C","octave":4}}}}]}}]}}]}}]}}
                ],
                "layouts": [{{"id":"L","content":{content}}}],
                "scores": [{{"name":"Full Score","layout":"L"}}]
            }}"#
        )
    }

    #[test]
    fn full_layout_refreshes_added_and_removed_staff_groups_without_view_switch() {
        let mut engine = LayoutEngine::default();
        let ungrouped_json = score_json(false);
        let grouped_json = score_json(true);

        let initial = engine
            .compute_full_score_layout_cached_dl(&ungrouped_json, 10.0, 800.0, None, Some(0))
            .expect("initial ungrouped layout");
        assert_eq!(bracket_terminal_count(&initial), 0);

        let grouped = engine
            .compute_full_score_layout_cached_dl(&grouped_json, 10.0, 800.0, None, Some(0))
            .expect("grouped layout");
        assert!(
            bracket_terminal_count(&grouped) >= 2,
            "adding a bracket group must refresh the current score immediately"
        );

        let ungrouped = engine
            .compute_full_score_layout_cached_dl(&ungrouped_json, 10.0, 800.0, None, Some(0))
            .expect("ungrouped layout");
        assert_eq!(
            bracket_terminal_count(&ungrouped),
            0,
            "removing the bracket group must also refresh immediately"
        );
    }
}

#[cfg(test)]
mod zero_part_layout_tests {
    use super::*;

    const ZERO_PART_SCORE: &str = r#"{
        "mnx": {"version": 1},
        "global": {"measures": [{"time": {"count": 4, "unit": 4}}]},
        "parts": []
    }"#;

    const ZERO_PART_PROJECT_SCORE: &str = r#"{
        "mnx": {"version": 1},
        "global": {"measures": [{"time": {"count": 4, "unit": 4}}]},
        "parts": [],
        "layouts": [{"id": "FullScore", "content": []}],
        "scores": [{"name": "Full score", "layout": "FullScore"}]
    }"#;

    fn assert_all_layout_paths(score_json: &str) {
        let mut engine = LayoutEngine::default();
        engine
            .compute_full_score_layout_cached_dl(score_json, 12.0, 800.0, None, None)
            .expect("initial zero-part layout");
        engine
            .relayout_retained_score_display_list(12.0, 700.0, None, None)
            .expect("retained zero-part relayout");
        engine
            .apply_patch_and_layout_display_list("{}", 12.0, 700.0, None, None)
            .expect("zero-part patch relayout");

        LayoutEngine::default()
            .full_layout(score_json, 12.0, 800.0, None, None)
            .expect("zero-part structural layout");
    }

    #[test]
    fn zero_part_score_uses_full_score_layout_for_all_retained_paths() {
        assert_all_layout_paths(ZERO_PART_SCORE);
    }

    #[test]
    fn zero_part_project_score_supports_all_retained_paths() {
        assert_all_layout_paths(ZERO_PART_PROJECT_SCORE);
    }
}

#[cfg(test)]
mod text_frame_layout_tests;

/// Global flag controlling whether layout passes emit `LayoutDebugInfo`
/// on the resulting `DisplayList`. Toggled from JS via `set_emit_layout_debug`.
/// Defaults to false so production builds skip the work.
static EMIT_LAYOUT_DEBUG: AtomicBool = AtomicBool::new(false);

/// Phase Q: global flag controlling whether the patch-frame entry records
/// sub-tick timings into `LayoutEngine.last_timings`. Defaults to false so
/// production builds skip the wall-clock probes. Toggled from JS via
/// `set_wasm_timing`.
static WASM_TIMING_ENABLED: AtomicBool = AtomicBool::new(false);

/// Toggle the layout debug sidecar globally. When enabled, every layout
/// invocation emits a `layoutDebug` field on the returned DisplayList that
/// the editor's spacing overlay consumes.
#[wasm_bindgen]
pub fn set_emit_layout_debug(enabled: bool) {
    EMIT_LAYOUT_DEBUG.store(enabled, Ordering::Relaxed);
}

/// Read the current value of the layout debug toggle.
#[wasm_bindgen]
pub fn get_emit_layout_debug() -> bool {
    EMIT_LAYOUT_DEBUG.load(Ordering::Relaxed)
}

/// Phase Q: toggle wall-clock timing of the patch-frame entry. When enabled,
/// `LayoutEngine.take_timings_json()` returns a JSON breakdown after each
/// patch call. Off in production.
#[wasm_bindgen]
pub fn set_wasm_timing(enabled: bool) {
    WASM_TIMING_ENABLED.store(enabled, Ordering::Relaxed);
    // Phase Q+: also flip the engine-internal collector so the auto_flow
    // pass's `tick!` calls push their splits into a thread-local Vec the
    // patch-frame wrapper drains into the same JSON.
    viritura_engine::timing::set_enabled(enabled);
}

/// Chunk width (layout px) used to split the single horizon mega-system into
/// retention-sized chunks. A few screen-widths wide: small enough that a
/// single-measure edit only re-renders one chunk (re-engaging per-system
/// render retention + viewport culling), large enough that chunk bookkeeping
/// stays negligible.
///
/// Stitched chunking is a **pure performance transform** — byte-identical to
/// the single-system galley (oracle: `stitched_horizon_chunks_are_byte_identical`,
/// strict bit-equality across all fixtures). The earlier vertical-seam
/// misalignment concern was resolved by `chunked_global_offsets` in
/// `auto_flow.rs`, which computes ONE inter-staff offset vector from the union
/// of every chunk's measures so chunks stay collinear across seams.
const HORIZON_CHUNK_WIDTH: f64 = 3000.0;

/// Build a LayoutConfig from the given spatium, page_width, and optional JSON page setup.
/// The page setup may also contain reader spacing overrides in spatium and a
/// vertical justification threshold in the range 0 to 1.
/// All values are in spatium (mm) — the caller converts mm to spatium before passing.
fn build_config(
    spatium: f64,
    page_width: f64,
    page_setup_json: Option<&str>,
) -> Result<LayoutConfig, JsValue> {
    let mut config = LayoutConfig {
        sp: spatium,
        page_width: if page_width > 0.0 {
            Some(page_width)
        } else {
            None
        },
        // Horizon mode (page_width <= 0): split the single mega-system into
        // retention-sized chunks so per-system render retention + viewport
        // culling re-engage. Byte-identical to the single-system galley (the
        // earlier seam-misalignment concern is resolved by
        // `chunked_global_offsets`). Plain horizon was ONE monolithic system,
        // so any edit re-rendered the whole galley — chunking is Lever 0.
        horizon_chunk_width: if page_width > 0.0 {
            None
        } else {
            Some(HORIZON_CHUNK_WIDTH)
        },
        emit_layout_debug: EMIT_LAYOUT_DEBUG.load(Ordering::Relaxed),
        ..LayoutConfig::default()
    };

    if let Some(json_str) = page_setup_json {
        if let Ok(v) = serde_json::from_str::<serde_json::Value>(json_str) {
            if let Some(h) = v.get("page_height").and_then(|x| x.as_f64()) {
                config.page_height = h;
            }
            if let Some(mt) = v.get("page_margin_top").and_then(|x| x.as_f64()) {
                config.page_margin_top = mt;
            }
            if let Some(mb) = v.get("page_margin_bottom").and_then(|x| x.as_f64()) {
                config.page_margin_bottom = mb;
            }
            if let Some(ml) = v.get("page_margin_left").and_then(|x| x.as_f64()) {
                config.page_margin_left = ml;
            }
            if let Some(mr) = v.get("page_margin_right").and_then(|x| x.as_f64()) {
                config.page_margin_right = mr;
            }
            let number = |name: &str, max: f64| -> Result<Option<f64>, JsValue> {
                let Some(value) = v.get(name) else {
                    return Ok(None);
                };
                let number = value
                    .as_f64()
                    .filter(|n| n.is_finite() && *n >= 0.0 && *n <= max)
                    .ok_or_else(|| {
                        JsValue::from_str(&format!(
                            "Invalid {name}: expected a number between 0 and {max}"
                        ))
                    })?;
                Ok(Some(number))
            };
            config.vertical_justify_threshold = number("vertical_justify_threshold", 1.0)?;
            if let Some(value) = v.get("continuous_vertical") {
                config.continuous_vertical = value.as_bool().ok_or_else(|| {
                    JsValue::from_str("Invalid continuous_vertical: expected a boolean")
                })?;
            }
            if let Some(value) = number("quarter_note_space", f64::MAX)? {
                config.quarter_note_space = value;
            }
            if let Some(value) = number("staff_spacing", f64::MAX)? {
                config.staff_spacing = value;
            }
            config.system_spacing = number("system_spacing", f64::MAX)?;
            if let Some(value) = number("system_ink_clearance", f64::MAX)? {
                config.system_ink_clearance = value;
            }
            if let Some(value) = number("intra_staff_clearance", f64::MAX)? {
                config.default_intra_staff_clearance = value;
            }
            // Optional auto page-turn configuration. Absent / malformed leaves
            // the default (disabled) so existing callers are untouched.
            if let Some(pt) = v.get("page_turns") {
                if let Ok(parsed) = serde_json::from_value(pt.clone()) {
                    config.page_turns = parsed;
                }
            }
        }
    }

    if config.continuous_vertical {
        config.page_turns.enabled = false;
    }
    Ok(config)
}

#[cfg(test)]
mod layout_config_tests {
    use super::*;

    #[test]
    fn reader_spacing_overrides_use_direct_values() {
        let config = build_config(
            7.0,
            500.0,
            Some(r#"{"vertical_justify_threshold":0.65,"quarter_note_space":4,"staff_spacing":8,"system_spacing":12,"system_ink_clearance":2,"intra_staff_clearance":3}"#),
        )
        .unwrap();
        assert_eq!(config.vertical_justify_threshold, Some(0.65));
        assert_eq!(config.quarter_note_space, 4.0);
        assert_eq!(config.staff_spacing, 8.0);
        assert_eq!(config.system_spacing, Some(12.0));
        assert_eq!(config.system_ink_clearance, 2.0);
        assert_eq!(config.default_intra_staff_clearance, 3.0);
    }
}

/// Returns the engine version string.
#[wasm_bindgen]
pub fn engine_version() -> String {
    viritura_engine::version().to_string()
}

/// Compute one live slur drag preview with the same graver as final layout.
#[wasm_bindgen]
pub fn compute_slur_preview(preview_json: &str) -> Result<String, JsValue> {
    let input: SlurPreviewInput = serde_json::from_str(preview_json)
        .map_err(|e| JsValue::from_str(&format!("Slur preview parse error: {}", e)))?;
    serde_json::to_string(&compute_engine_slur_preview(&input))
        .map_err(|e| JsValue::from_str(&format!("Slur preview serialization error: {}", e)))
}

/// Engrave an isolated input cursor note/rest and return a RenderCommand JSON array.
#[wasm_bindgen]
pub fn compute_note_preview(preview_json: &str) -> Result<String, JsValue> {
    let input: NotePreviewInput = serde_json::from_str(preview_json)
        .map_err(|e| JsValue::from_str(&format!("Note preview parse error: {}", e)))?;
    serde_json::to_string(&compute_engine_note_preview(&input))
        .map_err(|e| JsValue::from_str(&format!("Note preview serialization error: {}", e)))
}

/// Engrave the vertical positions of a key signature in staff spaces.
#[wasm_bindgen]
pub fn compute_key_signature_positions(fifths: i32, clef_sign: &str) -> Result<Vec<f64>, JsValue> {
    let sign = parse_key_signature_clef(fifths, clef_sign)?;
    Ok(compute_engine_key_signature_positions(fifths, sign))
}

/// Engrave the vertical positions of a key signature for a specific clef line.
#[wasm_bindgen]
pub fn compute_key_signature_positions_for_clef(
    fifths: i32,
    clef_sign: &str,
    staff_position: i32,
) -> Result<Vec<f64>, JsValue> {
    let sign = parse_key_signature_clef(fifths, clef_sign)?;
    Ok(compute_engine_key_signature_positions_for_clef(
        fifths,
        sign,
        staff_position,
    ))
}

fn parse_key_signature_clef(fifths: i32, clef_sign: &str) -> Result<ClefSign, JsValue> {
    if !(-7..=7).contains(&fifths) {
        return Err(JsValue::from_str(
            "Key signature fifths must be between -7 and 7",
        ));
    }
    let sign = match clef_sign {
        "G" => ClefSign::G,
        "F" => ClefSign::F,
        "C" => ClefSign::C,
        _ => return Err(JsValue::from_str("Invalid key signature clef sign")),
    };
    Ok(sign)
}

#[cfg(test)]
mod key_signature_position_tests {
    use super::*;

    #[test]
    fn binding_returns_engine_positions_for_each_clef() {
        for (name, sign) in [("G", ClefSign::G), ("F", ClefSign::F), ("C", ClefSign::C)] {
            for fifths in -7..=7 {
                assert_eq!(
                    compute_key_signature_positions(fifths, name).unwrap(),
                    compute_engine_key_signature_positions(fifths, sign)
                );
            }
        }
    }

    #[test]
    fn binding_uses_the_clef_line() {
        assert_eq!(
            compute_key_signature_positions_for_clef(-2, "C", 2).unwrap(),
            vec![1.5, 0.0]
        );
        assert_eq!(
            compute_key_signature_positions_for_clef(-2, "C", 0).unwrap(),
            vec![2.5, 1.0]
        );
    }
}

#[cfg(test)]
mod note_preview_tests {
    use super::*;
    use viritura_engine::render::{smufl::smufl, RenderCommand};

    #[test]
    fn note_preview_binding_returns_command_array() {
        let json = compute_note_preview(
            r#"{"x":100,"y":130,"staffY":100,"spatium":10,"duration":"eighth",
                "dots":1,"accidental":"natural","stemDirection":"up"}"#,
        )
        .unwrap();
        let commands: Vec<RenderCommand> = serde_json::from_str(&json).unwrap();
        assert_eq!(commands.len(), 5);
        for expected in [
            smufl::NOTEHEAD_BLACK,
            smufl::AUGMENTATION_DOT,
            smufl::ACCIDENTAL_NATURAL,
            smufl::flag_glyph(1, true).unwrap(),
        ] {
            assert!(commands.iter().any(|command| matches!(
                command,
                RenderCommand::DrawGlyph { codepoint, font, .. }
                    if *codepoint == expected && font == "Bravura"
            )));
        }
    }

    #[test]
    fn note_preview_binding_returns_empty_array_for_invalid_scale() {
        assert_eq!(
            compute_note_preview(
                r#"{"x":100,"y":130,"staffY":100,"spatium":0,"duration":"whole"}"#
            )
            .unwrap(),
            "[]"
        );
    }
}

/// Overflow is reported, never rejected: the editor shows the layout and a
/// warning so the user can correct the page setup.
fn record_page_fit(display_list: &mut DisplayList, config: &LayoutConfig) {
    display_list.page_overflows = viritura_engine::layout::page_overflows(display_list, config);
}

/// Validate multimeasure-rest ranges and parse MNX JSON for layout.
fn parse_reconciled_score(mnx_json: &str) -> Result<Score, JsValue> {
    let mut score = parse_mnx_with_validated_multimeasure_rests(mnx_json)
        .map_err(|e| JsValue::from_str(&format!("MNX parse error: {}", e)))?;
    reconcile_score(&mut score);
    Ok(score)
}

fn parse_mnx_with_validated_multimeasure_rests(mnx_json: &str) -> Result<Score, String> {
    let value: serde_json::Value =
        serde_json::from_str(mnx_json).map_err(|error| error.to_string())?;
    validate_multimeasure_rest_ranges(&value).map_err(|error| error.to_string())?;
    parse_mnx(mnx_json).map_err(|error| error.to_string())
}

/// Serialize a display list for the JSON bindings.
fn display_list_json(display_list: &DisplayList) -> Result<String, JsValue> {
    serde_json::to_string(display_list)
        .map_err(|e| JsValue::from_str(&format!("Serialization error: {}", e)))
}

/// Pack a display list for the binary (`Float32Array`) bindings.
fn display_list_binary(display_list: &DisplayList) -> js_sys::Float32Array {
    js_sys::Float32Array::from(display_list.to_binary().as_slice())
}

/// Stateless layout shared by the JSON and binary exports: parse, reconcile,
/// lay out with `layout`, and record page overflow. Nothing is cached.
fn layout_mnx_json(
    mnx_json: &str,
    spatium: f64,
    page_width: f64,
    page_setup_json: Option<&str>,
    layout: impl FnOnce(&Score, &LayoutConfig) -> DisplayList,
) -> Result<DisplayList, JsValue> {
    let score = parse_reconciled_score(mnx_json)?;
    let config = build_config(spatium, page_width, page_setup_json)?;
    let mut display_list = layout(&score, &config);
    record_page_fit(&mut display_list, &config);
    Ok(display_list)
}

/// Uncached full-score export: the first MNX score definition when present,
/// otherwise every part stacked. Unlike the retained-score paths there is no
/// single-part branch.
fn layout_full_score_export(score: &Score, config: &LayoutConfig) -> DisplayList {
    if !score.scores.is_empty() {
        layout_with_mnx_scores(score, config, 0)
    } else {
        layout_full_score(score, config)
    }
}

/// Lay out a retained score through the measure cache: the selected MNX score
/// definition when present, else the sole part, else every part stacked.
fn layout_retained_score(
    score: &Score,
    config: &LayoutConfig,
    score_index: Option<usize>,
    cache: &mut LayoutCache,
) -> DisplayList {
    let mut display_list = if !score.scores.is_empty() {
        layout_with_mnx_scores_cached(score, config, score_index.unwrap_or(0), Some(cache))
    } else if score.parts.len() == 1 {
        layout_score_cached(score, 0, config, Some(cache))
    } else {
        layout_full_score_cached(score, config, Some(cache))
    };
    record_page_fit(&mut display_list, config);
    display_list
}

/// Layout a score from MNX JSON and return a DisplayList as JSON.
#[wasm_bindgen]
pub fn compute_layout(
    mnx_json: &str,
    part_index: usize,
    spatium: f64,
    page_width: f64,
    page_setup_json: Option<String>,
) -> Result<String, JsValue> {
    let display_list = layout_mnx_json(
        mnx_json,
        spatium,
        page_width,
        page_setup_json.as_deref(),
        |score, config| layout_score(score, part_index, config),
    )?;
    display_list_json(&display_list)
}

/// Layout a score from MNX JSON and return a binary display list as Float32Array.
#[wasm_bindgen]
pub fn compute_layout_binary(
    mnx_json: &str,
    part_index: usize,
    spatium: f64,
    page_width: f64,
    page_setup_json: Option<String>,
) -> Result<js_sys::Float32Array, JsValue> {
    let display_list = layout_mnx_json(
        mnx_json,
        spatium,
        page_width,
        page_setup_json.as_deref(),
        |score, config| layout_score(score, part_index, config),
    )?;
    Ok(display_list_binary(&display_list))
}

/// Parse an MNX JSON string and return score metadata as JSON.
#[wasm_bindgen]
pub fn get_score_info(mnx_json: &str) -> Result<String, JsValue> {
    let score = parse_mnx_with_validated_multimeasure_rests(mnx_json)
        .map_err(|e| JsValue::from_str(&format!("MNX parse error: {}", e)))?;

    let info = serde_json::json!({
        "partCount": score.parts.len(),
        "partNames": score.parts.iter().map(|p| p.name.clone()).collect::<Vec<_>>(),
        "partIds": (0..score.parts.len()).map(|index| score.stable_part_id(index)).collect::<Vec<_>>(),
        "measureCount": score.global.measures.len(),
        "layoutCount": score.layouts.len(),
        "scoreCount": score.scores.len(),
        "scoreNames": score.scores.iter().map(|s| s.name.clone().unwrap_or_default()).collect::<Vec<_>>(),
    });

    serde_json::to_string(&info)
        .map_err(|e| JsValue::from_str(&format!("Serialization error: {}", e)))
}

#[cfg(test)]
mod part_identity_tests {
    use super::{get_score_info, parse_mnx_with_validated_multimeasure_rests};

    #[test]
    fn score_info_reports_stable_part_ids() {
        let mut score: serde_json::Value =
            serde_json::from_str(include_str!("../../../mnx/fixtures/notation/parts.mnx")).unwrap();
        score["parts"][0]["id"] = "source-melody".into();
        let input = score.to_string();
        let first: serde_json::Value =
            serde_json::from_str(&get_score_info(&input).unwrap()).unwrap();
        let second: serde_json::Value =
            serde_json::from_str(&get_score_info(&input).unwrap()).unwrap();
        assert_eq!(first["partIds"], serde_json::json!(["source-melody", "#1"]));
        assert_eq!(first["partIds"], second["partIds"]);
    }

    #[test]
    fn layout_parser_checks_multimeasure_ranges_without_rejecting_extra_layout_data() {
        let mut value = serde_json::json!({
            "mnx": { "version": 1 },
            "global": { "measures": [{"id": "m1"}, {"id": "m2"}] },
            "parts": [],
            "scores": [{
                "name": "Full score",
                "multimeasureRests": [
                    {"start": "m1", "duration": 2},
                    {"start": "m2", "duration": 1}
                ]
            }],
            "layouts": []
        });
        assert!(
            parse_mnx_with_validated_multimeasure_rests(&value.to_string())
                .unwrap_err()
                .contains("overlaps multimeasure rest")
        );

        value["scores"][0]["multimeasureRests"] = serde_json::json!([
            {"start": "m1", "duration": 2}
        ]);
        assert!(parse_mnx_with_validated_multimeasure_rests(&value.to_string()).is_ok());
    }
}

/// Layout all parts of a score stacked vertically and return a DisplayList as JSON.
#[wasm_bindgen]
pub fn compute_full_score_layout(
    mnx_json: &str,
    spatium: f64,
    page_width: f64,
    page_setup_json: Option<String>,
) -> Result<String, JsValue> {
    let display_list = layout_mnx_json(
        mnx_json,
        spatium,
        page_width,
        page_setup_json.as_deref(),
        layout_full_score_export,
    )?;
    display_list_json(&display_list)
}

/// Layout a score using a specific MNX score definition index.
#[wasm_bindgen]
pub fn compute_mnx_score_layout(
    mnx_json: &str,
    spatium: f64,
    page_width: f64,
    score_index: usize,
    page_setup_json: Option<String>,
) -> Result<String, JsValue> {
    let display_list = layout_mnx_json(
        mnx_json,
        spatium,
        page_width,
        page_setup_json.as_deref(),
        |score, config| layout_with_mnx_scores(score, config, score_index),
    )?;
    display_list_json(&display_list)
}

/// Layout all parts of a score and return a binary display list as Float32Array.
#[wasm_bindgen]
pub fn compute_full_score_layout_binary(
    mnx_json: &str,
    spatium: f64,
    page_width: f64,
    page_setup_json: Option<String>,
) -> Result<js_sys::Float32Array, JsValue> {
    let display_list = layout_mnx_json(
        mnx_json,
        spatium,
        page_width,
        page_setup_json.as_deref(),
        layout_full_score_export,
    )?;
    Ok(display_list_binary(&display_list))
}

/// Layout a score using a specific MNX score definition and return a binary display list.
#[wasm_bindgen]
pub fn compute_mnx_score_layout_binary(
    mnx_json: &str,
    spatium: f64,
    page_width: f64,
    score_index: usize,
    page_setup_json: Option<String>,
) -> Result<js_sys::Float32Array, JsValue> {
    let display_list = layout_mnx_json(
        mnx_json,
        spatium,
        page_width,
        page_setup_json.as_deref(),
        |score, config| layout_with_mnx_scores(score, config, score_index),
    )?;
    Ok(display_list_binary(&display_list))
}

/// Convert a DisplayList (JSON) to per-page SVG strings using font data for glyph outlines.
///
/// Returns a JSON array: `[{pageNumber, svg, widthMm, heightMm}, ...]`
///
/// * `display_list_json` — serialized DisplayList from any `compute_*` function.
/// * `bravura_data` — raw bytes of Bravura.otf (SMuFL music font).
/// * `text_font_data` — serif font bytes; bundled Libertinus regular enables its
///   styled faces, other fonts retain single-face behavior. Pass empty for fallback.
/// * `spatium_mm`, `sp_pixels` — coordinate conversion factors.
/// * `page_width_mm`, `page_height_mm` — output page dimensions.
#[wasm_bindgen]
pub fn export_svg(
    display_list_json: &str,
    bravura_data: &[u8],
    text_font_data: &[u8],
    spatium_mm: f64,
    sp_pixels: f64,
    page_width_mm: f64,
    page_height_mm: f64,
) -> Result<String, JsValue> {
    let dl: viritura_engine::render::DisplayList = serde_json::from_str(display_list_json)
        .map_err(|e| JsValue::from_str(&format!("DisplayList parse error: {e}")))?;

    let cfg = SvgExportConfig {
        spatium_mm,
        sp_pixels,
        page_width_mm,
        page_height_mm,
    };

    let text_data = if text_font_data.is_empty() {
        None
    } else {
        Some(text_font_data)
    };

    let pages = display_list_to_svg_pages(&dl, bravura_data, text_data, &cfg)
        .map_err(|e| JsValue::from_str(&e))?;

    let json_pages: Vec<serde_json::Value> = pages
        .iter()
        .map(|p| {
            serde_json::json!({
                "pageNumber": p.page_number,
                "svg": p.svg,
                "widthMm": p.width_mm,
                "heightMm": p.height_mm,
            })
        })
        .collect();

    serde_json::to_string(&json_pages)
        .map_err(|e| JsValue::from_str(&format!("Serialization error: {e}")))
}

/// Engrave a single-staff MNX excerpt as a transparent, staff-space SVG.
#[wasm_bindgen]
pub fn export_svg_excerpt(
    mnx_json: &str,
    bravura_data: &[u8],
    text_data: &[u8],
    options_json: &str,
) -> Result<String, JsValue> {
    let score = parse_reconciled_score(mnx_json)?;
    let options: SvgExcerptOptions = serde_json::from_str(options_json)
        .map_err(|e| JsValue::from_str(&format!("SVG excerpt options: {e}")))?;
    let excerpt = display_score_as_svg_excerpt(&score, bravura_data, text_data, &options)
        .map_err(|e| JsValue::from_str(&e))?;
    serde_json::to_string(&excerpt)
        .map_err(|e| JsValue::from_str(&format!("Serialization error: {e}")))
}

// ═══════════════════════════════════════════
// Stateful layout engine with measure-level cache
// ═══════════════════════════════════════════

/// Stateful layout engine that persists a measure-level cache and the
/// parsed Score model across calls. Supports patch-based updates that
/// only re-parse changed measures, skipping full MNX parse on edits.
#[wasm_bindgen]
pub struct LayoutEngine {
    cache: LayoutCache,
    /// Retained score model — updated incrementally via apply_patch.
    score: Option<Score>,
    /// Phase Q: JSON timing breakdown of the most recent
    /// `apply_patch_and_layout_patch_frame_binary` call. Populated only when
    /// `WASM_TIMING_ENABLED` is on; consumed by `take_timings_json`.
    last_timings: Option<String>,
    /// Encoded bytes and frame kind from the most recent incremental binary
    /// response, exposed through `layout_metrics_json` for browser profiling.
    last_frame_bytes: usize,
    last_frame_was_patch: bool,
}

impl Default for LayoutEngine {
    fn default() -> Self {
        let mut cache = LayoutCache::new();
        // Phase L: ship `scoped_precompute` ON by default. After Phases J + K
        // cut the other costs the natural_widths content-hash bypass on
        // measures outside the dirty range is now a non-trivial share of the
        // remaining patch wasmCall (Rhapsody). Stays a strict-subset perf
        // optimization with a content-hash-based correctness invariant — no
        // risk of stale data.
        // Phase O: ship `scoped_resolve` ON by default too. The original Phase A
        // soft-fail was caused by per-call clone of the ~16K-measure cached
        // suffix (deep clone of ResolvedMeasure with its Vec<Sequence>). Phase O
        // refactored the scoped path to move the prior Vec in by value and
        // overwrite the dirty range in place — prefix and suffix are now
        // zero-cost. With that fix the convergence early-exit pays for itself.
        cache.set_range_scope(RangeScope {
            scoped_resolve: true,
            scoped_precompute: true,
            ..Default::default()
        });
        Self {
            cache,
            score: None,
            last_timings: None,
            last_frame_bytes: 0,
            last_frame_was_patch: false,
        }
    }
}

impl LayoutEngine {
    fn apply_patch_and_layout_display_list(
        &mut self,
        patch_json: &str,
        spatium: f64,
        page_width: f64,
        page_setup_json: Option<String>,
        score_index: Option<usize>,
    ) -> Result<DisplayList, JsValue> {
        let score = match self.score.as_mut() {
            Some(s) => s,
            None => return Err(JsValue::from_str("No score retained. Call compute_layout_cached or compute_full_score_layout_cached first.")),
        };

        // Phase Q: optional sub-tick inside the layout entry. Captures
        // patch-parse, reconcile, and layout splits into `self.last_timings`
        // when `WASM_TIMING_ENABLED`. Use Date::now (millisecond resolution)
        // — Performance APIs aren't directly available without web-sys.
        let timing = WASM_TIMING_ENABLED.load(Ordering::Relaxed);
        let mut splits: Vec<(&'static str, f64)> = Vec::new();
        let mut t_last = if timing { js_sys::Date::now() } else { 0.0 };

        let patch: serde_json::Value = serde_json::from_str(patch_json)
            .map_err(|e| JsValue::from_str(&format!("Patch parse error: {}", e)))?;

        let mut patch_guard = patch_cache::PatchCacheGuard::new(&mut self.cache);
        let mut score_changes = ScorePatchChanges::default();
        let mut changed_start: Option<usize> = None;
        let mut changed_end: Option<usize> = None;
        let mut has_global_measure_patch = false;
        let mut has_time_signature_settings_patch = false;
        let mut affected_parts = vec![false; score.parts.len()];
        let global_measure_indices: Vec<(String, usize)> = score
            .global
            .measures
            .iter()
            .enumerate()
            .filter_map(|(index, measure)| measure.id.clone().map(|id| (id, index)))
            .collect();

        if let Some(settings_json) = patch.get("timeSignatures") {
            let settings = serde_json::from_value(settings_json.clone()).map_err(|e| {
                JsValue::from_str(&format!("Time signature settings parse error: {}", e))
            })?;
            score.set_time_signature_styles(settings);
            has_time_signature_settings_patch = true;
        }

        if let Some(gm_patches) = patch.get("globalMeasures").and_then(|v| v.as_object()) {
            has_global_measure_patch = !gm_patches.is_empty();
            for (idx_str, gm_json) in gm_patches {
                let idx: usize = idx_str.parse().map_err(|_| {
                    JsValue::from_str(&format!("Invalid global measure index: {}", idx_str))
                })?;
                if idx < score.global.measures.len() {
                    let gm = promote_global_measure_json(gm_json).map_err(|e| {
                        JsValue::from_str(&format!("Global measure {} parse error: {}", idx, e))
                    })?;
                    score.global.measures[idx] = gm;
                    include_measure(&mut changed_start, &mut changed_end, idx);
                }
            }
        }

        if let Some(pm_patches) = patch.get("partMeasures").and_then(|v| v.as_object()) {
            for (pi_str, measures) in pm_patches {
                let pi: usize = pi_str
                    .parse()
                    .map_err(|_| JsValue::from_str(&format!("Invalid part index: {}", pi_str)))?;
                if pi < score.parts.len() {
                    if let Some(measure_patches) = measures.as_object() {
                        for (mi_str, pm_json) in measure_patches {
                            let mi: usize = mi_str.parse().map_err(|_| {
                                JsValue::from_str(&format!("Invalid measure index: {}", mi_str))
                            })?;
                            if mi < score.parts[pi].measures.len() {
                                replace_part_measure(
                                    &mut score.parts[pi].measures,
                                    (pi, mi),
                                    pm_json,
                                    &global_measure_indices,
                                    &score.global.measures,
                                    &mut score_changes,
                                    (&mut changed_start, &mut changed_end),
                                )?;
                                affected_parts[pi] = true;
                            }
                        }
                    }
                }
            }
        }

        if has_global_measure_patch {
            reconcile_score(score);
        } else if let (Some(start), Some(end)) = (changed_start, changed_end) {
            reconcile_score_range(score, start, end);
        }

        if timing {
            let now = js_sys::Date::now();
            splits.push(("parse+promote+reconcile", now - t_last));
            t_last = now;
        }

        // P1: plumb the dirty range to the cache for the range-scoped front-half
        // passes (Phases A–D). A `globalMeasures` patch can reflow every
        // following system (time/key/barline changes), so it forces `None` to
        // bail back to the full path. Otherwise carry the inclusive
        // `[changed_start, changed_end]` so scoped passes can early-exit; the
        // `|dirty| > K` guard is applied downstream in
        // [`LayoutCache::effective_dirty_range`].
        let dirty_region = if has_global_measure_patch {
            None
        } else if has_time_signature_settings_patch {
            let meter_indices: Vec<usize> = score
                .global
                .measures
                .iter()
                .enumerate()
                .filter_map(|(index, measure)| measure.time.as_ref().map(|_| index))
                .collect();
            let active_score = score.scores.get(score_index.unwrap_or(0));
            let uses_auto_flow = !score.layouts.is_empty()
                && !score.scores.is_empty()
                && active_score.is_some_and(|definition| {
                    definition.pages.iter().all(|page| page.systems.is_empty())
                });
            if uses_auto_flow {
                patch_guard
                    .cache_mut()
                    .prepare_time_signature_settings_change(&meter_indices);
            }
            let start = meter_indices.first().copied().unwrap_or(0);
            let end = meter_indices.last().copied().unwrap_or(start);
            // A coalesced part-measure edit still needs musical resolution.
            // With settings alone, resolved score content is unchanged and can
            // be retained wholesale.
            changed_start
                .is_none()
                .then(|| DirtyRegion::time_signature_settings(start, end))
        } else {
            match (changed_start, changed_end) {
                (Some(s), Some(e)) => Some(DirtyRegion::local_part_measures(s, e, affected_parts)),
                // An empty patch (the editor's patch-chain pre-warm) changes
                // nothing, so every retained cache layer stays valid.
                _ => Some(DirtyRegion::unchanged(score.parts.len())),
            }
        };
        patch_guard.finish(dirty_region, score_changes);

        let config = build_config(spatium, page_width, page_setup_json.as_deref())?;

        let display_list = layout_retained_score(score, &config, score_index, &mut self.cache);

        if timing {
            let now = js_sys::Date::now();
            splits.push(("layout", now - t_last));
            // Phase Q+: drain the engine-internal `tick!` splits so the JSON
            // includes both the wasm-wrapper outer splits AND the per-pass
            // engine sub-splits (resolve_staves, natural_widths, precompute,
            // render loop, cross_system_*, restore, ...).
            let inner_splits = viritura_engine::timing::take_collected_splits();
            // Serialize the breakdown into a JSON fragment for the wrapper
            // (apply_patch_and_layout_patch_frame_binary) to merge into its
            // own outer JSON. Stored on self for the caller to retrieve.
            // Format: { "outer": {"label": ms, ...}, "engine": {"label": ms, ...} }
            let mut s = String::from("{\"outer\":{");
            for (i, (label, ms)) in splits.iter().enumerate() {
                if i > 0 {
                    s.push(',');
                }
                s.push_str(&format!("\"{}\":{:.3}", label, ms));
            }
            s.push_str("},\"engine\":{");
            for (i, (label, ms)) in inner_splits.iter().enumerate() {
                if i > 0 {
                    s.push(',');
                }
                // Trim leading whitespace from the engine labels (some are
                // prefixed with "  " to nest under the parent in stderr output).
                let trimmed = label.trim();
                s.push_str(&format!("\"{}\":{:.3}", trimmed, ms));
            }
            s.push_str("}}");
            self.last_timings = Some(s);
        }

        Ok(display_list)
    }
}

#[wasm_bindgen]
impl LayoutEngine {
    /// Create a new layout engine with an empty cache.
    #[wasm_bindgen(constructor)]
    pub fn new() -> Self {
        Self::default()
    }

    /// Phase Q: take the most recent patch-frame timing breakdown as a JSON
    /// string and clear it. Returns `None` if `set_wasm_timing(true)` was
    /// not called before the layout, or if no patch call has run since the
    /// last take.
    pub fn take_timings_json(&mut self) -> Option<String> {
        self.last_timings.take()
    }

    /// Deterministic engagement counters for the most recent layout pass.
    /// Timing remains in `take_timings_json`; this payload intentionally holds
    /// counts/bytes that are stable enough for CI correctness gates.
    pub fn layout_metrics_json(&self) -> String {
        serde_json::json!({
            "resolvedCells": self.cache.last_resolved_span(),
            "resolvedFullCells": self.cache.last_resolved_full_span(),
            "meterStateMeasures": self.cache.last_meter_state_measures(),
            "beamAttachMeasures": self.cache.last_beam_attach_measures(),
            "widthCells": self.cache.last_width_span(),
            "widthFullCells": self.cache.last_width_full_span(),
            "freshSystems": self.cache.last_patch_fresh_systems(),
            "reusedSystems": self.cache.last_patch_reused_systems(),
            "staffContentReuses": self.cache.staff_content_reuses(),
            "staffContentReuseRuns": self.cache.staff_content_reuse_runs(),
            "staffAuxReuses": self.cache.staff_aux_reuses(),
            "systemMeasureReuses": self.cache.system_measure_reuse_hits(),
            "spannerBoundsFull": self.cache.last_spanner_bounds_full(),
            "spannerBoundsRebuilt": self.cache.last_spanner_bounds_rebuilt(),
            "spannerContextClears": self.cache.last_spanner_context_clears(),
            "spannerBounds": self.cache.last_spanner_bounds(),
            "mmrPlanReused": self.cache.last_mmr_plan_reused(),
            "frameBytes": self.last_frame_bytes,
            "patchFrame": self.last_frame_was_patch,
            "horizonChunksReused": self.cache.last_horizon_chunks_reused(),
            "horizonStaffExtentsReused": self.cache.last_horizon_staff_extents_reused(),
            "horizonTieMapsReused": self.cache.last_horizon_tie_maps_reused(),
            "cacheHits": self.cache.last_hits(),
            "cacheMisses": self.cache.last_misses(),
        })
        .to_string()
    }

    /// Lever 2 step 4 (B-full): enable/disable the per-system wholesale
    /// layout-reuse store. Off by default — the live app keeps the shipped
    /// per-measure-retention path until the editor perf test confirms the
    /// patch-path win. When on, a clean system is moved back in wholesale on
    /// each edit (skipping the per-measure HashMap churn + cross-staff fix).
    /// Byte-identical to the off path (proven by the engine oracle).
    pub fn set_system_layout_reuse(&mut self, enabled: bool) {
        self.cache.set_system_layout_reuse_enabled(enabled);
    }

    /// Layout a single part with cache. Returns DisplayList JSON.
    /// Parses the full MNX JSON and retains the Score internally.
    pub fn compute_layout_cached(
        &mut self,
        mnx_json: &str,
        part_index: usize,
        spatium: f64,
        page_width: f64,
        page_setup_json: Option<String>,
    ) -> Result<String, JsValue> {
        let score = parse_reconciled_score(mnx_json)?;
        if part_index >= score.parts.len() {
            return Err(JsValue::from_str(&format!(
                "Part index {part_index} is out of bounds for a score with {} parts",
                score.parts.len()
            )));
        }

        let config = build_config(spatium, page_width, page_setup_json.as_deref())?;
        let mut display_list =
            layout_score_cached(&score, part_index, &config, Some(&mut self.cache));
        self.score = Some(score);

        record_page_fit(&mut display_list, &config);
        display_list_json(&display_list)
    }

    /// Layout all parts (full score) with cache. Returns DisplayList JSON.
    /// Parses the full MNX JSON and retains the Score internally.
    pub fn compute_full_score_layout_cached(
        &mut self,
        mnx_json: &str,
        spatium: f64,
        page_width: f64,
        page_setup_json: Option<String>,
        score_index: Option<usize>,
    ) -> Result<String, JsValue> {
        let display_list = self.compute_full_score_layout_cached_dl(
            mnx_json,
            spatium,
            page_width,
            page_setup_json,
            score_index,
        )?;

        display_list_json(&display_list)
    }

    /// Binary sibling of [`Self::compute_full_score_layout_cached`]. Returns the
    /// packed `Float32Array` so the worker can `transfer` it to the main thread
    /// zero-copy, avoiding a multi-megabyte JSON serialize + structured-clone +
    /// `JSON.parse` of the full display list on initial load of large scores.
    pub fn compute_full_score_layout_cached_binary(
        &mut self,
        mnx_json: &str,
        spatium: f64,
        page_width: f64,
        page_setup_json: Option<String>,
        score_index: Option<usize>,
    ) -> Result<js_sys::Float32Array, JsValue> {
        let display_list = self.compute_full_score_layout_cached_dl(
            mnx_json,
            spatium,
            page_width,
            page_setup_json,
            score_index,
        )?;
        let binary = display_list.to_binary();
        self.last_frame_bytes = binary.len() * std::mem::size_of::<f32>();
        self.last_frame_was_patch = false;
        Ok(js_sys::Float32Array::from(binary.as_slice()))
    }

    fn compute_full_score_layout_cached_dl(
        &mut self,
        mnx_json: &str,
        spatium: f64,
        page_width: f64,
        page_setup_json: Option<String>,
        score_index: Option<usize>,
    ) -> Result<DisplayList, JsValue> {
        let score = parse_reconciled_score(mnx_json)?;
        if self.score.as_ref().is_some_and(|previous| {
            previous.layouts != score.layouts || previous.scores != score.scores
        }) {
            self.cache.invalidate();
        }

        let config = build_config(spatium, page_width, page_setup_json.as_deref())?;

        let mut display_list = if !score.scores.is_empty() {
            layout_with_mnx_scores_cached(
                &score,
                &config,
                score_index.unwrap_or(0),
                Some(&mut self.cache),
            )
        } else {
            layout_full_score_cached(&score, &config, Some(&mut self.cache))
        };

        self.score = Some(score);

        record_page_fit(&mut display_list, &config);
        Ok(display_list)
    }

    /// Re-layout the already-retained Score for a (possibly different) score
    /// view / config WITHOUT re-parsing the MNX JSON. Returns DisplayList JSON.
    ///
    /// This is the fast path for switching score views (layouts) on large
    /// scores: the parsed + reconciled Score is reused and the measure-level
    /// cache absorbs unchanged horizontal spacing, so only the system assembly
    /// for the new view is recomputed. Errors if no score is retained, in which
    /// case the caller must fall back to `compute_full_score_layout_cached`.
    pub fn relayout_retained_score_cached(
        &mut self,
        spatium: f64,
        page_width: f64,
        page_setup_json: Option<String>,
        score_index: Option<usize>,
    ) -> Result<String, JsValue> {
        let display_list = self.relayout_retained_score_display_list(
            spatium,
            page_width,
            page_setup_json,
            score_index,
        )?;

        display_list_json(&display_list)
    }

    /// Binary sibling of [`Self::relayout_retained_score_cached`]. Returns the
    /// packed `Float32Array` so the worker can `transfer` it to the main thread
    /// zero-copy (avoiding a Comlink structured-clone of the display list).
    pub fn relayout_retained_score_cached_binary(
        &mut self,
        spatium: f64,
        page_width: f64,
        page_setup_json: Option<String>,
        score_index: Option<usize>,
    ) -> Result<js_sys::Float32Array, JsValue> {
        let display_list = self.relayout_retained_score_display_list(
            spatium,
            page_width,
            page_setup_json,
            score_index,
        )?;
        Ok(display_list_binary(&display_list))
    }

    fn relayout_retained_score_display_list(
        &mut self,
        spatium: f64,
        page_width: f64,
        page_setup_json: Option<String>,
        score_index: Option<usize>,
    ) -> Result<DisplayList, JsValue> {
        let score = self
            .score
            .as_ref()
            .ok_or_else(|| JsValue::from_str("No score retained."))?;

        let config = build_config(spatium, page_width, page_setup_json.as_deref())?;

        Ok(layout_retained_score(
            score,
            &config,
            score_index,
            &mut self.cache,
        ))
    }

    /// Apply a measure/root-settings patch and re-layout incrementally.
    ///
    /// The patch JSON format:
    /// ```json
    /// {
    ///   "globalMeasures": { "3": { ... GlobalMeasure JSON ... } },
    ///   "partMeasures": { "0": { "3": { ... PartMeasure JSON ... } } },
    ///   "timeSignatures": { "score": { "scale": 1.5 } }
    /// }
    /// ```
    ///
    /// Only the specified measures are re-parsed and replaced in the retained
    /// Score model. The layout cache handles skipping unchanged measures.
    /// Falls back to full parse if no score is retained.
    pub fn apply_patch_and_layout(
        &mut self,
        patch_json: &str,
        spatium: f64,
        page_width: f64,
        page_setup_json: Option<String>,
        score_index: Option<usize>,
    ) -> Result<String, JsValue> {
        let display_list = self.apply_patch_and_layout_display_list(
            patch_json,
            spatium,
            page_width,
            page_setup_json,
            score_index,
        )?;

        display_list_json(&display_list)
    }

    /// Apply a measure-level patch and return a binary display list.
    pub fn apply_patch_and_layout_binary(
        &mut self,
        patch_json: &str,
        spatium: f64,
        page_width: f64,
        page_setup_json: Option<String>,
        score_index: Option<usize>,
    ) -> Result<js_sys::Float32Array, JsValue> {
        let display_list = self.apply_patch_and_layout_display_list(
            patch_json,
            spatium,
            page_width,
            page_setup_json,
            score_index,
        )?;
        Ok(display_list_binary(&display_list))
    }

    /// Apply a measure-level patch and return a PATCH-FRAME delta when the
    /// incremental path is available, else a full binary display list.
    ///
    /// The returned `Float32Array` is tagged at element 0:
    ///   - `0.0` → full frame: the remainder is `DisplayList::to_binary()`.
    ///   - `1.0` → patch frame: the remainder is the packed patch (changed
    ///     systems + per-system shifts). The client reassembles against its
    ///     retained per-system segment array.
    ///
    /// Only the auto-flow (paginated) layout path emits patch frames; all other
    /// paths (explicit pages, single-page) return a full frame transparently.
    pub fn apply_patch_and_layout_patch_frame_binary(
        &mut self,
        patch_json: &str,
        spatium: f64,
        page_width: f64,
        page_setup_json: Option<String>,
        score_index: Option<usize>,
    ) -> Result<js_sys::Float32Array, JsValue> {
        self.cache.set_patch_frame_enabled(true);

        let result = self.apply_patch_and_layout_display_list(
            patch_json,
            spatium,
            page_width,
            page_setup_json,
            score_index,
        );
        if let Ok(display_list) = &result {
            self.cache
                .set_pending_page_overflows(display_list.page_overflows.clone());
        }
        let pending = self.cache.take_pending_patch_binary();
        self.cache.set_patch_frame_enabled(false);

        let display_list = result?;

        let mut out: Vec<f32> = Vec::new();
        let was_patch = pending.is_some();
        if let Some(patch_bin) = pending {
            out.reserve(patch_bin.len() + 1);
            out.push(1.0);
            out.extend_from_slice(&patch_bin);
        } else {
            let full = display_list.to_binary();
            out.reserve(full.len() + 1);
            out.push(0.0);
            out.extend_from_slice(&full);
        }
        self.last_frame_bytes = out.len() * std::mem::size_of::<f32>();
        self.last_frame_was_patch = was_patch;
        Ok(js_sys::Float32Array::from(out.as_slice()))
    }
    /// Use when structural changes occur (parts added/removed, etc.).
    pub fn full_layout(
        &mut self,
        mnx_json: &str,
        spatium: f64,
        page_width: f64,
        page_setup_json: Option<String>,
        score_index: Option<usize>,
    ) -> Result<String, JsValue> {
        let score = parse_reconciled_score(mnx_json)?;

        let config = build_config(spatium, page_width, page_setup_json.as_deref())?;

        // Invalidate cache on structural change
        self.cache.invalidate();

        let mut display_list = if !score.scores.is_empty() {
            layout_with_mnx_scores(&score, &config, score_index.unwrap_or(0))
        } else if score.parts.len() == 1 {
            layout_score(&score, 0, &config)
        } else {
            layout_full_score(&score, &config)
        };

        self.score = Some(score);

        record_page_fit(&mut display_list, &config);
        display_list_json(&display_list)
    }

    /// Invalidate the entire layout cache (e.g. after a config change).
    pub fn invalidate_cache(&mut self) {
        self.cache.invalidate();
    }

    /// Get cache stats from the last layout pass: [hits, misses].
    pub fn cache_stats(&self) -> Vec<usize> {
        vec![self.cache.last_hits(), self.cache.last_misses()]
    }

    /// Check if a score is retained (patch API is available).
    pub fn has_retained_score(&self) -> bool {
        self.score.is_some()
    }
}
