//! Oracle for the auto-flow patch-frame delta.
//!
//! When patch recording is enabled, an auto-flow layout pass emits a
//! [`PatchFrame`] describing each system as either a `Reuse { prev_index, dy }`
//! (rigidly shift a segment the client already holds) or a `Fresh { segment }`
//! (a re-rendered system), plus a single `overlay` segment carrying the global
//! content rendered after the per-system loop (cross-system slurs/ties,
//! page-turn hints) and the page list.
//!
//! This test simulates the client: it reconstructs the full display list from
//! the patch frame + the per-system segments it held from the previous frame,
//! and asserts the reconstruction is **byte-identical** to a from-scratch
//! layout of the same score. Two frames are exercised:
//!
//!   frame 0: cold cache  ⇒ every system `Fresh`   (client holds nothing yet)
//!   frame 1: warm cache, no edit ⇒ every system `Reuse { dy: 0 }`
//!
//! Frame 0 proves `Fresh` + overlay reassembly; frame 1 proves `Reuse`
//! resolves against the client-held segments in the recorded order.

use crate::layout::cache::{LayoutCache, PatchFrame, SystemPlacement};
use crate::layout::config::LayoutConfig;
use crate::layout::layout_with_mnx_scores_cached;
use crate::model::{
    Score, SequenceContent, StaffMeter, StaffMeterChange, StaffMeterSynchronization,
};
use crate::parse::parse_mnx;
use crate::reconcile::reconcile_score;
use crate::render::DisplayList;

/// Multi-score fixtures that reach the auto-flow branch (a score without
/// explicit `pages`) for at least one score index — the only path that emits a
/// patch frame.
const FIXTURES: &[&str] = &[
    "condensing-test.mnx",
    "multimeasure-rests.mnx",
    "system-layouts.mnx",
    "part-transposition.mnx",
    "organ-layout.mnx",
    "multiple-layouts.mnx",
];

fn fixture_path(name: &str) -> std::path::PathBuf {
    let root = std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .and_then(|p| p.parent())
        .expect("workspace root resolvable")
        .to_path_buf();
    let notation_fixture = root.join("mnx/fixtures/notation").join(name);
    if notation_fixture.exists() {
        return notation_fixture;
    }
    root.join("mnx/scores").join(name)
}

/// Bit-exact fingerprint (NaN-safe vs. raw `f32` equality).
fn binary_bits(dl: &DisplayList) -> Vec<u32> {
    dl.to_binary().iter().map(|f| f.to_bits()).collect()
}

#[test]
fn part_annotation_edits_after_multimeasure_rests_match_fresh_patch_frames() {
    let measures: Vec<_> = (0..30)
        .map(|index| {
            let event = if [0, 1, 16, 17].contains(&index) {
                serde_json::json!({"id":format!("e{index}"),"duration":{"base":"whole"},"rest":{}})
            } else {
                serde_json::json!({"id":format!("e{index}"),"duration":{"base":"whole"},
                "notes":[{"pitch":{"step":"C","octave":4}}]})
            };
            let mut measure = serde_json::json!({"sequences":[{"content":[event]}]});
            if index == 18 {
                measure["sequences"][0]["content"][0]["slurs"] =
                    serde_json::json!([{"target":"e19"}]);
                measure["dynamics"] = serde_json::json!([{
                    "id":"dynamic","position":{"fraction":[0,1]},"type":"immediate","value":"p"
                }]);
            }
            measure
        })
        .collect();
    let json = serde_json::json!({
        "mnx":{"version":1},
        "global":{"measures":(0..30).map(|index| {
            if index == 0 { serde_json::json!({"time":{"count":4,"unit":4}}) }
            else { serde_json::json!({}) }
        }).collect::<Vec<_>>()},
        "parts":[{"id":"other","measures":measures},{"id":"part","measures":measures}],
        "layouts":[{"id":"part","content":[{"type":"staff","sources":[{"part":"part"}]}]}],
        "scores":[{"name":"Part","layout":"part"}]
    });
    for page_width in [Some(800.0), None] {
        let mut score = parse_mnx(&json.to_string()).unwrap();
        reconcile_score(&mut score);
        let config = LayoutConfig {
            page_width,
            horizon_chunk_width: page_width.is_none().then_some(800.0),
            ..LayoutConfig::default()
        };
        let mut cache = super::test_helpers::setup_cache_with_scoped_reuse();
        cache.set_patch_frame_enabled(true);
        layout_with_mnx_scores_cached(&score, &config, 0, Some(&mut cache));
        let seed = cache.take_pending_patch().unwrap();
        let (_, mut segments) = reconstruct(&seed, &[]);
        let mut saved_slurs = None;
        for step in 0..4 {
            let previous = score.parts[1].measures[18].clone();
            let measure = &mut score.parts[1].measures[18];
            let SequenceContent::Event(event) = &mut measure.sequences[0].content[0] else {
                panic!("fixture contains an event");
            };
            match step {
                0 => saved_slurs = event.slurs.take(),
                1 => event.slurs = saved_slurs.take(),
                2 => measure.dynamics.as_mut().unwrap()[0].manual_offset = Some([1.0, 2.0]),
                3 => measure.dynamics.as_mut().unwrap()[0].manual_offset = None,
                _ => unreachable!(),
            }
            super::test_helpers::set_classified_measure_edit(&mut cache, &score, 1, 18, &previous);
            layout_with_mnx_scores_cached(&score, &config, 0, Some(&mut cache));
            let patch = cache.take_pending_patch().unwrap();
            let (actual, next) = reconstruct(&patch, &segments);
            segments = next;
            let expected = layout_with_mnx_scores_cached(&score, &config, 0, None);
            assert_binary_matches(
                &expected,
                &actual,
                &format!("annotation step {step}, width {page_width:?}"),
            );
        }
    }
}

pub(super) fn assert_binary_matches(expected: &DisplayList, actual: &DisplayList, context: &str) {
    let expected_bits = binary_bits(expected);
    let actual_bits = binary_bits(actual);
    let first_difference = expected_bits
        .iter()
        .zip(&actual_bits)
        .position(|(left, right)| left != right);
    if expected_bits.len() != actual_bits.len() || first_difference.is_some() {
        let bbox_differences: Vec<_> = expected
            .element_bboxes
            .iter()
            .zip(&actual.element_bboxes)
            .enumerate()
            .filter(|(_, (left, right))| {
                left.element_id != right.element_id
                    || (left.bbox.x as f32).to_bits() != (right.bbox.x as f32).to_bits()
                    || (left.bbox.y as f32).to_bits() != (right.bbox.y as f32).to_bits()
                    || (left.bbox.width as f32).to_bits() != (right.bbox.width as f32).to_bits()
                    || (left.bbox.height as f32).to_bits() != (right.bbox.height as f32).to_bits()
            })
            .take(8)
            .collect();
        panic!(
            "{context}: first difference {first_difference:?}, lengths {} and {}, bboxes {bbox_differences:?}",
            expected_bits.len(),
            actual_bits.len()
        );
    }
}

#[test]
fn scoped_resolve_propagates_an_edited_staff_meter_through_inherited_measures() {
    let json = include_str!("../../../../../mnx/fixtures/notation/condensing-test.mnx");
    let mut score = parse_mnx(json).expect("fixture parses");
    score.scores[0].layout = Some(score.layouts[0].id.clone());
    score.scores[0].pages.clear();
    score.parts[0].measures[0].staff_meters = Some(vec![StaffMeterChange::Set {
        staff: 1,
        meter: StaffMeter {
            count: 6,
            unit: 8,
            beat_structure: None,
        },
        synchronization: StaffMeterSynchronization::FitMeasure,
    }]);

    let config = LayoutConfig {
        page_width: Some(3_000.0),
        ..LayoutConfig::default()
    };
    let mut cache = LayoutCache::new();
    cache.set_range_scope(crate::layout::cache::RangeScope {
        scoped_resolve: true,
        ..Default::default()
    });
    let _ = layout_with_mnx_scores_cached(&score, &config, 0, Some(&mut cache));

    score.parts[0].measures[1].staff_meters = Some(vec![StaffMeterChange::Set {
        staff: 1,
        meter: StaffMeter {
            count: 5,
            unit: 8,
            beat_structure: None,
        },
        synchronization: StaffMeterSynchronization::FitMeasure,
    }]);
    let mut affected_parts = vec![false; score.parts.len()];
    affected_parts[0] = true;
    cache.set_pending_dirty_region(Some(
        crate::layout::cache::DirtyRegion::local_part_measures(1, 1, affected_parts),
    ));

    let _ = layout_with_mnx_scores_cached(&score, &config, 0, Some(&mut cache));
    let inherited = cache
        .resolved_staff_meter(0, 2)
        .expect("measure after the edit must retain an effective staff meter");
    assert_eq!(inherited.time_signature.count, 5);
    assert_eq!(inherited.time_signature.unit, 8);
    assert_eq!(
        inherited.ratio_to_global,
        crate::model::staff_meter::Fraction::new(8, 5)
    );
    assert!(
        cache.last_resolved_span() >= 3,
        "staff-meter state must prevent convergence before later inherited measures are refreshed"
    );
}

/// Bump the octave of the first pitched note found, to change exactly one
/// measure's content (and thus its system's render identity) — simulating a
/// note edit. Returns `true` if a note was mutated.
fn bump_first_note_octave(score: &mut Score) -> bool {
    for part in &mut score.parts {
        for measure in &mut part.measures {
            for seq in &mut measure.sequences {
                for item in &mut seq.content {
                    if let SequenceContent::Event(ev) = item {
                        if let Some(notes) = ev.notes.as_mut() {
                            if let Some(note) = notes.first_mut() {
                                note.pitch.octave += 1;
                                return true;
                            }
                        }
                    }
                }
            }
        }
    }
    false
}

/// Like [`bump_first_note_octave`] but returns the index of the measure whose
/// content was mutated (the global measure index, used to set a scoped dirty
/// range). `None` if no pitched note exists.
fn bump_first_note_octave_measure(score: &mut Score) -> Option<usize> {
    for part in &mut score.parts {
        for (mi, measure) in part.measures.iter_mut().enumerate() {
            for seq in &mut measure.sequences {
                for item in &mut seq.content {
                    if let SequenceContent::Event(ev) = item {
                        if let Some(notes) = ev.notes.as_mut() {
                            if let Some(note) = notes.first_mut() {
                                note.pitch.octave += 1;
                                return Some(mi);
                            }
                        }
                    }
                }
            }
        }
    }
    None
}

fn lower_first_note_six_octaves(score: &mut Score) -> Option<(usize, usize)> {
    for (part_index, part) in score.parts.iter_mut().enumerate() {
        for (measure_index, measure) in part.measures.iter_mut().enumerate() {
            for sequence in &mut measure.sequences {
                for item in &mut sequence.content {
                    if let SequenceContent::Event(event) = item {
                        if let Some(note) = event.notes.as_mut().and_then(|notes| notes.first_mut())
                        {
                            note.pitch.octave -= 6;
                            return Some((part_index, measure_index));
                        }
                    }
                }
            }
        }
    }
    None
}

fn bump_later_part_note(score: &mut Score) -> Option<(usize, usize)> {
    for part_index in (0..score.parts.len()).rev() {
        let part = &mut score.parts[part_index];
        for (measure_index, measure) in part.measures.iter_mut().enumerate() {
            for sequence in &mut measure.sequences {
                for item in &mut sequence.content {
                    if let SequenceContent::Event(event) = item {
                        if let Some(note) = event.notes.as_mut().and_then(|notes| notes.first_mut())
                        {
                            note.pitch.octave += 1;
                            return Some((part_index, measure_index));
                        }
                    }
                }
            }
        }
    }
    None
}

fn shorten_later_part_note(score: &mut Score) -> Option<(usize, usize)> {
    for part_index in (0..score.parts.len()).rev() {
        let part = &mut score.parts[part_index];
        for (measure_index, measure) in part.measures.iter_mut().enumerate() {
            for sequence in &mut measure.sequences {
                for item in &mut sequence.content {
                    if let SequenceContent::Event(event) = item {
                        if event.notes.as_ref().is_some_and(|notes| !notes.is_empty()) {
                            event.duration.base = if event.duration.base
                                == crate::model::duration::NoteValueBase::Eighth
                            {
                                crate::model::duration::NoteValueBase::Quarter
                            } else {
                                crate::model::duration::NoteValueBase::Eighth
                            };
                            event.duration.dots = None;
                            return Some((part_index, measure_index));
                        }
                    }
                }
            }
        }
    }
    None
}

/// Reconstruct the full display list from a patch frame the way the client
/// will: walk the placements in order, appending either a shifted copy of a
/// previously-held segment (`Reuse`) or the freshly-rendered segment
/// (`Fresh`), then append the global overlay, attach the page list, and raise
/// staff text knockouts above the assembled musical ink.
///
/// Returns the reconstructed list and the per-system segments to carry into the
/// next frame. Crucially, a reused system carries its **untranslated original**
/// forward (matching the engine, whose retained store always holds the segment
/// at its first-rendered base so each `dy` is absolute, never cumulative).
pub(super) fn reconstruct(
    patch: &PatchFrame,
    prev: &[DisplayList],
) -> (DisplayList, Vec<DisplayList>) {
    let mut dl = DisplayList::new(patch.width, patch.height);
    let mut next_segments: Vec<DisplayList> = Vec::with_capacity(patch.placements.len());

    // Constant galley headroom (chunked horizon): the client adds this to the
    // prefix, every Fresh segment, and the overlay at assembly. Reused segments
    // already carry it (they were Fresh in a prior frame and were stored
    // offset). Paged layouts ship 0.
    let off = patch.galley_offset_y;

    // Head content (title block / page numbers) rendered before the system loop.
    let mut prefix = patch.prefix.clone();
    if off != 0.0 {
        prefix.translate(0.0, off);
    }
    dl.append(prefix);

    for placement in &patch.placements {
        match placement {
            SystemPlacement::Reuse { prev_index, dx, dy } => {
                let original = prev[*prev_index].clone();
                let mut shown = original.clone();
                if *dx != 0.0 || *dy != 0.0 {
                    shown.translate(*dx, *dy);
                }
                dl.append(shown);
                next_segments.push(original);
            }
            SystemPlacement::Fresh { segment } => {
                let mut shown = segment.as_ref().clone();
                if off != 0.0 {
                    shown.translate(0.0, off);
                }
                dl.append(shown.clone());
                // Store the OFFSET segment forward so a later Reuse is consistent.
                next_segments.push(shown);
            }
        }
    }

    let mut overlay = patch.overlay.clone();
    if off != 0.0 {
        overlay.translate(0.0, off);
    }
    dl.append(overlay);
    dl.pages = patch.pages.clone();
    if off != 0.0 {
        for page in dl.pages.iter_mut() {
            page.y_offset += off;
        }
    }
    dl.page_turn_warnings = patch.page_turn_warnings.clone();
    (dl.with_raised_text_frames(), next_segments)
}

#[test]
fn patch_frames_preserve_resolved_sources_when_condensing_splits_for_meter() {
    let json = include_str!("../../../../../mnx/fixtures/notation/condensing-test.mnx");
    let mut score = parse_mnx(json).unwrap();
    score.scores[3].layout = Some(score.layouts[3].id.clone());
    score.scores[3].pages.clear();
    let config = LayoutConfig {
        page_width: Some(816.0),
        ..LayoutConfig::default()
    };
    let mut cache = LayoutCache::new();
    cache.set_patch_frame_enabled(true);
    let mut truth_cache = LayoutCache::new();
    let mut segments = Vec::new();
    for split in [false, true, false] {
        score.parts[0].measures[0].staff_meters = split.then(|| {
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
        for warm in [false, true] {
            let truth = layout_with_mnx_scores_cached(&score, &config, 3, Some(&mut truth_cache));
            let _ = layout_with_mnx_scores_cached(&score, &config, 3, Some(&mut cache));
            let patch = cache.take_pending_patch().expect("auto-flow emits patch");
            if warm {
                assert!(patch
                    .placements
                    .iter()
                    .all(|placement| { matches!(placement, SystemPlacement::Reuse { .. }) }));
            }
            let (reconstructed, next) = reconstruct(&patch, &segments);
            segments = next;
            assert!(
                binary_bits(&truth) == binary_bits(&reconstructed),
                "patch reconstruction diverged: split={split}, warm={warm}"
            );
            assert!(!reconstructed.measure_bounds.is_empty());
            for bounds in &reconstructed.measure_bounds {
                if split {
                    assert!(bounds.source_part_indices.is_empty());
                    assert_eq!(bounds.part_index, bounds.staff_index);
                } else {
                    assert_eq!(bounds.source_part_indices, vec![0, 1]);
                }
            }
        }
    }
}

#[test]
fn patch_frame_reconstruction_is_byte_identical() {
    // Paged only: the patch frame is gated on `page_width.is_some()` (the
    // unpaged `fit_unpaged_bounds` global translate is incompatible with
    // per-system reuse).
    let config = LayoutConfig {
        page_width: Some(816.0),
        ..LayoutConfig::default()
    };

    let mut exercised_fresh = false;
    let mut exercised_reuse = false;

    for &name in FIXTURES {
        let path = fixture_path(name);
        let json = std::fs::read_to_string(&path)
            .unwrap_or_else(|e| panic!("fixture {name} readable: {e}"));
        let mut score = parse_mnx(&json).unwrap_or_else(|e| panic!("fixture {name} parses: {e:?}"));
        reconcile_score(&mut score);

        for score_index in 0..score.scores.len() {
            // Ground truth: a SEPARATE layout without patch_frame_enabled,
            // so the returned `full*` dl is guaranteed to be the complete
            // assembled list. (Phase K skips the per-system clone+append in
            // the patch-enabled path when the result would be discarded by
            // the wasm wrapper; the patch frame still captures everything
            // the reconstruction needs, but the returned dl is intentionally
            // sparse. Compare reconstruction against an unpatched layout to
            // assert the patch is correct independent of that optimization.)
            let mut truth_cache = LayoutCache::new();
            let full0 =
                layout_with_mnx_scores_cached(&score, &config, score_index, Some(&mut truth_cache));

            let mut cache = LayoutCache::new();
            cache.set_patch_frame_enabled(true);

            // Frame 0 — cold cache: every system should be `Fresh`.
            let _ = layout_with_mnx_scores_cached(&score, &config, score_index, Some(&mut cache));
            let Some(patch0) = cache.take_pending_patch() else {
                // Score didn't reach the auto-flow branch for this index; skip.
                continue;
            };
            assert!(
                patch0
                    .placements
                    .iter()
                    .all(|p| matches!(p, SystemPlacement::Fresh { .. })),
                "{name}#{score_index}: cold-cache frame should be all-Fresh"
            );
            exercised_fresh = true;

            let (recon0, segs0) = reconstruct(&patch0, &[]);
            assert_eq!(
                binary_bits(&full0),
                binary_bits(&recon0),
                "{name}#{score_index}: frame-0 reconstruction diverged from full layout"
            );

            // Frame 1 — warm cache, no edit: every system should be `Reuse`.
            let full1 =
                layout_with_mnx_scores_cached(&score, &config, score_index, Some(&mut truth_cache));
            let _ = layout_with_mnx_scores_cached(&score, &config, score_index, Some(&mut cache));
            let patch1 = cache
                .take_pending_patch()
                .unwrap_or_else(|| panic!("{name}#{score_index}: frame 1 emitted no patch"));
            assert!(
                patch1
                    .placements
                    .iter()
                    .all(|p| matches!(p, SystemPlacement::Reuse { .. })),
                "{name}#{score_index}: unchanged warm-cache frame should be all-Reuse"
            );
            if !patch1.placements.is_empty() {
                exercised_reuse = true;
            }

            let (recon1, _segs1) = reconstruct(&patch1, &segs0);
            assert_eq!(
                binary_bits(&full1),
                binary_bits(&recon1),
                "{name}#{score_index}: frame-1 reconstruction diverged from full layout"
            );
        }
    }

    assert!(
        exercised_fresh,
        "no fixture/score produced a patch frame — the auto-flow patch path is \
         disabled, so this oracle is vacuous"
    );
    assert!(
        exercised_reuse,
        "no fixture/score exercised the Reuse placement — the oracle is vacuous"
    );
}

#[test]
fn patch_frame_one_note_edit_is_byte_identical() {
    // A one-note edit: the touched measure's system re-renders (`Fresh`) while
    // every other system stays `Reuse` — the most important mixed case for the
    // per-edit path. Use a multi-system paged fixture so the mix is non-trivial.
    let config = LayoutConfig {
        page_width: Some(816.0),
        ..LayoutConfig::default()
    };

    let path = fixture_path("multimeasure-rests.mnx");
    let json = std::fs::read_to_string(&path).expect("fixture readable");
    let mut score = parse_mnx(&json).expect("fixture parses");
    reconcile_score(&mut score);

    // Pick the first score index that reaches the auto-flow patch path.
    let mut chosen: Option<(usize, PatchFrame, Vec<DisplayList>)> = None;
    for score_index in 0..score.scores.len() {
        let mut cache = LayoutCache::new();
        cache.set_patch_frame_enabled(true);
        let _full0 = layout_with_mnx_scores_cached(&score, &config, score_index, Some(&mut cache));
        if let Some(patch0) = cache.take_pending_patch() {
            let (_recon0, segs0) = reconstruct(&patch0, &[]);
            chosen = Some((score_index, patch0, segs0));
            break;
        }
    }
    let (score_index, _patch0, segs0) =
        chosen.expect("a multimeasure-rests score index must reach the auto-flow patch path");

    // Re-warm a cache at the chosen index (frame 0) so the next pass is warm.
    let mut cache = LayoutCache::new();
    cache.set_patch_frame_enabled(true);
    let _full0 = layout_with_mnx_scores_cached(&score, &config, score_index, Some(&mut cache));
    let _ = cache.take_pending_patch();

    // Parallel ground-truth cache (patch-frame DISABLED) so the returned dl
    // is the full assembled list, independent of Phase K's optimization that
    // skips per-system clone+append on the patch path when the result would
    // be discarded by the wasm wrapper. We warm it identically.
    let mut truth_cache = LayoutCache::new();
    let _truth0 =
        layout_with_mnx_scores_cached(&score, &config, score_index, Some(&mut truth_cache));

    // Edit one note, reconcile, relayout with the warm cache.
    assert!(
        bump_first_note_octave(&mut score),
        "fixture must contain at least one pitched note to edit"
    );
    reconcile_score(&mut score);
    let _ = layout_with_mnx_scores_cached(&score, &config, score_index, Some(&mut cache));
    let full_edit =
        layout_with_mnx_scores_cached(&score, &config, score_index, Some(&mut truth_cache));
    let patch_edit = cache
        .take_pending_patch()
        .expect("edit frame emits a patch");

    let fresh_count = patch_edit
        .placements
        .iter()
        .filter(|p| matches!(p, SystemPlacement::Fresh { .. }))
        .count();
    let reuse_count = patch_edit.placements.len() - fresh_count;
    assert!(
        fresh_count >= 1 && reuse_count >= 1,
        "edit should yield a Fresh/Reuse mix (fresh={fresh_count}, reuse={reuse_count})"
    );

    let (recon_edit, _segs_edit) = reconstruct(&patch_edit, &segs0);
    assert_eq!(
        binary_bits(&full_edit),
        binary_bits(&recon_edit),
        "edit-frame reconstruction diverged from full layout"
    );
}

#[test]
fn stitched_horizon_patch_repositions_every_chunk_when_shared_staff_gap_changes() {
    for cross_staff in [false, true] {
        assert_shared_staff_gap_changes(cross_staff);
    }
}

fn assert_shared_staff_gap_changes(cross_staff: bool) {
    let json = r#"{
        "mnx": {"version": 1},
        "layouts": [{"id":"L1","content":[
            {"type":"staff","sources":[{"part":"P1","staff":1}]},
            {"type":"staff","sources":[{"part":"P1","staff":2}]}
        ]}],
        "scores": [{"name":"S1","layout":"L1"}],
        "global": {"measures": [
            {"time": {"count": 4, "unit": 4}}, {}, {}, {}
        ]},
        "parts": [{
            "id":"P1","name":"Piano","staves":2,
            "measures": [
                {"sequences":[
                    {"staff":1,"content":[{"type":"event","duration":{"base":"whole"},"notes":[{"pitch":{"step":"C","octave":5}}]}]},
                    {"staff":2,"content":[{"type":"event","duration":{"base":"whole"},"notes":[{"pitch":{"step":"C","octave":3}}]}]}
                ]},
                {"sequences":[
                    {"staff":1,"content":[{"type":"event","duration":{"base":"whole"},"notes":[{"pitch":{"step":"D","octave":5}}]}]},
                    {"staff":2,"content":[{"type":"event","duration":{"base":"whole"},"notes":[{"pitch":{"step":"D","octave":3}}]}]}
                ]},
                {"sequences":[
                    {"staff":1,"content":[{"type":"event","duration":{"base":"whole"},"notes":[{"pitch":{"step":"E","octave":5}}]}]},
                    {"staff":2,"content":[{"type":"event","duration":{"base":"whole"},"notes":[{"pitch":{"step":"E","octave":3}}]}]}
                ]},
                {"sequences":[
                    {"staff":1,"content":[{"type":"event","duration":{"base":"whole"},"notes":[{"pitch":{"step":"F","octave":5}}]}]},
                    {"staff":2,"content":[{"type":"event","duration":{"base":"whole"},"notes":[{"pitch":{"step":"F","octave":3}}]}]}
                ]}
            ]
        }]
    }"#;
    let mut score = parse_mnx(json).expect("grand-staff fixture parses");
    if cross_staff {
        let SequenceContent::Event(event) = &mut score.parts[0].measures[1].sequences[0].content[0]
        else {
            panic!("fixture begins with an event");
        };
        event.staff = Some(2);
    }
    reconcile_score(&mut score);
    let config = LayoutConfig {
        page_width: None,
        horizon_chunk_width: Some(1.0),
        ..LayoutConfig::default()
    };

    let mut cache = LayoutCache::new();
    cache.set_patch_frame_enabled(true);
    let _ = layout_with_mnx_scores_cached(&score, &config, 0, Some(&mut cache));
    let seed = cache.take_pending_patch().expect("seed emits a patch");
    assert!(
        seed.placements.len() > 1,
        "fixture must span multiple chunks"
    );
    let (seed_layout, seed_segments) = reconstruct(&seed, &[]);

    let (part_index, measure_index) =
        lower_first_note_six_octaves(&mut score).expect("fixture has a pitched note");
    reconcile_score(&mut score);
    let expected = layout_with_mnx_scores_cached(&score, &config, 0, None);
    let seed_bottom_y = seed_layout
        .measure_bounds
        .iter()
        .find(|bound| bound.staff_index == 1)
        .map(|bound| bound.y)
        .expect("seed has a lower staff");
    let expected_bottom_y = expected
        .measure_bounds
        .iter()
        .find(|bound| bound.staff_index == 1)
        .map(|bound| bound.y)
        .expect("edited layout has a lower staff");
    assert_ne!(
        seed_bottom_y.to_bits(),
        expected_bottom_y.to_bits(),
        "fixture edit must change the shared lower-staff position"
    );

    let mut affected_parts = vec![false; score.parts.len()];
    affected_parts[part_index] = true;
    cache.set_pending_dirty_region(Some(
        crate::layout::cache::DirtyRegion::local_part_measures(
            measure_index,
            measure_index,
            affected_parts,
        ),
    ));
    let _ = layout_with_mnx_scores_cached(&score, &config, 0, Some(&mut cache));
    let edit = cache.take_pending_patch().expect("edit emits a patch");
    assert_eq!(
        cache.render_hash_skips(),
        0,
        "a changed shared staff vector must invalidate every chunk's prior hash"
    );

    let (actual, _) = reconstruct(&edit, &seed_segments);
    assert_eq!(
        binary_bits(&expected),
        binary_bits(&actual),
        "stitched-Horizon patch retained stale relative staff positions"
    );
}

fn independent_staff_gap_fixture() -> Score {
    let parts: Vec<_> = (0..5)
        .map(|part| {
            let measures: Vec<_> = (0..6)
                .map(|measure| {
                    let mut pitch = serde_json::json!({"step": "C", "octave": 5});
                    if part == 3 {
                        pitch["alter"] = serde_json::json!(1);
                    }
                    serde_json::json!({
                        "sequences": [{"content": [{
                            "id": format!("event-{part}-{measure}"),
                            "duration": {"base": "whole"},
                            "notes": [{"id": format!("note-{part}-{measure}"), "pitch": pitch}]
                        }]}]
                    })
                })
                .collect();
            serde_json::json!({
                "id": format!("P{part}"),
                "name": format!("Part {part}"),
                "measures": measures
            })
        })
        .collect();
    let staves: Vec<_> = (0..5)
        .map(|part| {
            serde_json::json!({
                "type": "staff", "sources": [{"part": format!("P{part}")}]
            })
        })
        .collect();
    let json = serde_json::json!({
        "mnx": {"version": 1},
        "global": {"measures": [
            {"time": {"count": 4, "unit": 4}}, {}, {}, {}, {}, {}
        ]},
        "parts": parts,
        "layouts": [{"id": "L1", "content": staves}],
        "scores": [{"name": "Full score", "layout": "L1"}]
    });
    let mut score = parse_mnx(&json.to_string()).expect("independent-staff fixture parses");
    reconcile_score(&mut score);
    score
}

#[test]
fn stitched_horizon_reuses_independent_staff_ink_across_repeated_gap_changes() {
    use crate::layout::cache::{DirtyRegion, RangeScope};
    use crate::model::score::BarNumberFrequency;

    for on_staff in [false, true] {
        let mut score = independent_staff_gap_fixture();
        let mut config = LayoutConfig {
            page_width: None,
            horizon_chunk_width: Some(1.0),
            ..LayoutConfig::default()
        };
        config.bar_numbers.frequency = Some(BarNumberFrequency::EveryBar);
        config.bar_numbers.on_staff = Some(on_staff);
        let mut cache = LayoutCache::new();
        cache.set_range_scope(RangeScope {
            scoped_resolve: true,
            scoped_precompute: true,
            ..Default::default()
        });
        cache.set_system_layout_reuse_enabled(true);
        cache.set_patch_frame_enabled(true);
        let _ = layout_with_mnx_scores_cached(&score, &config, 0, Some(&mut cache));
        let seed = cache.take_pending_patch().expect("seed emits a patch");
        assert!(seed.placements.len() > 1, "fixture must span chunks");
        let (seed_display, mut segments) = reconstruct(&seed, &[]);
        let initial_bottom = seed_display
            .measure_bounds
            .iter()
            .find(|bound| bound.staff_index == 4)
            .expect("bottom staff has bounds")
            .y;

        for (step, octave) in [0, 1, 5, 0].into_iter().enumerate() {
            let SequenceContent::Event(event) =
                &mut score.parts[1].measures[0].sequences[0].content[0]
            else {
                panic!("fixture begins with an event");
            };
            event.notes.as_mut().expect("event has notes")[0]
                .pitch
                .octave = octave;
            reconcile_score(&mut score);
            let mut affected = vec![false; score.parts.len()];
            affected[1] = true;
            cache.set_pending_dirty_region(Some(DirtyRegion::local_part_measures(0, 0, affected)));
            let _ = layout_with_mnx_scores_cached(&score, &config, 0, Some(&mut cache));
            let patch = cache.take_pending_patch().expect("edit emits a patch");
            let (actual, next) = reconstruct(&patch, &segments);
            segments = next;
            let expected = layout_with_mnx_scores_cached(&score, &config, 0, None);
            if step == 0 {
                let bottom = expected
                    .measure_bounds
                    .iter()
                    .find(|bound| bound.staff_index == 4)
                    .expect("edited bottom staff has bounds")
                    .y;
                assert_ne!(
                    bottom.to_bits(),
                    initial_bottom.to_bits(),
                    "edit must change the shared staff gap"
                );
                assert!(
                    cache.staff_content_reuses() > 0,
                    "unaffected staff ink must be reused after a gap change"
                );
            }
            assert_eq!(
                binary_bits(&expected),
                binary_bits(&actual),
                "gap edit {step}, on_staff={on_staff}: reconstructed layout differs from cold"
            );
            assert_eq!(
                serde_json::to_value(&expected.element_shapes).unwrap(),
                serde_json::to_value(&actual.element_shapes).unwrap(),
                "gap edit {step}, on_staff={on_staff}: hit-test shapes differ from cold"
            );
        }
    }
}

/// Four single-staff parts in two measures. Staff 0 starts with an altered
/// note at `upper` (step, octave); staff 1 has an altered note at `lower` on
/// beat three of each measure. Far-apart octaves push both accidentals into
/// the gap between the staves so their vertical bands overlap; middle
/// octaves keep each accidental inside its own staff. Staff 3 opens with an
/// in-staff double flat that is wider than either respelling, so respelling
/// staff 0 leaves column widths unchanged while staff 3 stays accidental-bearing.
fn accidental_reach_fixture(upper: (&str, i32), lower: (&str, i32), authored: bool) -> Score {
    let quarter = |id: String, step: &str, octave: i32, alter: Option<i32>| {
        let mut pitch = serde_json::json!({"step": step, "octave": octave});
        if let Some(alter) = alter {
            pitch["alter"] = serde_json::json!(alter);
        }
        serde_json::json!({
            "id": id,
            "duration": {"base": "quarter"},
            "notes": [{"id": format!("{id}-note"), "pitch": pitch}]
        })
    };
    let parts: Vec<_> = (0..4)
        .map(|part| {
            let measures: Vec<_> = (0..2)
                .map(|measure| {
                    let content: Vec<_> = (0..4)
                        .map(|beat| {
                            let id = format!("e-{part}-{measure}-{beat}");
                            match (part, beat) {
                                (0, 0) => quarter(id, upper.0, upper.1, Some(1)),
                                (1, 2) => quarter(id, lower.0, lower.1, Some(1)),
                                (3, 0) => quarter(id, "B", 4, Some(-2)),
                                _ => quarter(id, "B", 4, None),
                            }
                        })
                        .collect();
                    serde_json::json!({"sequences": [{"content": content}]})
                })
                .collect();
            serde_json::json!({"id": format!("P{part}"), "measures": measures})
        })
        .collect();
    let staves: Vec<_> = (0..4)
        .map(|part| serde_json::json!({"type": "staff", "sources": [{"part": format!("P{part}")}]}))
        .collect();
    let pages = if authored {
        serde_json::json!([{"systems": [{"measure": "m0"}, {"measure": "m1"}]}])
    } else {
        serde_json::json!([])
    };
    let json = serde_json::json!({
        "mnx": {"version": 1},
        "global": {"measures": [
            {"id": "m0", "time": {"count": 4, "unit": 4}}, {"id": "m1"}
        ]},
        "parts": parts,
        "layouts": [{"id": "L1", "content": staves}],
        "scores": [{"name": "Full score", "layout": "L1", "pages": pages}]
    });
    let mut score = parse_mnx(&json.to_string()).expect("accidental-reach fixture parses");
    reconcile_score(&mut score);
    score
}

/// Respells staff 0's first note between sharp and flat, changing its
/// accidental while keeping the note's staff position.
fn respell_upper_accidental(score: &mut Score, step: usize) {
    let SequenceContent::Event(event) = &mut score.parts[0].measures[0].sequences[0].content[0]
    else {
        panic!("fixture begins with an event");
    };
    event.notes.as_mut().expect("event has notes")[0]
        .pitch
        .alter = Some(if step.is_multiple_of(2) { -1 } else { 1 });
    reconcile_score(score);
}

const FAR_ACCIDENTALS: [(&str, i32); 2] = [("C", 2), ("A", 7)];
const NEAR_ACCIDENTALS: [(&str, i32); 2] = [("F", 4), ("F", 4)];

#[test]
fn stitched_horizon_reuses_accidental_staves_only_outside_edited_accidental_reach() {
    use crate::layout::cache::{DirtyRegion, RangeScope};

    let config = LayoutConfig {
        page_width: None,
        horizon_chunk_width: Some(1.0),
        ..LayoutConfig::default()
    };
    let configured_cache = || {
        let mut cache = LayoutCache::new();
        cache.set_range_scope(RangeScope {
            scoped_resolve: true,
            scoped_precompute: true,
            ..Default::default()
        });
        cache.set_system_layout_reuse_enabled(true);
        cache.set_patch_frame_enabled(true);
        cache
    };
    // Both one-measure chunks re-render staff 0. Staves 2 and 3 replay in
    // each chunk; staff 1 also replays only when out of staff 0's reach.
    for (pitches, expected_reuses) in [(FAR_ACCIDENTALS, 4), (NEAR_ACCIDENTALS, 6)] {
        let [upper, lower] = pitches;
        let mut score = accidental_reach_fixture(upper, lower, false);
        let mut cache = configured_cache();
        let _ = layout_with_mnx_scores_cached(&score, &config, 0, Some(&mut cache));
        let seed = cache.take_pending_patch().expect("seed emits a patch");
        assert!(seed.placements.len() > 1, "fixture must span chunks");
        let (_, mut segments) = reconstruct(&seed, &[]);

        for step in 0..4 {
            respell_upper_accidental(&mut score, step);
            let mut affected = vec![false; score.parts.len()];
            affected[0] = true;
            cache.set_pending_dirty_region(Some(DirtyRegion::local_part_measures(0, 0, affected)));
            let _ = layout_with_mnx_scores_cached(&score, &config, 0, Some(&mut cache));
            let reuses = cache.staff_content_reuses();
            let patch = cache.take_pending_patch().expect("edit emits a patch");
            let (actual, next) = reconstruct(&patch, &segments);
            segments = next;

            // A fresh cache plans the same one-measure chunk partition.
            let mut fresh = configured_cache();
            let _ = layout_with_mnx_scores_cached(&score, &config, 0, Some(&mut fresh));
            let fresh_patch = fresh
                .take_pending_patch()
                .expect("fresh layout emits a patch");
            assert_eq!(
                fresh_patch.placements.len(),
                patch.placements.len(),
                "fresh cache must plan the same chunk partition"
            );
            let (expected, _) = reconstruct(&fresh_patch, &[]);
            assert_eq!(
                reuses, expected_reuses,
                "{upper:?}/{lower:?} respelling {step}: staff 1 reuse must follow accidental reach"
            );
            assert_eq!(
                binary_bits(&expected),
                binary_bits(&actual),
                "{upper:?}/{lower:?} respelling {step}: reused staves differ from a fresh cache"
            );
        }
    }
}

#[test]
fn authored_pages_reuse_accidental_staves_only_outside_edited_accidental_reach() {
    let config = LayoutConfig {
        page_width: Some(800.0),
        ..LayoutConfig::default()
    };
    // The edited first system reuses staves 2 and 3 (and staff 1 when it is
    // out of reach) as one run; the untouched second system is one more run.
    for (pitches, expected_reuses) in [(FAR_ACCIDENTALS, 6), (NEAR_ACCIDENTALS, 7)] {
        let [upper, lower] = pitches;
        let mut score = accidental_reach_fixture(upper, lower, true);
        let mut cache = LayoutCache::new();
        let _ = layout_with_mnx_scores_cached(&score, &config, 0, Some(&mut cache));
        for step in 0..4 {
            respell_upper_accidental(&mut score, step);
            let warm = layout_with_mnx_scores_cached(&score, &config, 0, Some(&mut cache));
            let cold = layout_with_mnx_scores_cached(&score, &config, 0, None);
            assert_eq!(
                cache.staff_content_reuses(),
                expected_reuses,
                "{upper:?}/{lower:?} respelling {step}: staff 1 reuse must follow accidental reach"
            );
            assert_eq!(
                cache.staff_content_reuse_runs(),
                2,
                "{upper:?}/{lower:?} respelling {step}: contiguous replays form one run per system"
            );
            assert_eq!(
                binary_bits(&cold),
                binary_bits(&warm),
                "{upper:?}/{lower:?} respelling {step}: replayed staves differ from cold layout"
            );
        }
    }
}

/// Three single-staff parts over two measures. Staff 0's first note is
/// `upper`; staff 1 opens each measure with an in-staff F sharp and carries a
/// below-staff crescendo between two dynamics, so its ink depends on the
/// staff's skyline. Staff 2 keeps staff 1's gap below it constant when staff 1
/// moves, so staff 1's retained ink stays eligible for translated replay.
fn translated_hairpin_fixture(upper: (&str, i32), authored: bool) -> Score {
    let parts: Vec<_> = (0..3)
        .map(|part| {
            let measures: Vec<_> = (0..2)
                .map(|measure| {
                    let content: Vec<_> = (0..4)
                        .map(|beat| {
                            let (step, octave, alter) = match (part, measure, beat) {
                                (0, 0, 0) => (upper.0, upper.1, None),
                                (1, _, 0) => ("F", 4, Some(1)),
                                _ => ("B", 4, None),
                            };
                            let mut pitch = serde_json::json!({"step": step, "octave": octave});
                            if let Some(alter) = alter {
                                pitch["alter"] = serde_json::json!(alter);
                            }
                            let id = format!("h-{part}-{measure}-{beat}");
                            serde_json::json!({
                                "id": id,
                                "duration": {"base": "quarter"},
                                "notes": [{"id": format!("{id}-note"), "pitch": pitch}]
                            })
                        })
                        .collect();
                    let mut measure_json = serde_json::json!({"sequences": [{"content": content}]});
                    if part == 1 && measure == 0 {
                        measure_json["dynamics"] = serde_json::json!([
                            {"id": "quiet", "type": "immediate", "value": "p",
                             "position": {"fraction": [0, 1]}, "placement": "below"},
                            {"id": "grow", "type": "gradual", "wedgeType": "increasing",
                             "position": {"fraction": [0, 1]},
                             "end": {"measure": "m1", "position": {"fraction": [1, 2]}},
                             "placement": "below"}
                        ]);
                    }
                    if part == 1 && measure == 1 {
                        measure_json["dynamics"] = serde_json::json!([
                            {"id": "loud", "type": "immediate", "value": "f",
                             "position": {"fraction": [1, 2]}, "placement": "below"}
                        ]);
                    }
                    measure_json
                })
                .collect();
            serde_json::json!({"id": format!("P{part}"), "measures": measures})
        })
        .collect();
    let staves: Vec<_> = (0..3)
        .map(|part| serde_json::json!({"type": "staff", "sources": [{"part": format!("P{part}")}]}))
        .collect();
    let pages = if authored {
        serde_json::json!([{"systems": [{"measure": "m0"}, {"measure": "m1"}]}])
    } else {
        serde_json::json!([])
    };
    let json = serde_json::json!({
        "mnx": {"version": 1},
        "global": {"measures": [
            {"id": "m0", "time": {"count": 4, "unit": 4}}, {"id": "m1"}
        ]},
        "parts": parts,
        "layouts": [{"id": "L1", "content": staves}],
        "scores": [{"name": "Full score", "layout": "L1", "pages": pages}]
    });
    let mut score = parse_mnx(&json.to_string()).expect("translated-hairpin fixture parses");
    reconcile_score(&mut score);
    score
}

/// Moves staff 0's first note between the staff and far below it, changing
/// staff 0's lower extent and therefore staff 1's vertical position.
fn move_upper_note(score: &mut Score, step: usize) {
    let SequenceContent::Event(event) = &mut score.parts[0].measures[0].sequences[0].content[0]
    else {
        panic!("fixture begins with an event");
    };
    event.notes.as_mut().expect("event has notes")[0]
        .pitch
        .octave = if step.is_multiple_of(2) { 0 } else { 4 };
    reconcile_score(score);
}

/// Translated replay is not bit-identical to a fresh render, so an
/// accidental-bearing staff below a re-rendered staff may bypass the rigid
/// rule only when it is replayed untranslated. When an edit above moves it,
/// the staff and its skyline-placed hairpin are re-rendered.
#[test]
fn accidental_staff_moved_by_an_edit_above_matches_fresh_ink_exactly() {
    use crate::layout::cache::{DirtyRegion, RangeScope};

    let exact = |dl: &DisplayList| format!("{:?}", dl.commands);
    let horizon = LayoutConfig {
        page_width: None,
        horizon_chunk_width: Some(1.0),
        ..LayoutConfig::default()
    };
    let configured_cache = || {
        let mut cache = LayoutCache::new();
        cache.set_range_scope(RangeScope {
            scoped_resolve: true,
            scoped_precompute: true,
            ..Default::default()
        });
        cache.set_system_layout_reuse_enabled(true);
        cache.set_patch_frame_enabled(true);
        cache
    };
    let mut score = translated_hairpin_fixture(("B", 4), false);
    let mut cache = configured_cache();
    let _ = layout_with_mnx_scores_cached(&score, &horizon, 0, Some(&mut cache));
    let seed = cache.take_pending_patch().expect("seed emits a patch");
    let (_, mut segments) = reconstruct(&seed, &[]);
    for step in 0..4 {
        move_upper_note(&mut score, step);
        cache.set_pending_dirty_region(Some(DirtyRegion::local_part_measures(
            0,
            0,
            vec![true, false],
        )));
        let _ = layout_with_mnx_scores_cached(&score, &horizon, 0, Some(&mut cache));
        assert_eq!(
            cache.staff_content_reuses(),
            2,
            "Horizon step {step}: only staff 2 is replayed in each chunk; the moved accidental staff is re-rendered"
        );
        let patch = cache.take_pending_patch().expect("edit emits a patch");
        let (actual, next) = reconstruct(&patch, &segments);
        segments = next;
        let mut fresh = configured_cache();
        let _ = layout_with_mnx_scores_cached(&score, &horizon, 0, Some(&mut fresh));
        let fresh_patch = fresh
            .take_pending_patch()
            .expect("fresh layout emits a patch");
        let (expected, _) = reconstruct(&fresh_patch, &[]);
        // Accidental-free staves were already replayed translated before
        // this guard existed, which agrees with fresh ink only to f32.
        assert_eq!(
            binary_bits(&expected),
            binary_bits(&actual),
            "Horizon step {step}: warm ink differs from a fresh cache"
        );
    }

    let page = LayoutConfig {
        page_width: Some(800.0),
        ..LayoutConfig::default()
    };
    let mut score = translated_hairpin_fixture(("B", 4), true);
    let mut cache = LayoutCache::new();
    let _ = layout_with_mnx_scores_cached(&score, &page, 0, Some(&mut cache));
    for step in 0..4 {
        move_upper_note(&mut score, step);
        let warm = layout_with_mnx_scores_cached(&score, &page, 0, Some(&mut cache));
        let cold = layout_with_mnx_scores_cached(&score, &page, 0, None);
        assert_eq!(
            exact(&cold),
            exact(&warm),
            "Page step {step}: warm ink differs from cold layout"
        );
    }
}

#[test]
fn stitched_horizon_refreshes_shared_part_beam_selection_after_one_staff_changes() {
    use crate::layout::cache::{DirtyRegion, RangeScope};

    let measures = |prefix: &str, staff: u32| {
        (0..4)
            .map(|measure| {
                let content = ["C", "D", "E", "F"]
                    .into_iter()
                    .enumerate()
                    .map(|(index, step)| {
                        serde_json::json!({
                            "id": format!("{prefix}-{measure}-{index}"),
                            "duration": {"base": "eighth"},
                            "notes": [{"pitch": {"step": step, "octave": 4}}]
                        })
                    })
                    .collect::<Vec<_>>();
                serde_json::json!({
                    "staff": staff,
                    "content": content
                })
            })
            .collect::<Vec<_>>()
    };
    let upper = measures("upper", 1);
    let lower = measures("lower", 2);
    let solo_measures = (0..4)
        .map(|_| {
            serde_json::json!({
                "sequences": [{"content": [{
                    "duration": {"base": "whole"},
                    "notes": [{"pitch": {"step": "C", "octave": 5}}]
                }]}]
            })
        })
        .collect::<Vec<_>>();
    let piano_measures = upper
        .iter()
        .zip(&lower)
        .map(|(upper, lower)| serde_json::json!({"sequences": [upper, lower]}))
        .collect::<Vec<_>>();
    let json = serde_json::json!({
        "mnx": {"version": 1},
        "global": {"measures": [
            {"time": {"count": 4, "unit": 4}}, {}, {}, {}
        ]},
        "parts": [
            {"id": "solo", "measures": solo_measures},
            {"id": "piano", "staves": 2, "measures": piano_measures}
        ],
        "layouts": [{"id": "L1", "content": [
            {"type": "staff", "sources": [{"part": "solo"}]},
            {"type": "staff", "sources": [{"part": "piano", "staff": 1}]},
            {"type": "staff", "sources": [{"part": "piano", "staff": 2}]}
        ]}],
        "scores": [{"name": "Full score", "layout": "L1"}]
    });
    let mut score = parse_mnx(&json.to_string()).expect("shared-part fixture parses");
    reconcile_score(&mut score);
    let config = LayoutConfig {
        page_width: None,
        horizon_chunk_width: Some(1.0),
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
    layout_with_mnx_scores_cached(&score, &config, 0, Some(&mut cache));
    let seed = cache.take_pending_patch().expect("seed emits a patch");
    let (initial, mut segments) = reconstruct(&seed, &[]);
    let beam = initial
        .selection_groups
        .iter()
        .find(|group| group.element_id == "p1/m0/beam0")
        .expect("both staves render a beam with the same group ID");
    assert!(
        beam.member_ids
            .iter()
            .all(|member| member.contains("/lower-")),
        "the lower staff must overwrite the shared beam group"
    );

    for (iteration, (part, measure, sequence, step)) in [
        (1, 0, 0, "D"),
        (1, 0, 1, "G"),
        (0, 2, 0, "E"),
        (1, 3, 0, "G"),
        (1, 3, 1, "B"),
    ]
    .into_iter()
    .enumerate()
    {
        let SequenceContent::Event(event) =
            &mut score.parts[part].measures[measure].sequences[sequence].content[0]
        else {
            panic!("fixture begins with an event");
        };
        event.notes.as_mut().expect("event has a note")[0]
            .pitch
            .step = step.to_string();
        reconcile_score(&mut score);
        let mut affected_parts = vec![false; score.parts.len()];
        affected_parts[part] = true;
        cache.set_pending_dirty_region(Some(DirtyRegion::local_part_measures(
            measure,
            measure,
            affected_parts,
        )));
        layout_with_mnx_scores_cached(&score, &config, 0, Some(&mut cache));
        let patch = cache.take_pending_patch().expect("edit emits a patch");
        if iteration == 0 {
            assert!(
                cache.staff_content_reuses() > 0,
                "the independent staff must remain reusable"
            );
            assert!(patch
                .placements
                .iter()
                .any(|placement| matches!(placement, SystemPlacement::Fresh { .. })));
            assert!(patch
                .placements
                .iter()
                .any(|placement| matches!(placement, SystemPlacement::Reuse { .. })));
        }
        let (actual, next_segments) = reconstruct(&patch, &segments);
        segments = next_segments;
        let expected = layout_with_mnx_scores_cached(&score, &config, 0, None);
        assert_eq!(
            actual.selection_groups, expected.selection_groups,
            "shared beam selection differs on edit {iteration}"
        );
        assert_eq!(
            binary_bits(&actual),
            binary_bits(&expected),
            "shared-part frame differs on edit {iteration}"
        );
    }
}

#[test]
fn stitched_horizon_refreshes_global_number_rows_when_staff_positions_do_not_change() {
    use crate::layout::cache::{DirtyRegion, RangeScope};
    use crate::model::score::{BarNumberFrequency, BarNumberPlacement};

    let mut score = independent_staff_gap_fixture();
    let mut config = LayoutConfig {
        page_width: None,
        horizon_chunk_width: Some(1.0),
        ..LayoutConfig::default()
    };
    config.bar_numbers.frequency = Some(BarNumberFrequency::EveryBar);
    config.bar_numbers.placement = Some(BarNumberPlacement::AboveSystem);
    config.bar_numbers.on_staff = Some(true);
    let mut cache = LayoutCache::new();
    cache.set_range_scope(RangeScope {
        scoped_resolve: true,
        scoped_precompute: true,
        ..Default::default()
    });
    cache.set_system_layout_reuse_enabled(true);
    cache.set_patch_frame_enabled(true);
    let _ = layout_with_mnx_scores_cached(&score, &config, 0, Some(&mut cache));
    let seed = cache.take_pending_patch().expect("seed emits a patch");
    let (initial, segments) = reconstruct(&seed, &[]);
    let row_y = |dl: &DisplayList| {
        dl.element_bboxes
            .iter()
            .find(|element| element.element_id.ends_with("/bar-number-staff"))
            .expect("fixture renders a number staff")
            .bbox
            .y
    };
    let bottom_y = |dl: &DisplayList| {
        dl.measure_bounds
            .iter()
            .find(|bounds| bounds.staff_index == 4)
            .expect("bottom staff has bounds")
            .y
    };

    let SequenceContent::Event(event) = &mut score.parts[0].measures[0].sequences[0].content[0]
    else {
        panic!("fixture begins with an event");
    };
    event.notes.as_mut().expect("event has notes")[0]
        .pitch
        .octave = 9;
    reconcile_score(&mut score);
    let mut affected = vec![false; score.parts.len()];
    affected[0] = true;
    cache.set_pending_dirty_region(Some(DirtyRegion::local_part_measures(0, 0, affected)));
    let _ = layout_with_mnx_scores_cached(&score, &config, 0, Some(&mut cache));
    let patch = cache.take_pending_patch().expect("edit emits a patch");
    let (actual, _) = reconstruct(&patch, &segments);
    let expected = layout_with_mnx_scores_cached(&score, &config, 0, None);

    assert_eq!(
        bottom_y(&initial).to_bits(),
        bottom_y(&expected).to_bits(),
        "fixture must keep the staff positions unchanged"
    );
    assert_ne!(
        row_y(&initial).to_bits(),
        row_y(&expected).to_bits(),
        "edit must change the global bar-number row"
    );
    assert_eq!(
        binary_bits(&expected),
        binary_bits(&actual),
        "unchanged chunks must not retain an obsolete global number row"
    );
}

#[test]
fn stitched_horizon_tie_edits_refresh_accidentals_in_the_next_chunk() {
    use crate::layout::cache::DirtyRegion;

    let json = serde_json::json!({
        "mnx": {"version": 1},
        "global": {"measures": [
            {"time": {"count": 4, "unit": 4}}, {}, {}, {}
        ]},
        "parts": [{
            "id": "P1",
            "measures": (0..4).map(|index| serde_json::json!({
                "sequences": [{"content": [{
                    "duration": {"base": "whole"},
                    "notes": [{
                        "id": format!("note-{index}"),
                        "pitch": {"step": "F", "octave": 4, "alter": 1}
                    }]
                }]}]
            })).collect::<Vec<_>>()
        }],
        "layouts": [{"id": "L1", "content": [
            {"type": "staff", "sources": [{"part": "P1"}]}
        ]}],
        "scores": [{"name": "Score", "layout": "L1"}]
    });
    let config = LayoutConfig {
        page_width: None,
        horizon_chunk_width: Some(1.0),
        ..LayoutConfig::default()
    };

    for system_reuse in [false, true] {
        let mut score = parse_mnx(&json.to_string()).expect("tie fixture parses");
        reconcile_score(&mut score);
        let mut cache = LayoutCache::new();
        cache.set_system_layout_reuse_enabled(system_reuse);
        cache.set_patch_frame_enabled(true);
        let _ = layout_with_mnx_scores_cached(&score, &config, 0, Some(&mut cache));
        let seed = cache.take_pending_patch().expect("seed emits a patch");
        assert!(seed.placements.len() > 2, "fixture must span chunks");
        let (_, mut segments) = reconstruct(&seed, &[]);

        for tied in [true, false, true] {
            let SequenceContent::Event(event) =
                &mut score.parts[0].measures[0].sequences[0].content[0]
            else {
                panic!("fixture begins with an event");
            };
            event.notes.as_mut().expect("event has a note")[0].ties = tied.then(|| {
                vec![
                    serde_json::from_value(serde_json::json!({"target": "note-1"}))
                        .expect("tie parses"),
                ]
            });
            reconcile_score(&mut score);
            cache.set_pending_dirty_region(Some(DirtyRegion::local_part_measures(
                0,
                0,
                vec![true],
            )));
            let _ = layout_with_mnx_scores_cached(&score, &config, 0, Some(&mut cache));
            let patch = cache.take_pending_patch().expect("edit emits a patch");
            let (actual, next) = reconstruct(&patch, &segments);
            segments = next;
            let expected = layout_with_mnx_scores_cached(&score, &config, 0, None);
            assert_eq!(
                binary_bits(&expected),
                binary_bits(&actual),
                "tie edit tied={tied}, system_reuse={system_reuse} left a stale continuation"
            );
            if system_reuse {
                assert!(matches!(
                    patch.placements.get(1),
                    Some(SystemPlacement::Fresh { .. })
                ));
                assert!(matches!(
                    patch.placements.last(),
                    Some(SystemPlacement::Reuse { .. })
                ));
            }
        }
    }
}

#[test]
fn patch_frames_preserve_long_slurs_after_local_and_remote_edits() {
    let part_measures = |part: usize| {
        (0..8)
            .map(|measure| {
                let mut event = serde_json::json!({
                    "id": format!("p{part}e{measure}"),
                    "duration": {"base": "whole"},
                    "notes": [{
                        "id": format!("p{part}n{measure}"),
                        "pitch": {"step": "C", "octave": 4}
                    }]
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

    for chunked in [false, true] {
        let mut score = parse_mnx(&json.to_string()).expect("long-slur fixture parses");
        reconcile_score(&mut score);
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
        let (initial, mut segments) = reconstruct(&seed, &[]);
        let fresh = layout_with_mnx_scores_cached(&score, &config, 0, None);
        assert_binary_matches(&fresh, &initial, "initial long slur");
        if !chunked {
            assert!(
                fresh
                    .slur_geometries
                    .iter()
                    .any(|slur| slur.element_id.starts_with("slur/p0e0/p0e5/mid/")),
                "paged slur must include intervening systems"
            );
        }

        let mut saved_slurs = None;
        for step in 0..7 {
            let (part, measure) = match step {
                0 => (1, 7),
                1 => (0, 2),
                2 => (0, 5),
                _ => (0, 0),
            };
            let previous = score.parts[part].measures[measure].clone();
            let SequenceContent::Event(event) =
                &mut score.parts[part].measures[measure].sequences[0].content[0]
            else {
                panic!("fixture contains an event");
            };
            match step {
                0 | 2 => event.notes.as_mut().unwrap()[0].pitch.step = "D".to_string(),
                1 => event.notes.as_mut().unwrap()[0].pitch.octave = 6,
                3 => event.notes.as_mut().unwrap()[0].pitch.octave = 5,
                4 => event.slurs.as_mut().unwrap()[0].target = "p0e4".to_string(),
                5 => saved_slurs = event.slurs.take(),
                6 => event.slurs = saved_slurs.take(),
                _ => unreachable!(),
            }
            reconcile_score(&mut score);
            super::test_helpers::set_classified_measure_edit(
                &mut cache, &score, part, measure, &previous,
            );
            layout_with_mnx_scores_cached(&score, &config, 0, Some(&mut cache));
            if step == 0 {
                assert!(
                    cache.last_resolved_span() < cache.last_resolved_full_span(),
                    "unrelated staff edit must exercise scoped resolve"
                );
                assert!(
                    cache.system_layout_reuse_hits() > 0,
                    "unrelated systems must exercise whole-system reuse"
                );
            }
            let patch = cache.take_pending_patch().expect("edit emits a patch");
            let (actual, next) = reconstruct(&patch, &segments);
            segments = next;
            let expected = layout_with_mnx_scores_cached(&score, &config, 0, None);
            let target = if step < 4 { "p0e5" } else { "p0e4" };
            let slur_id = format!("slur/p0e0/{target}");
            assert_eq!(
                expected
                    .slur_geometries
                    .iter()
                    .any(|slur| slur.element_id.starts_with(&slur_id)),
                step != 5,
                "slur presence after edit {step}, chunked={chunked}"
            );
            if step >= 4 {
                assert!(
                    expected
                        .slur_geometries
                        .iter()
                        .all(|slur| !slur.element_id.starts_with("slur/p0e0/p0e5")),
                    "retargeting must remove the old slur"
                );
            }
            assert_binary_matches(
                &expected,
                &actual,
                &format!("long slur edit {step}, chunked={chunked}"),
            );
        }
    }
}

#[test]
fn patch_frames_preserve_cross_system_slur_obstacles_and_dependents() {
    use crate::layout::cache::{DirtyRegion, RangeScope};

    let json = serde_json::json!({
        "mnx": {"version": 1},
        "global": {"measures": [
            {"id": "m0", "time": {"count": 4, "unit": 4}},
            {"id": "m1"}, {"id": "m2"}
        ]},
        "parts": [{"id": "P1", "measures": [
            {"sequences": [{"content": [
                {"id": "source", "duration": {"base": "eighth"},
                 "notes": [{"pitch": {"step": "A", "octave": 5}}],
                 "slurs": [{"target": "target", "side": "up"}]},
                {"id": "run1", "duration": {"base": "eighth"},
                 "notes": [{"pitch": {"step": "B", "octave": 5, "alter": -1}}]},
                {"id": "run2", "duration": {"base": "eighth"},
                 "notes": [{"pitch": {"step": "C", "octave": 6, "alter": 1}}],
                 "markings": {"accent": {}}},
                {"id": "run3", "duration": {"base": "eighth"},
                 "notes": [{"pitch": {"step": "D", "octave": 6}}]}
            ]}]},
            {"sequences": [{"content": [
                {"id": "target", "duration": {"base": "whole"},
                 "notes": [{"pitch": {"step": "E", "octave": 6}}],
                 "markings": {"accent": {}}}
            ]}]},
            {"sequences": [{"content": [
                {"id": "other", "duration": {"base": "whole"},
                 "notes": [{"pitch": {"step": "C", "octave": 5}}]}
            ]}]}
        ]}],
        "layouts": [{"id": "L1", "content": [
            {"type": "staff", "sources": [{"part": "P1"}]}
        ]}],
        "scores": [{"name": "Full score", "layout": "L1"}]
    });

    for chunked in [false, true] {
        let mut score = parse_mnx(&json.to_string()).expect("slur fixture parses");
        reconcile_score(&mut score);
        let config = LayoutConfig {
            page_width: (!chunked).then_some(400.0),
            horizon_chunk_width: chunked.then_some(1.0),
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
        let mut segments = Vec::new();
        let mut saved_slurs = None;
        for step in 0..5 {
            let dirty_measure = match step {
                1 => {
                    let SequenceContent::Event(event) =
                        &mut score.parts[0].measures[2].sequences[0].content[0]
                    else {
                        panic!("fixture contains a note");
                    };
                    event.notes.as_mut().unwrap()[0].pitch.octave += 1;
                    2
                }
                2 => {
                    let SequenceContent::Event(event) =
                        &mut score.parts[0].measures[0].sequences[0].content[2]
                    else {
                        panic!("fixture contains a midspan articulation");
                    };
                    assert!(event.markings.take().is_some());
                    0
                }
                3 | 4 => {
                    let SequenceContent::Event(event) =
                        &mut score.parts[0].measures[0].sequences[0].content[0]
                    else {
                        panic!("fixture contains a slur source");
                    };
                    if step == 3 {
                        saved_slurs = event.slurs.take();
                    } else {
                        event.slurs = saved_slurs.take();
                    }
                    0
                }
                _ => 0,
            };
            if step > 0 {
                reconcile_score(&mut score);
                cache.set_pending_dirty_region(Some(DirtyRegion::local_part_measures(
                    dirty_measure,
                    dirty_measure,
                    vec![true],
                )));
            }
            layout_with_mnx_scores_cached(&score, &config, 0, Some(&mut cache));
            let patch = cache.take_pending_patch().expect("layout emits a patch");
            assert!(patch.placements.len() > 1, "slur must cross a system");
            let (actual, next) = reconstruct(&patch, &segments);
            segments = next;
            let expected = layout_with_mnx_scores_cached(&score, &config, 0, None);
            if step != 3 {
                assert!(
                    expected
                        .slur_geometries
                        .iter()
                        .any(|slur| slur.element_id.starts_with("slur/source/target")),
                    "fixture must produce a cross-system slur, chunked={chunked}"
                );
            }
            assert_binary_matches(
                &expected,
                &actual,
                &format!("cross-system slur step {step}, chunked={chunked}"),
            );
            if step == 0 {
                let retained = cache.take_retained_segments();
                let shifted_dependent = retained
                    .values()
                    .any(|segment| !segment.published_dependent_shifts.is_empty());
                cache.set_retained_segments(retained);
                assert!(
                    shifted_dependent,
                    "fixture must move a slur-dependent marking, chunked={chunked}"
                );
                cache.set_pending_dirty_region(Some(DirtyRegion::unchanged(score.parts.len())));
                crate::timing::take_collected_splits();
                crate::timing::set_enabled(true);
                layout_with_mnx_scores_cached(&score, &config, 0, Some(&mut cache));
                crate::timing::set_enabled(false);
                assert!(
                    crate::timing::take_collected_splits()
                        .iter()
                        .any(|(label, _)| *label == "  overlay (cached)"),
                    "unchanged slur layout must reuse its cached overlay"
                );
                let unchanged = cache.take_pending_patch().expect("warm pass emits a patch");
                assert!(
                    unchanged
                        .placements
                        .iter()
                        .all(|placement| matches!(placement, SystemPlacement::Reuse { .. })),
                    "unchanged slur layout must reuse its published systems"
                );
                let (warm, next) = reconstruct(&unchanged, &segments);
                segments = next;
                assert_binary_matches(&expected, &warm, "cached cross-system slur overlay");
            }
            if step == 3 {
                let retained = cache.take_retained_segments();
                let shifted_dependent = retained
                    .values()
                    .any(|segment| !segment.published_dependent_shifts.is_empty());
                cache.set_retained_segments(retained);
                assert!(
                    !shifted_dependent,
                    "removed slur must clear its dependent shifts, chunked={chunked}"
                );
            }
        }
    }
}

#[test]
fn paged_slur_context_scope_matches_fresh_layout_and_skips_distant_systems() {
    let measures = (0..8)
        .map(|measure| {
            let mut event = serde_json::json!({
                "id": format!("e{measure}"),
                "duration": {"base": "whole"},
                "notes": [{"pitch": {"step": "A", "octave": 5}}],
                "markings": {"accent": {}}
            });
            if measure == 0 {
                event["slurs"] = serde_json::json!([{"target": "e1", "side": "up"}]);
            }
            serde_json::json!({"sequences": [{"content": [event]}]})
        })
        .collect::<Vec<_>>();
    let json = serde_json::json!({
        "mnx": {"version": 1},
        "global": {"measures": (0..8).map(|measure| {
            if measure == 0 {
                serde_json::json!({"id": "m0", "time": {"count": 4, "unit": 4}})
            } else {
                serde_json::json!({"id": format!("m{measure}")})
            }
        }).collect::<Vec<_>>()},
        "parts": [{"id": "P0", "measures": measures}],
        "layouts": [{"id": "L", "content": [{"type": "staff", "sources": [{"part": "P0"}]}]}],
        "scores": [{"name": "Full score", "layout": "L", "_x": {"viritura": {
            "layoutBreaks": (1..8).map(|measure| {
                serde_json::json!({"measure": format!("m{measure}"), "kind": "system"})
            }).collect::<Vec<_>>()
        }}}]
    });
    let mut score = parse_mnx(&json.to_string()).expect("paged slur fixture parses");
    reconcile_score(&mut score);
    let config = LayoutConfig {
        page_width: Some(600.0),
        ..LayoutConfig::default()
    };
    let mut cache = super::test_helpers::setup_cache_with_scoped_reuse();
    cache.set_patch_frame_enabled(true);
    layout_with_mnx_scores_cached(&score, &config, 0, Some(&mut cache));
    let seed = cache.take_pending_patch().expect("seed emits a patch");
    let (_, mut segments) = reconstruct(&seed, &[]);
    for step in 1..5 {
        let measure = match step {
            1 => 6,
            2 => 1,
            _ => 0,
        };
        let previous = score.parts[0].measures[measure].clone();
        let SequenceContent::Event(event) =
            &mut score.parts[0].measures[measure].sequences[0].content[0]
        else {
            panic!("fixture contains an event");
        };
        match step {
            // An in-staff pitch keeps the system extent, so no system moves.
            1 => event.notes.as_mut().unwrap()[0].pitch.step = "F".to_string(),
            2 => event.notes.as_mut().unwrap()[0].pitch.octave = 6,
            3 => event.slurs.as_mut().unwrap()[0].target = "e3".to_string(),
            _ => event.slurs.as_mut().unwrap()[0].side = Some("down".to_string()),
        }
        reconcile_score(&mut score);
        super::test_helpers::set_classified_measure_edit(&mut cache, &score, 0, measure, &previous);
        layout_with_mnx_scores_cached(&score, &config, 0, Some(&mut cache));
        let patch = cache.take_pending_patch().expect("edit emits a patch");
        let (actual, next) = reconstruct(&patch, &segments);
        segments = next;
        let expected = layout_with_mnx_scores_cached(&score, &config, 0, None);
        assert!(
            expected
                .slur_geometries
                .iter()
                .any(|slur| slur.element_id.starts_with("slur/e0/")),
            "fixture must draw a cross-system slur at step {step}"
        );
        assert_binary_matches(&expected, &actual, &format!("paged slur scope step {step}"));
        let (kept, total) = cache.last_slur_context_systems();
        let (replayed, emitted) = cache.last_paged_curves();
        if step == 1 {
            assert_eq!(
                (replayed, emitted, kept),
                (1, 0, 0),
                "a distant edit must replay the broken slur without context"
            );
        } else {
            assert_eq!(
                (replayed, emitted),
                (0, 1),
                "step {step} must re-emit the slur"
            );
            assert!(
                kept > 0 && kept < total,
                "slur context must keep only reachable systems at step {step}: {kept}/{total}"
            );
        }
    }
}

#[test]
fn patch_frames_preserve_cross_system_pedal_continuations() {
    use crate::layout::cache::{DirtyRegion, RangeScope};

    let json = serde_json::json!({
        "mnx": {"version": 1},
        "global": {"measures": [
            {"id": "m0", "time": {"count": 4, "unit": 4}},
            {"id": "m1"}, {"id": "m2"}
        ]},
        "parts": [{"id": "P1", "measures": [
            {"_x": {"viritura": {"pedals": [{
                "type": "sustain", "style": "bracket",
                "position": {"fraction": [0, 1]},
                "end": {"measure": "m2", "position": {"fraction": [1, 1]}}
            }]}}, "sequences": [{"content": [{
                "duration": {"base": "whole"},
                "notes": [{"pitch": {"step": "C", "octave": 4}}]
            }]}]},
            {"sequences": [{"content": [{
                "duration": {"base": "whole"},
                "notes": [{"pitch": {"step": "D", "octave": 4}}]
            }]}]},
            {"sequences": [{"content": [{
                "duration": {"base": "whole"},
                "notes": [{"pitch": {"step": "E", "octave": 4}}]
            }]}]}
        ]}],
        "layouts": [{"id": "L1", "content": [
            {"type": "staff", "sources": [{"part": "P1"}]}
        ]}],
        "scores": [{"name": "Full score", "layout": "L1"}]
    });

    let mut score = parse_mnx(&json.to_string()).expect("pedal fixture parses");
    reconcile_score(&mut score);
    let config = LayoutConfig {
        page_width: Some(400.0),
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
    let mut segments = Vec::new();
    for step in 0..3 {
        if step > 0 {
            let SequenceContent::Event(event) =
                &mut score.parts[0].measures[1].sequences[0].content[0]
            else {
                panic!("fixture contains a note");
            };
            event.notes.as_mut().unwrap()[0].pitch.octave += 1;
            reconcile_score(&mut score);
            cache.set_pending_dirty_region(Some(DirtyRegion::local_part_measures(
                1,
                1,
                vec![true],
            )));
        }
        layout_with_mnx_scores_cached(&score, &config, 0, Some(&mut cache));
        let patch = cache.take_pending_patch().expect("layout emits a patch");
        assert!(patch.placements.len() > 1, "pedal must cross a system");
        let (actual, next) = reconstruct(&patch, &segments);
        segments = next;
        let expected = layout_with_mnx_scores_cached(&score, &config, 0, None);
        let pedal_rows: std::collections::HashSet<_> = expected
            .commands
            .iter()
            .zip(&expected.element_ids)
            .filter_map(|(command, id)| match command {
                crate::render::RenderCommand::DrawLine { y1, y2, .. }
                    if id.as_deref() == Some("p0/m0/pedal0") && (y1 - y2).abs() < 1e-6 =>
                {
                    Some((*y1 as f32).to_bits())
                }
                _ => None,
            })
            .collect();
        assert!(pedal_rows.len() > 1, "fixture must span pedal rows");
        assert_binary_matches(&expected, &actual, &format!("pedal step {step}"));
    }
}

#[test]
#[ignore = "large non-vacuous staff-prefix oracle; run explicitly"]
fn staff_content_prefix_reuse_is_byte_identical_and_non_vacuous() {
    let config = LayoutConfig {
        page_width: Some(816.0),
        ..LayoutConfig::default()
    };
    let path = fixture_path("Rhapsody in Blue.mnx");
    let json = std::fs::read_to_string(&path).expect("fixture readable");
    let mut score = parse_mnx(&json).expect("fixture parses");
    reconcile_score(&mut score);

    let mut chosen = None;
    for score_index in 0..score.scores.len().max(1) {
        let mut cache = LayoutCache::new();
        cache.set_patch_frame_enabled(true);
        let _ = layout_with_mnx_scores_cached(&score, &config, score_index, Some(&mut cache));
        if let Some(seed) = cache.take_pending_patch() {
            let (_, seed_segments) = reconstruct(&seed, &[]);
            chosen = Some((score_index, cache, seed_segments));
            break;
        }
    }
    let (score_index, mut cache, seed_segments) =
        chosen.expect("fixture must provide an auto-flow score");
    let (part_index, measure_index) =
        bump_later_part_note(&mut score).expect("fixture must contain a pitched note");
    reconcile_score(&mut score);
    let mut affected_parts = vec![false; score.parts.len()];
    affected_parts[part_index] = true;
    cache.set_pending_dirty_region(Some(
        crate::layout::cache::DirtyRegion::local_part_measures(
            measure_index,
            measure_index,
            affected_parts,
        ),
    ));

    let _ = layout_with_mnx_scores_cached(&score, &config, score_index, Some(&mut cache));
    let patch = cache.take_pending_patch().expect("edit emits patch frame");
    let (actual, segments) = reconstruct(&patch, &seed_segments);
    let expected = layout_with_mnx_scores_cached(&score, &config, score_index, None);

    assert_binary_matches(
        &expected,
        &actual,
        "staff-prefix reconstruction diverged from no-cache layout",
    );
    assert!(
        cache.staff_content_reuses() > 0,
        "staff-prefix oracle was vacuous"
    );

    let (part_index, measure_index) =
        shorten_later_part_note(&mut score).expect("fixture must contain another pitched note");
    reconcile_score(&mut score);
    let mut affected_parts = vec![false; score.parts.len()];
    affected_parts[part_index] = true;
    cache.set_pending_dirty_region(Some(
        crate::layout::cache::DirtyRegion::local_part_measures(
            measure_index,
            measure_index,
            affected_parts,
        ),
    ));
    let _ = layout_with_mnx_scores_cached(&score, &config, score_index, Some(&mut cache));
    let duration_patch = cache
        .take_pending_patch()
        .expect("duration edit emits patch frame");
    let (duration_actual, _) = reconstruct(&duration_patch, &segments);
    let duration_expected = layout_with_mnx_scores_cached(&score, &config, score_index, None);
    assert_binary_matches(
        &duration_expected,
        &duration_actual,
        "incremental duration histogram diverged from no-cache layout",
    );
}

#[test]
fn patch_after_orderless_seed_reseeds_then_reuses() {
    // Mimics the live editor's seeding path. The app seeds layout via
    // `compute_full_score_layout_cached`, which retains per-system segments but
    // is NOT patch-frame-enabled, so it records NO `last_system_order`. The
    // first patch afterwards therefore meets an empty prior order. The editor's
    // pre-warm (and Bug B's engine fix) rely on that first patch emitting an
    // all-`Fresh` frame that RE-SEEDS the order — not invalidating to a full
    // frame forever. This guards:
    //   1. order-less seed + first (no-op) patch ⇒ all-`Fresh`, a recorded
    //      order, and byte-identical reconstruction, then
    //   2. a subsequent one-note edit ⇒ a `Fresh`/`Reuse` mix that reconstructs
    //      byte-identically (proof the order seeded from step 1).
    let config = LayoutConfig {
        page_width: Some(816.0),
        ..LayoutConfig::default()
    };

    let path = fixture_path("multimeasure-rests.mnx");
    let json = std::fs::read_to_string(&path).expect("fixture readable");
    let mut score = parse_mnx(&json).expect("fixture parses");
    reconcile_score(&mut score);

    // Pick a score index that reaches the auto-flow patch path so the scenario
    // is non-vacuous.
    let mut chosen = None;
    for si in 0..score.scores.len() {
        let mut probe = LayoutCache::new();
        probe.set_patch_frame_enabled(true);
        let _ = layout_with_mnx_scores_cached(&score, &config, si, Some(&mut probe));
        if probe.take_pending_patch().is_some() {
            chosen = Some(si);
            break;
        }
    }
    let score_index = chosen.expect("a score index must reach the auto-flow patch path");

    // Ground-truth cache (patch-frame DISABLED) warmed on the unedited score —
    // its returned dl is always the complete assembled list. Reused below for
    // the post-edit truth so its warm history mirrors the patch cache's.
    let mut truth_cache = LayoutCache::new();
    let truth_seed =
        layout_with_mnx_scores_cached(&score, &config, score_index, Some(&mut truth_cache));

    // Step 0 — ORDER-LESS SEED: retain segments WITHOUT recording an order,
    // exactly like `compute_full_score_layout_cached` (not patch-frame-enabled).
    let mut cache = LayoutCache::new();
    let _ = layout_with_mnx_scores_cached(&score, &config, score_index, Some(&mut cache));
    assert!(
        cache.take_pending_patch().is_none(),
        "order-less seed must NOT emit a patch frame"
    );

    // Step 1 — PRE-WARM: enable patch frames and re-lay-out the SAME score (a
    // no-op edit). The wasm entry point reports an empty patch as an unchanged
    // region, so every retained layer may be reused. Must emit an all-`Fresh`
    // re-seed frame that reconstructs byte-identically from an empty client.
    cache.set_patch_frame_enabled(true);
    cache.set_pending_dirty_region(Some(crate::layout::cache::DirtyRegion::unchanged(
        score.parts.len(),
    )));
    let _ = layout_with_mnx_scores_cached(&score, &config, score_index, Some(&mut cache));
    let prewarm = cache
        .take_pending_patch()
        .expect("pre-warm pass must emit a re-seed patch frame");
    assert!(
        prewarm
            .placements
            .iter()
            .all(|p| matches!(p, SystemPlacement::Fresh { .. })),
        "the re-seed frame must be all-Fresh (empty prior order)"
    );
    let (recon_prewarm, segs_prewarm) = reconstruct(&prewarm, &[]);
    assert_eq!(
        binary_bits(&truth_seed),
        binary_bits(&recon_prewarm),
        "re-seed reconstruction diverged from the full layout"
    );

    // Step 2 — EDIT one note. The order seeded in step 1 must now let the
    // unedited systems `Reuse` while only the touched system is `Fresh`.
    assert!(
        bump_first_note_octave(&mut score),
        "fixture must contain a pitched note to edit"
    );
    reconcile_score(&mut score);
    let truth_edit =
        layout_with_mnx_scores_cached(&score, &config, score_index, Some(&mut truth_cache));

    let _ = layout_with_mnx_scores_cached(&score, &config, score_index, Some(&mut cache));
    let edit = cache.take_pending_patch().expect("edit emits a patch");
    let fresh = edit
        .placements
        .iter()
        .filter(|p| matches!(p, SystemPlacement::Fresh { .. }))
        .count();
    let reuse = edit.placements.len() - fresh;
    assert!(
        fresh >= 1 && reuse >= 1,
        "post-reseed edit must yield a Fresh/Reuse mix (fresh={fresh}, reuse={reuse}) — \
         a re-seed failure would force all-Fresh again"
    );
    let (recon_edit, _) = reconstruct(&edit, &segs_prewarm);
    assert_eq!(
        binary_bits(&truth_edit),
        binary_bits(&recon_edit),
        "post-reseed edit reconstruction diverged from the full layout"
    );
}

#[test]
fn lever1_clean_systems_skip_render_hash_byte_identical() {
    // Lever 1 per-region skip: on a *scoped* (dirty-range) pitch-only edit the
    // system-break plan is unchanged (no width change), so every system outside
    // the edited one keeps both its measure membership and its content. The
    // render loop then reuses each clean system's prior render hash AND its
    // cached relative staff offsets (skipping the protrusion scan) instead of
    // re-walking its measures. This proves the skip is (a) non-vacuous
    // (`render_hash_skips > 0`) and (b) byte-identical to a from-scratch,
    // skip-disabled layout of the same edited score — across several fixtures
    // including MULTI-STAFF ones (where the skipped protrusion scan is real).
    for name in [
        "multimeasure-rests.mnx",
        "system-layouts.mnx",
        "organ-layout.mnx",
        "condensing-test.mnx",
    ] {
        lever1_skip_byte_identical_for(name);
    }
}

#[test]
fn lever1_clean_systems_reuse_bar_number_rows_byte_identical() {
    // Bar numbers that reserve ink join the staff placement result: clean
    // systems reuse their cached number rows with the staff offsets, and the
    // reconstruction must match a from-scratch layout for both above-staff and
    // on-staff numbering.
    for on_staff in [false, true] {
        let mut config = LayoutConfig {
            page_width: Some(816.0),
            ..LayoutConfig::default()
        };
        config.bar_numbers.frequency = Some(crate::model::score::BarNumberFrequency::EveryBar);
        config.bar_numbers.on_staff = Some(on_staff);
        for name in ["system-layouts.mnx", "organ-layout.mnx"] {
            lever1_skip_byte_identical_with(name, &config);
        }
    }
}

fn lever1_skip_byte_identical_for(fixture: &str) {
    let config = LayoutConfig {
        page_width: Some(816.0),
        ..LayoutConfig::default()
    };
    lever1_skip_byte_identical_with(fixture, &config);
}

fn lever1_skip_byte_identical_with(fixture: &str, config: &LayoutConfig) {
    let path = fixture_path(fixture);
    let json = std::fs::read_to_string(&path)
        .unwrap_or_else(|e| panic!("fixture {fixture} readable: {e}"));
    let mut score = parse_mnx(&json).unwrap_or_else(|e| panic!("fixture {fixture} parses: {e:?}"));
    reconcile_score(&mut score);

    // Score index that reaches the auto-flow patch path.
    let mut chosen = None;
    for si in 0..score.scores.len() {
        let mut probe = LayoutCache::new();
        probe.set_patch_frame_enabled(true);
        let _ = layout_with_mnx_scores_cached(&score, config, si, Some(&mut probe));
        if probe.take_pending_patch().is_some() {
            chosen = Some(si);
            break;
        }
    }
    let Some(score_index) = chosen else {
        // Fixture has no paged auto-flow score view — nothing to exercise.
        return;
    };

    // Warm the patch cache: the cold pass seeds `last_system_order` and the
    // break-plan hash that the next pass's stability check compares against.
    let mut cache = LayoutCache::new();
    cache.set_patch_frame_enabled(true);
    let _ = layout_with_mnx_scores_cached(&score, config, score_index, Some(&mut cache));
    let seed_patch = cache
        .take_pending_patch()
        .expect("cold pass emits a (re-seed) patch");
    let (_recon0, segs0) = reconstruct(&seed_patch, &[]);

    // Ground-truth cache: patch-frame DISABLED + never given a dirty range, so
    // the per-region skip can't engage — its DL is the canonical from-scratch
    // layout. Warmed identically.
    let mut truth_cache = LayoutCache::new();
    let _truth_seed =
        layout_with_mnx_scores_cached(&score, config, score_index, Some(&mut truth_cache));

    // Edit one note; capture its measure index so we can scope the dirty range.
    let Some(edited_mi) = bump_first_note_octave_measure(&mut score) else {
        return; // no pitched note — skip this fixture
    };
    reconcile_score(&mut score);

    // From-scratch ground truth of the EDITED score (still no dirty range).
    let truth_edit =
        layout_with_mnx_scores_cached(&score, config, score_index, Some(&mut truth_cache));

    // Scoped edit pass: set the dirty range so the per-region skip engages.
    cache.set_pending_dirty_range(Some((edited_mi, edited_mi)));
    let _ = layout_with_mnx_scores_cached(&score, config, score_index, Some(&mut cache));
    let edit_patch = cache.take_pending_patch().expect("edit emits a patch");

    assert!(
        cache.render_hash_skips() > 0,
        "[{fixture}] the scoped edit must skip at least one clean system's render \
         hash (got {}) — the per-region optimization would be vacuous otherwise",
        cache.render_hash_skips()
    );

    let (recon_edit, _segs) = reconstruct(&edit_patch, &segs0);
    assert_eq!(
        binary_bits(&truth_edit),
        binary_bits(&recon_edit),
        "[{fixture}] scoped-skip edit reconstruction diverged from the from-scratch layout"
    );
}

#[test]
fn lever1_per_system_gap_skip_survives_rejustification() {
    // Lever 1 per-system justification scoping: a height-changing edit (growing
    // ledger lines) re-justifies the EDITED system's page, but systems on OTHER
    // pages keep byte-identical `(justified_gap, intra_clearance)` and must stay
    // skippable. Before per-system scoping, any single gap change folded into
    // the GLOBAL break-plan hash and disabled the skip for EVERY system; this
    // oracle proves the new path stays non-vacuous: each scoped edit emits a
    // fresh edited system while preserving clean systems even though the page
    // re-justified.
    //
    // Rhapsody is used (not the small fixtures) because it has enough systems
    // across multiple pages for "one page re-justifies, others don't" to be a
    // real, exercised condition — the probe shows ~489 systems skipped on such
    // an edit. Bounded to a few iterations to keep CI cost modest.
    let config = LayoutConfig {
        page_width: Some(816.0),
        ..LayoutConfig::default()
    };
    let path = fixture_path("Rhapsody in Blue.mnx");
    let json = std::fs::read_to_string(&path).expect("Rhapsody fixture readable");
    let mut score = parse_mnx(&json).expect("Rhapsody parses");
    reconcile_score(&mut score);

    let mut score_index = None;
    for idx in 0..score.scores.len().max(1) {
        let mut probe = LayoutCache::new();
        probe.set_patch_frame_enabled(true);
        let _ = layout_with_mnx_scores_cached(&score, &config, idx, Some(&mut probe));
        if probe.take_pending_patch().is_some() {
            score_index = Some(idx);
            break;
        }
    }
    let score_index = score_index.expect("a Rhapsody score index reaches the auto-flow patch path");

    // Scoped cache (patch + B-full on, mirroring the live editor); seed the
    // re-seed frame so segments + stability caches exist.
    let mut cache = LayoutCache::new();
    cache.set_patch_frame_enabled(true);
    cache.set_system_layout_reuse_enabled(true);
    let _ = layout_with_mnx_scores_cached(&score, &config, score_index, Some(&mut cache));
    let seed_patch = cache
        .take_pending_patch()
        .expect("cold pass emits a (re-seed) patch");
    let (_recon0, mut segs) = reconstruct(&seed_patch, &[]);

    // Bump the SAME note an octave higher each iteration → ledger lines grow →
    // the edited system's page re-justifies. Each step must emit a real mix of
    // fresh and retained systems and carry those segments into the next frame.
    // A full layout is not an oracle for stable clean pages here: this fixture's
    // full pass repositions unrelated dependents outside the dirty island.
    for step in 0..4 {
        let edited_mi = bump_first_note_octave_measure(&mut score).expect("pitched note exists");
        reconcile_score(&mut score);

        cache.set_pending_dirty_range(Some((edited_mi, edited_mi)));
        let _ = layout_with_mnx_scores_cached(&score, &config, score_index, Some(&mut cache));
        let edit_patch = cache.take_pending_patch().expect("edit emits a patch");

        assert!(
            cache.render_hash_skips() > 0,
            "[step {step}] re-justifying edit must still skip clean systems on \
             unaffected pages (got {}) — per-system gap scoping would be vacuous \
             (or regressed to the old global disable) otherwise",
            cache.render_hash_skips()
        );
        assert!(
            edit_patch
                .placements
                .iter()
                .any(|placement| matches!(placement, SystemPlacement::Fresh { .. })),
            "[step {step}] edited page must emit at least one fresh system"
        );
        assert!(
            edit_patch
                .placements
                .iter()
                .any(|placement| matches!(placement, SystemPlacement::Reuse { .. })),
            "[step {step}] unaffected pages must retain at least one system"
        );

        let (_recon_edit, next_segs) = reconstruct(&edit_patch, &segs);
        segs = next_segs;
    }
}

/// Parse the patch-frame binary framing without a full DisplayList decoder:
/// verify the header (version, dims), the page count, the length-prefixed
/// prefix/overlay blobs, and the per-placement tags/lengths all line up and the
/// buffer is consumed exactly. This guards the float-packing layout that the JS
/// decoder mirrors.
#[test]
fn patch_frame_binary_framing_is_consistent() {
    let config = LayoutConfig {
        page_width: Some(816.0),
        ..LayoutConfig::default()
    };
    let path = fixture_path("multimeasure-rests.mnx");
    let json = std::fs::read_to_string(&path).expect("fixture readable");
    let mut score = parse_mnx(&json).expect("fixture parses");
    reconcile_score(&mut score);

    // Find an auto-flow score index and grab its cold-cache (all-Fresh) frame.
    let mut patch = None;
    for score_index in 0..score.scores.len() {
        let mut cache = LayoutCache::new();
        cache.set_patch_frame_enabled(true);
        let _ = layout_with_mnx_scores_cached(&score, &config, score_index, Some(&mut cache));
        if let Some(p) = cache.take_pending_patch() {
            patch = Some(p);
            break;
        }
    }
    let patch = patch.expect("a score index must reach the auto-flow patch path");

    let bin = patch.to_binary();
    let mut i = 0usize;
    let next = |i: &mut usize| {
        let v = bin[*i];
        *i += 1;
        v
    };

    assert_eq!(next(&mut i), 3.0, "format version");
    assert_eq!(next(&mut i), patch.width as f32, "width");
    assert_eq!(next(&mut i), patch.height as f32, "height");
    assert_eq!(
        next(&mut i),
        patch.galley_offset_y as f32,
        "galley_offset_y"
    );

    let num_pages = next(&mut i) as usize;
    assert_eq!(num_pages, patch.pages.len(), "page count");
    for _ in 0..num_pages {
        let _page_number = next(&mut i);
        let num_systems = next(&mut i) as usize;
        i += num_systems; // system indices
        let _y_offset = next(&mut i);
        let _height = next(&mut i);
    }

    let prefix_len = next(&mut i) as usize;
    i += prefix_len;
    let overlay_len = next(&mut i) as usize;
    i += overlay_len;

    let num_placements = next(&mut i) as usize;
    assert_eq!(
        num_placements,
        patch.placements.len(),
        "placement count diverged"
    );
    for placement in &patch.placements {
        let tag = next(&mut i);
        match placement {
            SystemPlacement::Reuse { prev_index, dx, dy } => {
                assert_eq!(tag, 0.0, "reuse tag");
                assert_eq!(next(&mut i) as usize, *prev_index, "reuse prev_index");
                assert_eq!(next(&mut i), *dx as f32, "reuse dx");
                assert_eq!(next(&mut i), *dy as f32, "reuse dy");
            }
            SystemPlacement::Fresh { segment } => {
                assert_eq!(tag, 1.0, "fresh tag");
                let seg_len = next(&mut i) as usize;
                assert_eq!(seg_len, segment.to_binary().len(), "fresh segment length");
                i += seg_len;
            }
        }
    }

    assert_eq!(i, bin.len(), "buffer not fully consumed by framing walk");
}

/// Step 4 (B-full) oracle: the per-system wholesale-reuse store must produce a
/// layout byte-identical to the shipped per-measure-retention path, AND must
/// actually engage (a clean system is reused wholesale on the edit pass —
/// otherwise the optimization would be vacuous). Run across several paged
/// fixtures, including a multi-staff one and an MMR one (the MMR count/label
/// fields are set after assembly and carried in the cached system entry, so an
/// MMR fixture guards that they survive wholesale reuse).
#[test]
fn system_layout_reuse_byte_identical_and_non_vacuous() {
    for fixture in [
        "multimeasure-rests.mnx",
        "system-layouts.mnx",
        "organ-layout.mnx",
        "condensing-test.mnx",
    ] {
        let config = LayoutConfig {
            page_width: Some(816.0),
            ..LayoutConfig::default()
        };
        let path = fixture_path(fixture);
        let json = std::fs::read_to_string(&path).expect("fixture readable");
        let mut score = parse_mnx(&json).expect("fixture parses");
        reconcile_score(&mut score);

        // Pick the first auto-flow (paged) score index.
        let mut chosen = None;
        for si in 0..score.scores.len().max(1) {
            let mut probe = LayoutCache::new();
            probe.set_patch_frame_enabled(true);
            let _ = layout_with_mnx_scores_cached(&score, &config, si, Some(&mut probe));
            if probe.take_pending_patch().is_some() {
                chosen = Some(si);
                break;
            }
        }
        let Some(score_index) = chosen else { continue };

        // Warm the test cache WITH the wholesale store enabled: cold pass seeds
        // the per-system store, the no-edit warm pass populates every entry.
        let mut cache = LayoutCache::new();
        cache.set_system_layout_reuse_enabled(true);
        let _ = layout_with_mnx_scores_cached(&score, &config, score_index, Some(&mut cache));
        let _ = layout_with_mnx_scores_cached(&score, &config, score_index, Some(&mut cache));

        // Ground-truth cache: the default per-measure-retention path (flag off),
        // warmed identically — its DL is the canonical shipped layout.
        let mut truth_cache = LayoutCache::new();
        let _ = layout_with_mnx_scores_cached(&score, &config, score_index, Some(&mut truth_cache));
        let _ = layout_with_mnx_scores_cached(&score, &config, score_index, Some(&mut truth_cache));

        // Edit one note so the touched system goes Fresh while the rest stay
        // clean → eligible for wholesale reuse.
        if !bump_first_note_octave(&mut score) {
            continue; // no pitched note — skip this fixture
        }
        reconcile_score(&mut score);

        let truth_edit =
            layout_with_mnx_scores_cached(&score, &config, score_index, Some(&mut truth_cache));
        let reuse_edit =
            layout_with_mnx_scores_cached(&score, &config, score_index, Some(&mut cache));

        assert!(
            cache.system_layout_reuse_hits() > 0,
            "[{fixture}] the edit pass must reuse at least one clean system wholesale \
             (got {}) — the wholesale store would be vacuous otherwise",
            cache.system_layout_reuse_hits()
        );
        assert_eq!(
            binary_bits(&truth_edit),
            binary_bits(&reuse_edit),
            "[{fixture}] wholesale-reuse layout diverged from the per-measure path"
        );
    }
}

/// Deterministic scaling guard: a local pitch edit that keeps widths and
/// breaks must walk the extras content-hash grid for the same number of
/// systems regardless of score length, in Page and Horizon.
#[test]
fn local_edit_rehashes_constant_system_extras_across_score_lengths() {
    use crate::layout::cache::DirtyRegion;
    use serde_json::json;

    const EDIT: usize = 3;
    for config in [
        LayoutConfig {
            page_width: Some(816.0),
            ..LayoutConfig::default()
        },
        LayoutConfig {
            horizon_chunk_width: Some(816.0),
            ..LayoutConfig::default()
        },
    ] {
        let mut rehashes = Vec::new();
        for count in [24, 72, 240] {
            let mut global = vec![json!({}); count];
            global[0] = json!({"time": {"count": 4, "unit": 4}});
            let mut measures = (0..count)
                .map(|_| {
                    json!({"sequences": [{"content": (0..4).map(|_| json!({
                        "duration": {"base": "quarter"},
                        "notes": [{"pitch": {"step": "G", "octave": 4}}]
                    })).collect::<Vec<_>>()}]})
                })
                .collect::<Vec<_>>();
            measures[0]["clefs"] = json!([{"clef": {"sign": "G", "staffPosition": -2}}]);
            let mut source = json!({
                "mnx": {"version": 1},
                "global": {"measures": global},
                "parts": [{"id": "p1", "measures": measures}],
                "layouts": [{"id": "L", "content": [{"type": "staff", "sources": [{"part": "p1"}]}]}],
                "scores": [{"name": "Score", "layout": "L"}]
            });
            let mut cache = LayoutCache::new();
            cache.set_system_layout_reuse_enabled(true);
            let score = parse_mnx(&source.to_string()).unwrap();
            layout_with_mnx_scores_cached(&score, &config, 0, Some(&mut cache));
            source["parts"][0]["measures"][EDIT]["sequences"][0]["content"][0]["notes"][0]
                ["pitch"]["step"] = json!("A");
            let score = parse_mnx(&source.to_string()).unwrap();
            cache.set_pending_dirty_region(Some(DirtyRegion::local_part_measures(
                EDIT,
                EDIT,
                vec![true],
            )));
            crate::layout::lyric_extenders::take_part_lyric_scans();
            let warm = layout_with_mnx_scores_cached(&score, &config, 0, Some(&mut cache));
            assert!(
                crate::layout::lyric_extenders::take_part_lyric_scans() <= score.parts.len(),
                "{count} bars: each part's lyric presence is scanned at most once per layout"
            );
            let cold = crate::layout::layout_with_mnx_scores(&score, &config, 0);
            assert_eq!(binary_bits(&warm), binary_bits(&cold), "{count} bars");
            assert!(
                cache.system_extras_reuse_hits() > 0,
                "{count} bars must reuse clean system extras"
            );
            rehashes.push(cache.system_extras_rehashes());
        }
        assert!(
            rehashes.iter().all(|&count| count == rehashes[0]),
            "extras rehashes must not grow with score length: {rehashes:?} ({config:?})"
        );
    }
}

/// Step-4 probe (NOT an assertion). Drives the warm per-edit patch path on a
/// large real score and dumps `precompute_system_layouts`'s internal sub-timing
/// buckets (solver vs hash vs reuse-move vs fresh-build vs cross-staff), once
/// with the per-system wholesale-reuse store OFF (shipped per-measure path) and
/// once ON (B-full), so the per-edit delta is visible. Uses native `Instant`
/// (ns resolution) so the per-measure splits are meaningful — unlike wasm
/// `Date.now()`, whose ~1ms granularity rounds per-measure deltas to zero.
/// `#[ignore]` keeps it out of the default suite; run with:
///   cargo test -p viritura-engine --lib precompute_sub_timing_probe \
///     -- --ignored --nocapture --test-threads=1
#[test]
#[ignore = "manual perf probe; prints timings, asserts nothing"]
fn precompute_sub_timing_probe() {
    let config = LayoutConfig {
        page_width: Some(816.0),
        ..LayoutConfig::default()
    };

    let path = fixture_path("Rhapsody in Blue.mnx");
    let json = std::fs::read_to_string(&path).expect("Rhapsody fixture readable");
    let mut score = parse_mnx(&json).expect("Rhapsody parses");
    reconcile_score(&mut score);

    // Find the first score index that reaches the auto-flow patch path.
    let mut score_index = None;
    for idx in 0..score.scores.len().max(1) {
        let mut cache = LayoutCache::new();
        cache.set_patch_frame_enabled(true);
        let _ = layout_with_mnx_scores_cached(&score, &config, idx, Some(&mut cache));
        if cache.take_pending_patch().is_some() {
            score_index = Some(idx);
            break;
        }
    }
    let score_index = score_index.expect("a Rhapsody score index reaches the auto-flow patch path");

    let iters = 20;
    let order = [
        "resolve_staves + mmr_grouping",
        "natural_widths",
        "precompute.sig_hash",
        "precompute.solver",
        "precompute.hash",
        "precompute.reuse_move",
        "precompute.fresh_build",
        "precompute.crossstaff",
        "pass1 precompute_system_layouts",
        "pass2 Yalloc+extras+pageturn+retention-setup",
        "pass3 render loop",
        "cross_system_slurs",
        "cross_system_ties",
        "restore measures+fit",
    ];

    // Measure the warm per-edit path with the wholesale store `enabled`,
    // returning the averaged bucket map.
    let measure = |enabled: bool| -> std::collections::HashMap<&'static str, f64> {
        let mut score = score.clone();
        let mut cache = LayoutCache::new();
        cache.set_system_layout_reuse_enabled(enabled);
        // Warm: cold frame then a no-edit warm frame (populates the store).
        let _ = layout_with_mnx_scores_cached(&score, &config, score_index, Some(&mut cache));
        let _ = layout_with_mnx_scores_cached(&score, &config, score_index, Some(&mut cache));
        let mut agg: std::collections::HashMap<&'static str, f64> =
            std::collections::HashMap::new();
        for _ in 0..iters {
            bump_first_note_octave(&mut score);
            reconcile_score(&mut score);
            crate::timing::set_enabled(true);
            let _ = layout_with_mnx_scores_cached(&score, &config, score_index, Some(&mut cache));
            crate::timing::set_enabled(false);
            for (label, ms) in crate::timing::take_collected_splits() {
                *agg.entry(label.trim()).or_insert(0.0) += ms;
            }
        }
        agg
    };

    let off = measure(false);
    let on = measure(true);

    eprintln!("\n=== precompute sub-timing probe (Rhapsody, warm edit, avg of {iters}) ===");
    eprintln!("  {:<48} {:>10} {:>10}", "bucket", "OFF ms", "ON ms");
    for label in order {
        let o = off.get(label).map(|v| v / iters as f64).unwrap_or(0.0);
        let n = on.get(label).map(|v| v / iters as f64).unwrap_or(0.0);
        if o > 0.0 || n > 0.0 {
            eprintln!("  {label:<48} {o:>10.3} {n:>10.3}");
        }
    }
    let parent_off = off
        .get("pass1 precompute_system_layouts")
        .map(|v| v / iters as f64)
        .unwrap_or(0.0);
    let parent_on = on
        .get("pass1 precompute_system_layouts")
        .map(|v| v / iters as f64)
        .unwrap_or(0.0);
    eprintln!(
        "  {:<48} {:>10} {:>10}",
        "[precompute delta]",
        format!("{parent_off:.3}"),
        format!("{parent_on:.3} ({:+.3})", parent_on - parent_off)
    );
}

/// Lever 1: measure the render loop on the EDITOR-representative path — a
/// scoped (dirty-range) re-justifying pitch edit — and report `render_hash_skips`.
/// The `precompute_sub_timing_probe` above never sets a dirty range, so its
/// clean-system skip is disabled (`skip_enabled = false`) and it measures the
/// unscoped worst case. This probe sets the dirty range every edit (mirroring
/// the live editor's `pending_dirty_range`) and bumps the same note an octave
/// higher each iteration so ledger lines grow → the edited system's page
/// re-justifies. Before the per-system justification scoping, ANY justification
/// change folded into the GLOBAL break-plan hash, busting it and disabling the
/// skip for ALL systems (render_hash_skips → 0). After, only the re-justified
/// page's systems lose the skip; the rest stay skippable (render_hash_skips →
/// most systems). Run with:
///   cargo test -p viritura-engine --lib lever1_scoped_render_loop_probe \
///     -- --ignored --nocapture --test-threads=1
#[test]
#[ignore = "manual perf probe; prints timings, asserts nothing"]
fn lever1_scoped_render_loop_probe() {
    let config = LayoutConfig {
        page_width: Some(816.0),
        ..LayoutConfig::default()
    };
    let path = fixture_path("Rhapsody in Blue.mnx");
    let json = std::fs::read_to_string(&path).expect("Rhapsody fixture readable");
    let mut score = parse_mnx(&json).expect("Rhapsody parses");
    reconcile_score(&mut score);

    let mut score_index = None;
    for idx in 0..score.scores.len().max(1) {
        let mut cache = LayoutCache::new();
        cache.set_patch_frame_enabled(true);
        let _ = layout_with_mnx_scores_cached(&score, &config, idx, Some(&mut cache));
        if cache.take_pending_patch().is_some() {
            score_index = Some(idx);
            break;
        }
    }
    let score_index = score_index.expect("a Rhapsody score index reaches the auto-flow patch path");

    let mut cache = LayoutCache::new();
    cache.set_patch_frame_enabled(true);
    cache.set_system_layout_reuse_enabled(true);
    // Mirror the LIVE editor (engine/viritura-wasm/src/lib.rs `Default`): both
    // scoped passes ship ON. Without this the probe measures the UNSCOPED
    // natural_widths/resolve path, over-representing real cost.
    cache.set_range_scope(crate::layout::cache::RangeScope {
        scoped_resolve: true,
        scoped_precompute: true,
        ..Default::default()
    });
    // Warm: cold + one warm pass so the stability hash + gap/order caches exist.
    let _ = layout_with_mnx_scores_cached(&score, &config, score_index, Some(&mut cache));
    let _ = layout_with_mnx_scores_cached(&score, &config, score_index, Some(&mut cache));

    let iters = 20;
    let mut buckets: std::collections::HashMap<String, f64> = std::collections::HashMap::new();
    let mut total_skips = 0usize;
    let mut last_skips = 0usize;
    for _ in 0..iters {
        let edited_mi = bump_first_note_octave_measure(&mut score).expect("pitched note");
        reconcile_score(&mut score);
        cache.set_pending_dirty_range(Some((edited_mi, edited_mi)));
        crate::timing::set_enabled(true);
        let _ = layout_with_mnx_scores_cached(&score, &config, score_index, Some(&mut cache));
        crate::timing::set_enabled(false);
        for (label, ms) in crate::timing::take_collected_splits() {
            *buckets.entry(label.trim().to_string()).or_insert(0.0) += ms;
        }
        last_skips = cache.render_hash_skips();
        total_skips += last_skips;
    }
    eprintln!("\n=== Lever 1 SCOPED probe (Rhapsody, re-justifying pitch edit, dirty-range set, avg of {iters}) ===");
    let mut rows: Vec<(String, f64)> = buckets
        .into_iter()
        .map(|(k, v)| (k, v / iters as f64))
        .collect();
    rows.sort_by(|a, b| b.1.partial_cmp(&a.1).unwrap());
    for (label, ms) in &rows {
        eprintln!("  {label:<48} {ms:>8.3} ms");
    }
    eprintln!(
        "  render_hash_skips:   {:.1} avg ({} last)",
        total_skips as f64 / iters as f64,
        last_skips
    );
}

#[test]
fn patch_frame_reconstruction_includes_text_frames_on_reused_systems() {
    let global: Vec<String> = (0..16)
        .map(|index| format!(r#"{{"id":"m{index}"}}"#))
        .collect();
    let measures: Vec<String> = (0..16)
        .map(|index| {
            format!(
                r#"{{"sequences":[{{"content":[{{"type":"event","id":"e{index}","duration":{{"base":"whole"}},"notes":[{{"pitch":{{"step":"C","octave":5}}}}]}}]}}]}}"#
            )
        })
        .collect();
    let json = format!(
        r#"{{
            "mnx": {{"version": 1}},
            "global": {{"measures": [{}]}},
            "layouts": [{{"id": "L", "content": [{{"type": "staff", "sources": [{{"part": "P1"}}]}}]}}],
            "scores": [{{"name": "Full", "layout": "L", "_x": {{"viritura": {{
                "layoutBreaks": [{{"measure": "m8", "kind": "page"}}],
                "textFrames": [{{
                    "id": "f",
                    "content": [{{"text": "FRAME NOTE"}}],
                    "locator": {{"type": "event", "partId": "P1", "eventId": "e12"}},
                    "placement": {{"anchor": "bottom", "offset": {{"x": 0, "y": 0}}}},
                    "width": {{"unit": "textColumnFraction", "value": 0.5}},
                    "border": "solid"
                }}]
            }}}}}}],
            "parts": [{{"id": "P1", "name": "Flute", "measures": [{}]}}]
        }}"#,
        global.join(","),
        measures.join(",")
    );
    let score = parse_mnx(&json).unwrap();
    let config = LayoutConfig {
        page_width: Some(816.0),
        ..LayoutConfig::default()
    };
    let mut truth_cache = LayoutCache::new();
    let mut cache = LayoutCache::new();
    cache.set_patch_frame_enabled(true);
    let mut segments = Vec::new();
    for warm in [false, true] {
        let truth = layout_with_mnx_scores_cached(&score, &config, 0, Some(&mut truth_cache));
        assert!(truth.commands.iter().any(|command| matches!(
            command,
            crate::render::RenderCommand::DrawText { text, .. } if text == "FRAME NOTE"
        )));
        let _ = layout_with_mnx_scores_cached(&score, &config, 0, Some(&mut cache));
        let patch = cache.take_pending_patch().expect("auto-flow emits patch");
        if warm {
            assert!(patch
                .placements
                .iter()
                .all(|placement| matches!(placement, SystemPlacement::Reuse { .. })));
        }
        let (reconstructed, next) = reconstruct(&patch, &segments);
        segments = next;
        assert!(
            binary_bits(&truth) == binary_bits(&reconstructed),
            "text-frame patch reconstruction diverged: warm={warm}"
        );
    }
}

#[test]
fn shifted_horizon_chunks_reuse_unchanged_staff_ink() {
    use crate::layout::cache::DirtyRegion;

    let json =
        std::fs::read_to_string(fixture_path("beethoven-5-finale.mnx")).expect("fixture readable");
    let mut score = parse_mnx(&json).expect("fixture parses");
    // Auto-flow the full score so it splits into stitched Horizon chunks.
    score.scores[0].pages.clear();
    reconcile_score(&mut score);
    let config = LayoutConfig {
        page_width: None,
        horizon_chunk_width: Some(300.0),
        ..LayoutConfig::default()
    };
    let mut cache = super::test_helpers::setup_cache_with_scoped_reuse();
    cache.set_patch_frame_enabled(true);
    let _ = layout_with_mnx_scores_cached(&score, &config, 0, Some(&mut cache));
    let seed = cache.take_pending_patch().expect("seed emits a patch");
    let (seed_display, mut segments) = reconstruct(&seed, &[]);
    let last_bar = score.global.measures.len() - 1;
    let bar_x = |display: &DisplayList| {
        display
            .measure_bounds
            .iter()
            .find(|bound| bound.index == last_bar)
            .expect("last bar is laid out")
            .x
    };
    let edit = |score: &mut Score, part: usize, measure: usize, widen: bool| {
        let notes = score.parts[part].measures[measure]
            .sequences
            .iter_mut()
            .flat_map(|sequence| &mut sequence.content)
            .filter_map(|content| match content {
                SequenceContent::Event(event) => event.notes.as_mut(),
                _ => None,
            })
            .flatten();
        for note in notes {
            if widen {
                // Accidentals on every note widen the bar.
                note.pitch.alter = Some(if note.pitch.alter == Some(1) { -1 } else { 1 });
            } else {
                note.pitch.octave += 1;
                break;
            }
        }
        let mut parts = vec![false; score.parts.len()];
        parts[part] = true;
        Some(DirtyRegion::local_part_measures(measure, measure, parts))
    };

    for (step, (part, measure, widen)) in
        [(0, 0, true), (5, last_bar, false)].into_iter().enumerate()
    {
        cache.set_pending_dirty_region(edit(&mut score, part, measure, widen));
        let _ = layout_with_mnx_scores_cached(&score, &config, 0, Some(&mut cache));
        let patch = cache.take_pending_patch().expect("edit emits a patch");
        let (actual, next) = reconstruct(&patch, &segments);
        segments = next;
        let expected = layout_with_mnx_scores_cached(&score, &config, 0, None);
        assert_binary_matches(&expected, &actual, &format!("shifted chunk step {step}"));
        if widen {
            assert!(
                (bar_x(&expected) - bar_x(&seed_display)).abs() > 1e-6,
                "the upstream edit must shift later chunks"
            );
        } else {
            assert!(
                cache.staff_content_reuses() > 0,
                "unchanged staves in a shifted chunk must be reused"
            );
        }
    }
}
