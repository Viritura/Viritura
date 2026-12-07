// Retained cross-system dependent solve: local edits replay only the
// markings that changed slurs can reach, and the published output matches a
// layout from scratch.

use super::test_patch_frame::{assert_binary_matches, reconstruct};
use crate::layout::config::LayoutConfig;
use crate::layout::layout_with_mnx_scores_cached;
use crate::layout::mnx_layout::{cloned_slur_list_items, DependentSolveVisits};
use crate::model::Score;
use crate::parse::parse_mnx;
use crate::reconcile::reconcile_score;
use serde_json::{json, Value};

const EDIT: usize = 5;

/// Every bar slurs its second note over the barline into the next bar's
/// first note, so a slur crosses each system break and covers accents that
/// it must displace.
fn slur_chain_document(count: usize) -> Value {
    let mut globals = vec![json!({}); count];
    globals[0] = json!({"time": {"count": 4, "unit": 4}});
    let measures = (0..count)
        .map(|bar| {
            let mut second = json!({
                "id": format!("m{bar}b"),
                "duration": {"base": "half"},
                "notes": [{"pitch": {"step": "F", "octave": 5}}]
            });
            if bar + 1 < count {
                second["slurs"] = json!([{"target": format!("m{}a", bar + 1), "side": "up"}]);
            }
            json!({"sequences": [{"content": [
                {
                    "id": format!("m{bar}a"),
                    "duration": {"base": "half"},
                    "notes": [{"pitch": {"step": "E", "octave": 5}}],
                    "markings": {"accent": {}}
                },
                second
            ]}]})
        })
        .collect::<Vec<_>>();
    json!({
        "mnx": {"version": 1},
        "global": {"measures": globals},
        "parts": [{"id": "P", "measures": measures}],
        "layouts": [{"id": "L", "content": [{"type": "staff", "sources": [{"part": "P"}]}]}],
        "scores": [{"name": "Full score", "layout": "L"}]
    })
}

/// Edits that move or remove slur-dependent markings without changing widths.
fn apply_edit(document: &mut Value, step: usize) {
    let content = &mut document["parts"][0]["measures"][EDIT]["sequences"][0]["content"];
    match step {
        0 => content[0]["notes"][0]["pitch"]["step"] = json!("D"),
        1 => {
            content[0].as_object_mut().unwrap().remove("markings");
        }
        2 => content[1]["slurs"][0]["side"] = json!("down"),
        RETARGET => content[1]["slurs"][0]["target"] = json!(format!("m{}a", EDIT + 2)),
        _ => {
            content[0]["notes"][0]["pitch"]["step"] = json!("E");
            content[0]["markings"] = json!({"accent": {}});
            content[1]["slurs"] = json!([{"target": format!("m{}a", EDIT + 1), "side": "up"}]);
        }
    }
}

const STEPS: usize = 5;

/// Retargeting the slur lengthens it, which can raise the system's height in
/// Page and move later systems vertically; every moved segment then replays.
/// This step and the restore after it stay in the cold oracle but are outside
/// the work guard.
const RETARGET: usize = 3;

/// Work ceilings for one edit: the edited slur spans at most two systems, and
/// each system holds a handful of slur-dependent markings.
const MAX_SEGMENTS: usize = 2;
const MAX_DEPENDENTS: usize = 24;
/// Systems the edit moves on its own page re-splice their retained copy; a
/// few systems' worth of slur and tie items bounds that.
const MAX_CLONED: usize = 64;

fn parse(document: &Value) -> Score {
    let mut score = parse_mnx(&document.to_string()).expect("slur chain parses");
    reconcile_score(&mut score);
    score
}

fn page_config() -> LayoutConfig {
    LayoutConfig {
        page_width: Some(816.0),
        ..LayoutConfig::default()
    }
}

/// The editor's Page view: A4 at 1.25 mm spatium with 15 mm margins.
fn editor_page_config() -> LayoutConfig {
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
}

fn horizon_config() -> LayoutConfig {
    LayoutConfig {
        horizon_chunk_width: Some(300.0),
        ..LayoutConfig::default()
    }
}

/// Runs the edit sequence with patch frames and checks every frame against a
/// layout from scratch. Returns the solve work of each edit and the retained
/// slur and tie items it cloned instead of moving.
fn run_edits(
    count: usize,
    config: &LayoutConfig,
    label: &str,
) -> (Vec<DependentSolveVisits>, Vec<usize>) {
    let mut document = slur_chain_document(count);
    let mut score = parse(&document);
    let mut cache = super::test_helpers::setup_cache_with_scoped_reuse();
    cache.set_patch_frame_enabled(true);
    layout_with_mnx_scores_cached(&score, config, 0, Some(&mut cache));
    let seed = cache.take_pending_patch();
    let patched = seed.is_some();
    let mut segments = seed.map_or_else(Vec::new, |patch| reconstruct(&patch, &[]).1);
    assert!(
        !patched || cache.has_published_dependent_shifts(),
        "{label}: fixture must move slur-dependent markings"
    );
    let (mut visits, mut cloned) = (Vec::new(), Vec::new());
    for step in 0..STEPS {
        let previous = score.parts[0].measures[EDIT].clone();
        apply_edit(&mut document, step);
        score = parse(&document);
        super::test_helpers::set_classified_measure_edit(&mut cache, &score, 0, EDIT, &previous);
        let before = cloned_slur_list_items();
        let mut actual = layout_with_mnx_scores_cached(&score, config, 0, Some(&mut cache));
        cloned.push(cloned_slur_list_items() - before);
        if patched {
            let patch = cache.take_pending_patch().expect("edit emits a patch");
            (actual, segments) = reconstruct(&patch, &segments);
        }
        let expected = layout_with_mnx_scores_cached(&score, config, 0, None);
        assert_binary_matches(
            &expected,
            &actual,
            &format!("{label} bars={count} step={step}"),
        );
        visits.push(cache.last_dependent_solve_visits());
    }
    (visits, cloned)
}

#[test]
fn retained_dependent_solve_matches_cold_layout_in_galley() {
    run_edits(24, &LayoutConfig::default(), "galley");
}

#[test]
fn retained_dependent_solve_visits_constant_work_across_score_lengths() {
    for (label, config) in [
        ("page", page_config()),
        ("editor page", editor_page_config()),
        ("horizon", horizon_config()),
    ] {
        for count in [24, 72, 240] {
            let (visits, _) = run_edits(count, &config, label);
            eprintln!("{label} bars={count} visits={visits:?}");
            assert!(
                visits.iter().any(|visit| visit.dependents > 0),
                "{label} bars={count}: the guard must replay moved markings"
            );
            // The edited slur may land on one or two systems depending on where
            // breaks fall, so bound the work by the edited region, not equality.
            for visit in &visits[..RETARGET] {
                assert!(
                    !visit.full
                        && visit.segments <= MAX_SEGMENTS
                        && visit.published <= MAX_SEGMENTS
                        && visit.dependents <= MAX_DEPENDENTS,
                    "{label} bars={count}: dependent solve work grew with score size: {visit:?}"
                );
            }
        }
    }
}

/// A local edit moves the unchanged systems' compacted slur and tie data from
/// the previous pass instead of cloning every reused system's retained copy.
#[test]
fn retained_slur_lists_move_unchanged_systems_across_score_lengths() {
    for (label, config) in [
        ("page", page_config()),
        ("editor page", editor_page_config()),
        ("horizon", horizon_config()),
    ] {
        for count in [24, 72, 240] {
            let (_, cloned) = run_edits(count, &config, label);
            eprintln!("{label} bars={count} cloned={cloned:?}");
            for (step, &items) in cloned[..RETARGET].iter().enumerate() {
                assert!(
                    items <= MAX_CLONED,
                    "{label} bars={count} step={step}: cloned {items} retained slur items"
                );
            }
        }
    }
}
