// Manual timing probe for opening a large score: the cold path the layout
// worker runs when a file is opened (parse, reconcile, full layout with an
// empty cache, encode). Not a correctness gate. Invoke from `engine/` with:
//   cargo test --release -p viritura-engine --lib perf_cold_open -- --ignored --nocapture --test-threads=1
//
// `PROBE_GRID=<bars>x<parts>` (default 510x33) picks the synthetic grid, the
// same score `e2e/performance/record/scoreFiles.ts` generates.
// `PROBE_COLD_ITERS` (default 5) sets the number of cold opens.
// `PROBE_PART=<index>` lays out a single part instead of the full score.

use crate::layout::cache::LayoutCache;
use crate::layout::config::LayoutConfig;
use crate::layout::full_score::layout_full_score_cached;
use crate::layout::layout_score_cached;
use crate::parse::parse_mnx;
use crate::reconcile::reconcile_score;
use serde_json::json;
use std::time::Instant;

const STEPS: [&str; 7] = ["C", "D", "E", "F", "G", "A", "B"];

fn grid_score_json(bars: usize, parts: usize) -> String {
    let measures: Vec<_> = (0..bars)
        .map(|m| {
            let mut measure =
                json!({ "barline": { "type": if m == bars - 1 { "final" } else { "regular" } } });
            if m == 0 {
                measure["time"] = json!({ "count": 4, "unit": 4 });
            }
            measure
        })
        .collect();
    let part_list: Vec<_> = (0..parts)
        .map(|p| {
            let part_measures: Vec<_> = (0..bars)
                .map(|m| {
                    let content: Vec<_> = (0..4)
                        .map(|b| {
                            let id = format!("p{p}m{m}b{b}");
                            json!({
                                "id": format!("e{id}"),
                                "duration": { "base": "quarter" },
                                "notes": [{
                                    "id": format!("n{id}"),
                                    "pitch": { "step": STEPS[(m + b) % 7], "octave": 4 + ((m + b) % 2) }
                                }]
                            })
                        })
                        .collect();
                    let mut measure = json!({ "sequences": [{ "content": content }] });
                    if m == 0 {
                        measure["clefs"] = json!([{ "clef": { "sign": "G", "staffPosition": -2 } }]);
                    }
                    measure
                })
                .collect();
            json!({ "id": format!("P{}", p + 1), "name": format!("Part {}", p + 1), "measures": part_measures })
        })
        .collect();
    json!({ "mnx": { "version": 1 }, "global": { "measures": measures }, "parts": part_list })
        .to_string()
}

fn probe_grid() -> (usize, usize) {
    let spec = std::env::var("PROBE_GRID").unwrap_or_else(|_| "510x33".into());
    let (bars, parts) = spec.split_once('x').expect("PROBE_GRID is <bars>x<parts>");
    (
        bars.parse().expect("bars is an integer"),
        parts.parse().expect("parts is an integer"),
    )
}

fn ms(started: Instant) -> f64 {
    started.elapsed().as_secs_f64() * 1000.0
}

fn print_splits() {
    let mut totals: Vec<(&'static str, f64)> = Vec::new();
    for (label, elapsed) in crate::timing::take_collected_splits() {
        match totals.iter_mut().find(|(name, _)| *name == label) {
            Some(total) => total.1 += elapsed,
            None => totals.push((label, elapsed)),
        }
    }
    totals.sort_by(|a, b| b.1.total_cmp(&a.1));
    for (label, elapsed) in totals.iter().take(12) {
        eprintln!("    {label:<48} {elapsed:>9.1} ms");
    }
}

#[test]
#[ignore = "manual perf probe; run with --ignored --nocapture"]
fn perf_cold_open_grid() {
    let (bars, parts) = probe_grid();
    let iters: usize = std::env::var("PROBE_COLD_ITERS")
        .map(|value| value.parse().expect("PROBE_COLD_ITERS is an integer"))
        .unwrap_or(5);
    // `PROBE_PART=<index>` lays out one part, as `compute_layout_cached` does.
    let part: Option<usize> = std::env::var("PROBE_PART")
        .ok()
        .map(|value| value.parse().expect("PROBE_PART is an integer"));
    let json = grid_score_json(bars, parts);
    eprintln!(
        "grid {bars}x{parts}: {:.1} MB of MNX",
        json.len() as f64 / 1_048_576.0
    );

    for (view, page_width, chunk) in [("page", Some(816.0), None), ("horizon", None, Some(3000.0))]
    {
        let config = LayoutConfig {
            page_width,
            horizon_chunk_width: chunk,
            ..LayoutConfig::default()
        };
        for iter in 0..iters {
            let started = Instant::now();
            let mut score = parse_mnx(&json).expect("grid parses");
            let parse = ms(started);
            let started = Instant::now();
            reconcile_score(&mut score);
            let reconcile = ms(started);

            let layout = |cache: &mut LayoutCache| match part {
                Some(index) => layout_score_cached(&score, index, &config, Some(cache)),
                None => layout_full_score_cached(&score, &config, Some(cache)),
            };
            let mut cache = LayoutCache::new();
            crate::timing::set_enabled(iter == 0);
            let started = Instant::now();
            let display_list = layout(&mut cache);
            let cold = ms(started);
            crate::timing::set_enabled(false);
            let splits_wanted = iter == 0;

            let started = Instant::now();
            let warm_list = layout(&mut cache);
            let warm = ms(started);
            std::hint::black_box(&warm_list);

            let started = Instant::now();
            let binary = display_list.to_binary();
            let encode = ms(started);
            let started = Instant::now();
            let json_len = serde_json::to_string(&display_list).map_or(0, |s| s.len());
            let json_encode = ms(started);

            eprintln!(
                "{view:<7} #{iter}: parse {parse:>7.1}  reconcile {reconcile:>6.1}  cold layout {cold:>8.1}  warm layout {warm:>7.1}  to_binary {encode:>6.1} ({:.1} MB)  json {json_encode:>6.1} ({:.1} MB)  pages {} commands {}",
                (binary.len() * 4) as f64 / 1_048_576.0,
                json_len as f64 / 1_048_576.0,
                display_list.pages.len(),
                display_list.commands.len(),
            );
            if splits_wanted {
                print_splits();
            }
        }
    }
}
