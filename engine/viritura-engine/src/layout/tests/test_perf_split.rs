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
}

fn command_key(cmd: &crate::render::RenderCommand, normalize_x: bool, normalize_y: bool) -> String {
    fn round(value: serde_json::Value) -> serde_json::Value {
        match value {
            serde_json::Value::Number(n) => n.as_f64().map_or(serde_json::Value::Number(n), |f| {
                serde_json::json!((f * 100.0).round() as i64)
            }),
            serde_json::Value::Array(a) => a.into_iter().map(round).collect(),
            serde_json::Value::Object(o) => o.into_iter().map(|(k, v)| (k, round(v))).collect(),
            other => other,
        }
    }
    let mut cmd = cmd.clone();
    if normalize_x || normalize_y {
        if let Some(b) = cmd.bbox() {
            cmd.translate_in_place(
                if normalize_x { -b.x } else { 0.0 },
                if normalize_y { -b.y } else { 0.0 },
            );
        }
    }
    round(serde_json::to_value(&cmd).expect("command serializes")).to_string()
}

fn audit_commands(
    prev: &crate::render::DisplayList,
    next: &crate::render::DisplayList,
) -> CommandAudit {
    use std::collections::HashMap;
    let mut audit = CommandAudit {
        total: next.commands.len(),
        ..Default::default()
    };
    let mut pool: HashMap<String, Vec<usize>> = HashMap::new();
    for (i, cmd) in prev.commands.iter().enumerate() {
        pool.entry(command_key(cmd, false, false))
            .or_default()
            .push(i);
    }
    let mut pending: Vec<usize> = Vec::new();
    for (i, cmd) in next.commands.iter().enumerate() {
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
            .entry(command_key(&prev.commands[i], false, true))
            .or_default()
            .push(i);
    }
    let mut dy_hist: HashMap<i64, usize> = HashMap::new();
    let mut still: Vec<usize> = Vec::new();
    let mut consumed = std::collections::HashSet::new();
    for i in pending {
        let cmd = &next.commands[i];
        match vertical
            .get_mut(&command_key(cmd, false, true))
            .and_then(Vec::pop)
        {
            Some(p) => {
                audit.moved_vertically += 1;
                consumed.insert(p);
                let dy = cmd
                    .bbox()
                    .zip(prev.commands[p].bbox())
                    .map_or(0, |(a, b)| (a.y - b.y).round() as i64);
                *dy_hist.entry(dy).or_default() += 1;
            }
            None => still.push(i),
        }
    }
    let mut any: HashMap<String, usize> = HashMap::new();
    for &i in leftover.iter().filter(|i| !consumed.contains(i)) {
        *any.entry(command_key(&prev.commands[i], true, true))
            .or_default() += 1;
    }
    for i in still {
        match any.get_mut(&command_key(&next.commands[i], true, true)) {
            Some(n) if *n > 0 => {
                *n -= 1;
                audit.moved_other += 1;
            }
            _ => audit.changed += 1,
        }
    }
    audit.removed = any.values().sum();
    let mut top: Vec<(i64, usize)> = dy_hist.into_iter().collect();
    top.sort_by(|a, b| b.1.cmp(&a.1));
    top.truncate(4);
    audit.top_dy = top;
    audit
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

#[test]
#[ignore = "manual perf probe; run with --ignored --nocapture"]
fn perf_split_rhapsody_layout_vs_encode() {
    let path = std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .and_then(|p| p.parent())
        .expect("workspace root resolvable")
        .join("packages/format/fixtures/mnx/Rhapsody in Blue.mnx");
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
#[test]
#[ignore = "manual perf probe; run with --ignored --nocapture"]
fn perf_split_rhapsody_scoped() {
    use crate::layout::cache::RangeScope;

    let path = std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .and_then(|p| p.parent())
        .expect("workspace root resolvable")
        .join("packages/format/fixtures/mnx/Rhapsody in Blue.mnx");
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
        scoped_resolve: true,
        scoped_precompute: true,
        ..Default::default()
    });
    cache.set_system_layout_reuse_enabled(true);
    cache.set_patch_frame_enabled(true);
    let t = Instant::now();
    let cold_dl = layout_with_mnx_scores_cached(&score, &config, 0, Some(&mut cache));
    let _ = cache.take_pending_patch();
    let cold_ms = t.elapsed().as_secs_f64() * 1000.0;
    eprintln!("cold layout (cache build): {cold_ms:.1} ms");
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
        let _ = cache.take_pending_patch();
        let mut splits = crate::timing::take_collected_splits();
        splits.sort_by(|a, b| b.1.partial_cmp(&a.1).unwrap());
        splits.truncate(12);
        eprintln!(
            "unchanged relayout: {:.1} ms (identical to cold: {}): {:?}",
            t.elapsed().as_secs_f64() * 1000.0,
            warm_dl.to_binary() == cold_dl.to_binary(),
            splits
                .iter()
                .map(|(l, ms)| format!("{}={ms:.0}", l.trim()))
                .collect::<Vec<_>>()
        );
    }

    const ITERS: usize = 20;
    let candidates = pitched_measure_indices(&score);
    let audit = std::env::var("PROBE_AUDIT").is_ok();
    let mut prev_dl = cold_dl;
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
    for i in 0..ITERS {
        // Evenly sample valid pitched measures from the beginning through the
        // end of the score. The previous probe used 0,100,…,700; indices 600
        // and 700 were out of range and manufactured a full-scope fallback.
        let slot = i * (candidates.len() - 1) / (ITERS - 1);
        let mi = candidates[slot];
        let part_index = bump_first_note_in_measure(&mut score, mi)
            .expect("candidate measure must contain a pitched event");
        reconcile_score(&mut score);
        let mut affected_parts = vec![false; score.parts.len()];
        affected_parts[part_index] = true;
        cache.set_pending_dirty_region(Some(
            crate::layout::cache::DirtyRegion::local_part_measures(mi, mi, affected_parts),
        ));
        let timing = std::env::var("PROBE_TIMING").is_ok();
        crate::timing::set_enabled(timing);
        let t = Instant::now();
        let dl = layout_with_mnx_scores_cached(&score, &config, 0, Some(&mut cache));
        layout_ms.push(t.elapsed().as_secs_f64() * 1000.0);
        if timing {
            let mut splits = crate::timing::take_collected_splits();
            splits.sort_by(|a, b| b.1.partial_cmp(&a.1).unwrap());
            splits.truncate(12);
            eprintln!(
                "m{mi} {:.0} ms (number-ink hits {}): {:?}",
                layout_ms.last().unwrap(),
                cache.last_horizon_number_ink_hits(),
                splits
                    .iter()
                    .map(|(l, ms)| format!("{}={ms:.0}", l.trim()))
                    .collect::<Vec<_>>()
            );
        }
        spans.push((cache.last_resolved_span(), cache.last_resolved_full_span()));
        width_spans.push((cache.last_width_span(), cache.last_width_full_span()));
        sampled_measures.push(mi);
        sampled_parts.push(part_index);
        staff_content_reuses.push(cache.staff_content_reuses());
        mmr_plan_reuses.push(cache.last_mmr_plan_reused());
        let patch = cache.take_pending_patch();
        if audit {
            let reemitted = patch.as_ref().map_or(dl.commands.len(), |p| {
                p.prefix.commands.len()
                    + p.overlay.commands.len()
                    + p.placements
                        .iter()
                        .map(|placement| match placement {
                            crate::layout::cache::SystemPlacement::Fresh { segment } => {
                                segment.commands.len()
                            }
                            crate::layout::cache::SystemPlacement::Reuse { .. } => 0,
                        })
                        .sum::<usize>()
            });
            let (fresh, systems) = patch.as_ref().map_or((0, 0), |p| {
                (
                    p.placements
                        .iter()
                        .filter(|placement| {
                            matches!(
                                placement,
                                crate::layout::cache::SystemPlacement::Fresh { .. }
                            )
                        })
                        .count(),
                    p.placements.len(),
                )
            });
            let a = audit_commands(&prev_dl, &dl);
            eprintln!(
                "AUDIT m{mi} p{part_index} {:.0} ms | work: re-emitted {reemitted}/{} cmds, \
                 fresh systems {fresh}/{systems}, ink probe hits {} | output: \
                 unchanged {}, moved-vertically {}, moved-other {}, changed {}, removed {} | dy {:?}",
                layout_ms.last().unwrap(),
                a.total,
                cache.last_horizon_number_ink_hits(),
                a.unchanged,
                a.moved_vertically,
                a.moved_other,
                a.changed,
                a.removed,
                a.top_dy,
            );
            prev_dl = dl.clone();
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
    eprintln!(
        "staff-content prefix reuses per iter: {:?}",
        staff_content_reuses
    );
    eprintln!("MMR plan reuses per iter: {:?}", mmr_plan_reuses);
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
    use crate::layout::cache::{DirtyRegion, RangeScope};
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
        .join("packages/format/fixtures/mnx/Rhapsody in Blue.mnx");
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
        let mut affected = vec![false; score.parts.len()];
        affected[part_index] = true;
        cache.set_pending_dirty_region(Some(DirtyRegion::local_part_measures(mi, mi, affected)));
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
