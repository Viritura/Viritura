//! The retained slur and tie source index that system openings consult for
//! incoming-curve padding: it must answer exactly like a scan of every
//! earlier measure, stay current through local edits, and re-index only the
//! measures an edit rewrites.

use super::test_helpers::{
    assert_cached_mnx_matches_fresh, assert_cached_mnx_matches_fresh_within,
    setup_cache_with_scoped_reuse,
};
use crate::layout::cache::{DirtyRegion, LayoutCache, ScorePatchChanges};
use crate::layout::measure::{
    indexed_system_start_continuation_padding, system_start_continuation_padding,
    system_start_continuation_padding_indexed, take_continuation_measure_scans,
    take_widest_continuation_extension, IncomingContinuations,
};
use crate::layout::*;
use crate::parse::parse_mnx;
use crate::promote::promote_part_measure_json;
use serde_json::{json, Value};

/// One staff of quarter-note bars with slurs and ties reaching across one to
/// four barlines, some onto first onsets (which reserve opening room) and
/// some onto later beats (which do not).
fn continuation_document(count: usize) -> Value {
    let measures: Vec<Value> = (0..count)
        .map(|m| {
            let content: Vec<Value> = (0..4)
                .map(|k| {
                    let step = ["G", "B", "D", "G"][k];
                    let mut note =
                        json!({"id": format!("n{m}_{k}"), "pitch": {"step": step, "octave": 4}});
                    if k == 3 && m % 4 == 1 && m + 1 < count {
                        note["ties"] = json!([{"target": format!("n{}_0", m + 1)}]);
                    }
                    let mut event = json!({
                        "id": format!("e{m}_{k}"),
                        "duration": {"base": "quarter"},
                        "notes": [note]
                    });
                    let span = 1 + m % 4;
                    if k == 2 && m % 3 == 0 && m + span < count {
                        event["slurs"] = json!([{"target": format!("e{}_0", m + span)}]);
                    }
                    if k == 1 && m % 5 == 2 && m + 1 < count {
                        event["slurs"] = json!([{"target": format!("e{}_1", m + 1)}]);
                    }
                    event
                })
                .collect();
            json!({"sequences": [{"content": content}]})
        })
        .collect();
    let mut global: Vec<Value> = vec![json!({}); count];
    global[0] = json!({"time": {"count": 4, "unit": 4}});
    json!({
        "mnx": {"version": 1},
        "global": {"measures": global},
        "parts": [{"id": "p1", "measures": measures}],
        "layouts": [{"id": "L", "content": [{"type": "staff", "sources": [{"part": "p1"}]}]}],
        "scores": [{"name": "Score", "layout": "L"}]
    })
}

/// The 816 px page, the editor's paged view, and the editor's stitched
/// Horizon view.
fn views() -> [(&'static str, LayoutConfig); 3] {
    [
        (
            "816 page",
            LayoutConfig {
                page_width: Some(816.0),
                ..LayoutConfig::default()
            },
        ),
        (
            "editor page",
            LayoutConfig {
                page_width: Some(2520.0),
                page_height: 237.6,
                page_margin_top: 12.0,
                page_margin_bottom: 12.0,
                page_margin_left: 12.0,
                page_margin_right: 12.0,
                ..LayoutConfig::default()
            },
        ),
        (
            "horizon",
            LayoutConfig {
                page_width: None,
                horizon_chunk_width: Some(3000.0),
                ..LayoutConfig::default()
            },
        ),
    ]
}

/// Replace the given bars from `value` and classify the edit the way the
/// editor's patch path does.
fn apply_edit(
    cache: &mut LayoutCache,
    score: &mut crate::model::Score,
    value: &Value,
    measures: &[usize],
) {
    let mut changes = ScorePatchChanges::default();
    for &measure in measures {
        let previous = std::mem::replace(
            &mut score.parts[0].measures[measure],
            promote_part_measure_json(&value["parts"][0]["measures"][measure]).unwrap(),
        );
        changes.include_part_measure(
            &previous,
            &score.parts[0].measures[measure],
            measure,
            &score.global.measures,
        );
    }
    let start = *measures.iter().min().unwrap();
    let end = *measures.iter().max().unwrap();
    cache.set_pending_classified_dirty_region(
        DirtyRegion::local_part_measures(start, end, vec![true]),
        changes,
    );
}

/// The retained index equals one built from scratch, and answers like the
/// scan for every measure. Returns how many measures have an incoming curve.
#[track_caller]
fn assert_index_matches_scan(cache: &LayoutCache, label: &str) -> usize {
    let config = LayoutConfig {
        page_width: Some(816.0),
        ..LayoutConfig::default()
    };
    let (resolved, index) = cache
        .resolved_staff_continuations(0)
        .expect("scoped resolve retains the staff");
    assert_eq!(
        index,
        &IncomingContinuations::new(resolved),
        "{label}: retained index drifted from a fresh build"
    );
    let mut incoming = 0;
    let mut forward = IncomingContinuations::default();
    for measure in 0..resolved.len() {
        let scanned = system_start_continuation_padding(resolved, measure, config.sp, &config);
        let indexed =
            indexed_system_start_continuation_padding(resolved, index, measure, config.sp, &config);
        let forwarded = system_start_continuation_padding_indexed(
            resolved,
            &mut forward,
            measure,
            config.sp,
            &config,
        );
        assert_eq!(
            indexed.to_bits(),
            scanned.to_bits(),
            "{label}: m{measure} opening padding differs from the scan"
        );
        assert_eq!(
            forwarded.to_bits(),
            scanned.to_bits(),
            "{label}: m{measure} pass-local padding differs from the scan"
        );
        incoming += usize::from(scanned > 0.0);
    }
    incoming
}

#[test]
fn forward_continuations_extend_only_over_unindexed_measures() {
    let (_, config) = views().into_iter().next().unwrap();
    let score = parse_mnx(&continuation_document(24).to_string()).unwrap();
    let mut cache = setup_cache_with_scoped_reuse();
    layout_with_mnx_scores_cached(&score, &config, 0, Some(&mut cache));
    let (resolved, _) = cache.resolved_staff_continuations(0).unwrap();
    let mut forward = IncomingContinuations::default();
    take_continuation_measure_scans();
    take_widest_continuation_extension();

    for measure in 0..resolved.len() {
        system_start_continuation_padding_indexed(
            resolved,
            &mut forward,
            measure,
            config.sp,
            &config,
        );
    }
    assert_eq!(take_continuation_measure_scans(), resolved.len() - 1);
    assert_eq!(take_widest_continuation_extension(), 1);

    for measure in [1, resolved.len() / 2, resolved.len() - 1] {
        system_start_continuation_padding_indexed(
            resolved,
            &mut forward,
            measure,
            config.sp,
            &config,
        );
    }
    assert_eq!(take_continuation_measure_scans(), 0);
    assert_eq!(take_widest_continuation_extension(), 0);
}

#[test]
fn incoming_continuations_match_scan_and_cold_layout_through_edits() {
    for (view, config) in views() {
        let mut value = continuation_document(24);
        let mut score = parse_mnx(&value.to_string()).unwrap();
        let mut cache = setup_cache_with_scoped_reuse();
        assert_cached_mnx_matches_fresh(&score, &config, &mut cache);
        assert!(
            assert_index_matches_scan(&cache, view) > 0,
            "{view}: fixture must place incoming curves on first onsets"
        );

        let first_event =
            |m: usize, k: usize| format!("/parts/0/measures/{m}/sequences/0/content/{k}");
        let steps: [(&str, Vec<usize>); 6] = [
            ("add slur", vec![7]),
            ("retarget slur", vec![7]),
            ("move slur", vec![7, 8]),
            ("remove tie", vec![9]),
            ("add tie", vec![10]),
            ("retarget tie", vec![10]),
        ];
        for (step, measures) in steps {
            match step {
                "add slur" => {
                    value.pointer_mut(&first_event(7, 0)).unwrap()["slurs"] =
                        json!([{"target": "e11_0"}]);
                }
                "retarget slur" => {
                    value.pointer_mut(&first_event(7, 0)).unwrap()["slurs"] =
                        json!([{"target": "e9_0"}]);
                }
                "move slur" => {
                    let slurs = value
                        .pointer_mut(&first_event(7, 0))
                        .unwrap()
                        .as_object_mut()
                        .unwrap()
                        .remove("slurs")
                        .unwrap();
                    value.pointer_mut(&first_event(8, 1)).unwrap()["slurs"] = slurs;
                }
                "remove tie" => {
                    value.pointer_mut(&first_event(9, 3)).unwrap()["notes"][0]
                        .as_object_mut()
                        .unwrap()
                        .remove("ties")
                        .unwrap();
                }
                "add tie" => {
                    value.pointer_mut(&first_event(10, 3)).unwrap()["notes"][0]["ties"] =
                        json!([{"target": "n11_0"}]);
                }
                _ => {
                    value.pointer_mut(&first_event(10, 3)).unwrap()["notes"][0]["ties"] =
                        json!([{"target": "n13_0"}]);
                }
            }
            apply_edit(&mut cache, &mut score, &value, &measures);
            let label = format!("{view} {step}");
            // Reused systems below a changed one are translated rather than
            // recomputed, which can move the last bit of their curves.
            assert_cached_mnx_matches_fresh_within(&score, &config, &mut cache, 1e-9);
            assert_index_matches_scan(&cache, &label);
            assert!(
                (1..=cache.last_resolved_span())
                    .contains(&cache.last_continuation_measures_indexed()),
                "{label}: re-indexed {} measures for a resolve span of {}",
                cache.last_continuation_measures_indexed(),
                cache.last_resolved_span()
            );
        }
    }
}

#[test]
fn incoming_continuation_reindexing_is_flat_in_score_length() {
    let (_, config) = views().into_iter().nth(1).unwrap();
    let mut first: Option<Vec<usize>> = None;
    for count in [24, 72, 240] {
        let mut value = continuation_document(count);
        let mut score = parse_mnx(&value.to_string()).unwrap();
        let mut cache = setup_cache_with_scoped_reuse();
        layout_with_mnx_scores_cached(&score, &config, 0, Some(&mut cache));
        assert_eq!(cache.last_continuation_measures_indexed(), count);

        let mut counts = Vec::new();
        for measure in [0, count / 2, count - 1] {
            let pitch = format!("/parts/0/measures/{measure}/sequences/0/content/1/notes/0/pitch");
            value.pointer_mut(&pitch).unwrap()["octave"] = json!(5);
            apply_edit(&mut cache, &mut score, &value, &[measure]);
            layout_with_mnx_scores_cached(&score, &config, 0, Some(&mut cache));
            counts.push(cache.last_continuation_measures_indexed());
        }
        assert!(
            counts.iter().all(|&indexed| (1..=2).contains(&indexed)),
            "bars={count}: re-indexed {counts:?} measures for one-bar edits"
        );
        if let Some(first) = &first {
            assert_eq!(&counts, first, "bars={count}: work grew with score length");
        } else {
            first = Some(counts);
        }
    }
}
