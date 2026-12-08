//! Paged broken slurs replay across edits only while their read set holds.
//!
//! Every edit is checked by reconstructing the patch frame against a fresh
//! layout, while the counters prove which broken slurs replayed.

use super::test_patch_frame::{assert_binary_matches, reconstruct};
use crate::layout::cache::LayoutCache;
use crate::layout::config::LayoutConfig;
use crate::layout::layout_with_mnx_scores_cached;
use crate::model::{Score, SequenceContent};
use crate::parse::parse_mnx;
use crate::reconcile::reconcile_score;
use crate::render::DisplayList;

/// One measure per system, with accents as slur obstacles: a broken slur
/// over systems 0-3 and another over systems 6-9.
fn fixture() -> Score {
    fixture_with(12, |measure| match measure {
        0 => Some(serde_json::json!([{"target": "e3", "side": "up"}])),
        6 => Some(serde_json::json!([{"target": "e9", "side": "down"}])),
        _ => None,
    })
}

/// `count` measures, one per system, with `slurs(measure)` on each event.
fn fixture_with(count: usize, slurs: impl Fn(usize) -> Option<serde_json::Value>) -> Score {
    fixture_with_ties(count, slurs, |_| false)
}

/// Like [`fixture_with`], tying each note where `tied(measure)` across the
/// following system break.
fn fixture_with_ties(
    count: usize,
    slurs: impl Fn(usize) -> Option<serde_json::Value>,
    tied: impl Fn(usize) -> bool,
) -> Score {
    let measures = (0..count)
        .map(|measure| {
            let mut event = serde_json::json!({
                "id": format!("e{measure}"),
                "duration": {"base": "whole"},
                "notes": [{"id": format!("n{measure}"), "pitch": {"step": "C", "octave": 5}}],
                "markings": {"accent": {}}
            });
            if let Some(slurs) = slurs(measure) {
                event["slurs"] = slurs;
            }
            if tied(measure) && measure + 1 < count {
                event["notes"][0]["ties"] =
                    serde_json::json!([{"target": format!("n{}", measure + 1)}]);
            }
            serde_json::json!({"sequences": [{"content": [event]}]})
        })
        .collect::<Vec<_>>();
    let json = serde_json::json!({
        "mnx": {"version": 1},
        "global": {"measures": (0..count).map(|measure| {
            if measure == 0 {
                serde_json::json!({"id": "m0", "time": {"count": 4, "unit": 4}})
            } else {
                serde_json::json!({"id": format!("m{measure}")})
            }
        }).collect::<Vec<_>>()},
        "parts": [{"id": "P0", "measures": measures}],
        "layouts": [{"id": "L", "content": [{"type": "staff", "sources": [{"part": "P0"}]}]}],
        "scores": [{"name": "Full score", "layout": "L", "_x": {"viritura": {
            "layoutBreaks": (1..count).map(|measure| {
                serde_json::json!({"measure": format!("m{measure}"), "kind": "system"})
            }).collect::<Vec<_>>()
        }}}]
    });
    let mut score = parse_mnx(&json.to_string()).expect("paged curve fixture parses");
    reconcile_score(&mut score);
    score
}

#[derive(Clone, Copy, Debug)]
enum Edit {
    /// An in-staff pitch change that leaves every system's extent unchanged.
    Step,
    /// A ledger-line note above the staff pushes later systems down without
    /// changing their content.
    Tall,
    RetargetSlur,
    AddTie,
    RemoveSlur,
}

fn apply(score: &mut Score, measure: usize, edit: Edit) {
    let SequenceContent::Event(event) =
        &mut score.parts[0].measures[measure].sequences[0].content[0]
    else {
        panic!("fixture contains an event");
    };
    let note = &mut event.notes.as_mut().expect("fixture event has notes")[0];
    match edit {
        Edit::Step => note.pitch.step = "D".to_string(),
        Edit::Tall => {
            note.pitch.step = "A".to_string();
            note.pitch.octave = 7;
        }
        Edit::RetargetSlur => event.slurs.as_mut().unwrap()[0].target = "e2".to_string(),
        Edit::AddTie => {
            note.ties = Some(vec![serde_json::from_value(
                serde_json::json!({"target": format!("n{}", measure + 1)}),
            )
            .unwrap()]);
        }
        Edit::RemoveSlur => event.slurs = None,
    }
}

fn slur_spine(display: &DisplayList, source: &str) -> Vec<[u64; 2]> {
    let prefix = format!("slur/{source}/");
    display
        .slur_geometries
        .iter()
        .filter(|slur| slur.element_id.starts_with(&prefix))
        .map(|slur| [slur.p0_y.to_bits(), slur.p3_y.to_bits()])
        .collect()
}

/// An incremental Page session whose every edit is checked against a cold layout.
struct Session {
    config: LayoutConfig,
    cache: LayoutCache,
    segments: Vec<DisplayList>,
}

impl Session {
    fn new(score: &Score) -> Self {
        let config = LayoutConfig {
            page_width: Some(600.0),
            ..LayoutConfig::default()
        };
        let mut cache = super::test_helpers::setup_cache_with_scoped_reuse();
        cache.set_patch_frame_enabled(true);
        layout_with_mnx_scores_cached(score, &config, 0, Some(&mut cache));
        let seed = cache.take_pending_patch().expect("seed emits a patch");
        let (_, segments) = reconstruct(&seed, &[]);
        Self {
            config,
            cache,
            segments,
        }
    }

    fn cold(&self, score: &Score) -> DisplayList {
        layout_with_mnx_scores_cached(score, &self.config, 0, None)
    }

    /// Apply `edit` at `measure`, assert the patch frame matches a cold layout,
    /// and return that cold layout.
    fn edit(
        &mut self,
        score: &mut Score,
        measure: usize,
        edit: Edit,
        context: &str,
    ) -> DisplayList {
        let previous = score.parts[0].measures[measure].clone();
        apply(score, measure, edit);
        reconcile_score(score);
        super::test_helpers::set_classified_measure_edit(
            &mut self.cache,
            score,
            0,
            measure,
            &previous,
        );
        layout_with_mnx_scores_cached(score, &self.config, 0, Some(&mut self.cache));
        let patch = self.cache.take_pending_patch().expect("edit emits a patch");
        let (actual, next) = reconstruct(&patch, &self.segments);
        self.segments = next;
        let expected = self.cold(score);
        assert_binary_matches(&expected, &actual, context);
        expected
    }
}

#[test]
fn paged_broken_slurs_replay_only_while_their_read_set_holds() {
    // (measure, edit, (replayed, emitted)) for the slurs from e0 and e6.
    let steps = [
        (11, Edit::Step, (2, 0)),
        (7, Edit::Step, (1, 1)),
        // The taller system moves every system on the page, under both slurs.
        (4, Edit::Tall, (0, 2)),
        (0, Edit::RetargetSlur, (1, 1)),
        (9, Edit::AddTie, (1, 1)),
        (6, Edit::RemoveSlur, (1, 0)),
    ];
    let mut score = fixture();
    let mut session = Session::new(&score);
    let mut previous_expected = session.cold(&score);
    for source in ["e0", "e6"] {
        assert!(
            slur_spine(&previous_expected, source).len() > 1,
            "the {source} slur must break across systems"
        );
    }

    for (step, &(measure, edit, counts)) in steps.iter().enumerate() {
        let context = format!("step {step} {edit:?}");
        let expected = session.edit(&mut score, measure, edit, &context);
        assert_eq!(session.cache.last_paged_curves(), counts, "{context}");
        if matches!(edit, Edit::Tall) {
            assert_ne!(
                slur_spine(&previous_expected, "e6"),
                slur_spine(&expected, "e6"),
                "{context}: the e6 slur's clean systems must move"
            );
        }
        previous_expected = expected;
    }
}

/// A local edit emits and assembles the same curve work at any score length;
/// every other broken slur replays. Keying reads each broken slur and tie
/// shape once, but formats no shape and hashes no staff member one by one.
#[test]
fn paged_curve_work_per_local_edit_is_independent_of_score_length() {
    const EDIT: usize = 5;
    let mut first = None;
    for count in [24, 72, 240] {
        // A slur across every other system break, and a tie across every
        // fourth after the first page, which holds 24 systems: tied staves
        // there would justify the edited page differently at 24 bars.
        let mut score = fixture_with_ties(
            count,
            |measure| {
                (measure % 2 == 1 && measure + 1 < count)
                    .then(|| serde_json::json!([{"target": format!("e{}", measure + 1)}]))
            },
            |measure| measure >= 24 && measure % 4 == 0,
        );
        let ties = (24..count - 1).step_by(4).count();
        let broken = (1..count - 1).step_by(2).count();
        let mut session = Session::new(&score);
        let mut work = Vec::new();
        for (step, edit) in [Edit::Step, Edit::AddTie].into_iter().enumerate() {
            let context = format!("bars={count} step={step} {edit:?}");
            session.edit(&mut score, EDIT + step, edit, &context);
            let (reused, emitted) = session.cache.last_paged_curves();
            assert_eq!(
                reused + emitted,
                broken,
                "{context}: every broken slur is planned"
            );
            let keyed = session.cache.last_paged_key_work();
            eprintln!("paged key work {context}: {keyed:?}");
            assert_eq!(keyed.slurs, broken, "{context}: every broken slur is keyed");
            assert!(
                keyed.tie_shapes >= ties,
                "{context}: every tie shape is keyed"
            );
            assert_eq!(
                (keyed.formatted_shapes, keyed.member_ids),
                (0, 0),
                "{context}: keys format no shape and read membership per system"
            );
            work.push((
                emitted,
                session.cache.last_slur_context_shapes(),
                keyed.formatted_shapes,
                keyed.member_ids,
            ));
        }
        eprintln!(
            "paged curve work bars={count} \
             (emitted, context shapes, formatted shapes, member ids)={work:?}"
        );
        match &first {
            Some(first) => assert_eq!(
                &work, first,
                "bars={count}: curve work grew with score size"
            ),
            None => first = Some(work),
        }
    }
}
