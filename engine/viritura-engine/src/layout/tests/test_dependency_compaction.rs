//! Cross-system dependency compaction and slur-plan reuse across edits.
//!
//! Every edit is checked by reconstructing the patch frame against a fresh
//! layout of the same score, while the counters prove which edits reused the
//! cached compaction predicate and slur plan.

use super::test_patch_frame::{assert_binary_matches, reconstruct};
use crate::layout::cache::LayoutCache;
use crate::layout::config::LayoutConfig;
use crate::layout::layout_with_mnx_scores_cached;
use crate::model::{Score, SequenceContent};
use crate::parse::parse_mnx;
use crate::reconcile::reconcile_score;

/// Two staves, one measure per system: a long slur on the top staff and a
/// cross-system tie on the bottom staff.
fn fixture() -> Score {
    let part_measures = |part: usize| {
        (0..8)
            .map(|measure| {
                let mut note = serde_json::json!({
                    "id": format!("p{part}n{measure}"),
                    "pitch": {"step": "C", "octave": 4}
                });
                if part == 1 && measure == 2 {
                    note["ties"] = serde_json::json!([{"target": "p1n3"}]);
                }
                let mut event = serde_json::json!({
                    "id": format!("p{part}e{measure}"),
                    "duration": {"base": "whole"},
                    "notes": [note]
                });
                if part == 0 && measure == 0 {
                    event["slurs"] = serde_json::json!([{"target": "p0e5", "side": "up"}]);
                }
                serde_json::json!({"sequences": [{"content": [event]}]})
            })
            .collect::<Vec<_>>()
    };
    let json = serde_json::json!({
        "mnx": {"version": 1},
        "global": {"measures": (0..8).map(|measure| {
            if measure == 0 {
                serde_json::json!({"id": "m0", "time": {"count": 4, "unit": 4}})
            } else {
                serde_json::json!({"id": format!("m{measure}")})
            }
        }).collect::<Vec<_>>()},
        "parts": [
            {"id": "P0", "measures": part_measures(0)},
            {"id": "P1", "measures": part_measures(1)}
        ],
        "layouts": [{"id": "L", "content": [
            {"type": "staff", "sources": [{"part": "P0"}]},
            {"type": "staff", "sources": [{"part": "P1"}]}
        ]}],
        "scores": [{"name": "Full score", "layout": "L", "_x": {"viritura": {
            "layoutBreaks": (1..8).map(|measure| {
                serde_json::json!({"measure": format!("m{measure}"), "kind": "system"})
            }).collect::<Vec<_>>()
        }}}]
    });
    let mut score = parse_mnx(&json.to_string()).expect("compaction fixture parses");
    reconcile_score(&mut score);
    score
}

#[derive(Clone, Copy, Debug)]
enum Edit {
    Octave,
    Sharp,
    Step,
    RetargetSlur,
    RemoveTie,
    RestoreTie,
    AddDistantSlur,
}

impl Edit {
    /// Whether the edit leaves every slur, glissando and tie source and
    /// target unchanged, so compaction and planning may be reused.
    fn keeps_dependencies(self) -> bool {
        matches!(self, Edit::Octave | Edit::Sharp | Edit::Step)
    }

    /// Whether the edit changes slurs. Tie edits on a staff no slur touches
    /// leave everything slur planning reads unchanged, so the plan replays.
    fn changes_slurs(self) -> bool {
        matches!(self, Edit::RetargetSlur | Edit::AddDistantSlur)
    }
}

fn apply(score: &mut Score, part: usize, measure: usize, edit: Edit) {
    let SequenceContent::Event(event) =
        &mut score.parts[part].measures[measure].sequences[0].content[0]
    else {
        panic!("fixture contains an event");
    };
    let note = &mut event.notes.as_mut().expect("fixture event has notes")[0];
    match edit {
        Edit::Octave => note.pitch.octave = 5,
        Edit::Sharp => note.pitch.alter = Some(1),
        Edit::Step => note.pitch.step = "D".to_string(),
        Edit::RetargetSlur => event.slurs.as_mut().unwrap()[0].target = "p0e4".to_string(),
        Edit::RemoveTie => note.ties = None,
        Edit::RestoreTie => {
            note.ties = Some(vec![serde_json::from_value(
                serde_json::json!({"target": "p1n3"}),
            )
            .unwrap()]);
        }
        Edit::AddDistantSlur => {
            event.slurs = Some(vec![crate::model::Slur {
                target: "p1e6".to_string(),
                side: Some("down".to_string()),
                side_end: None,
                line_type: None,
                start_note: None,
                end_note: None,
                shape: None,
            }]);
        }
    }
}

#[test]
fn dependency_compaction_reuse_matches_fresh_layout_across_edit_kinds() {
    // Consecutive edits land in different systems, a sharp widens a system
    // inside the slur span (shifting later Horizon chunks), and dependency
    // edits must update the predicate before the next local edit reuses it.
    let steps = [
        (1, 7, Edit::Octave),
        (0, 2, Edit::Sharp),
        (1, 4, Edit::Step),
        (0, 0, Edit::RetargetSlur),
        (1, 6, Edit::Octave),
        (1, 2, Edit::RemoveTie),
        (1, 5, Edit::Step),
        (1, 2, Edit::RestoreTie),
        (1, 1, Edit::AddDistantSlur),
        (0, 3, Edit::Octave),
    ];
    for chunked in [false, true] {
        let mut score = fixture();
        let config = LayoutConfig {
            page_width: (!chunked).then_some(600.0),
            horizon_chunk_width: chunked.then_some(1.0),
            ..LayoutConfig::default()
        };
        let mut cache = super::test_helpers::setup_cache_with_scoped_reuse();
        cache.set_patch_frame_enabled(true);
        layout_with_mnx_scores_cached(&score, &config, 0, Some(&mut cache));
        let seed = cache.take_pending_patch().expect("seed emits a patch");
        assert!(seed.placements.len() >= 6, "fixture must span systems");
        let (_, mut segments) = reconstruct(&seed, &[]);
        assert!(!cache.last_slur_plan_reused(), "seed has no plan to reuse");

        for (step, &(part, measure, edit)) in steps.iter().enumerate() {
            let context = format!("step {step} {edit:?}, chunked={chunked}");
            let previous = score.parts[part].measures[measure].clone();
            apply(&mut score, part, measure, edit);
            reconcile_score(&mut score);
            super::test_helpers::set_classified_measure_edit(
                &mut cache, &score, part, measure, &previous,
            );
            layout_with_mnx_scores_cached(&score, &config, 0, Some(&mut cache));
            let patch = cache.take_pending_patch().expect("edit emits a patch");
            let (actual, next) = reconstruct(&patch, &segments);
            segments = next;
            let expected = layout_with_mnx_scores_cached(&score, &config, 0, None);
            assert_binary_matches(&expected, &actual, &context);

            let (filtered, collected) = cache.last_dependency_compaction();
            if edit.keeps_dependencies() {
                assert!(
                    filtered < collected,
                    "{context}: only the edited system may be filtered, {filtered}/{collected}"
                );
                assert!(
                    cache.last_slur_plan_reused(),
                    "{context}: plan must be reused"
                );
            } else {
                assert_eq!(
                    cache.last_slur_plan_reused(),
                    !edit.changes_slurs(),
                    "{context}: plan reuse must follow slur changes"
                );
            }
        }
    }
}

#[test]
fn dependency_rebuild_fallback_matches_fresh_layout() {
    // A distant slur re-collects most systems, so compaction and planning
    // take the rebuild path. That pass and the local edits after it, which
    // go back to per-block updates, must match a cold layout.
    let steps = [
        (1, 7, Edit::Octave, (false, false)),
        (1, 1, Edit::AddDistantSlur, (true, true)),
        (0, 3, Edit::Octave, (false, false)),
        (1, 5, Edit::Step, (false, false)),
    ];
    for chunked in [false, true] {
        let mut score = fixture();
        let config = LayoutConfig {
            page_width: (!chunked).then_some(600.0),
            horizon_chunk_width: chunked.then_some(1.0),
            ..LayoutConfig::default()
        };
        let mut cache = super::test_helpers::setup_cache_with_scoped_reuse();
        cache.set_patch_frame_enabled(true);
        cache.capture_spanner_snapshot();
        layout_with_mnx_scores_cached(&score, &config, 0, Some(&mut cache));
        let seed = cache.take_pending_patch().expect("seed emits a patch");
        let (_, mut segments) = reconstruct(&seed, &[]);

        for (step, &(part, measure, edit, rebuilds)) in steps.iter().enumerate() {
            let context = format!("step {step} {edit:?}, chunked={chunked}");
            let previous = score.parts[part].measures[measure].clone();
            apply(&mut score, part, measure, edit);
            reconcile_score(&mut score);
            super::test_helpers::set_classified_measure_edit(
                &mut cache, &score, part, measure, &previous,
            );
            layout_with_mnx_scores_cached(&score, &config, 0, Some(&mut cache));
            assert_eq!(cache.last_dependency_rebuilds(), rebuilds, "{context}");
            if !rebuilds.1 {
                assert!(
                    cache.last_slur_plan_reused(),
                    "{context}: plan must be reused"
                );
            }
            let patch = cache.take_pending_patch().expect("edit emits a patch");
            let (actual, next) = reconstruct(&patch, &segments);
            segments = next;
            let mut fresh = if chunked {
                cache.fresh_cache_with_horizon_partition(&config)
            } else {
                LayoutCache::new()
            };
            fresh.capture_spanner_snapshot();
            let expected = layout_with_mnx_scores_cached(&score, &config, 0, Some(&mut fresh));
            assert_binary_matches(&expected, &actual, &context);
            cache.assert_spanner_snapshot_matches(&fresh);
        }
    }
}
