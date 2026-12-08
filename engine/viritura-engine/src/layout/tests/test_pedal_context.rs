// Scoped cross-system pedal continuations: local edits re-render only the
// pedals whose spanned systems changed, copy only those systems' measure
// bounds, and the published output matches a layout from scratch.

use super::test_patch_frame::{assert_binary_matches, reconstruct};
use crate::layout::config::LayoutConfig;
use crate::layout::layout_with_mnx_scores_cached;
use crate::layout::mnx_layout::PedalContinuationVisits;
use crate::model::Score;
use crate::parse::parse_mnx;
use crate::reconcile::reconcile_score;
use serde_json::{json, Value};

/// Every bar starts a pedal that ends halfway through the next bar, so a pedal
/// crosses each system break. Styles alternate between bracket and glyphs.
fn pedal_chain_document(count: usize) -> Value {
    let mut globals = (0..count)
        .map(|bar| json!({"id": format!("m{bar}")}))
        .collect::<Vec<_>>();
    globals[0]["time"] = json!({"count": 4, "unit": 4});
    let measures = (0..count)
        .map(|bar| {
            let mut measure = json!({"sequences": [{"content": [
                {"duration": {"base": "half"}, "notes": [{"pitch": {"step": "E", "octave": 4}}]},
                {"duration": {"base": "half"}, "notes": [{"pitch": {"step": "G", "octave": 4}}]}
            ]}]});
            if bar + 1 < count {
                let mut pedal = json!({
                    "type": "sustain",
                    "position": {"fraction": [0, 1]},
                    "end": {"measure": format!("m{}", bar + 1), "position": {"fraction": [1, 2]}}
                });
                if bar % 2 == 0 {
                    pedal["style"] = json!("bracket");
                }
                measure["_x"] = json!({"viritura": {"pedals": [pedal]}});
            }
            measure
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

/// Local edits that keep measure widths: a pitch, the edited bar's pedal end
/// beat, its style, and a restore.
fn apply_edit(document: &mut Value, edit: usize, step: usize) {
    let measure = &mut document["parts"][0]["measures"][edit];
    let pedal = &mut measure["_x"]["viritura"]["pedals"][0];
    match step {
        0 => measure["sequences"][0]["content"][0]["notes"][0]["pitch"]["step"] = json!("D"),
        1 => pedal["end"]["position"] = json!({"fraction": [1, 4]}),
        2 => pedal["style"] = json!("bracket"),
        _ => {
            pedal.as_object_mut().unwrap().remove("style");
            pedal["end"]["position"] = json!({"fraction": [1, 2]});
            measure["sequences"][0]["content"][0]["notes"][0]["pitch"]["step"] = json!("E");
        }
    }
}

const STEPS: usize = 4;

/// The edited system's pedals plus the one entering it, each spanning two
/// systems.
const MAX_RENDERED: usize = 3;
const MAX_CONTEXT_SYSTEMS: usize = 3;

fn parse(document: &Value) -> Score {
    let mut score = parse_mnx(&document.to_string()).expect("pedal chain parses");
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

/// The edited bar ends a system after the opening bars, so its own pedal
/// continues onto the next system. Horizon chunks are narrower than a bar
/// and share one system index, so it edits a fixed bar.
fn last_bar_before_break(layout: &crate::render::DisplayList) -> usize {
    let system_of = |measure: usize| {
        layout
            .measure_bounds
            .iter()
            .find(|bound| bound.index == measure)
            .map(|bound| bound.system_index)
    };
    (4..)
        .take_while(|&bar| system_of(bar + 1).is_some())
        .find(|&bar| system_of(bar) != system_of(bar + 1))
        .unwrap_or(5)
}

/// Runs the edit sequence with patch frames and checks every frame against a
/// layout from scratch. Returns the pedal continuation work of each edit.
fn run_edits(count: usize, config: &LayoutConfig, label: &str) -> Vec<PedalContinuationVisits> {
    let mut document = pedal_chain_document(count);
    let mut score = parse(&document);
    let edit = last_bar_before_break(&layout_with_mnx_scores_cached(&score, config, 0, None));
    let mut cache = super::test_helpers::setup_cache_with_scoped_reuse();
    cache.set_patch_frame_enabled(true);
    layout_with_mnx_scores_cached(&score, config, 0, Some(&mut cache));
    let patch = cache
        .take_pending_patch()
        .expect("seed layout emits a patch");
    let mut segments = reconstruct(&patch, &[]).1;
    let mut visits = Vec::new();
    for step in 0..STEPS {
        let previous = score.parts[0].measures[edit].clone();
        apply_edit(&mut document, edit, step);
        score = parse(&document);
        super::test_helpers::set_classified_measure_edit(&mut cache, &score, 0, edit, &previous);
        layout_with_mnx_scores_cached(&score, config, 0, Some(&mut cache));
        let patch = cache.take_pending_patch().expect("edit emits a patch");
        let actual;
        (actual, segments) = reconstruct(&patch, &segments);
        let expected = layout_with_mnx_scores_cached(&score, config, 0, None);
        assert_binary_matches(
            &expected,
            &actual,
            &format!("{label} bars={count} step={step}"),
        );
        visits.push(cache.last_pedal_continuation_visits());
    }
    visits
}

#[test]
fn scoped_pedal_continuations_visit_constant_work_across_score_lengths() {
    for (label, config) in [
        ("page", page_config()),
        ("editor page", editor_page_config()),
        ("horizon", horizon_config()),
    ] {
        for count in [24, 72, 240] {
            let visits = run_edits(count, &config, label);
            eprintln!("{label} bars={count} visits={visits:?}");
            for visit in &visits {
                assert!(
                    visit.replayed > 0,
                    "{label} bars={count}: unedited continuations must replay: {visit:?}"
                );
                assert!(
                    visit.rendered <= MAX_RENDERED && visit.context_systems <= MAX_CONTEXT_SYSTEMS,
                    "{label} bars={count}: pedal context grew with score size: {visit:?}"
                );
            }
        }
    }
}
