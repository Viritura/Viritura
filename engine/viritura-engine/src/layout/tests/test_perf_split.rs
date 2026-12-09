// Manual timing probe (run with `--ignored --nocapture`) that splits the
// per-edit WASM back-half into its two O(N) halves: the layout pass vs. the
// `to_binary` encode. This decides whether the incremental-display-list Phase 1
// should segment the *encode* (medium effort) or the *layout* (large effort).
//
// Not a correctness gate — `#[ignore]` so it never runs in CI. Invoke with:
//   cargo test -p viritura-engine --lib perf_split_rhapsody -- --ignored --nocapture

use crate::layout::cache::LayoutCache;
use crate::layout::config::LayoutConfig;
use crate::layout::layout_with_mnx_scores_cached;
use crate::model::{Score, SequenceContent};
use crate::parse::parse_mnx;
use crate::reconcile::reconcile_score;
use std::time::Instant;

fn probe_oracle_from() -> usize {
    assert!(
        std::env::var_os("PROBE_REUSE_STALE_OVERLAY").is_none()
            || std::env::var_os("PROBE_ORACLE").is_none(),
        "the stale-overlay experiment intentionally bypasses correctness checks",
    );
    std::env::var("PROBE_ORACLE_FROM")
        .map(|value| value.parse().expect("PROBE_ORACLE_FROM must be an integer"))
        .unwrap_or(0)
}

#[test]
#[ignore = "manual release-mode score-length scaling probe"]
fn perf_no_reflow_local_edit_scaling() {
    use crate::layout::cache::{DirtyRegion, RangeScope};
    use serde_json::json;

    for (mode, config) in [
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
                horizon_chunk_width: Some(816.0),
                ..LayoutConfig::default()
            },
        ),
    ] {
        for count in [24, 72, 240] {
            let mut measures = vec![json!({}); count];
            measures[0] = json!({"time": {"count": 4, "unit": 4}, "repeatStart": {}});
            measures[7] = json!({"repeatEnd": {}});
            let mut staff = (0..count)
                .map(|index| {
                    json!({"sequences": [{"content": [{
                        "id": format!("event{index}"),
                        "duration": {"base": "whole"},
                        "notes": [{"pitch": {"step": "G", "octave": 4}}]
                    }]}]})
                })
                .collect::<Vec<_>>();
            staff[0]["clefs"] = json!([{"clef": {"sign": "G", "staffPosition": -2}}]);
            let mut source = json!({
                "mnx": {"version": 1},
                "global": {"measures": measures},
                "parts": [{"id": "p1", "measures": staff}],
                "layouts": [{"id": "L", "content": [{"type": "staff", "sources": [{"part": "p1"}]}]}],
                "scores": [{"name": "Score", "layout": "L"}]
            });
            let mut cache = LayoutCache::new();
            cache.set_range_scope(RangeScope {
                scoped_resolve: true,
                scoped_precompute: true,
                ..RangeScope::default()
            });
            cache.set_system_layout_reuse_enabled(true);
            cache.set_patch_frame_enabled(true);
            let score = parse_mnx(&source.to_string()).unwrap();
            let initial = layout_with_mnx_scores_cached(&score, &config, 0, Some(&mut cache));
            let mut segments = RetainedSegments::default();
            let initial =
                resolve_patch_frame(&mut segments, &initial, cache.take_pending_patch().as_ref());
            const EDIT: usize = 3;
            let original_positions = rounded_key(&initial.measure_bounds);
            for kind in ["pitch", "articulation"] {
                let event = &mut source["parts"][0]["measures"][EDIT]["sequences"][0]["content"][0];
                if kind == "pitch" {
                    event["notes"][0]["pitch"]["step"] = json!("A");
                } else {
                    event["markings"] = json!({"staccato": {"placement": "below"}});
                }
                let score = parse_mnx(&source.to_string()).unwrap();
                cache.set_pending_dirty_region(Some(DirtyRegion::local_part_measures(
                    EDIT,
                    EDIT,
                    vec![true],
                )));
                let start = Instant::now();
                let warm = layout_with_mnx_scores_cached(&score, &config, 0, Some(&mut cache));
                let elapsed = start.elapsed();
                let warm =
                    resolve_patch_frame(&mut segments, &warm, cache.take_pending_patch().as_ref());
                let cold = crate::layout::layout_with_mnx_scores(&score, &config, 0);
                assert_eq!(
                    rounded_key(&cold.measure_bounds),
                    original_positions,
                    "{mode}/{count}/{kind} reflowed"
                );
                assert_frame_metadata_matches(EDIT, &cold, &warm);
                assert_eq!(
                    cache.last_resolved_span(),
                    if kind == "pitch" { 2 } else { 1 },
                    "{mode}/{count}/{kind} performed unnecessary measure resolution",
                );
                eprintln!(
                    "{mode} {count:3} {kind:12} {:7.2} ms resolved={}/{} widths={} fresh={}",
                    elapsed.as_secs_f64() * 1000.0,
                    cache.last_resolved_span(),
                    cache.last_resolved_full_span(),
                    cache.last_width_span(),
                    cache.last_patch_fresh_systems(),
                );
            }
        }
    }
}

/// Multi-staff, multi-system companion to `perf_no_reflow_local_edit_scaling`:
/// one local pitch edit on a quarter-note grid of `PROBE_STAVES` staves at
/// `PROBE_COUNTS` lengths, printing every timing split so stages that grow
/// with score length stand out. Run with:
///   cargo test --release -p viritura-engine --lib perf_local_edit_split_scaling \
///     -- --ignored --nocapture --test-threads=1
#[test]
#[ignore = "manual release-mode per-split score-length scaling probe"]
fn perf_local_edit_split_scaling() {
    use crate::layout::cache::{DirtyRegion, RangeScope};
    use serde_json::json;

    let staves: usize = std::env::var("PROBE_STAVES")
        .ok()
        .and_then(|value| value.parse().ok())
        .unwrap_or(8);
    let counts: Vec<usize> = std::env::var("PROBE_COUNTS")
        .ok()
        .map(|value| value.split(',').map(|c| c.parse().unwrap()).collect())
        .unwrap_or_else(|| vec![64, 256, 1024]);
    let config = LayoutConfig {
        sp: 15.0,
        page_width: Some(2520.0),
        page_height: 297.0 / 1.25,
        page_margin_top: 12.0,
        page_margin_bottom: 12.0,
        page_margin_left: 12.0,
        page_margin_right: 12.0,
        ..LayoutConfig::default()
    };
    let mut table: Vec<(usize, Vec<(&'static str, f64)>)> = Vec::new();
    for &count in &counts {
        let mut measures = vec![json!({}); count];
        measures[0] = json!({"time": {"count": 4, "unit": 4}});
        let steps = ["C", "D", "E", "F", "G", "A", "B"];
        let parts: Vec<_> = (0..staves)
            .map(|staff| {
                let mut part_measures: Vec<_> = (0..count)
                    .map(|index| {
                        let content: Vec<_> = (0..4)
                            .map(|beat| {
                                json!({
                                    "id": format!("e{staff}_{index}_{beat}"),
                                    "duration": {"base": "quarter"},
                                    "notes": [{"pitch": {"step": steps[(index + beat) % 7], "octave": 4}}]
                                })
                            })
                            .collect();
                        json!({"sequences": [{"content": content}]})
                    })
                    .collect();
                part_measures[0]["clefs"] = json!([{"clef": {"sign": "G", "staffPosition": -2}}]);
                json!({"id": format!("p{staff}"), "measures": part_measures})
            })
            .collect();
        let layout_content: Vec<_> = (0..staves)
            .map(|staff| json!({"type": "staff", "sources": [{"part": format!("p{staff}")}]}))
            .collect();
        let mut source = json!({
            "mnx": {"version": 1},
            "global": {"measures": measures},
            "parts": parts,
            "layouts": [{"id": "L", "content": layout_content}],
            "scores": [{"name": "Score", "layout": "L"}]
        });
        let mut cache = LayoutCache::new();
        cache.set_range_scope(RangeScope {
            scoped_resolve: true,
            scoped_precompute: true,
            ..RangeScope::default()
        });
        cache.set_system_layout_reuse_enabled(true);
        cache.set_patch_frame_enabled(true);
        let score = parse_mnx(&source.to_string()).unwrap();
        let _ = layout_with_mnx_scores_cached(&score, &config, 0, Some(&mut cache));
        cache.take_pending_patch();
        let edit = count / 2;
        let mut samples: Vec<Vec<(&'static str, f64)>> = Vec::new();
        for round in 0..5 {
            let step = if round % 2 == 0 { "A" } else { "B" };
            source["parts"][0]["measures"][edit]["sequences"][0]["content"][1]["notes"][0]
                ["pitch"]["step"] = json!(step);
            let score = parse_mnx(&source.to_string()).unwrap();
            cache.set_pending_dirty_region(Some(DirtyRegion::local_part_measures(edit, edit, {
                let mut parts = vec![false; staves];
                parts[0] = true;
                parts
            })));
            crate::timing::set_enabled(true);
            let start = Instant::now();
            let dl = layout_with_mnx_scores_cached(&score, &config, 0, Some(&mut cache));
            let total = start.elapsed().as_secs_f64() * 1000.0;
            crate::timing::set_enabled(false);
            std::hint::black_box(&dl);
            cache.take_pending_patch();
            let mut splits = crate::timing::take_collected_splits();
            splits.push(("TOTAL", total));
            samples.push(splits);
        }
        eprintln!(
            "{count} measures x {staves} staves: systems {} fresh {}",
            cache.last_system_order().len(),
            cache.last_patch_fresh_systems()
        );
        let mut labels: Vec<&'static str> = samples
            .iter()
            .flat_map(|split| split.iter().map(|(label, _)| *label))
            .collect();
        labels.sort_unstable();
        labels.dedup();
        let medians = labels
            .into_iter()
            .map(|label| {
                let mut values: Vec<f64> = samples
                    .iter()
                    .map(|split| {
                        split
                            .iter()
                            .filter(|(name, _)| *name == label)
                            .map(|(_, ms)| ms)
                            .sum()
                    })
                    .collect();
                values.sort_by(f64::total_cmp);
                (label, values[values.len() / 2])
            })
            .collect();
        table.push((count, medians));
    }
    let labels: Vec<&'static str> = table[0].1.iter().map(|(label, _)| *label).collect();
    let mut rows: Vec<(f64, String)> = labels
        .iter()
        .map(|label| {
            let values: Vec<f64> = table
                .iter()
                .map(|(_, medians)| {
                    medians
                        .iter()
                        .find(|(name, _)| name == label)
                        .map_or(0.0, |(_, ms)| *ms)
                })
                .collect();
            let line = values
                .iter()
                .map(|ms| format!("{ms:8.2}"))
                .collect::<String>();
            (*values.last().unwrap(), format!("{line}  {}", label.trim()))
        })
        .collect();
    rows.sort_by(|a, b| b.0.total_cmp(&a.0));
    eprintln!("median ms per split for lengths {counts:?}:");
    for (_, row) in rows.iter().take(40) {
        eprintln!("{row}");
    }
}

#[test]
fn insertion_spanner_bounds_stop_at_dependency_frontier() {
    use crate::layout::cache::DirtyRegion;
    use crate::promote::promote_part_measure_json;
    use serde_json::json;

    const PARTS: usize = 4;
    const EDIT: usize = 4;
    for page in [false, true] {
        let mut first_counts = None;
        for count in [24, 72, 240] {
            let mut value = spanner_grid_document(count, PARTS);
            // A slur spanning several systems keeps intervening staves in
            // cross-system context, so plain edits there reach compaction.
            value["parts"][2]["measures"][1]["sequences"][0]["content"][0]["slurs"] =
                json!([{"target": "p2e13"}]);
            let config = LayoutConfig {
                page_width: page.then_some(360.0),
                horizon_chunk_width: (!page).then_some(200.0),
                page_margin_left: 1.0,
                page_margin_right: 1.0,
                ..Default::default()
            };
            let mut score = parse_mnx(&value.to_string()).unwrap();
            let mut cache = super::test_helpers::setup_cache_with_scoped_reuse();
            cache.set_patch_frame_enabled(true);
            cache.capture_spanner_snapshot();
            let mut counts = Vec::new();
            let mut retained = RetainedSegments::default();
            let initial = layout_with_mnx_scores_cached(&score, &config, 0, Some(&mut cache));
            resolve_patch_frame(&mut retained, &initial, cache.take_pending_patch().as_ref());

            // Overwrite a slur source, insert/retarget a tie, then overwrite its
            // remote target. Unrelated spanners remain on every other staff/bar.
            // Plain pitch and articulation edits follow, outside and inside
            // the long slur's context staves.
            for step in 0..7 {
                let (part, measure) = match step {
                    3 => (0, EDIT + 3),
                    6 => (2, EDIT + 4),
                    _ => (0, EDIT),
                };
                let event =
                    &mut value["parts"][part]["measures"][measure]["sequences"][0]["content"][0];
                match step {
                    0 => {
                        event.as_object_mut().unwrap().remove("slurs");
                        event["id"] = json!("inserted");
                    }
                    1 => event["notes"][0]["ties"] = json!([{"target": "p0n5"}]),
                    2 => event["notes"][0]["ties"] = json!([{"target": "p0n7"}]),
                    3 => event["id"] = json!("replaced-target"),
                    4 => event["notes"][0]["pitch"]["octave"] = json!(5),
                    5 => event["markings"] = json!({"accent": {}}),
                    _ => event["notes"][0]["pitch"]["octave"] = json!(3),
                }
                score.parts[part].measures[measure] =
                    promote_part_measure_json(&value["parts"][part]["measures"][measure]).unwrap();
                let mut edited = vec![false; PARTS];
                edited[part] = true;
                cache.set_pending_dirty_region(Some(DirtyRegion::local_part_measures(
                    measure, measure, edited,
                )));
                let display = layout_with_mnx_scores_cached(&score, &config, 0, Some(&mut cache));
                let rebuilt = cache.last_spanner_bounds_rebuilt();
                let (compacted, planned) = cache.last_dependency_work();
                counts.push((
                    rebuilt,
                    cache.last_spanner_context_clears(),
                    compacted,
                    planned,
                ));
                assert!(
                    (1..=PARTS * 6).contains(&rebuilt),
                    "page={page} bars={count} step={step}: recomputed {rebuilt} staff bounds"
                );
                assert!(
                    cache.last_resolved_span() <= 5,
                    "spanner propagation must not re-resolve remote content"
                );
                let frame = resolve_patch_frame(
                    &mut retained,
                    &display,
                    cache.take_pending_patch().as_ref(),
                );
                let mut fresh = if page {
                    LayoutCache::new()
                } else {
                    cache.fresh_cache_with_horizon_partition(&config)
                };
                fresh.capture_spanner_snapshot();
                let expected = layout_with_mnx_scores_cached(&score, &config, 0, Some(&mut fresh));
                let ink = audit_commands(&expected.commands, &frame.commands);
                assert_eq!(
                    ink.unchanged, ink.total,
                    "page={page} bars={count} step={step}"
                );
                assert_eq!(ink.removed, 0, "page={page} bars={count} step={step}");
                assert_frame_metadata_matches(measure, &expected, &frame);
                cache.assert_spanner_snapshot_matches(&fresh);
            }
            eprintln!(
                "spanner frontier page={page} bars={count} \
                 (rebuilt, cleared, compacted, planned)={counts:?}"
            );
            if let Some(first) = first_counts.as_ref() {
                assert_eq!(
                    &counts, first,
                    "page={page} bars={count}: work grew with score size"
                );
            } else {
                first_counts = Some(counts);
            }
        }
    }
}

fn spanner_grid_document(count: usize, parts: usize) -> serde_json::Value {
    use serde_json::json;
    let mut globals = vec![json!({}); count];
    globals[0] = json!({"time": {"count": 4, "unit": 4}});
    json!({
        "mnx": {"version": 1},
        "global": {"measures": globals},
        "parts": (0..parts).map(|part| {
            let measures = (0..count).map(|measure| {
                let mut event = json!({
                    "id": format!("p{part}e{measure}"),
                    "duration": {"base": "whole"},
                    "notes": [{"id": format!("p{part}n{measure}"),
                        "pitch": {"step": "C", "octave": 4}}]
                });
                if measure % 2 == 0 && measure + 1 < count {
                    event["slurs"] = json!([{"target": format!("p{part}e{}", measure + 1)}]);
                }
                json!({"sequences": [{"content": [event]}]})
            }).collect::<Vec<_>>();
            json!({"id": format!("p{part}"), "measures": measures})
        }).collect::<Vec<_>>(),
        "layouts": [{"id": "L", "content": (0..parts).map(|part|
            json!({"type": "staff", "sources": [{"part": format!("p{part}")}]})
        ).collect::<Vec<_>>()}],
        "scores": [{"name": "Score", "layout": "L"}]
    })
}

#[test]
fn spanner_endpoint_edits_match_full_across_page_breaks() {
    use crate::layout::cache::DirtyRegion;
    use crate::promote::promote_part_measure_json;
    use serde_json::json;

    for page in [false, true] {
        let config = LayoutConfig {
            page_width: page.then_some(240.0),
            page_height: 40.0,
            horizon_chunk_width: (!page).then_some(200.0),
            page_margin_left: 1.0,
            page_margin_right: 1.0,
            page_margin_top: 1.0,
            page_margin_bottom: 1.0,
            ..Default::default()
        };
        let mut value = spanner_grid_document(12, 2);
        let mut score = parse_mnx(&value.to_string()).unwrap();
        let mut cache = super::test_helpers::setup_cache_with_scoped_reuse();
        cache.set_patch_frame_enabled(true);
        cache.capture_spanner_snapshot();
        let mut retained = RetainedSegments::default();
        let initial = layout_with_mnx_scores_cached(&score, &config, 0, Some(&mut cache));
        let initial =
            resolve_patch_frame(&mut retained, &initial, cache.take_pending_patch().as_ref());
        assert!(
            !page || initial.pages.len() > 1,
            "exercise real page breaks"
        );
        for (step, measure) in [0, 0, 0, 10, 10, 11, 10, 10].into_iter().enumerate() {
            let event = &mut value["parts"][0]["measures"][measure]["sequences"][0]["content"][0];
            match step {
                0 => event["slurs"] = json!([{"target": "p0e8"}]),
                1 => event["slurs"] = json!([{"target": "p0e6"}]),
                2 | 3 => {
                    event.as_object_mut().unwrap().remove("slurs");
                }
                4 => event["notes"][0]["ties"] = json!([{"target": "p0n11"}]),
                5 => event["notes"][0]["id"] = json!("last-target"),
                6 => event["notes"][0]["ties"] = json!([{"target": "last-target"}]),
                _ => {
                    event["notes"][0].as_object_mut().unwrap().remove("ties");
                }
            }
            score.parts[0].measures[measure] =
                promote_part_measure_json(&value["parts"][0]["measures"][measure]).unwrap();
            cache.set_pending_dirty_region(Some(DirtyRegion::local_part_measures(
                measure,
                measure,
                vec![true, false],
            )));
            let display = layout_with_mnx_scores_cached(&score, &config, 0, Some(&mut cache));
            let frame =
                resolve_patch_frame(&mut retained, &display, cache.take_pending_patch().as_ref());
            let mut fresh = if page {
                LayoutCache::new()
            } else {
                cache.fresh_cache_with_horizon_partition(&config)
            };
            fresh.capture_spanner_snapshot();
            let expected = layout_with_mnx_scores_cached(&score, &config, 0, Some(&mut fresh));
            let ink = audit_commands(&expected.commands, &frame.commands);
            assert_eq!(ink.unchanged, ink.total, "page={page} step={step}");
            assert_eq!(ink.removed, 0, "page={page} step={step}");
            assert_frame_metadata_matches(measure, &expected, &frame);
            cache.assert_spanner_snapshot_matches(&fresh);
        }
    }
}

/// Output-side edit audit: how many of `next`'s commands are unchanged from
/// `prev`, identical apart from a vertical move, identical apart from any move,
/// or genuinely new. Multiset matching, coordinates rounded to 0.01 px.
#[derive(Default, Debug)]
struct CommandAudit {
    total: usize,
    unchanged: usize,
    moved_vertically: usize,
    moved_other: usize,
    changed: usize,
    removed: usize,
    top_dy: Vec<(i64, usize)>,
    top_moved_other: Vec<(String, usize)>,
}

fn round_json(value: serde_json::Value) -> serde_json::Value {
    match value {
        serde_json::Value::Number(n) => n.as_f64().map_or(serde_json::Value::Number(n), |f| {
            serde_json::json!((f * 100.0).round() as i64)
        }),
        serde_json::Value::Array(a) => a.into_iter().map(round_json).collect(),
        serde_json::Value::Object(o) => o.into_iter().map(|(k, v)| (k, round_json(v))).collect(),
        other => other,
    }
}

fn rounded_key<T: serde::Serialize + ?Sized>(value: &T) -> String {
    round_json(serde_json::to_value(value).expect("oracle value serializes")).to_string()
}

fn command_key(cmd: &crate::render::RenderCommand, normalize_x: bool, normalize_y: bool) -> String {
    let mut cmd = cmd.clone();
    if normalize_x || normalize_y {
        if let Some(b) = cmd.bbox() {
            cmd.translate_in_place(
                if normalize_x { -b.x } else { 0.0 },
                if normalize_y { -b.y } else { 0.0 },
            );
        }
    }
    rounded_key(&cmd)
}

fn audit_commands(
    prev: &[crate::render::RenderCommand],
    next: &[crate::render::RenderCommand],
) -> CommandAudit {
    use std::collections::HashMap;
    let mut audit = CommandAudit {
        total: next.len(),
        ..Default::default()
    };
    let mut pool: HashMap<String, Vec<usize>> = HashMap::new();
    for (i, cmd) in prev.iter().enumerate() {
        pool.entry(command_key(cmd, false, false))
            .or_default()
            .push(i);
    }
    let mut pending: Vec<usize> = Vec::new();
    for (i, cmd) in next.iter().enumerate() {
        match pool
            .get_mut(&command_key(cmd, false, false))
            .and_then(Vec::pop)
        {
            Some(_) => audit.unchanged += 1,
            None => pending.push(i),
        }
    }
    let leftover: Vec<usize> = pool.into_values().flatten().collect();
    // Vertical-only moves keep x and compare y-normalized shapes.
    let mut vertical: HashMap<String, Vec<usize>> = HashMap::new();
    for &i in &leftover {
        vertical
            .entry(command_key(&prev[i], false, true))
            .or_default()
            .push(i);
    }
    let mut dy_hist: HashMap<i64, usize> = HashMap::new();
    let mut still: Vec<usize> = Vec::new();
    let mut consumed = std::collections::HashSet::new();
    for i in pending {
        let cmd = &next[i];
        match vertical
            .get_mut(&command_key(cmd, false, true))
            .and_then(Vec::pop)
        {
            Some(p) => {
                audit.moved_vertically += 1;
                consumed.insert(p);
                let dy = cmd
                    .bbox()
                    .zip(prev[p].bbox())
                    .map_or(0, |(a, b)| (a.y - b.y).round() as i64);
                *dy_hist.entry(dy).or_default() += 1;
            }
            None => still.push(i),
        }
    }
    let mut any: HashMap<String, Vec<usize>> = HashMap::new();
    for &i in leftover.iter().filter(|i| !consumed.contains(i)) {
        any.entry(command_key(&prev[i], true, true))
            .or_default()
            .push(i);
    }
    let mut other_hist: HashMap<String, usize> = HashMap::new();
    for i in still {
        let cmd = &next[i];
        match any
            .get_mut(&command_key(cmd, true, true))
            .and_then(Vec::pop)
        {
            Some(p) => {
                audit.moved_other += 1;
                let (dx, dy) = cmd.bbox().zip(prev[p].bbox()).map_or((0, 0), |(a, b)| {
                    ((a.x - b.x).round() as i64, (a.y - b.y).round() as i64)
                });
                let kind = serde_json::to_value(cmd)
                    .ok()
                    .and_then(|v| v.get("type").and_then(|t| t.as_str()).map(str::to_owned));
                *other_hist
                    .entry(format!("{} dx={dx} dy={dy}", kind.unwrap_or_default()))
                    .or_default() += 1;
            }
            None => audit.changed += 1,
        }
    }
    audit.removed = any.values().map(Vec::len).sum();
    let mut other: Vec<(String, usize)> = other_hist.into_iter().collect();
    other.sort_by(|a, b| b.1.cmp(&a.1));
    other.truncate(6);
    audit.top_moved_other = other;
    let mut top: Vec<(i64, usize)> = dy_hist.into_iter().collect();
    top.sort_by(|a, b| b.1.cmp(&a.1));
    top.truncate(4);
    audit.top_dy = top;
    audit
}

#[derive(Default)]
struct RetainedSegments {
    segments: Vec<crate::render::DisplayList>,
    shown: Vec<(f64, f64)>,
}

/// Mirror `PatchReconstructor` (packages/renderer/src/patchFrame.ts): reuse
/// offsets are relative to each segment's last Fresh position, and the galley
/// offset applies to the prefix, fresh segments, and overlay. Retain the full
/// display list so the cold oracle can check selection and geometry metadata.
fn resolve_patch_frame(
    retained: &mut RetainedSegments,
    dl: &crate::render::DisplayList,
    patch: Option<&crate::layout::cache::PatchFrame>,
) -> crate::render::DisplayList {
    use crate::layout::cache::SystemPlacement;
    use crate::render::DisplayList;

    let Some(patch) = patch else {
        *retained = RetainedSegments::default();
        return dl.clone();
    };
    let off = patch.galley_offset_y;
    let mut frame = DisplayList::new(patch.width, patch.height);
    let mut prefix = patch.prefix.clone();
    prefix.translate(0.0, off);
    frame.append(prefix);
    let mut segments = Vec::with_capacity(patch.placements.len());
    let mut shown = Vec::with_capacity(patch.placements.len());
    for placement in &patch.placements {
        let (segment, position) = match placement {
            SystemPlacement::Fresh { segment } => {
                let mut segment = segment.as_ref().clone();
                segment.translate(0.0, off);
                (segment, (0.0, 0.0))
            }
            SystemPlacement::Reuse { prev_index, dx, dy } => {
                let mut segment = retained.segments[*prev_index].clone();
                let (shown_x, shown_y) = retained.shown[*prev_index];
                segment.translate(dx - shown_x, dy - shown_y);
                (segment, (*dx, *dy))
            }
        };
        frame.append(segment.clone());
        segments.push(segment);
        shown.push(position);
    }
    let mut overlay = patch.overlay.clone();
    overlay.translate(0.0, off);
    frame.append(overlay);
    frame.pages = patch.pages.clone();
    for page in &mut frame.pages {
        page.y_offset += off;
    }
    frame.page_turn_warnings = patch.page_turn_warnings.clone();
    *retained = RetainedSegments { segments, shown };
    frame
}

fn assert_same_multiset(
    mi: usize,
    label: &str,
    cold: impl Iterator<Item = String>,
    warm: impl Iterator<Item = String>,
) {
    let started = Instant::now();
    let mut counts = std::collections::HashMap::<String, isize>::new();
    for key in cold {
        *counts.entry(key).or_default() += 1;
    }
    for key in warm {
        *counts.entry(key).or_default() -= 1;
    }
    let differences: Vec<_> = counts.iter().filter(|(_, count)| **count != 0).collect();
    for (key, count) in differences.iter().take(3) {
        eprintln!("  {label} delta {count}: {key}");
    }
    assert!(
        differences.is_empty(),
        "m{mi}: {} different {label} entries",
        differences.len()
    );
    oracle_timing(mi, label, started);
}

fn oracle_timing(mi: usize, stage: &str, started: Instant) {
    if std::env::var_os("PROBE_ORACLE_TIMINGS").is_some() {
        eprintln!(
            "ORACLE m{mi}: {stage} {:.1} ms",
            started.elapsed().as_secs_f64() * 1_000.0
        );
    }
}

fn shape_value(
    shape: &crate::render::ElementShape,
    dl: &crate::render::DisplayList,
) -> serde_json::Value {
    let mut value = serde_json::to_value(shape).expect("shape serializes");
    value["authored_bounds"] = serde_json::json!(shape.authored_bounds);
    if let crate::render::ShapeGeom::Cmd { cmd_idx } = &shape.geom {
        let command = dl
            .commands
            .get(*cmd_idx as usize)
            .expect("shape references a valid command");
        value["geom"] = serde_json::json!({"kind": "cmd", "command": command});
    }
    value
}

fn metadata_structure(value: &mut serde_json::Value) {
    match value {
        serde_json::Value::Number(number) if number.is_f64() => *value = serde_json::Value::Null,
        serde_json::Value::Array(items) => items.iter_mut().for_each(metadata_structure),
        serde_json::Value::Object(fields) => fields.values_mut().for_each(metadata_structure),
        _ => {}
    }
}

fn metadata_close(left: &serde_json::Value, right: &serde_json::Value) -> bool {
    match (left, right) {
        (serde_json::Value::Number(left), serde_json::Value::Number(right))
            if left.is_f64() && right.is_f64() =>
        {
            (left.as_f64().expect("float") - right.as_f64().expect("float")).abs() <= 1e-5
        }
        (serde_json::Value::Array(left), serde_json::Value::Array(right)) => {
            left.len() == right.len()
                && left
                    .iter()
                    .zip(right)
                    .all(|(left, right)| metadata_close(left, right))
        }
        (serde_json::Value::Object(left), serde_json::Value::Object(right)) => {
            left.len() == right.len()
                && left.iter().all(|(key, value)| {
                    right
                        .get(key)
                        .is_some_and(|other| metadata_close(value, other))
                })
        }
        _ => left == right,
    }
}

fn metadata_anchor(value: &serde_json::Value) -> Option<f64> {
    match value {
        serde_json::Value::Number(number) if number.is_f64() => number.as_f64(),
        serde_json::Value::Array(items) => items.iter().find_map(metadata_anchor),
        serde_json::Value::Object(fields) => fields
            .get("x")
            .or_else(|| fields.get("p0_x"))
            .and_then(metadata_anchor)
            .or_else(|| fields.values().find_map(metadata_anchor)),
        _ => None,
    }
}

fn ordered_float_bits(value: f64) -> u64 {
    let bits = value.to_bits();
    if bits >> 63 == 0 {
        bits | (1 << 63)
    } else {
        !bits
    }
}

fn assert_metadata_multiset(
    mi: usize,
    label: &str,
    cold: impl Iterator<Item = serde_json::Value>,
    warm: impl Iterator<Item = serde_json::Value>,
) {
    use std::collections::{BTreeMap, HashMap};

    let started = Instant::now();
    let mut exact = HashMap::<String, Vec<serde_json::Value>>::new();
    for value in cold {
        exact.entry(value.to_string()).or_default().push(value);
    }
    let mut pending = Vec::new();
    for value in warm {
        if exact
            .get_mut(&value.to_string())
            .and_then(Vec::pop)
            .is_none()
        {
            pending.push(value);
        }
    }

    let mut groups = HashMap::<String, BTreeMap<u64, Vec<serde_json::Value>>>::new();
    for value in exact.into_values().flatten() {
        let mut structure = value.clone();
        metadata_structure(&mut structure);
        groups
            .entry(structure.to_string())
            .or_default()
            .entry(ordered_float_bits(metadata_anchor(&value).unwrap_or(0.0)))
            .or_default()
            .push(value);
    }
    for value in pending {
        let mut structure = value.clone();
        metadata_structure(&mut structure);
        let buckets = groups
            .get_mut(&structure.to_string())
            .unwrap_or_else(|| panic!("m{mi}: unexpected {label}: {value}"));
        let anchor = metadata_anchor(&value).unwrap_or(0.0);
        let lower = ordered_float_bits((anchor - 1e-5).next_down());
        let upper = ordered_float_bits((anchor + 1e-5).next_up());
        let matched = buckets.range_mut(lower..=upper).any(|(_, candidates)| {
            candidates
                .iter()
                .position(|candidate| metadata_close(candidate, &value))
                .is_some_and(|index| {
                    candidates.swap_remove(index);
                    true
                })
        });
        assert!(matched, "m{mi}: {label} differs: warm {value}");
    }
    assert!(
        groups
            .values()
            .flat_map(BTreeMap::values)
            .all(Vec::is_empty),
        "m{mi}: cold {label} entries are missing from the warm frame"
    );
    oracle_timing(mi, label, started);
}

#[test]
fn metadata_multiset_matches_nearby_floats_without_losing_duplicates() {
    let cold = [
        serde_json::json!({"id": "a", "bbox": {"x": -0.00001, "y": 2.0}}),
        serde_json::json!({"id": "a", "bbox": {"x": 0.00001, "y": 4.0}}),
        serde_json::json!({"id": "a", "bbox": {"x": 0.00001, "y": 6.0}}),
    ];
    let warm = [
        serde_json::json!({"id": "a", "bbox": {"x": 0.0000001, "y": 6.0}}),
        serde_json::json!({"id": "a", "bbox": {"x": -0.0000001, "y": 2.0}}),
        serde_json::json!({"id": "a", "bbox": {"x": 0.0000001, "y": 4.0}}),
    ];
    assert_metadata_multiset(0, "test", cold.into_iter(), warm.into_iter());
}

fn assert_frame_metadata_matches(
    mi: usize,
    cold: &crate::render::DisplayList,
    warm: &crate::render::DisplayList,
) {
    if std::env::var_os("PROBE_ORACLE_ORDER").is_some() {
        assert_ordered_commands_match(mi, cold, warm);
    }
    let tagged_commands = |dl: &crate::render::DisplayList| {
        dl.commands
            .iter()
            .enumerate()
            .map(|(index, command)| {
                rounded_key(&(dl.element_ids.get(index).and_then(Option::as_ref), command))
            })
            .collect::<Vec<_>>()
    };
    assert_same_multiset(
        mi,
        "tagged command",
        tagged_commands(cold).into_iter(),
        tagged_commands(warm).into_iter(),
    );
    assert_metadata_multiset(
        mi,
        "element bounds",
        cold.element_bboxes
            .iter()
            .map(|value| serde_json::to_value(value).expect("bounds serialize")),
        warm.element_bboxes
            .iter()
            .map(|value| serde_json::to_value(value).expect("bounds serialize")),
    );
    assert_metadata_multiset(
        mi,
        "element shape",
        cold.element_shapes
            .iter()
            .map(|shape| shape_value(shape, cold)),
        warm.element_shapes
            .iter()
            .map(|shape| shape_value(shape, warm)),
    );
    assert_same_multiset(
        mi,
        "selection group",
        cold.selection_groups.iter().map(rounded_key),
        warm.selection_groups.iter().map(rounded_key),
    );
    assert_metadata_multiset(
        mi,
        "slur geometry",
        cold.slur_geometries
            .iter()
            .map(|value| serde_json::to_value(value).expect("slur geometry serializes")),
        warm.slur_geometries
            .iter()
            .map(|value| serde_json::to_value(value).expect("slur geometry serializes")),
    );
    assert_metadata_multiset(
        mi,
        "measure bounds",
        cold.measure_bounds
            .iter()
            .map(|value| serde_json::to_value(value).expect("measure bounds serialize")),
        warm.measure_bounds
            .iter()
            .map(|value| serde_json::to_value(value).expect("measure bounds serialize")),
    );
    let header = |dl: &crate::render::DisplayList| {
        serde_json::to_value((
            dl.width,
            dl.height,
            &dl.parts,
            &dl.pages,
            &dl.page_turn_warnings,
        ))
        .expect("frame header serializes")
    };
    assert!(
        metadata_close(&header(cold), &header(warm),),
        "m{mi}: frame metadata differs: cold {:?}, warm {:?}",
        (
            cold.width,
            cold.height,
            &cold.parts,
            &cold.pages,
            &cold.page_turn_warnings,
        ),
        (
            warm.width,
            warm.height,
            &warm.parts,
            &warm.pages,
            &warm.page_turn_warnings,
        )
    );
}

fn assert_ordered_commands_match(
    mi: usize,
    cold: &crate::render::DisplayList,
    warm: &crate::render::DisplayList,
) {
    let started = Instant::now();
    assert_eq!(
        cold.commands.len(),
        warm.commands.len(),
        "m{mi}: command counts differ"
    );
    for (index, (left, right)) in cold.commands.iter().zip(&warm.commands).enumerate() {
        let cold_id = cold.element_ids.get(index).and_then(Option::as_ref);
        let warm_id = warm.element_ids.get(index).and_then(Option::as_ref);
        assert_eq!(cold_id, warm_id, "m{mi}: command {index} tags differ");
        let left_value = serde_json::to_value(left).expect("cold command serializes");
        let right_value = serde_json::to_value(right).expect("warm command serializes");
        assert!(
            metadata_close(&left_value, &right_value),
            "m{mi}: command {index} differs: cold {left_value}; warm {right_value}"
        );
    }
    oracle_timing(mi, "ordered commands", started);
}

/// Patch-frame work for one edit: commands re-emitted, Fresh systems, total
/// systems, and reused systems offset horizontally / vertically from their
/// last Fresh render.
fn placement_work(
    dl: &crate::render::DisplayList,
    patch: Option<&crate::layout::cache::PatchFrame>,
) -> (usize, usize, usize, (usize, usize)) {
    use crate::layout::cache::SystemPlacement;
    let Some(p) = patch else {
        return (dl.commands.len(), 0, 0, (0, 0));
    };
    let mut reemitted = p.prefix.commands.len() + p.overlay.commands.len();
    let (mut fresh, mut shifted_x, mut shifted_y) = (0, 0, 0);
    for placement in &p.placements {
        match placement {
            SystemPlacement::Fresh { segment } => {
                fresh += 1;
                reemitted += segment.commands.len();
            }
            SystemPlacement::Reuse { dx, dy, .. } => {
                shifted_x += usize::from(*dx != 0.0);
                shifted_y += usize::from(*dy != 0.0);
            }
        }
    }
    (reemitted, fresh, p.placements.len(), (shifted_x, shifted_y))
}

/// Compare a warm reconstructed frame with a non-patch cold layout of the same
/// score, printing any mismatching commands and their cold element IDs.
#[test]
fn horizon_insertion_ordinal_6_matches_fresh_partition() {
    captured_insertion_probe(true, false);
}

#[test]
#[ignore = "manual captured insertion stage probe; run in release mode with --nocapture"]
fn perf_split_rhapsody_insertion() {
    captured_insertion_probe(std::env::var_os("PROBE_HORIZON").is_some(), true);
}

#[test]
fn horizon_rhapsody_accidental_reuses_shifted_distant_chunks() {
    use super::test_helpers::{set_classified_measure_edit, setup_cache_with_scoped_reuse};
    use crate::layout::cache::SystemPlacement;

    let mut score = parse_mnx(include_str!(
        "../../../../../mnx/scores/Rhapsody in Blue.mnx"
    ))
    .expect("Rhapsody parses");
    reconcile_score(&mut score);
    let config = LayoutConfig {
        sp: 15.0,
        horizon_chunk_width: Some(3000.0),
        ..Default::default()
    };
    let mut cache = setup_cache_with_scoped_reuse();
    cache.set_patch_frame_enabled(true);
    let mut retained = RetainedSegments::default();
    let display = layout_with_mnx_scores_cached(&score, &config, 0, Some(&mut cache));
    let _ = resolve_patch_frame(&mut retained, &display, cache.take_pending_patch().as_ref());
    // This Clarinet note ends a chunk. Its accidental also changes the
    // courtesy accidental in the first measure of the next chunk.
    let (part, measure) = (5, 4);
    for alter in [Some(1), None] {
        let part_measure = &mut score.parts[part].measures[measure];
        let before = part_measure.clone();
        let SequenceContent::Event(event) = &mut part_measure.sequences[0].content[0] else {
            panic!("Clarinet measure begins with a pitched event");
        };
        event.notes.as_mut().expect("pitched event")[0].pitch.alter = alter;
        crate::reconcile::reconcile_score_range(&mut score, measure, measure);
        set_classified_measure_edit(&mut cache, &score, part, measure, &before);
        let display = layout_with_mnx_scores_cached(&score, &config, 0, Some(&mut cache));
        let patch = cache
            .take_pending_patch()
            .expect("accidental emits a patch");
        assert!(
            patch
                .placements
                .iter()
                .skip(2)
                .all(|placement| matches!(placement, SystemPlacement::Reuse { .. })),
            "a distant chunk was republished for alter={alter:?}"
        );
        if alter.is_some() {
            assert!(
                patch.placements.iter().skip(2).any(
                    |placement| matches!(placement, SystemPlacement::Reuse { dx, .. } if dx.abs() > 0.01)
                ),
                "the accidental must change the origin of a reused chunk"
            );
        }
        let frame = resolve_patch_frame(&mut retained, &display, Some(&patch));
        let mut cold = cache.fresh_cache_with_horizon_partition(&config);
        let expected = layout_with_mnx_scores_cached(&score, &config, 0, Some(&mut cold));
        assert!(cold.last_horizon_chunks_reused());
        let ink = audit_commands(&expected.commands, &frame.commands);
        assert_eq!(frame.commands.len(), expected.commands.len());
        assert_eq!(ink.unchanged, ink.total);
        assert_frame_metadata_matches(measure, &expected, &frame);
    }
}

fn captured_insertion_probe(horizon: bool, timing: bool) {
    use crate::layout::cache::{DirtyRegion, RangeScope};
    use crate::promote::promote_part_measure_json;
    use crate::reconcile::reconcile_score_range;

    let mut score = parse_mnx(include_str!(
        "../../../../../mnx/scores/Rhapsody in Blue.mnx"
    ))
    .expect("Rhapsody parses");
    reconcile_score(&mut score);
    let mut fixture: Vec<serde_json::Value> =
        serde_json::from_str(include_str!("fixtures/horizon_insertion_ordinal_6.json"))
            .expect("captured insertions parse");
    if timing {
        let document: serde_json::Value = serde_json::from_str(include_str!(
            "../../../../../mnx/scores/Rhapsody in Blue.mnx"
        ))
        .unwrap();
        fixture = (0..24)
            .map(|measure| {
                fixture
                    .iter()
                    .find(|edit| edit["measure"] == measure)
                    .cloned()
                    .unwrap_or_else(|| {
                        let mut contents = document["parts"][5]["measures"][measure].clone();
                        let sequence = &mut contents["sequences"][0];
                        sequence.as_object_mut().unwrap().remove("fullMeasure");
                        sequence["content"] = serde_json::json!([{
                            "id": format!("insertion{measure}"),
                            "duration": {"base": "whole"},
                            "notes": [{"id": format!("inserted-note{measure}"),
                                "pitch": {"step": "A", "octave": 4}}]
                        }]);
                        serde_json::json!({
                            "measure": measure, "dirty": [measure, measure], "contents": contents
                        })
                    })
            })
            .collect();
    }
    let config = if timing && !horizon && std::env::var_os("PROBE_BROWSER").is_none() {
        LayoutConfig {
            page_width: Some(816.0),
            ..Default::default()
        }
    } else {
        LayoutConfig {
            sp: 15.0,
            page_width: (!horizon).then_some(2520.0),
            horizon_chunk_width: horizon.then_some(3000.0),
            page_height: 237.6,
            page_margin_top: 12.0,
            page_margin_bottom: 12.0,
            page_margin_left: 12.0,
            page_margin_right: 12.0,
            ..Default::default()
        }
    };
    let mut cache = LayoutCache::new();
    let capture_spanners = !timing || std::env::var_os("PROBE_ORACLE").is_some();
    if capture_spanners {
        cache.capture_spanner_snapshot();
    }
    cache.set_range_scope(RangeScope {
        scoped_resolve: true,
        scoped_precompute: true,
        ..Default::default()
    });
    cache.set_system_layout_reuse_enabled(true);
    cache.set_patch_frame_enabled(true);
    let mut retained = RetainedSegments::default();
    let seed = layout_with_mnx_scores_cached(&score, &config, 0, Some(&mut cache));
    let patch = cache.take_pending_patch();
    let _ = resolve_patch_frame(&mut retained, &seed, patch.as_ref());
    let limit = std::env::var("PROBE_ITERS")
        .map(|value| {
            value
                .parse::<usize>()
                .expect("PROBE_ITERS must be an integer")
        })
        .unwrap_or(fixture.len());
    for (index, edit) in fixture.iter().take(limit).enumerate() {
        let measure = edit["measure"].as_u64().expect("measure index") as usize;
        let start = edit["dirty"][0].as_u64().expect("dirty start") as usize;
        let end = edit["dirty"][1].as_u64().expect("dirty end") as usize;
        let previous = std::mem::replace(
            &mut score.parts[5].measures[measure],
            promote_part_measure_json(&edit["contents"]).expect("captured part measure parses"),
        );
        reconcile_score_range(&mut score, start, end);
        let mut changes = crate::layout::cache::ScorePatchChanges::default();
        changes.include_part_measure(
            &previous,
            &score.parts[5].measures[measure],
            measure,
            &score.global.measures,
        );
        let mut affected = vec![false; score.parts.len()];
        affected[5] = true;
        cache.set_pending_classified_dirty_region(
            DirtyRegion::local_part_measures(start, end, affected),
            changes,
        );
        crate::timing::set_enabled(timing);
        let started = Instant::now();
        let display = layout_with_mnx_scores_cached(&score, &config, 0, Some(&mut cache));
        let elapsed = started.elapsed();
        if timing {
            let mut splits = crate::timing::take_collected_splits();
            splits.sort_by(|a, b| b.1.total_cmp(&a.1));
            splits.truncate(probe_split_count());
            eprintln!(
                "insertion {} m{measure} {:.2} ms resolved={} widths={} system-reuses={} fresh={} bounds={}/{} rebuilt={} clears={} {:?}",
                if timing { index + 1 } else { index + 5 },
                elapsed.as_secs_f64() * 1000.0,
                cache.last_resolved_span(),
                cache.last_width_span(),
                cache.system_measure_reuse_hits(),
                cache.last_patch_fresh_systems(),
                cache.last_spanner_bounds(),
                cache.last_spanner_bounds_full(),
                cache.last_spanner_bounds_rebuilt(),
                cache.last_spanner_context_clears(),
                splits,
            );
        }
        crate::timing::set_enabled(false);
        let patch = cache
            .take_pending_patch()
            .expect("captured edit emits patch");
        let frame = resolve_patch_frame(&mut retained, &display, Some(&patch));
        if index + 1 != fixture.len() && std::env::var_os("PROBE_ORACLE").is_none() {
            continue;
        }
        assert!(
            !horizon
                || index + 1 != fixture.len()
                || patch.placements.iter().any(|placement| matches!(
                    placement,
                    crate::layout::cache::SystemPlacement::Reuse { dx, .. } if dx.abs() > 0.01
                )),
            "the width edit must exercise translated chunk reuse"
        );
        let mut fresh = if horizon {
            cache.fresh_cache_with_horizon_partition(&config)
        } else {
            LayoutCache::new()
        };
        if capture_spanners {
            fresh.capture_spanner_snapshot();
        }
        let expected = layout_with_mnx_scores_cached(&score, &config, 0, Some(&mut fresh));
        assert!(!horizon || fresh.last_horizon_chunks_reused());
        let ink = audit_commands(&expected.commands, &frame.commands);
        assert_eq!(frame.commands.len(), expected.commands.len(), "m{measure}");
        assert_eq!(ink.unchanged, ink.total, "m{measure} ink differs");
        assert_frame_metadata_matches(measure, &expected, &frame);
        if capture_spanners {
            cache.assert_spanner_snapshot_matches(&fresh);
        }
    }
}

fn report_cold_oracle(
    score: &Score,
    config: &LayoutConfig,
    mi: usize,
    frame: &crate::render::DisplayList,
) {
    let started = Instant::now();
    let cold_frame = layout_with_mnx_scores_cached(score, config, 0, None);
    oracle_timing(mi, "cold layout", started);
    if std::env::var("PROBE_ORACLE_TWICE").is_ok() {
        let frame2 = layout_with_mnx_scores_cached(score, config, 0, None);
        if std::env::var_os("PROBE_ORACLE_ORDER").is_some() {
            assert_ordered_commands_match(mi, &cold_frame, &frame2);
        }

        let d = audit_commands(&cold_frame.commands, &frame2.commands);
        eprintln!(
            "DETERMINISM m{mi}: cold vs cold unchanged {}/{} | dy {:?}",
            d.unchanged, d.total, d.top_dy
        );
        assert_same_multiset(
            mi,
            "cold selection group",
            cold_frame.selection_groups.iter().map(rounded_key),
            frame2.selection_groups.iter().map(rounded_key),
        );
    }
    let started = Instant::now();
    let o = audit_commands(&cold_frame.commands, &frame.commands);
    oracle_timing(mi, "command audit", started);
    eprintln!(
        "ORACLE m{mi}: warm vs cold frame: unchanged {}/{}, moved {}, changed {}, \
         removed {}, cold cmds {} | dy {:?} | other {:?}",
        o.unchanged,
        o.total,
        o.moved_vertically + o.moved_other,
        o.changed,
        o.removed,
        cold_frame.commands.len(),
        o.top_dy,
        o.top_moved_other,
    );
    if o.unchanged != o.total {
        use std::collections::HashMap;
        let mut counts: HashMap<String, i64> = HashMap::new();
        for cmd in &cold_frame.commands {
            *counts.entry(command_key(cmd, false, false)).or_default() += 1;
        }
        for cmd in &frame.commands {
            *counts.entry(command_key(cmd, false, false)).or_default() -= 1;
        }
        for (key, n) in counts.iter().filter(|(_, n)| **n != 0).take(8) {
            eprintln!("  {} {key}", if *n > 0 { "cold" } else { "warm" });
        }
        for (index, _) in cold_frame
            .commands
            .iter()
            .enumerate()
            .filter(|(_, cmd)| {
                counts
                    .get(&command_key(cmd, false, false))
                    .is_some_and(|n| *n > 0)
            })
            .take(8)
        {
            eprintln!(
                "  cold element {:?}",
                cold_frame.element_ids.get(index).cloned().flatten()
            );
        }
    }
    assert!(
        o.unchanged == o.total && frame.commands.len() == cold_frame.commands.len(),
        "m{mi}: reconstructed warm frame differs from the non-patch cold layout"
    );
    assert_frame_metadata_matches(mi, &cold_frame, frame);
    eprintln!("ORACLE m{mi}: element IDs and geometry metadata match");
}
/// Measure indices that contain at least one directly-authored pitched event.
/// The scoped perf probe samples only from this set so every requested dirty
/// range is valid and every iteration performs a real one-measure edit.
fn pitched_measure_indices(score: &Score) -> Vec<usize> {
    let measure_count = score
        .parts
        .iter()
        .map(|part| part.measures.len())
        .max()
        .unwrap_or(0);
    (0..measure_count)
        .filter(|&mi| {
            score.parts.iter().any(|part| {
                part.measures.get(mi).is_some_and(|measure| {
                    measure.sequences.iter().any(|seq| {
                        seq.content.iter().any(|item| {
                            matches!(item, SequenceContent::Event(ev) if ev.notes.as_ref().is_some_and(|notes| !notes.is_empty()))
                        })
                    })
                })
            })
        })
        .collect()
}

fn reuse_counter_summary(cache: &LayoutCache) -> String {
    format!(
        "number-ink hits {}, stitched curves reused/rebuilt {}/{}, systems {}: layout reused {}, \
         measures reused {}, spacing reused {}, extras reused {}, extras rehashed {}, \
         extras salt changed {}, render-hash skips {}, patch fresh/reused {}/{}",
        cache.last_horizon_number_ink_hits(),
        cache.curve_caches.stitched.reused,
        cache.curve_caches.stitched.rebuilt,
        cache.last_system_order().len(),
        cache.system_layout_reuse_hits(),
        cache.system_measure_reuse_hits(),
        cache.system_spacing_reuse_hits(),
        cache.system_extras_reuse_hits(),
        cache.system_extras_rehashes(),
        cache.system_extras_knobs_changed(),
        cache.render_hash_skips(),
        cache.last_patch_fresh_systems(),
        cache.last_patch_reused_systems(),
    )
}

/// Change one pitched note in exactly `measure_index`, returning the changed
/// part index (or `None` only if the fixture no longer matches
/// [`pitched_measure_indices`]'s assumptions).
fn bump_first_note_in_measure(score: &mut Score, measure_index: usize) -> Option<usize> {
    for (part_index, part) in score.parts.iter_mut().enumerate() {
        let Some(measure) = part.measures.get_mut(measure_index) else {
            continue;
        };
        for seq in &mut measure.sequences {
            for item in &mut seq.content {
                if let SequenceContent::Event(ev) = item {
                    if let Some(note) = ev.notes.as_mut().and_then(|notes| notes.first_mut()) {
                        note.pitch.octave += 1;
                        return Some(part_index);
                    }
                }
            }
        }
    }
    None
}

/// Bump one note in `measure_index` and queue the edit classified as the
/// editor's patch path does. An unclassified region rebuilds the score setup
/// and misses every setup-keyed cache, overstating per-edit cost.
fn bump_classified_note(score: &mut Score, cache: &mut LayoutCache, measure_index: usize) -> usize {
    let before: Vec<_> = score
        .parts
        .iter()
        .map(|part| part.measures.get(measure_index).cloned())
        .collect();
    let part_index = bump_first_note_in_measure(score, measure_index)
        .expect("candidate measure must contain a pitched event");
    reconcile_score(score);
    let previous = before[part_index]
        .as_ref()
        .expect("the bumped part has the measure");
    super::test_helpers::set_classified_measure_edit(
        cache,
        score,
        part_index,
        measure_index,
        previous,
    );
    part_index
}

#[test]
#[ignore = "manual perf probe; run with --ignored --nocapture"]
fn perf_split_rhapsody_layout_vs_encode() {
    let path = std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .and_then(|p| p.parent())
        .expect("workspace root resolvable")
        .join("mnx/scores/Rhapsody in Blue.mnx");
    let json = std::fs::read_to_string(&path).expect("Rhapsody fixture readable");

    let mut score = parse_mnx(&json).expect("Rhapsody parses");
    reconcile_score(&mut score);

    let config = LayoutConfig {
        page_width: Some(816.0),
        ..LayoutConfig::default()
    };

    // Warm the measure-level cache exactly as the per-edit path would have it.
    let mut cache = LayoutCache::new();
    let warm = layout_with_mnx_scores_cached(&score, &config, 0, Some(&mut cache));
    eprintln!(
        "commands={} bboxes={} slurs={} pages={}",
        warm.commands.len(),
        warm.element_bboxes.len(),
        warm.slur_geometries.len(),
        warm.pages.len()
    );

    const ITERS: u32 = 8;

    let mut layout_ms = Vec::with_capacity(ITERS as usize);
    for _ in 0..ITERS {
        let t = Instant::now();
        let dl = layout_with_mnx_scores_cached(&score, &config, 0, Some(&mut cache));
        layout_ms.push(t.elapsed().as_secs_f64() * 1000.0);
        std::hint::black_box(&dl);
    }

    let mut encode_ms = Vec::with_capacity(ITERS as usize);
    let mut float_count = 0usize;
    for _ in 0..ITERS {
        let t = Instant::now();
        let bin = warm.to_binary();
        encode_ms.push(t.elapsed().as_secs_f64() * 1000.0);
        float_count = bin.len();
        std::hint::black_box(&bin);
    }

    let p50 = |v: &mut Vec<f64>| {
        v.sort_by(|a, b| a.partial_cmp(b).unwrap());
        v[v.len() / 2]
    };
    let layout_p50 = p50(&mut layout_ms);
    let encode_p50 = p50(&mut encode_ms);

    eprintln!("layout (warm cache) p50: {:.1} ms", layout_p50);
    eprintln!("to_binary encode    p50: {:.1} ms", encode_p50);
    eprintln!(
        "binary floats: {} ({:.1} MB)",
        float_count,
        (float_count * 4) as f64 / 1_048_576.0
    );
    eprintln!(
        "encode share of (layout+encode): {:.0}%",
        100.0 * encode_p50 / (layout_p50 + encode_p50)
    );
}

fn probe_split_count() -> usize {
    std::env::var("PROBE_SPLITS")
        .ok()
        .and_then(|count| count.parse().ok())
        .unwrap_or(12)
}

fn print_paged_curve_hit_rate(
    paged_curves: &[(usize, usize)],
    key_work: &[crate::layout::slurs::PagedKeyWork],
) {
    if paged_curves.is_empty() {
        return;
    }
    let counts: Vec<_> = key_work
        .iter()
        .map(|work| {
            (
                work.slurs,
                work.tie_shapes,
                work.formatted_shapes,
                work.member_ids,
            )
        })
        .collect();
    eprintln!("paged keys (slurs, tie shapes, formatted shapes, member ids) per iter: {counts:?}");
    let (reused, emitted) = paged_curves
        .iter()
        .fold((0, 0), |(r, e), &(dr, de)| (r + dr, e + de));
    eprintln!(
        "paged curves (reused, emitted) per iter: {paged_curves:?}; hit rate {reused}/{} ({:.1}%)",
        reused + emitted,
        100.0 * reused as f64 / (reused + emitted).max(1) as f64
    );
}

/// Phase A scoped perf probe. Engages `RangeScope::scoped_resolve = true` so
/// the range-scoped resolve path can early-exit at carried-state convergence.
/// Simulates a real edit pattern: parse + warm layout with the live cache
/// defaults, then 20 real one-note edits distributed across valid pitched
/// measures. Each edit sets `pending_dirty_range = Some((mi,mi))` before
/// relayout. Run with:
///   cargo test --release -p viritura-engine --lib perf_split_rhapsody_scoped \
///     -- --ignored --nocapture
///
/// Compare `layout (warm cache + scoped)` here against the baseline
/// `perf_split_rhapsody_layout_vs_encode`'s `layout (warm cache)` p50 to read
/// off Phase A's `phaseA-E` drop.
///
/// Diagnostics: `PROBE_AUDIT` classifies each reconstructed frame against the
/// previous one; `PROBE_ORACLE` compares it with a non-patch cold layout
/// (`PROBE_ORACLE_TWICE` also checks fresh-layout determinism).
/// `PROBE_ITERS` limits the first sampled edits; `PROBE_ORACLE_FROM` skips
/// expensive cold comparisons before the given zero-based edit.
/// `PROBE_ORACLE_TIMINGS` reports the cost of each correctness check.
/// `PROBE_ORACLE_ORDER` also checks command and tag order.
/// `PROBE_REUSE_STALE_OVERLAY` measures an upper bound on the savings from
/// retaining the cross-system overlay. Its geometry is not authoritative.
/// `PROBE_UNSCOPED`, `PROBE_NO_SYSTEM_REUSE`, `PROBE_NO_SCOPED_RESOLVE`, and
/// `PROBE_NO_SCOPED_PRECOMPUTE` disable one reuse layer each. Scoped edits are
/// classified like the editor's patches, so setup-keyed caches stay warm.
/// `PROBE_SPLITS` sets how many of the largest timing splits each edit prints.
#[test]
#[ignore = "manual perf probe; run with --ignored --nocapture"]
fn perf_split_rhapsody_scoped() {
    use crate::layout::cache::RangeScope;

    let oracle_from = probe_oracle_from();

    let path = std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .and_then(|p| p.parent())
        .expect("workspace root resolvable")
        .join("mnx/scores/Rhapsody in Blue.mnx");
    let path = std::env::var("PROBE_FILE").map_or(path, std::path::PathBuf::from);
    let json = std::fs::read_to_string(&path).expect("probe score readable");

    let mut score = parse_mnx(&json).expect("probe score parses");
    crate::reconcile::reconcile_score(&mut score);

    // PROBE_HORIZON mirrors the editor's default continuous view (stitched
    // horizon chunks of 3000 px); PROBE_BROWSER mirrors the paged view
    // (A4, 1.25 mm spatium, 15 mm margins at 12 px/mm).
    let config = if std::env::var("PROBE_HORIZON").is_ok() {
        LayoutConfig {
            sp: 15.0,
            page_width: None,
            horizon_chunk_width: Some(3000.0),
            ..LayoutConfig::default()
        }
    } else if std::env::var("PROBE_BROWSER").is_ok() {
        LayoutConfig {
            sp: 15.0,
            page_width: Some(2520.0),
            page_height: 297.0 / 1.25,
            page_margin_top: 12.0,
            page_margin_bottom: 12.0,
            page_margin_left: 12.0,
            page_margin_right: 12.0,
            ..LayoutConfig::default()
        }
    } else {
        LayoutConfig {
            page_width: Some(816.0),
            ..LayoutConfig::default()
        }
    };

    // Mirror the live WASM engine: scoped resolve + precompute, B-full
    // wholesale system reuse, and patch-frame assembly are all enabled.
    let mut cache = LayoutCache::new();
    cache.set_range_scope(RangeScope {
        scoped_resolve: std::env::var("PROBE_NO_SCOPED_RESOLVE").is_err(),
        scoped_precompute: std::env::var("PROBE_NO_SCOPED_PRECOMPUTE").is_err(),
        ..Default::default()
    });
    cache.set_system_layout_reuse_enabled(std::env::var("PROBE_NO_SYSTEM_REUSE").is_err());
    cache.set_patch_frame_enabled(true);
    let t = Instant::now();
    let cold_dl = layout_with_mnx_scores_cached(&score, &config, 0, Some(&mut cache));
    let cold_patch = cache.take_pending_patch();
    let cold_ms = t.elapsed().as_secs_f64() * 1000.0;
    eprintln!("cold layout (cache build): {cold_ms:.1} ms");
    let mut segments = RetainedSegments::default();
    let mut prev_frame = resolve_patch_frame(&mut segments, &cold_dl, cold_patch.as_ref());
    // PROBE_SKIP_WARM mirrors the editor, whose first edit follows a single
    // cold layout; otherwise an unchanged relayout runs and is split-timed.
    if std::env::var("PROBE_SKIP_WARM").is_err() {
        if std::env::var("PROBE_WARM_UNCHANGED").is_ok() {
            cache.set_pending_dirty_region(Some(crate::layout::cache::DirtyRegion::unchanged(
                score.parts.len(),
            )));
        }
        crate::timing::set_enabled(std::env::var("PROBE_TIMING").is_ok());
        let t = Instant::now();
        let warm_dl = layout_with_mnx_scores_cached(&score, &config, 0, Some(&mut cache));
        let warm_patch = cache.take_pending_patch();
        let elapsed_ms = t.elapsed().as_secs_f64() * 1000.0;
        let warm_frame = resolve_patch_frame(&mut segments, &warm_dl, warm_patch.as_ref());
        let a = audit_commands(&prev_frame.commands, &warm_frame.commands);
        let mut splits = crate::timing::take_collected_splits();
        splits.sort_by(|a, b| b.1.partial_cmp(&a.1).unwrap());
        splits.retain(|(label, _)| !label.contains('.') || label.starts_with("curves."));
        eprintln!(
            "unchanged relayout: {elapsed_ms:.1} ms (full frame identical to cold: {}, \
             {}/{} cmds unchanged): {:?}",
            a.unchanged == a.total && a.removed == 0 && prev_frame.commands.len() == a.total,
            a.unchanged,
            a.total,
            splits
                .iter()
                .map(|(l, ms)| format!("{}={ms:.0}", l.trim()))
                .collect::<Vec<_>>()
        );
        prev_frame = warm_frame;
    }

    const ITERS: usize = 20;
    let iters = std::env::var("PROBE_ITERS").map_or(ITERS, |value| {
        value.parse().expect("PROBE_ITERS must be an integer")
    });
    assert!((1..=ITERS).contains(&iters), "PROBE_ITERS must be 1..=20");
    let candidates = pitched_measure_indices(&score);
    let audit = std::env::var("PROBE_AUDIT").is_ok();
    assert!(
        candidates.len() >= ITERS,
        "Rhapsody must provide enough pitched measures"
    );
    let mut layout_ms = Vec::with_capacity(ITERS);
    let mut spans: Vec<(usize, usize)> = Vec::with_capacity(ITERS);
    let mut width_spans: Vec<(usize, usize)> = Vec::with_capacity(ITERS);
    let mut sampled_measures = Vec::with_capacity(ITERS);
    let mut sampled_parts = Vec::with_capacity(ITERS);
    let mut staff_content_reuses = Vec::with_capacity(ITERS);
    let mut mmr_plan_reuses = Vec::with_capacity(ITERS);
    let mut paged_curves = Vec::with_capacity(ITERS);
    let mut paged_key_work = Vec::with_capacity(ITERS);
    for i in 0..iters {
        // Evenly sample valid pitched measures from the beginning through the
        // end of the score. The previous probe used 0,100,â€¦,700; indices 600
        // and 700 were out of range and manufactured a full-scope fallback.
        let slot = i * (candidates.len() - 1) / (ITERS - 1);
        let mi = candidates[slot];
        let part_index = if std::env::var("PROBE_UNSCOPED").is_ok() {
            let part_index = bump_first_note_in_measure(&mut score, mi)
                .expect("candidate measure must contain a pitched event");
            reconcile_score(&mut score);
            cache.set_pending_dirty_region(None);
            part_index
        } else {
            bump_classified_note(&mut score, &mut cache, mi)
        };
        let timing = std::env::var("PROBE_TIMING").is_ok();
        crate::timing::set_enabled(timing);
        let t = Instant::now();
        let dl = layout_with_mnx_scores_cached(&score, &config, 0, Some(&mut cache));
        layout_ms.push(t.elapsed().as_secs_f64() * 1000.0);
        if timing {
            let mut splits = crate::timing::take_collected_splits();
            splits.sort_by(|a, b| b.1.partial_cmp(&a.1).unwrap());
            splits.truncate(probe_split_count());
            eprintln!(
                "m{mi} {:.0} ms ({}): {:?}",
                layout_ms.last().unwrap(),
                reuse_counter_summary(&cache),
                splits
                    .iter()
                    .map(|(l, ms)| format!("{}={ms:.2}", l.trim()))
                    .collect::<Vec<_>>()
            );
        }
        spans.push((cache.last_resolved_span(), cache.last_resolved_full_span()));
        width_spans.push((cache.last_width_span(), cache.last_width_full_span()));
        sampled_measures.push(mi);
        sampled_parts.push(part_index);
        staff_content_reuses.push(cache.staff_content_reuses());
        mmr_plan_reuses.push(cache.last_mmr_plan_reused());
        if config.page_width.is_some() {
            paged_curves.push(cache.last_paged_curves());
            paged_key_work.push(cache.last_paged_key_work());
        }
        let patch = cache.take_pending_patch();
        if audit {
            let (reemitted, fresh, systems, shifted_reuse) = placement_work(&dl, patch.as_ref());
            let started = Instant::now();
            let frame = resolve_patch_frame(&mut segments, &dl, patch.as_ref());
            oracle_timing(mi, "reconstruct", started);
            let a = audit_commands(&prev_frame.commands, &frame.commands);
            oracle_timing(mi, "reconstruct and edit audit", started);
            eprintln!(
                "AUDIT m{mi} p{part_index} {:.0} ms | work: re-emitted {reemitted}/{} cmds, \
                 fresh systems {fresh}/{systems} (reused shifted x {}, y {}), ink probe hits {} | output: \
                 unchanged {}, moved-vertically {}, moved-other {}, changed {}, removed {} | dy {:?} | other {:?}",
                layout_ms.last().unwrap(),
                a.total,
                shifted_reuse.0,
                shifted_reuse.1,
                cache.last_horizon_number_ink_hits(),
                a.unchanged,
                a.moved_vertically,
                a.moved_other,
                a.changed,
                a.removed,
                a.top_dy,
                a.top_moved_other,
            );
            if std::env::var("PROBE_ORACLE").is_ok() && i >= oracle_from {
                crate::timing::set_enabled(false);
                report_cold_oracle(&score, &config, mi, &frame);
                crate::timing::set_enabled(timing);
            }
            prev_frame = frame;
        }
        std::hint::black_box(&dl);
    }

    let p50 = |v: &mut Vec<f64>| {
        v.sort_by(|a, b| a.partial_cmp(b).unwrap());
        v[v.len() / 2]
    };
    let layout_p50 = p50(&mut layout_ms);

    eprintln!("layout (warm cache + scoped) p50: {:.1} ms", layout_p50);
    eprintln!("sampled valid measures: {:?}", sampled_measures);
    eprintln!("sampled changed parts:  {:?}", sampled_parts);
    eprintln!("staff-content layer reuses per iter: {staff_content_reuses:?}");
    eprintln!("MMR plan reuses per iter: {:?}", mmr_plan_reuses);
    print_paged_curve_hit_rate(&paged_curves, &paged_key_work);
    eprintln!("resolved span (scoped vs full) per iter: {:?}", spans);
    eprintln!("width span (scoped vs full) per iter:    {:?}", width_spans);
    let avg_span: f64 = spans.iter().map(|(s, _)| *s as f64).sum::<f64>() / spans.len() as f64;
    let avg_full: f64 = spans.iter().map(|(_, f)| *f as f64).sum::<f64>() / spans.len() as f64;
    eprintln!(
        "avg span: {:.0} / {:.0} ({:.1}% of full)",
        avg_span,
        avg_full,
        100.0 * avg_span / avg_full
    );
}

/// Part-score variant of [`perf_split_rhapsody_scoped`]: warm the full score,
/// switch the retained cache to a single-part score definition (as a view
/// switch does), then edit only that part. Run with:
///   cargo test --release -p viritura-engine --lib perf_split_rhapsody_part_score \
///     -- --ignored --nocapture
#[test]
#[ignore = "manual perf probe; run with --ignored --nocapture"]
fn perf_split_rhapsody_part_score() {
    use crate::layout::cache::RangeScope;
    use crate::model::LayoutContent;

    fn sources(content: &[LayoutContent], out: &mut Vec<String>) {
        for node in content {
            match node {
                LayoutContent::Group(group) => sources(&group.content, out),
                LayoutContent::Staff(staff) => {
                    out.extend(staff.sources.iter().map(|s| s.part.clone()))
                }
            }
        }
    }

    let path = std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .and_then(|p| p.parent())
        .expect("workspace root resolvable")
        .join("mnx/scores/Rhapsody in Blue.mnx");
    let path = std::env::var("PROBE_FILE").map_or(path, std::path::PathBuf::from);
    let json = std::fs::read_to_string(&path).expect("probe score readable");
    let mut score = parse_mnx(&json).expect("probe score parses");
    reconcile_score(&mut score);
    let wanted_part = std::env::var("PROBE_PART").ok().map(|p| p.to_lowercase());

    let wanted: Option<usize> = std::env::var("PROBE_SCORE")
        .ok()
        .and_then(|v| v.parse().ok());
    let (score_index, part_index) = (1..score.scores.len())
        .filter(|&si| wanted.is_none_or(|w| w == si))
        .find_map(|si| {
            let layout_id = score.scores[si].layout.as_deref()?;
            let layout = score.layouts.iter().find(|l| l.id == layout_id)?;
            let mut parts = Vec::new();
            sources(&layout.content, &mut parts);
            parts.dedup();
            (parts.len() == 1)
                .then(|| {
                    score
                        .parts
                        .iter()
                        .position(|p| p.id.as_deref() == Some(parts[0].as_str()))
                })
                .flatten()
                .filter(|&pi| {
                    wanted_part
                        .as_ref()
                        .is_none_or(|w| score.parts[pi].name.to_lowercase().contains(w.as_str()))
                })
                .map(|pi| (si, pi))
        })
        .expect("Rhapsody has a single-part score definition");
    eprintln!("score index {score_index} -> part {part_index}");

    let config = LayoutConfig {
        page_width: Some(816.0),
        ..LayoutConfig::default()
    };
    let mut cache = LayoutCache::new();
    cache.set_range_scope(RangeScope {
        scoped_resolve: true,
        scoped_precompute: true,
        ..Default::default()
    });
    cache.set_system_layout_reuse_enabled(true);
    cache.set_patch_frame_enabled(true);
    let _ = layout_with_mnx_scores_cached(&score, &config, 0, Some(&mut cache));
    let _ = cache.take_pending_patch();
    let t = Instant::now();
    let _ = layout_with_mnx_scores_cached(&score, &config, score_index, Some(&mut cache));
    eprintln!("view switch: {:.1} ms", t.elapsed().as_secs_f64() * 1000.0);
    let _ = cache.take_pending_patch();

    let candidates: Vec<usize> = pitched_measure_indices(&score)
        .into_iter()
        .filter(|&mi| {
            score.parts[part_index].measures.get(mi).is_some_and(|m| {
                m.sequences.iter().any(|seq| {
                    seq.content.iter().any(|item| {
                        matches!(item, SequenceContent::Event(ev) if ev.notes.as_ref().is_some_and(|n| !n.is_empty()))
                    })
                })
            })
        })
        .collect();
    const ITERS: usize = 12;
    assert!(candidates.len() >= ITERS);
    for i in 0..ITERS {
        let mi = candidates[i * (candidates.len() - 1) / (ITERS - 1)];
        let previous = score.parts[part_index].measures[mi].clone();
        let measure = &mut score.parts[part_index].measures[mi];
        let note = measure
            .sequences
            .iter_mut()
            .flat_map(|seq| seq.content.iter_mut())
            .find_map(|item| match item {
                SequenceContent::Event(ev) => ev.notes.as_mut().and_then(|n| n.first_mut()),
                _ => None,
            })
            .expect("pitched event");
        note.pitch.octave += if i % 2 == 0 { 1 } else { -1 };
        reconcile_score(&mut score);
        super::test_helpers::set_classified_measure_edit(
            &mut cache, &score, part_index, mi, &previous,
        );
        let t = Instant::now();
        let dl = layout_with_mnx_scores_cached(&score, &config, score_index, Some(&mut cache));
        let ms = t.elapsed().as_secs_f64() * 1000.0;
        let patch = cache.take_pending_patch().is_some();
        eprintln!(
            "edit m{mi}: {ms:.1} ms patch={patch} fresh={} reused={} resolved={}/{} width={}/{} hits={} misses={}",
            cache.last_patch_fresh_systems(),
            cache.last_patch_reused_systems(),
            cache.last_resolved_span(),
            cache.last_resolved_full_span(),
            cache.last_width_span(),
            cache.last_width_full_span(),
            cache.last_hits(),
            cache.last_misses(),
        );
        std::hint::black_box(&dl);
    }
}

/// Seam census for the cross-system tail: counts slurs, ties, glissandos,
/// ottavas, pedals and alternate endings whose ends land in different systems
/// (Page) or stitched-horizon chunks (Horizon), and how many seams each
/// crosses. Every Horizon chunk seam is artificial because all chunks share
/// one galley row. Run with:
///   cargo test --release -p viritura-engine --lib perf_seam_census_rhapsody \
///     -- --ignored --nocapture
#[test]
#[ignore = "manual census probe; run with --ignored --nocapture"]
fn perf_seam_census_rhapsody() {
    use serde_json::Value;
    use std::collections::{BTreeMap, HashMap};

    fn walk<F: FnMut(&serde_json::Map<String, Value>)>(value: &Value, visit: &mut F) {
        match value {
            Value::Object(object) => {
                visit(object);
                for child in object.values() {
                    walk(child, visit);
                }
            }
            Value::Array(items) => {
                for child in items {
                    walk(child, visit);
                }
            }
            _ => {}
        }
    }

    enum End {
        Id(String),
        Measure(Option<usize>),
    }

    let path = std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .and_then(|p| p.parent())
        .expect("workspace root resolvable")
        .join("mnx/scores/Rhapsody in Blue.mnx");
    let path = std::env::var("PROBE_FILE").map_or(path, std::path::PathBuf::from);
    let json = std::fs::read_to_string(&path).expect("probe score readable");
    let mut score = parse_mnx(&json).expect("probe score parses");
    reconcile_score(&mut score);

    let mut global_ids = HashMap::new();
    for (index, measure) in score.global.measures.iter().enumerate() {
        if let Some(id) = measure.id.clone() {
            global_ids.entry(id).or_insert(index);
        }
    }
    let mut ids: HashMap<String, usize> = HashMap::new();
    let mut spanners: Vec<(&'static str, usize, End)> = Vec::new();
    for part in &score.parts {
        for (measure_index, measure) in part.measures.iter().enumerate() {
            let value = serde_json::to_value(measure).expect("part measure serializes");
            walk(&value, &mut |object| {
                if let Some(Value::String(id)) = object.get("id") {
                    ids.entry(id.clone()).or_insert(measure_index);
                }
                for (key, kind) in [
                    ("slurs", "slur"),
                    ("ties", "tie"),
                    ("glissandos", "glissando"),
                ] {
                    let Some(Value::Array(items)) = object.get(key) else {
                        continue;
                    };
                    for item in items {
                        if let Some(Value::String(target)) = item.get("target") {
                            spanners.push((kind, measure_index, End::Id(target.clone())));
                        }
                    }
                }
            });
            for ottava in measure.ottavas.iter().flatten() {
                let end = global_ids.get(ottava.end.measure.as_str()).copied();
                spanners.push(("ottava", measure_index, End::Measure(end)));
            }
            for pedal in measure.pedals.iter().flatten() {
                let end = global_ids.get(pedal.end.measure.as_str()).copied();
                spanners.push(("pedal", measure_index, End::Measure(end)));
            }
        }
    }
    for (index, measure) in score.global.measures.iter().enumerate() {
        if let Some(ending) = &measure.ending {
            let last = index + (ending.duration as usize).max(1) - 1;
            spanners.push(("ending", index, End::Measure(Some(last))));
        }
    }

    let horizon = LayoutConfig {
        sp: 15.0,
        page_width: None,
        horizon_chunk_width: Some(3000.0),
        emit_layout_debug: true,
        ..LayoutConfig::default()
    };
    let page = LayoutConfig {
        sp: 15.0,
        page_width: Some(2520.0),
        page_height: 297.0 / 1.25,
        page_margin_top: 12.0,
        page_margin_bottom: 12.0,
        page_margin_left: 12.0,
        page_margin_right: 12.0,
        emit_layout_debug: true,
        ..LayoutConfig::default()
    };
    for (mode, config) in [("horizon", horizon), ("page", page)] {
        let display = crate::layout::layout_with_mnx_scores(&score, &config, 0);
        // Horizon bounds share one logical system, so seams come from the
        // per-chunk debug systems.
        let mut first_system = BTreeMap::new();
        for (system, debug) in display
            .layout_debug
            .as_ref()
            .expect("census requests layout debug")
            .systems
            .iter()
            .enumerate()
        {
            for spacing in &debug.measure_spacings {
                first_system.entry(spacing.measure_index).or_insert(system);
            }
        }
        // Measures hidden inside a multimeasure rest share the rest's system.
        let mut system_of = vec![None; score.global.measures.len()];
        let mut carried = None;
        for (index, system) in system_of.iter_mut().enumerate() {
            carried = first_system.get(&index).copied().or(carried);
            *system = carried;
        }
        let systems = first_system.values().max().map_or(0, |last| last + 1);
        // kind -> (total, unresolved, crossing, seams 1, seams 2, seams 3+)
        let mut tally: BTreeMap<&str, [usize; 6]> = BTreeMap::new();
        for (kind, start, end) in &spanners {
            let row = tally.entry(*kind).or_default();
            row[0] += 1;
            let end = match end {
                End::Id(id) => ids.get(id).copied(),
                End::Measure(measure) => *measure,
            };
            let (Some(Some(from)), Some(Some(to))) = (
                system_of.get(*start).copied(),
                end.and_then(|end| system_of.get(end).copied()),
            ) else {
                row[1] += 1;
                continue;
            };
            let seams = from.abs_diff(to);
            if seams > 0 {
                row[2] += 1;
                row[2 + seams.min(3)] += 1;
            }
        }
        eprintln!("{mode}: {systems} systems");
        for (kind, [total, unresolved, crossing, one, two, more]) in &tally {
            eprintln!(
                "  {kind:10} total={total:5} unresolved={unresolved:4} crossing={crossing:4} \
                 seams(1/2/3+)={one}/{two}/{more}"
            );
        }
    }
}
