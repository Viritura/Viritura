// Auto-generated from tests.rs — test_grand_staff
// 14 test(s)

use crate::layout::cache::LayoutCache;
use crate::layout::config::LayoutConfig;
use crate::layout::resolve::*;
use crate::layout::staff_brace::is_brace_glyph;
use crate::layout::{layout_full_score, layout_score};
use crate::layout::{layout_with_mnx_scores, layout_with_mnx_scores_cached};
use crate::model::*;
use crate::parse::parse_mnx;
use crate::render::smufl::smufl;
use crate::render::*;
use std::collections::HashSet;

// ═══════════════════════════════════════
// Grand Staff (Piano) Tests
// ═══════════════════════════════════════
#[test]
fn grand_staff_bounds_keep_source_part_id_on_both_staves() {
    let mut score = parse_mnx(include_str!(
        "../../../../../mnx/fixtures/notation/grand-staff.mnx"
    ))
    .unwrap();
    score.parts[0].id = Some("piano-source".into());
    let display = layout_score(&score, 0, &LayoutConfig::default());
    assert_eq!(display.parts[0].id, "piano-source");
    assert!(display
        .measure_bounds
        .iter()
        .any(|bounds| bounds.staff_index == 1));
    assert!(display
        .measure_bounds
        .iter()
        .all(|bounds| bounds.part_id == "piano-source"));
}

#[test]
fn configured_grand_staff_spacing_reserves_height_between_systems() {
    let score = parse_mnx(include_str!(
        "../../../../../mnx/fixtures/notation/grand-staff.mnx"
    ))
    .unwrap();
    let config = LayoutConfig {
        page_width: Some(180.0),
        page_height: 300.0,
        page_margin_left: 1.0,
        page_margin_right: 1.0,
        vertical_justify_threshold: Some(1.0),
        system_spacing: Some(7.0),
        ..LayoutConfig::default()
    };
    for (staff_spacing, expected_staff_gap) in
        [(7.0, 9.0), (10.0, 10.0), (12.0, 12.0), (16.0, 16.0)]
    {
        let display = layout_score(
            &score,
            0,
            &LayoutConfig {
                staff_spacing,
                ..config.clone()
            },
        );
        assert_eq!(display.pages[0].system_indices, [0, 1]);
        let staff = |system, index| {
            display
                .measure_bounds
                .iter()
                .find(|bounds| bounds.system_index == system && bounds.staff_index == index)
                .expect("staff bounds")
        };
        let top = staff(0, 0);
        let lower = staff(0, 1);
        let next = staff(1, 0);
        let staff_gap = (lower.y - top.y - top.height) / config.sp;
        let system_gap = (next.y - lower.y - lower.height) / config.sp;
        assert!(
            (staff_gap - expected_staff_gap).abs() < 1e-6,
            "staff spacing {staff_spacing}: expected staff gap {expected_staff_gap}, got {staff_gap}"
        );
        assert!(
            (system_gap - 7.0).abs() < 1e-6,
            "staff spacing {staff_spacing}: expected system gap 7, got {system_gap}"
        );
    }
}

#[test]
fn selected_grand_staff_only_summarizes_its_source_part() {
    let mut score = parse_mnx(include_str!(
        "../../../../../mnx/fixtures/notation/parts.mnx"
    ))
    .unwrap();
    score.parts[1].id = Some("second-source".into());
    score.parts[1].staves = 2;
    let display = layout_score(&score, 1, &LayoutConfig::default());
    assert_eq!(display.parts.len(), 1);
    assert_eq!(display.parts[0].id, "second-source");
    assert_eq!(display.parts[0].index, 1);
    assert!(display
        .measure_bounds
        .iter()
        .all(|bounds| bounds.part_id == "second-source" && bounds.part_index == 1));
}

#[test]
fn test_grand_staff_parse_staves_field() {
    let json = std::fs::read_to_string(
        std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../../mnx/fixtures/notation/grand-staff.mnx"),
    )
    .unwrap();
    let score = parse_mnx(&json).unwrap();

    assert_eq!(score.parts.len(), 1);
    assert_eq!(score.parts[0].staves, 2);
    assert_eq!(score.parts[0].name, "Piano");
}

#[test]
fn test_grand_staff_sequence_staff_field() {
    let json = std::fs::read_to_string(
        std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../../mnx/fixtures/notation/grand-staff.mnx"),
    )
    .unwrap();
    let score = parse_mnx(&json).unwrap();

    // First measure: 2 sequences, staff 1 and staff 2
    let m0 = &score.parts[0].measures[0];
    assert_eq!(m0.sequences.len(), 2);
    assert_eq!(m0.sequences[0].staff, Some(1));
    assert_eq!(m0.sequences[1].staff, Some(2));
}

#[test]
fn test_grand_staff_clef_staff_field() {
    let json = std::fs::read_to_string(
        std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../../mnx/fixtures/notation/grand-staff.mnx"),
    )
    .unwrap();
    let score = parse_mnx(&json).unwrap();

    // First measure has clefs for both staves
    let clefs = score.parts[0].measures[0].clefs.as_ref().unwrap();
    assert_eq!(clefs.len(), 2);
    assert_eq!(clefs[0].staff, Some(1));
    assert_eq!(clefs[1].staff, Some(2));
}

#[test]
fn test_grand_staff_split_by_staff() {
    let json = std::fs::read_to_string(
        std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../../mnx/fixtures/notation/grand-staff.mnx"),
    )
    .unwrap();
    let score = parse_mnx(&json).unwrap();

    let pm = &score.parts[0].measures[0];

    // Split staff 1
    let s1 = split_part_measure_by_staff(pm, 1);
    assert_eq!(s1.sequences.len(), 1, "Staff 1 should have 1 sequence");
    assert_eq!(
        s1.clefs.as_ref().unwrap().len(),
        1,
        "Staff 1 should have 1 clef"
    );

    // Split staff 2
    let s2 = split_part_measure_by_staff(pm, 2);
    assert_eq!(s2.sequences.len(), 1, "Staff 2 should have 1 sequence");
    assert_eq!(
        s2.clefs.as_ref().unwrap().len(),
        1,
        "Staff 2 should have 1 clef"
    );
}

#[test]
fn test_grand_staff_staff_local_ottavas_and_pedals_stay_on_lower_staff() {
    let json = r#"{
        "mnx": {"version": 1},
        "global": {"measures": [{"id": "m1", "time": {"count": 4, "unit": 4}}]},
        "parts": [{"staves": 2, "measures": [{
            "clefs": [
                {"clef": {"sign": "G", "staffPosition": -2}, "staff": 1},
                {"clef": {"sign": "F", "staffPosition": 2}, "staff": 2}
            ],
            "ottavas": [{
                "value": -1, "staff": 2, "position": {"fraction": [0, 1]},
                "end": {"measure": "m1", "position": {"fraction": [1, 1]}}
            }],
            "_x": {"viritura": {"pedals": [{
                "type": "sustain", "staff": 2, "position": {"fraction": [0, 1]},
                "end": {"measure": "m1", "position": {"fraction": [1, 1]}}
            }]}},
            "sequences": [
                {"staff": 1, "content": [{"duration": {"base": "whole"}, "notes": [{"pitch": {"step": "C", "octave": 5}}]}]},
                {"staff": 2, "content": [{"duration": {"base": "whole"}, "notes": [{"pitch": {"step": "C", "octave": 3}}]}]}
            ]
        }]}]
    }"#;
    let score = parse_mnx(json).unwrap();
    let config = LayoutConfig::default();
    let dl = layout_score(&score, 0, &config);
    let top_staff_y = config.margin_top * config.sp;
    let bottom_staff_y = top_staff_y + 11.0 * config.sp;

    let ottava_y = dl.commands.iter().find_map(|command| match command {
        RenderCommand::DrawGlyph {
            codepoint: smufl::OTTAVA_BASSA_VB,
            y,
            ..
        } => Some(*y),
        _ => None,
    });
    assert!(
        ottava_y.is_some_and(|y| y > bottom_staff_y + 4.0 * config.sp),
        "8vb must be below its lower-staff owner, not the upper staff"
    );
    let pedal_y = dl.commands.iter().find_map(|command| match command {
        RenderCommand::DrawGlyph {
            codepoint: smufl::KEYBOARD_PEDAL_PED,
            y,
            ..
        } => Some(*y),
        _ => None,
    });
    assert!(
        pedal_y.is_some_and(|y| y > bottom_staff_y + 4.0 * config.sp),
        "pedal must be below its lower-staff owner, not the upper staff"
    );
}

#[test]
fn test_lower_staff_ottava_and_bracket_pedal_continue_across_systems() {
    let json = r#"{
        "mnx":{"version":1},
        "global":{"measures":[
            {"id":"m1","time":{"count":4,"unit":4}}, {"id":"m2"}, {"id":"m3"}
        ]},
        "parts":[{"staves":2,"measures":[
            {"clefs":[{"clef":{"sign":"G","staffPosition":-2},"staff":1},{"clef":{"sign":"F","staffPosition":2},"staff":2}],
             "ottavas":[{"value":-1,"staff":2,"position":{"fraction":[0,1]},"end":{"measure":"m3","position":{"fraction":[1,1]}}}],
             "_x":{"viritura":{"pedals":[{"type":"sustain","style":"bracket","staff":2,"position":{"fraction":[0,1]},"end":{"measure":"m3","position":{"fraction":[1,1]}}}]}},
             "sequences":[{"staff":1,"content":[{"duration":{"base":"whole"},"notes":[{"pitch":{"step":"C","octave":5}}]}]},{"staff":2,"content":[{"duration":{"base":"whole"},"notes":[{"pitch":{"step":"C","octave":3}}]}]}]},
            {"sequences":[{"staff":1,"content":[{"duration":{"base":"whole"},"notes":[{"pitch":{"step":"D","octave":5}}]}]},{"staff":2,"content":[{"duration":{"base":"whole"},"notes":[{"pitch":{"step":"D","octave":3}}]}]}]},
            {"sequences":[{"staff":1,"content":[{"duration":{"base":"whole"},"notes":[{"pitch":{"step":"E","octave":5}}]}]},{"staff":2,"content":[{"duration":{"base":"whole"},"notes":[{"pitch":{"step":"E","octave":3}}]}]}]}
        ]}]
    }"#;
    let score = parse_mnx(json).unwrap();
    let config = LayoutConfig {
        page_width: Some(180.0),
        page_margin_left: 1.0,
        page_margin_right: 1.0,
        ..LayoutConfig::default()
    };
    let dl = layout_score(&score, 0, &config);
    let lower_systems: HashSet<_> = dl
        .measure_bounds
        .iter()
        .filter(|bound| bound.staff_index == 1)
        .map(|bound| bound.system_index)
        .collect();
    assert!(
        lower_systems.len() >= 2,
        "fixture must break across systems"
    );

    for id_fragment in ["/ottava0", "/pedal0"] {
        let systems: HashSet<_> = dl
            .commands
            .iter()
            .enumerate()
            .filter(|(index, _)| {
                dl.element_ids[*index]
                    .as_deref()
                    .is_some_and(|id| id.contains(id_fragment))
            })
            .filter_map(|(_, command)| match command {
                RenderCommand::DrawLine { y1, .. } => dl
                    .measure_bounds
                    .iter()
                    .filter(|bound| bound.staff_index == 1)
                    .min_by(|a, b| (a.y - y1).abs().total_cmp(&(b.y - y1).abs()))
                    .map(|bound| bound.system_index),
                _ => None,
            })
            .collect();
        assert!(
            systems.len() >= 2,
            "{id_fragment} must emit lower-staff continuation segments on both systems; got {systems:?}"
        );
    }
}

#[test]
fn test_grand_staff_layout_produces_two_staves() {
    let json = std::fs::read_to_string(
        std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../../mnx/fixtures/notation/grand-staff.mnx"),
    )
    .unwrap();
    let score = parse_mnx(&json).unwrap();
    let config = LayoutConfig::default();
    let dl = layout_score(&score, 0, &config);

    // Should produce output
    assert!(
        dl.commands.len() > 10,
        "Expected many render commands, got {}",
        dl.commands.len()
    );
    assert!(dl.width > 0.0);
    assert!(dl.height > 0.0);

    // Should have staff lines for two staves (10 lines per system)
    let staff_lines: Vec<_> = dl
        .commands
        .iter()
        .filter(|c| matches!(c, RenderCommand::DrawLine { y1, y2, .. } if (y1 - y2).abs() < 0.001))
        .collect();
    // At least 10 staff lines (5 per staff, 2 staves)
    assert!(
        staff_lines.len() >= 10,
        "Expected >= 10 staff lines for grand staff, got {}",
        staff_lines.len()
    );
}

#[test]
fn test_grand_staff_onset_columns_align_across_staves() {
    // Both staves carry the SAME rhythm (four quarter notes). With shared merged
    // spacing, every onset's notehead must land at the SAME x on both staves —
    // a fundamental engraving rule (notes that sound together align vertically).
    //
    // Regression guard: a per-voice "stem direction optical correction" used to
    // shift post-stem-flip notes by 0.2sp independently per staff. Staff 1
    // (treble) flips stems mid-run (G4/A4 up, B4/C5 down) while staff 2 (bass,
    // all stem-down) does not, so the two staves' columns desynced by 0.2sp.
    // The correction was removed; this test ensures the columns stay aligned.
    let json = r#"{
        "mnx": {"version": 1},
        "global": {"measures": [{"time": {"count": 4, "unit": 4}}]},
        "parts": [{"staves": 2, "measures": [{
            "clefs": [
                {"clef": {"sign": "G", "staffPosition": -2}, "staff": 1},
                {"clef": {"sign": "F", "staffPosition": 2}, "staff": 2}
            ],
            "sequences": [
                {"staff": 1, "content": [
                    {"duration": {"base": "quarter"}, "notes": [{"pitch": {"step": "G", "octave": 4}}]},
                    {"duration": {"base": "quarter"}, "notes": [{"pitch": {"step": "A", "octave": 4}}]},
                    {"duration": {"base": "quarter"}, "notes": [{"pitch": {"step": "B", "octave": 4}}]},
                    {"duration": {"base": "quarter"}, "notes": [{"pitch": {"step": "C", "octave": 5}}]}
                ]},
                {"staff": 2, "content": [
                    {"duration": {"base": "quarter"}, "notes": [{"pitch": {"step": "C", "octave": 3, "alter": -1}, "accidentalDisplay": {"show": true}}]},
                    {"duration": {"base": "quarter"}, "notes": [{"pitch": {"step": "D", "octave": 3}}]},
                    {"duration": {"base": "quarter"}, "notes": [{"pitch": {"step": "E", "octave": 3}}]},
                    {"duration": {"base": "quarter"}, "notes": [{"pitch": {"step": "F", "octave": 3}}]}
                ]}
            ]
        }]}]
    }"#;
    let score = parse_mnx(json).unwrap();
    let config = LayoutConfig::default();
    let dl = layout_score(&score, 0, &config);

    // Collect notehead x positions, partitioned into the two staves by y.
    // Staff 1 (treble) sits above staff 2 (bass), so split at the midpoint y.
    let nh: Vec<(f64, f64)> = dl
        .commands
        .iter()
        .filter_map(|c| match c {
            RenderCommand::DrawGlyph {
                x, y, codepoint, ..
            } if (0xE0A0..=0xE0A4).contains(codepoint) => Some((*x, *y)),
            _ => None,
        })
        .collect();
    assert_eq!(nh.len(), 8, "expected 8 noteheads (4 per staff)");
    let y_mid = nh.iter().map(|(_, y)| *y).sum::<f64>() / nh.len() as f64;
    let mut top: Vec<f64> = nh
        .iter()
        .filter(|(_, y)| *y < y_mid)
        .map(|(x, _)| *x)
        .collect();
    let mut bottom: Vec<f64> = nh
        .iter()
        .filter(|(_, y)| *y >= y_mid)
        .map(|(x, _)| *x)
        .collect();
    top.sort_by(f64::total_cmp);
    bottom.sort_by(f64::total_cmp);
    assert_eq!(top.len(), 4, "staff 1 should have 4 noteheads");
    assert_eq!(bottom.len(), 4, "staff 2 should have 4 noteheads");

    for (i, (t, b)) in top.iter().zip(bottom.iter()).enumerate() {
        assert!(
            (t - b).abs() < 0.001,
            "onset {i} columns must align across staves: staff1 x={t:.3}, staff2 x={b:.3}"
        );
    }
}

#[test]
fn test_grand_staff_has_brace() {
    let json = std::fs::read_to_string(
        std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../../mnx/fixtures/notation/grand-staff.mnx"),
    )
    .unwrap();
    let score = parse_mnx(&json).unwrap();
    let config = LayoutConfig::default();
    let dl = layout_score(&score, 0, &config);

    // Should have a brace glyph (one of the SMuFL brace cuts)
    let braces: Vec<_> = dl.commands.iter().filter(|c| {
        matches!(c, RenderCommand::DrawStretchedGlyph { codepoint, .. } if is_brace_glyph(*codepoint))
    }).collect();
    assert_eq!(
        braces.len(),
        1,
        "Expected 1 brace glyph, got {}",
        braces.len()
    );
}

#[test]
fn test_grand_staff_inherited_clefs_not_redrawn_each_bar() {
    // Clefs are defined only in measure 1. Subsequent measures should inherit
    // clef context for pitch mapping but should not render duplicate clef glyphs.
    let json = r#"{
        "mnx": {"version": 1},
        "global": {"measures": [
            {"time": {"count": 4, "unit": 4}},
            {},
            {}
        ]},
        "parts": [{
            "name": "Piano",
            "staves": 2,
            "measures": [
                {
                    "clefs": [
                        {"clef": {"sign": "G", "staffPosition": -2}, "staff": 1},
                        {"clef": {"sign": "F", "staffPosition": 2}, "staff": 2}
                    ],
                    "sequences": [
                        {"staff": 1, "content": [{"duration": {"base": "whole"}, "notes": [{"pitch": {"step": "C", "octave": 5}}]}]},
                        {"staff": 2, "content": [{"duration": {"base": "whole"}, "notes": [{"pitch": {"step": "C", "octave": 3}}]}]}
                    ]
                },
                {
                    "sequences": [
                        {"staff": 1, "content": [{"duration": {"base": "whole"}, "notes": [{"pitch": {"step": "D", "octave": 5}}]}]},
                        {"staff": 2, "content": [{"duration": {"base": "whole"}, "notes": [{"pitch": {"step": "D", "octave": 3}}]}]}
                    ]
                },
                {
                    "sequences": [
                        {"staff": 1, "content": [{"duration": {"base": "whole"}, "notes": [{"pitch": {"step": "E", "octave": 5}}]}]},
                        {"staff": 2, "content": [{"duration": {"base": "whole"}, "notes": [{"pitch": {"step": "E", "octave": 3}}]}]}
                    ]
                }
            ]
        }]
    }"#;

    let score = parse_mnx(json).unwrap();
    let config = LayoutConfig::default();
    let dl = layout_score(&score, 0, &config);

    // Initial clefs only: one full-size treble and one full-size bass.
    let g_clefs: Vec<_> = dl
        .commands
        .iter()
        .filter(|c| {
            matches!(c, RenderCommand::DrawGlyph { codepoint, size, .. }
            if *codepoint == smufl::G_CLEF && (*size - 4.0 * config.sp).abs() < 0.01)
        })
        .collect();
    let f_clefs: Vec<_> = dl
        .commands
        .iter()
        .filter(|c| {
            matches!(c, RenderCommand::DrawGlyph { codepoint, size, .. }
            if *codepoint == smufl::F_CLEF && (*size - 4.0 * config.sp).abs() < 0.01)
        })
        .collect();
    assert_eq!(
        g_clefs.len(),
        1,
        "expected exactly 1 initial G clef, found {}",
        g_clefs.len()
    );
    assert_eq!(
        f_clefs.len(),
        1,
        "expected exactly 1 initial F clef, found {}",
        f_clefs.len()
    );

    // No change-clef glyphs should appear since no explicit clef changes were declared.
    // Change clefs are regular clef glyphs rendered at 2/3 size.
    let change_size = 4.0 * config.sp * 2.0 / 3.0;
    let change_clefs: Vec<_> = dl.commands.iter().filter(|c| {
        matches!(c, RenderCommand::DrawGlyph { codepoint, size, .. }
            if (*codepoint == smufl::G_CLEF || *codepoint == smufl::F_CLEF || *codepoint == smufl::C_CLEF)
            && (*size - change_size).abs() < 0.01)
    }).collect();
    assert_eq!(
        change_clefs.len(),
        0,
        "expected 0 change-clef glyphs without explicit changes, found {}",
        change_clefs.len()
    );
}

#[test]
fn test_grand_staff_mid_measure_clef_change_only_affects_target_staff() {
    let json = r#"{
        "mnx": {"version": 1},
        "global": {"measures": [
            {"time": {"count": 4, "unit": 4}},
            {}
        ]},
        "parts": [{
            "name": "Piano",
            "staves": 2,
            "measures": [
                {
                    "clefs": [
                        {"clef": {"sign": "G", "staffPosition": -2}, "staff": 1},
                        {"clef": {"sign": "F", "staffPosition": 2}, "staff": 2}
                    ],
                    "sequences": [
                        {"staff": 1, "content": [{"duration": {"base": "whole"}, "notes": [{"pitch": {"step": "C", "octave": 5}}]}]},
                        {"staff": 2, "content": [{"duration": {"base": "whole"}, "notes": [{"pitch": {"step": "C", "octave": 3}}]}]}
                    ]
                },
                {
                    "clefs": [
                        {
                            "clef": {"sign": "F", "staffPosition": 2},
                            "staff": 1,
                            "position": {"fraction": [1, 2]}
                        }
                    ],
                    "sequences": [
                        {"staff": 1, "content": [
                            {"duration": {"base": "half"}, "notes": [{"pitch": {"step": "C", "octave": 5}}]},
                            {"duration": {"base": "half"}, "notes": [{"pitch": {"step": "C", "octave": 5}}]}
                        ]},
                        {"staff": 2, "content": [
                            {"duration": {"base": "half"}, "notes": [{"pitch": {"step": "C", "octave": 3}}]},
                            {"duration": {"base": "half"}, "notes": [{"pitch": {"step": "C", "octave": 3}}]}
                        ]}
                    ]
                }
            ]
        }]
    }"#;

    let score = parse_mnx(json).unwrap();

    let staff1 = resolve_measures_for_staff(&score, 0, 1);
    let s1_m1_clefs = staff1[1].part.clefs.as_ref().expect("staff 1 clefs");
    assert_eq!(
        s1_m1_clefs.len(),
        2,
        "staff 1 should have inherited start + explicit mid change"
    );
    assert_eq!(
        s1_m1_clefs[0].clef.sign,
        ClefSign::G,
        "staff 1 should inherit treble at measure start"
    );
    assert_eq!(
        s1_m1_clefs[0].position.as_ref().map(|p| p.fraction),
        Some((0, 1))
    );
    assert_eq!(
        s1_m1_clefs[1].clef.sign,
        ClefSign::F,
        "staff 1 explicit mid-measure change should be bass"
    );
    assert_eq!(
        s1_m1_clefs[1].position.as_ref().map(|p| p.fraction),
        Some((1, 2))
    );

    let staff2 = resolve_measures_for_staff(&score, 0, 2);
    let s2_m1_clefs = staff2[1].part.clefs.as_ref().expect("staff 2 clefs");
    assert_eq!(
        s2_m1_clefs.len(),
        1,
        "staff 2 should only carry inherited clef context"
    );
    assert_eq!(
        s2_m1_clefs[0].clef.sign,
        ClefSign::F,
        "staff 2 should inherit bass clef"
    );
    assert_eq!(
        s2_m1_clefs[0].position.as_ref().map(|p| p.fraction),
        Some((0, 1))
    );

    let config = LayoutConfig::default();
    let dl = layout_score(&score, 0, &config);
    // Change clefs use regular glyphs at 2/3 size
    let change_size = 4.0 * config.sp * 2.0 / 3.0;
    let change_clefs: Vec<_> = dl
        .commands
        .iter()
        .filter(|c| {
            matches!(c, RenderCommand::DrawGlyph { codepoint, size, .. }
            if (*codepoint == smufl::G_CLEF || *codepoint == smufl::F_CLEF)
            && (*size - change_size).abs() < 0.01)
        })
        .collect();
    assert_eq!(
        change_clefs.len(),
        1,
        "expected exactly one mid-measure change clef on the target staff, found {}",
        change_clefs.len()
    );
}

/// A mid-measure clef change on one staff of a grand staff must open the SAME
/// horizontal gap on the sibling staff, so notes at the same beat stay
/// vertically aligned across the two staves (the bug: only the clef-owning
/// staff shifted, plus its content_width shrank, so the right hand and left
/// hand drifted apart after the clef). Exercises the live auto-flow path.
#[test]
fn test_grand_staff_mid_clef_keeps_cross_staff_alignment() {
    let json = r#"{
        "mnx": {"version": 1},
        "layouts": [{"id":"L1","content":[
            {"type":"staff","sources":[{"part":"P1","staff":1}]},
            {"type":"staff","sources":[{"part":"P1","staff":2}]}
        ]}],
        "scores": [{"name":"S1","layout":"L1"}],
        "global": {"measures": [{"time": {"count": 4, "unit": 4}}]},
        "parts": [{
            "id":"P1","name":"Piano","staves":2,
            "measures": [{
                "clefs": [
                    {"clef": {"sign": "G", "staffPosition": -2}, "staff": 1},
                    {"clef": {"sign": "F", "staffPosition": 2}, "staff": 2},
                    {"clef": {"sign": "F", "staffPosition": 2}, "staff": 1, "position": {"fraction": [1, 2]}}
                ],
                "sequences": [
                    {"staff": 1, "content": [
                        {"type":"event","duration": {"base": "half"}, "notes": [{"pitch": {"step": "C", "octave": 5}}]},
                        {"type":"event","duration": {"base": "half"}, "notes": [{"pitch": {"step": "C", "octave": 5}}]}
                    ]},
                    {"staff": 2, "content": [
                        {"type":"event","duration": {"base": "half"}, "notes": [{"pitch": {"step": "C", "octave": 3}}]},
                        {"type":"event","duration": {"base": "half"}, "notes": [{"pitch": {"step": "C", "octave": 3}}]}
                    ]}
                ]
            }]
        }]
    }"#;
    let score = parse_mnx(json).unwrap();
    let config = LayoutConfig {
        page_width: Some(800.0),
        ..LayoutConfig::default()
    };
    let dl = layout_with_mnx_scores(&score, &config, 0);

    // Two staff bounds for measure 0 of the grand staff.
    let mut staff_bounds: Vec<_> = dl.measure_bounds.iter().filter(|b| b.index == 0).collect();
    staff_bounds.sort_by_key(|b| b.staff_index);
    assert!(
        staff_bounds.len() >= 2,
        "expected at least 2 staff bounds for the grand staff, got {}",
        staff_bounds.len()
    );

    let beat2_x = |b: &MeasureBounds| {
        b.beat_anchors
            .iter()
            .find(|(beat, _)| (*beat - 2.0).abs() < 0.01)
            .map(|(_, x)| *x)
    };
    let x_top = beat2_x(staff_bounds[0]).expect("staff 0 beat-2 anchor");
    let x_bot = beat2_x(staff_bounds[1]).expect("staff 1 beat-2 anchor");
    assert!(
        (x_top - x_bot).abs() < 0.5,
        "beat-2 note X must stay aligned across staves after the mid-measure clef: top={:.2} bot={:.2}",
        x_top,
        x_bot
    );

    // Beat 0 (before the clef) must also remain aligned.
    let beat0_x = |b: &MeasureBounds| {
        b.beat_anchors
            .iter()
            .find(|(beat, _)| *beat < 0.01)
            .map(|(_, x)| *x)
    };
    let x0_top = beat0_x(staff_bounds[0]).expect("staff 0 beat-0 anchor");
    let x0_bot = beat0_x(staff_bounds[1]).expect("staff 1 beat-0 anchor");
    assert!(
        (x0_top - x0_bot).abs() < 0.5,
        "beat-0 note X must align across staves: top={:.2} bot={:.2}",
        x0_top,
        x0_bot
    );
}

#[test]
fn test_grand_staff_staves_default_to_one() {
    let json = r#"{
        "mnx": {"version": 1},
        "global": {"measures": [{"time": {"count": 4, "unit": 4}}]},
        "parts": [{"measures": [{"clefs": [{"clef": {"sign": "G", "staffPosition": -2}}], "sequences": [{"content": [{"duration": {"base": "whole"}, "notes": [{"pitch": {"step": "C", "octave": 4}}]}]}]}]}]
    }"#;
    let score = parse_mnx(json).unwrap();
    // Default staves should be 1
    assert_eq!(score.parts[0].staves, 1);
}

#[test]
fn test_grand_staff_connected_barlines() {
    let json = std::fs::read_to_string(
        std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../../mnx/fixtures/notation/grand-staff.mnx"),
    )
    .unwrap();
    let score = parse_mnx(&json).unwrap();
    let config = LayoutConfig::default();
    let dl = layout_score(&score, 0, &config);

    // Should have vertical barlines connecting the two staves
    // (lines where x1 == x2 and they span the inter-staff gap)
    let sp = config.sp;
    let staff_height = 4.0 * sp;
    let vertical_lines: Vec<_> = dl
        .commands
        .iter()
        .filter(|c| {
            if let RenderCommand::DrawLine { x1, x2, y1, y2, .. } = c {
                (x1 - x2).abs() < 0.001 && (y2 - y1).abs() > staff_height + 1.0
            } else {
                false
            }
        })
        .collect();
    assert!(
        !vertical_lines.is_empty(),
        "Expected connecting barlines between staves"
    );
}

/// A mid-system start-of-measure clef change shifts that measure's start
/// barline right by the leading clef gap (the change clef is engraved before
/// the barline). The inter-staff barline CONNECTOR must shift by the SAME gap,
/// or the barline visually splits: per-staff segments sit at `x + gap` while
/// the connector between staves stays at `x`. Regression for that split.
#[test]
fn test_grand_staff_mid_system_clef_change_barline_connector_aligned() {
    // Two measures on one system. Measure 1 opens with a clef change on the
    // bottom staff (position omitted = start-of-measure change).
    let json = r#"{
        "mnx": {"version": 1},
        "layouts": [{"id":"L1","content":[
            {"type":"staff","sources":[{"part":"P1","staff":1}]},
            {"type":"staff","sources":[{"part":"P1","staff":2}]}
        ]}],
        "scores": [{"name":"S1","layout":"L1"}],
        "global": {"measures": [
            {"time": {"count": 4, "unit": 4}},
            {}
        ]},
        "parts": [{
            "id":"P1","name":"Piano","staves":2,
            "measures": [
                {
                    "clefs": [
                        {"clef": {"sign": "G", "staffPosition": -2}, "staff": 1},
                        {"clef": {"sign": "F", "staffPosition": 2}, "staff": 2}
                    ],
                    "sequences": [
                        {"staff": 1, "content": [{"type":"event","duration": {"base": "whole"}, "notes": [{"pitch": {"step": "C", "octave": 5}}]}]},
                        {"staff": 2, "content": [{"type":"event","duration": {"base": "whole"}, "notes": [{"pitch": {"step": "C", "octave": 3}}]}]}
                    ]
                },
                {
                    "clefs": [
                        {"clef": {"sign": "G", "staffPosition": -2}, "staff": 2}
                    ],
                    "sequences": [
                        {"staff": 1, "content": [{"type":"event","duration": {"base": "whole"}, "notes": [{"pitch": {"step": "C", "octave": 5}}]}]},
                        {"staff": 2, "content": [{"type":"event","duration": {"base": "whole"}, "notes": [{"pitch": {"step": "C", "octave": 4}}]}]}
                    ]
                }
            ]
        }]
    }"#;
    let score = parse_mnx(json).unwrap();
    let config = LayoutConfig {
        page_width: Some(1200.0),
        ..LayoutConfig::default()
    };
    let dl = layout_with_mnx_scores(&score, &config, 0);

    let sp = config.sp;
    let staff_height = 4.0 * sp;

    // Per-staff start barline x for measure 1 (tagged `m1/barline`). These are
    // the vertical segments drawn ON each staff; all should share one x.
    let want_tag = "m1/barline";
    let staff_barline_x: Vec<f64> = dl
        .commands
        .iter()
        .enumerate()
        .filter_map(|(i, cmd)| {
            let tagged = dl.element_ids.get(i).and_then(|o| o.as_deref()) == Some(want_tag);
            match cmd {
                RenderCommand::DrawLine { x1, x2, y1, y2, .. }
                    if tagged && (x1 - x2).abs() < 0.5 && (y2 - y1).abs() > 1.0 =>
                {
                    Some(*x1)
                }
                _ => None,
            }
        })
        .collect();
    assert!(
        !staff_barline_x.is_empty(),
        "expected per-staff m1 barline segments"
    );
    let barline_x = staff_barline_x[0];
    for x in &staff_barline_x {
        assert!(
            (x - barline_x).abs() < 0.5,
            "per-staff m1 barlines disagree: {x:.2} vs {barline_x:.2}"
        );
    }

    // Inter-staff gap region between staff 0 (top) and staff 1 (bottom) for
    // measure 1, taken from the exported measure bounds.
    let mut m1_bounds: Vec<_> = dl.measure_bounds.iter().filter(|b| b.index == 1).collect();
    m1_bounds.sort_by_key(|b| b.staff_index);
    assert!(m1_bounds.len() >= 2, "expected 2 staves for measure 1");
    let gap_top = m1_bounds[0].y + staff_height;
    let gap_bottom = m1_bounds[1].y;

    // The connector is a vertical line sitting inside the inter-staff gap.
    // Find the one nearest measure 1's barline x.
    let connector_x = dl
        .commands
        .iter()
        .filter_map(|cmd| match cmd {
            RenderCommand::DrawLine { x1, x2, y1, y2, .. }
                if (x1 - x2).abs() < 0.5
                    && y1.min(*y2) >= gap_top - 0.5
                    && y1.max(*y2) <= gap_bottom + 0.5
                    && (y2 - y1).abs() > 0.5 =>
            {
                Some(*x1)
            }
            _ => None,
        })
        .min_by(|a, b| (a - barline_x).abs().total_cmp(&(b - barline_x).abs()))
        .expect("expected an inter-staff connector in the gap");

    assert!(
        (connector_x - barline_x).abs() < 0.5,
        "inter-staff connector must align with the per-staff barline at a \
         mid-system clef change: connector={connector_x:.2} barline={barline_x:.2}"
    );
}

/// The barline's SELECTION bbox must track the leading-clef-gap shift. A start-
/// of-measure clef change engraves the change clef before the barline, shifting
/// the drawn barline right by the leading gap — the click hitbox (`m1/barline`
/// element bbox) must move with it, or selecting the barline lands at the un-
/// shifted `ml.x` while the glyph is drawn further right. Regression for the
/// misaligned barline hitbox the user reported at Rhapsody rehearsal 3.
#[test]
fn test_grand_staff_clef_change_barline_bbox_tracks_shift() {
    // Same 2-measure grand staff with a clef change opening measure 1.
    let json = r#"{
        "mnx": {"version": 1},
        "layouts": [{"id":"L1","content":[
            {"type":"staff","sources":[{"part":"P1","staff":1}]},
            {"type":"staff","sources":[{"part":"P1","staff":2}]}
        ]}],
        "scores": [{"name":"S1","layout":"L1"}],
        "global": {"measures": [
            {"time": {"count": 4, "unit": 4}},
            {}
        ]},
        "parts": [{
            "id":"P1","name":"Piano","staves":2,
            "measures": [
                {
                    "clefs": [
                        {"clef": {"sign": "G", "staffPosition": -2}, "staff": 1},
                        {"clef": {"sign": "F", "staffPosition": 2}, "staff": 2}
                    ],
                    "sequences": [
                        {"staff": 1, "content": [{"type":"event","duration": {"base": "whole"}, "notes": [{"pitch": {"step": "C", "octave": 5}}]}]},
                        {"staff": 2, "content": [{"type":"event","duration": {"base": "whole"}, "notes": [{"pitch": {"step": "C", "octave": 3}}]}]}
                    ]
                },
                {
                    "clefs": [
                        {"clef": {"sign": "G", "staffPosition": -2}, "staff": 2}
                    ],
                    "sequences": [
                        {"staff": 1, "content": [{"type":"event","duration": {"base": "whole"}, "notes": [{"pitch": {"step": "C", "octave": 5}}]}]},
                        {"staff": 2, "content": [{"type":"event","duration": {"base": "whole"}, "notes": [{"pitch": {"step": "C", "octave": 4}}]}]}
                    ]
                }
            ]
        }]
    }"#;
    let score = parse_mnx(json).unwrap();
    let config = LayoutConfig {
        page_width: Some(1200.0),
        ..LayoutConfig::default()
    };
    let dl = layout_with_mnx_scores(&score, &config, 0);

    // Rendered per-staff barline glyph x for measure 1.
    let barline_glyph_x = dl
        .commands
        .iter()
        .enumerate()
        .filter_map(|(i, cmd)| {
            let tagged = dl.element_ids.get(i).and_then(|o| o.as_deref()) == Some("m1/barline");
            match cmd {
                RenderCommand::DrawLine { x1, x2, y1, y2, .. }
                    if tagged && (x1 - x2).abs() < 0.5 && (y2 - y1).abs() > 1.0 =>
                {
                    Some(*x1)
                }
                _ => None,
            }
        })
        .next()
        .expect("expected an m1 barline glyph");

    // Measure bounds now start at the visible barline, not at the pre-clef
    // nominal origin used internally by layout.
    let m1_left = dl
        .measure_bounds
        .iter()
        .find(|b| b.index == 1)
        .map(|b| b.x)
        .expect("m1 bounds");
    assert!(
        (barline_glyph_x - m1_left).abs() < 0.5,
        "clef-change measure bounds should start at the visible barline: \
         barline={barline_glyph_x:.2} m1_left={m1_left:.2}"
    );

    // Every m1/barline selection bbox center must match the drawn barline x.
    let centers: Vec<f64> = dl
        .element_bboxes
        .iter()
        .filter(|eb| eb.element_id == "m1/barline")
        .map(|eb| eb.bbox.x + eb.bbox.width * 0.5)
        .collect();
    assert!(
        !centers.is_empty(),
        "expected at least one m1/barline selection bbox"
    );
    for c in &centers {
        assert!(
            (c - barline_glyph_x).abs() < 0.5,
            "barline hitbox center must track the shifted barline: \
             bbox_center={c:.2} barline_glyph={barline_glyph_x:.2}"
        );
    }
}

#[test]
fn test_grand_staff_chunk_seam_clef_change_barline_connector_aligned() {
    // Regression: at a stitched-horizon chunk SEAM that coincides with a
    // start-of-measure clef change, the per-staff barline (drawn by the next
    // chunk's first measure, shifted right by the leading clef gap) must stay
    // aligned with the inter-staff connector. Previously the connector was
    // drawn by the PREVIOUS chunk's unshifted end-connector, so it split away
    // from the barline — the visible "staggered barline" the user reported.
    //
    // A tiny `horizon_chunk_width` forces one measure per chunk, so measure 1
    // (which opens with a bottom-staff clef change) is the first measure of the
    // second chunk = a seam continuation.
    let json = r#"{
        "mnx": {"version": 1},
        "layouts": [{"id":"L1","content":[
            {"type":"staff","sources":[{"part":"P1","staff":1}]},
            {"type":"staff","sources":[{"part":"P1","staff":2}]}
        ]}],
        "scores": [{"name":"S1","layout":"L1"}],
        "global": {"measures": [
            {"time": {"count": 4, "unit": 4}},
            {}
        ]},
        "parts": [{
            "id":"P1","name":"Piano","staves":2,
            "measures": [
                {
                    "clefs": [
                        {"clef": {"sign": "G", "staffPosition": -2}, "staff": 1},
                        {"clef": {"sign": "F", "staffPosition": 2}, "staff": 2}
                    ],
                    "sequences": [
                        {"staff": 1, "content": [{"type":"event","duration": {"base": "whole"}, "notes": [{"pitch": {"step": "C", "octave": 5}}]}]},
                        {"staff": 2, "content": [{"type":"event","duration": {"base": "whole"}, "notes": [{"pitch": {"step": "C", "octave": 3}}]}]}
                    ]
                },
                {
                    "clefs": [
                        {"clef": {"sign": "G", "staffPosition": -2}, "staff": 2}
                    ],
                    "sequences": [
                        {"staff": 1, "content": [{"type":"event","duration": {"base": "whole"}, "notes": [{"pitch": {"step": "C", "octave": 5}}]}]},
                        {"staff": 2, "content": [{"type":"event","duration": {"base": "whole"}, "notes": [{"pitch": {"step": "C", "octave": 4}}]}]}
                    ]
                }
            ]
        }]
    }"#;
    let score = parse_mnx(json).unwrap();
    // Horizon (no page_width) + a tiny chunk width → one measure per chunk, so
    // measure 1 starts a fresh chunk (seam continuation).
    let config = LayoutConfig {
        page_width: None,
        horizon_chunk_width: Some(1.0),
        ..LayoutConfig::default()
    };
    let dl = layout_with_mnx_scores(&score, &config, 0);

    let sp = config.sp;
    let staff_height = 4.0 * sp;

    // Per-staff start barline x for measure 1 (tagged `m1/barline`).
    let want_tag = "m1/barline";
    let staff_barline_x: Vec<f64> = dl
        .commands
        .iter()
        .enumerate()
        .filter_map(|(i, cmd)| {
            let tagged = dl.element_ids.get(i).and_then(|o| o.as_deref()) == Some(want_tag);
            match cmd {
                RenderCommand::DrawLine { x1, x2, y1, y2, .. }
                    if tagged && (x1 - x2).abs() < 0.5 && (y2 - y1).abs() > 1.0 =>
                {
                    Some(*x1)
                }
                _ => None,
            }
        })
        .collect();
    assert!(
        !staff_barline_x.is_empty(),
        "expected per-staff m1 barline segments at the seam"
    );
    let barline_x = staff_barline_x[0];

    // The exported measure edge follows the shifted visible barline.
    let m1_left = dl
        .measure_bounds
        .iter()
        .find(|b| b.index == 1)
        .map(|b| b.x)
        .expect("m1 bounds");
    assert!(
        (barline_x - m1_left).abs() < 0.5,
        "clef-change measure bounds should follow the visible barline: \
         barline={barline_x:.2} m1_left={m1_left:.2}"
    );

    // Inter-staff gap region between the two staves of measure 1.
    let mut m1_bounds: Vec<_> = dl.measure_bounds.iter().filter(|b| b.index == 1).collect();
    m1_bounds.sort_by_key(|b| b.staff_index);
    assert!(m1_bounds.len() >= 2, "expected 2 staves for measure 1");
    let gap_top = m1_bounds[0].y + staff_height;
    let gap_bottom = m1_bounds[1].y;

    // The connector sitting in the inter-staff gap nearest the barline.
    let connector_x = dl
        .commands
        .iter()
        .filter_map(|cmd| match cmd {
            RenderCommand::DrawLine { x1, x2, y1, y2, .. }
                if (x1 - x2).abs() < 0.5
                    && y1.min(*y2) >= gap_top - 0.5
                    && y1.max(*y2) <= gap_bottom + 0.5
                    && (y2 - y1).abs() > 0.5 =>
            {
                Some(*x1)
            }
            _ => None,
        })
        .min_by(|a, b| (a - barline_x).abs().total_cmp(&(b - barline_x).abs()))
        .expect("expected an inter-staff connector in the gap");

    assert!(
        (connector_x - barline_x).abs() < 0.5,
        "at a chunk seam, the inter-staff connector must align with the \
         per-staff barline of a clef-change measure: connector={connector_x:.2} \
         barline={barline_x:.2}"
    );
}

#[test]
fn test_grand_staff_in_full_score() {
    // A score with a piano (2 staves) + violin (1 staff)
    let json = r#"{
        "mnx": {"version": 1},
        "global": {"measures": [{"number": 10, "time": {"count": 4, "unit": 4}}]},
        "parts": [
            {
                "name": "Piano",
                "staves": 2,
                "measures": [{
                    "clefs": [
                        {"clef": {"sign": "G", "staffPosition": -2}, "staff": 1},
                        {"clef": {"sign": "F", "staffPosition": 2}, "staff": 2}
                    ],
                    "sequences": [
                        {"staff": 1, "content": [{"duration": {"base": "whole"}, "notes": [{"pitch": {"step": "C", "octave": 5}}]}]},
                        {"staff": 2, "content": [{"duration": {"base": "whole"}, "notes": [{"pitch": {"step": "C", "octave": 3}}]}]}
                    ]
                }]
            },
            {
                "name": "Violin",
                "measures": [{
                    "clefs": [{"clef": {"sign": "G", "staffPosition": -2}}],
                    "sequences": [{"content": [{"duration": {"base": "whole"}, "notes": [{"pitch": {"step": "A", "octave": 4}}]}]}],
                    "dynamics": [{"id": "violin-p", "type": "immediate", "value": "p",
                        "position": {"fraction": [0, 1]}}]
                }]
            }
        ]
    }"#;
    let score = parse_mnx(json).unwrap();
    let config = LayoutConfig::default();
    let dl = layout_full_score(&score, &config);

    assert!(dl.commands.len() > 10);

    // Should have 3 sets of staff lines (Piano top + Piano bottom + Violin)
    let staff_lines: Vec<_> = dl
        .commands
        .iter()
        .filter(|c| matches!(c, RenderCommand::DrawLine { y1, y2, .. } if (y1 - y2).abs() < 0.001))
        .collect();
    assert!(
        staff_lines.len() >= 15,
        "Expected >= 15 staff lines (3 staves × 5 lines), got {}",
        staff_lines.len()
    );

    // Should have a brace glyph for the piano
    let braces: Vec<_> = dl.commands.iter().filter(|c| {
        matches!(c, RenderCommand::DrawStretchedGlyph { codepoint, .. } if is_brace_glyph(*codepoint))
    }).collect();
    assert_eq!(braces.len(), 1, "Expected 1 brace for Piano");
    let mut piano_staff_ys: Vec<_> = dl
        .measure_bounds
        .iter()
        .filter(|bounds| bounds.staff_index < 2)
        .map(|bounds| bounds.y)
        .collect();
    piano_staff_ys.sort_by(f64::total_cmp);
    piano_staff_ys.dedup_by(|left, right| (*left - *right).abs() < 0.01);
    let measure_number_y = dl
        .commands
        .iter()
        .find_map(|command| match command {
            RenderCommand::DrawText { text, y, .. } if text == "10" => Some(*y),
            _ => None,
        })
        .expect("system-start measure number");
    assert_eq!(
        piano_staff_ys.len(),
        2,
        "expected both piano staff positions"
    );
    assert!(
        measure_number_y > piano_staff_ys[1] + 4.0 * config.sp,
        "measure number should be below the bottom piano staff"
    );
    let violin_staff_y = dl
        .measure_bounds
        .iter()
        .find(|bounds| bounds.part_index == 1)
        .map(|bounds| bounds.y)
        .expect("violin staff bounds");
    let violin_dynamic_y = dl
        .commands
        .iter()
        .enumerate()
        .find_map(|(index, command)| {
            let is_violin_dynamic = dl
                .element_ids
                .get(index)
                .and_then(Option::as_deref)
                .is_some_and(|id| id.ends_with("/dynviolin-p"));
            match command {
                RenderCommand::DrawGlyph { y, .. } if is_violin_dynamic => Some(*y),
                _ => None,
            }
        })
        .expect("violin dynamic");
    assert!(
        violin_dynamic_y > violin_staff_y + 4.0 * config.sp,
        "a single-staff part in a full score must keep its dynamic below its own staff"
    );
    let system_bar_numbers = dl
        .commands
        .iter()
        .filter(|command| matches!(command, RenderCommand::DrawText { text, .. } if text == "10"))
        .count();
    assert_eq!(
        system_bar_numbers, 1,
        "ordinary system bar numbers must render once across the full score"
    );
}

#[test]
fn test_organ_layout_clefs_all_staves() {
    let json = std::fs::read_to_string(
        std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../../mnx/fixtures/notation/organ-layout.mnx"),
    )
    .unwrap();
    let score = parse_mnx(&json).unwrap();

    let pm = &score.parts[0].measures[0];

    // Staff 1: G clef
    let s1 = split_part_measure_by_staff(pm, 1);
    let s1_clefs = s1.clefs.as_ref().unwrap();
    assert!(!s1_clefs.is_empty(), "Staff 1 should have a clef");
    assert_eq!(s1_clefs[0].clef.sign, ClefSign::G);

    // Staff 2: F clef
    let s2 = split_part_measure_by_staff(pm, 2);
    let s2_clefs = s2.clefs.as_ref().unwrap();
    assert!(!s2_clefs.is_empty(), "Staff 2 should have a clef");
    assert_eq!(
        s2_clefs[0].clef.sign,
        ClefSign::F,
        "Staff 2 should have bass (F) clef"
    );

    // Staff 3: F clef
    let s3 = split_part_measure_by_staff(pm, 3);
    let s3_clefs = s3.clefs.as_ref().unwrap();
    assert!(!s3_clefs.is_empty(), "Staff 3 should have a clef");
    assert_eq!(
        s3_clefs[0].clef.sign,
        ClefSign::F,
        "Staff 3 should have bass (F) clef"
    );
}

fn harmony_layout_fixture(content: serde_json::Value) -> serde_json::Value {
    serde_json::json!({
        "mnx": {"version": 1},
        "global": {"measures": [{
            "id": "opening-bar",
            "time": {"count": 4, "unit": 4},
            "_x": {"viritura": {"chordSymbols": [
                {"position": {"fraction": [0, 1]}, "root": {"step": "C"}, "quality": "major"},
                {"position": {"fraction": [1, 2]}, "root": {"step": "F"}}
            ]}}
        }]},
        "parts": [
            {
                "id": "flute-source", "name": "Flute",
                "_x": {"viritura": {"instrumentId": "wind.flutes.flute"}},
                "measures": [{"sequences": [{"content": [
                    {"duration": {"base": "whole"}, "rest": {}}
                ]}]}]
            },
            {
                "id": "keyboard-source", "name": "Piano", "staves": 2,
                "_x": {"viritura": {"instrumentId": "keyboard.piano"}},
                "measures": [{"sequences": [
                    {"staff": 1, "content": [{"duration": {"base": "whole"}, "rest": {}}]},
                    {"staff": 2, "content": [{"duration": {"base": "whole"}, "rest": {}}]}
                ]}]
            },
            {
                "id": "clarinet-source", "name": "Clarinet",
                "_x": {"viritura": {"instrumentId": "wind.reed.clarinet"}},
                "transposition": {"interval": {"staffDistance": 1, "halfSteps": 2}},
                "measures": [{"sequences": [{"content": [
                    {"duration": {"base": "whole"}, "rest": {}}
                ]}]}]
            }
        ],
        "layouts": [{"id": "harmony-layout", "content": content}],
        "scores": [{"name": "Harmony", "layout": "harmony-layout", "useWritten": false}]
    })
}

fn harmony_staff_lines(dl: &DisplayList) -> Vec<f64> {
    let mut ys: Vec<_> = dl
        .commands
        .iter()
        .filter_map(|command| match command {
            RenderCommand::DrawLine { x1, x2, y1, y2, .. }
                if (y1 - y2).abs() < 0.001 && (x2 - x1).abs() > 80.0 =>
            {
                Some(*y1)
            }
            _ => None,
        })
        .collect();
    ys.sort_by(f64::total_cmp);
    ys.dedup_by(|left, right| (*left - *right).abs() < 0.001);
    ys
}

fn harmony_text_runs<'a>(dl: &'a DisplayList, id: &str) -> Vec<(&'a str, f64)> {
    dl.commands
        .iter()
        .zip(&dl.element_ids)
        .filter_map(|(command, element_id)| match command {
            RenderCommand::DrawText { text, y, color, .. } if element_id.as_deref() == Some(id) => {
                assert_eq!(color, "#000000", "harmony is not diagnostic red");
                Some((text.as_str(), *y))
            }
            _ => None,
        })
        .collect()
}

fn assert_harmony_copies(dl: &DisplayList, expected: usize) {
    for (index, text) in ["C", "F"].iter().enumerate() {
        let id = format!("m0/chord{index}");
        let runs = harmony_text_runs(dl, &id);
        assert_eq!(
            runs.len(),
            expected,
            "{id} must render once per eligible staff"
        );
        assert!(runs.iter().all(|(actual, _)| actual == text));
        assert_eq!(
            dl.element_bboxes
                .iter()
                .filter(|bbox| bbox.element_id == id)
                .count(),
            expected,
            "each displayed copy needs its own hit region with the same canonical ID"
        );
    }
    assert!(dl
        .element_ids
        .iter()
        .flatten()
        .all(|id| !id.contains("chord") || id == "m0/chord0" || id == "m0/chord1"));
}

#[test]
fn lower_instrument_chord_diagrams_clear_the_staff_above() {
    let mut value = harmony_layout_fixture(serde_json::json!([
        {"type": "staff", "sources": [{"part": "flute-source"}]},
        {"type": "staff", "sources": [{"part": "keyboard-source", "staff": 1}]},
        {"type": "staff", "sources": [{"part": "keyboard-source", "staff": 2}]},
        {"type": "staff", "sources": [{"part": "clarinet-source"}]}
    ]));
    value["parts"][2]["_x"]["viritura"]["chordSymbolVisibility"] = serde_json::json!("show");
    value["global"]["measures"][0]["_x"]["viritura"]["chordSymbols"][0]["fretboards"] = serde_json::json!([{
        "partId": "clarinet-source", "frameStrings": 6, "frameFrets": 4,
        "frameNotes": [{"string": 1, "fret": 3}]
    }]);
    let score = parse_mnx(&value.to_string()).unwrap();
    let dl = layout_with_mnx_scores(&score, &LayoutConfig::default(), 0);
    let staff_lines = harmony_staff_lines(&dl);
    assert_eq!(staff_lines.len(), 20);
    let lower_diagram = dl
        .element_bboxes
        .iter()
        .filter(|bbox| bbox.element_id == "m0/chord0")
        .max_by(|left, right| left.bbox.y.total_cmp(&right.bbox.y))
        .expect("the lower instrument chord diagram has a selection box");

    assert!(
        lower_diagram.bbox.y >= staff_lines[14],
        "lower chord diagram must clear the staff immediately above: bbox top {}, upper staff bottom {}",
        lower_diagram.bbox.y,
        staff_lines[14]
    );
}

#[test]
fn test_global_chords_project_once_on_grand_staff_with_source_indices() {
    let value = harmony_layout_fixture(serde_json::json!([
        {"type": "staff", "sources": [{"part": "keyboard-source", "staff": 1}]},
        {"type": "staff", "sources": [{"part": "keyboard-source", "staff": 2}]}
    ]));
    let score = parse_mnx(&value.to_string()).unwrap();
    let canonical = score.global.measures[0].chord_symbols().unwrap().to_vec();
    let resolved = resolve_measures(&score, 1);
    let projected = resolved[0].chord_symbols.as_ref().unwrap();
    assert_eq!(projected.len(), 2);
    for (index, chord) in projected.iter().enumerate() {
        assert_eq!(chord.source_index, Some(index));
        assert_eq!(chord.source_part_index, Some(1));
        assert_eq!(chord.root, canonical[index].root);
    }
    assert_eq!(projected[0].quality, Some(ChordQuality::Major));
    assert_eq!(projected[1].quality, None);
    let dl = layout_with_mnx_scores(&score, &LayoutConfig::default(), 0);
    assert_harmony_copies(&dl, 1);
    let lines = harmony_staff_lines(&dl);
    assert_eq!(lines.len(), 10);
    assert!(harmony_text_runs(&dl, "m0/chord0")[0].1 < lines[0]);
    assert_eq!(
        score.global.measures[0].chord_symbols().unwrap(),
        &canonical
    );
}

#[test]
fn test_hiding_eligible_part_suppresses_its_automatic_harmony() {
    let mut value = harmony_layout_fixture(serde_json::json!([
        {"type": "staff", "sources": [{"part": "keyboard-source", "staff": 1}]},
        {"type": "staff", "sources": [{"part": "keyboard-source", "staff": 2}]},
        {"type": "staff", "sources": [{"part": "clarinet-source"}]}
    ]));
    value["parts"][1]["_x"] = serde_json::json!({"viritura": {"chordSymbolVisibility": "hide"}});
    let score = parse_mnx(&value.to_string()).unwrap();
    assert_eq!(
        score.parts[1].chord_symbol_visibility,
        Some(ChordSymbolVisibility::Hide)
    );
    assert!(resolve_measures(&score, 1)[0].chord_symbols.is_none());
    assert_harmony_copies(
        &layout_with_mnx_scores(&score, &LayoutConfig::default(), 0),
        0,
    );
}

#[test]
fn test_harmony_auto_uses_eligible_source_after_extract_and_reorder() {
    for content in [
        serde_json::json!([
            {"type": "staff", "sources": [{"part": "keyboard-source", "staff": 2}]}
        ]),
        serde_json::json!([
            {"type": "staff", "sources": [{"part": "keyboard-source", "staff": 2}]},
            {"type": "staff", "sources": [{"part": "keyboard-source", "staff": 1}]},
            {"type": "staff", "sources": [{"part": "flute-source"}]}
        ]),
    ] {
        let mut value = harmony_layout_fixture(content);
        value["parts"][1]["_x"]["viritura"]["chordSymbolVisibility"] = serde_json::json!("auto");
        let score = parse_mnx(&value.to_string()).unwrap();
        assert_eq!(
            score.parts[1].chord_symbol_visibility,
            Some(ChordSymbolVisibility::Auto)
        );
        let dl = layout_with_mnx_scores(&score, &LayoutConfig::default(), 0);
        assert_harmony_copies(&dl, 1);
        assert!(harmony_text_runs(&dl, "m0/chord0")[0].1 < harmony_staff_lines(&dl)[0]);
    }
}

#[test]
fn test_automatic_harmony_shows_each_eligible_instrument_across_layouts() {
    let mut value = harmony_layout_fixture(serde_json::json!([
        {"type": "staff", "sources": [{"part": "flute-source"}]},
        {"type": "staff", "sources": [{"part": "keyboard-source", "staff": 1}]},
        {"type": "staff", "sources": [{"part": "keyboard-source", "staff": 2}]},
        {"type": "staff", "sources": [{"part": "clarinet-source"}]}
    ]));
    for (id, name, instrument_id) in [
        ("bass-source", "Double Bass", Some("strings.contrabass")),
        ("guitar-source", "Guitar", Some("pluck.guitar.electric")),
        ("unknown-source", "Piano", None),
    ] {
        let mut part = serde_json::json!({
            "id": id, "name": name,
            "measures": [{"sequences": [{"content": [
                {"duration": {"base": "whole"}, "rest": {}}
            ]}]}]
        });
        if let Some(instrument_id) = instrument_id {
            part["_x"] = serde_json::json!({"viritura": {"instrumentId": instrument_id}});
        }
        value["parts"].as_array_mut().unwrap().push(part);
        value["layouts"][0]["content"]
            .as_array_mut()
            .unwrap()
            .push(serde_json::json!({"type": "staff", "sources": [{"part": id}]}));
    }

    for page_width in [None, Some(1200.0)] {
        let config = LayoutConfig {
            page_width,
            ..LayoutConfig::default()
        };
        let score = parse_mnx(&value.to_string()).unwrap();
        for dl in [
            layout_with_mnx_scores(&score, &config, 0),
            layout_full_score(&score, &config),
        ] {
            assert_harmony_copies(&dl, 3);
            let lines = harmony_staff_lines(&dl);
            assert_eq!(lines.len(), 35);
            let mut ys: Vec<_> = harmony_text_runs(&dl, "m0/chord0")
                .iter()
                .map(|(_, y)| *y)
                .collect();
            ys.sort_by(f64::total_cmp);
            for (y, staff) in ys.iter().zip([1, 4, 5]) {
                assert!(*y < lines[staff * 5]);
                assert!(*y > lines[staff * 5 - 1]);
            }
        }
        for (part, copies) in [0, 1, 0, 1, 1, 0].into_iter().enumerate() {
            assert_harmony_copies(&layout_score(&score, part, &config), copies);
        }
    }

    value["parts"][0]["_x"]["viritura"]["chordSymbolVisibility"] = serde_json::json!("show");
    value["parts"][1]["_x"]["viritura"]["chordSymbolVisibility"] = serde_json::json!("hide");
    let score = parse_mnx(&value.to_string()).unwrap();
    assert_harmony_copies(
        &layout_with_mnx_scores(&score, &LayoutConfig::default(), 0),
        3,
    );
    assert_harmony_copies(&layout_score(&score, 0, &LayoutConfig::default()), 1);
    assert_harmony_copies(&layout_score(&score, 1, &LayoutConfig::default()), 0);
}

// MNX-layout scores (full scores and custom reader layouts) project chord symbols
// separately from part layouts; hidden symbols must be skipped there too, without
// a drawn copy or a hit region, while the visible symbol keeps its source index.
#[test]
fn test_hidden_global_chord_symbols_are_skipped_in_mnx_layouts() {
    let mut value = harmony_layout_fixture(serde_json::json!([
        {"type": "staff", "sources": [{"part": "flute-source"}]},
        {"type": "staff", "sources": [{"part": "keyboard-source", "staff": 1}]},
        {"type": "staff", "sources": [{"part": "keyboard-source", "staff": 2}]},
        {"type": "staff", "sources": [{"part": "clarinet-source"}]}
    ]));
    value["global"]["measures"][0]["_x"]["viritura"]["chordSymbols"][0]["hide"] =
        serde_json::json!(true);
    for index in [0, 1, 2] {
        value["parts"][index]["_x"] =
            serde_json::json!({"viritura": {"chordSymbolVisibility": "show"}});
    }
    let score = parse_mnx(&value.to_string()).unwrap();
    let dl = layout_with_mnx_scores(&score, &LayoutConfig::default(), 0);
    assert!(harmony_text_runs(&dl, "m0/chord0").is_empty());
    assert!(!dl
        .element_bboxes
        .iter()
        .any(|bbox| bbox.element_id == "m0/chord0"));
    let visible = harmony_text_runs(&dl, "m0/chord1");
    assert_eq!(visible.len(), 3);
    assert!(visible.iter().all(|(text, _)| *text == "F"));
}

#[test]
fn test_show_copies_harmony_on_each_source_parts_first_rendered_staff() {
    let mut value = harmony_layout_fixture(serde_json::json!([
        {"type": "staff", "sources": [{"part": "flute-source"}]},
        {"type": "staff", "sources": [{"part": "keyboard-source", "staff": 2}]},
        {"type": "staff", "sources": [{"part": "keyboard-source", "staff": 1}]},
        {"type": "staff", "sources": [{"part": "clarinet-source"}]}
    ]));
    for index in [0, 1, 2] {
        value["parts"][index]["_x"] =
            serde_json::json!({"viritura": {"chordSymbolVisibility": "show"}});
    }
    let score = parse_mnx(&value.to_string()).unwrap();
    let dl = layout_with_mnx_scores(&score, &LayoutConfig::default(), 0);
    assert_harmony_copies(&dl, 3);
    let lines = harmony_staff_lines(&dl);
    assert_eq!(lines.len(), 20);
    let mut ys: Vec<_> = harmony_text_runs(&dl, "m0/chord0")
        .iter()
        .map(|(_, y)| *y)
        .collect();
    ys.sort_by(f64::total_cmp);
    assert!(ys[0] < lines[0]);
    assert!(ys[1] > lines[4] && ys[1] < lines[5]);
    assert!(ys[2] > lines[14] && ys[2] < lines[15]);
}

#[test]
fn test_condensed_harmony_deduplicates_source_mappings_per_rendered_staff() {
    let mut value = harmony_layout_fixture(serde_json::json!([
        {"type": "staff", "sources": [
            {"part": "keyboard-source", "staff": 2},
            {"part": "flute-source"},
            {"part": "keyboard-source", "staff": 1}
        ]},
        {"type": "staff", "sources": [{"part": "clarinet-source"}]}
    ]));
    for index in 0..3 {
        value["parts"][index]["_x"] =
            serde_json::json!({"viritura": {"chordSymbolVisibility": "show"}});
    }
    let score = parse_mnx(&value.to_string()).unwrap();
    let dl = layout_with_mnx_scores(&score, &LayoutConfig::default(), 0);
    assert_harmony_copies(&dl, 3);
    let lines = harmony_staff_lines(&dl);
    assert_eq!(lines.len(), 20);
    let mut ys: Vec<_> = harmony_text_runs(&dl, "m0/chord0")
        .iter()
        .map(|(_, y)| *y)
        .collect();
    ys.sort_by(f64::total_cmp);
    assert!(ys[0] < lines[0]);
    assert!(ys[1] > lines[4] && ys[1] < lines[5]);
    assert!(ys[2] > lines[14] && ys[2] < lines[15]);
}

#[test]
fn test_harmony_hide_does_not_suppress_other_parts_explicit_show() {
    let mut value = harmony_layout_fixture(serde_json::json!([
        {"type": "staff", "sources": [{"part": "keyboard-source", "staff": 1}]},
        {"type": "staff", "sources": [{"part": "keyboard-source", "staff": 2}]},
        {"type": "staff", "sources": [{"part": "clarinet-source"}]}
    ]));
    value["parts"][1]["_x"] = serde_json::json!({"viritura": {"chordSymbolVisibility": "hide"}});
    value["parts"][2]["_x"] = serde_json::json!({"viritura": {"chordSymbolVisibility": "show"}});
    let score = parse_mnx(&value.to_string()).unwrap();
    let dl = layout_with_mnx_scores(&score, &LayoutConfig::default(), 0);
    assert_harmony_copies(&dl, 1);
    let lines = harmony_staff_lines(&dl);
    assert_eq!(lines.len(), 15);
    let y = harmony_text_runs(&dl, "m0/chord0")[0].1;
    assert!(y > lines[9] && y < lines[10]);
}

#[test]
fn test_harmony_written_bb_slash_uses_source_transposition_in_extracts_and_condensing() {
    let layouts = [
        serde_json::json!([
            {"type": "staff", "sources": [{"part": "clarinet-source"}]}
        ]),
        serde_json::json!([
            {"type": "staff", "sources": [{"part": "clarinet-source"}]},
            {"type": "staff", "sources": [{"part": "keyboard-source", "staff": 2}]}
        ]),
        serde_json::json!([
            {"type": "staff", "sources": [
                {"part": "flute-source"},
                {"part": "clarinet-source"}
            ]}
        ]),
    ];
    for content in layouts {
        let mut value = harmony_layout_fixture(content);
        value["parts"][0]["_x"] =
            serde_json::json!({"viritura": {"chordSymbolVisibility": "hide"}});
        value["parts"][1]["_x"]["viritura"]["chordSymbolVisibility"] = serde_json::json!("hide");
        value["parts"][2]["_x"] =
            serde_json::json!({"viritura": {"chordSymbolVisibility": "show"}});
        value["global"]["measures"][0]["_x"]["viritura"]["chordSymbols"] = serde_json::json!([
            {
                "position": {"fraction": [0, 1]},
                "root": {"step": "B", "alter": -1},
                "quality": "major",
                "extension": 7, "rawText": "Bbmaj7/F", "kindText": "maj7",
                "bass": {"step": "F"}
            },
            {"position": {"fraction": [1, 4]}, "rawText": "  H#?!  "},
            {"position": {"fraction": [1, 2]}, "rawText": "N.C."},
            {"position": {"fraction": [3, 4]}, "rawText": "Bb7/F"}
        ]);
        for written in [false, true] {
            value["scores"][0]["useWritten"] = serde_json::json!(written);
            let score = parse_mnx(&value.to_string()).unwrap();
            let canonical = score.global.measures[0].chord_symbols().unwrap().to_vec();
            let resolved = resolve_measures(&score, 2);
            let chords = resolved[0].chord_symbols.as_ref().unwrap();
            assert_eq!(chords.len(), 4);
            assert_eq!(
                chords[0].display_text(),
                if written { "Cmaj7/G" } else { "Bbmaj7/F" }
            );
            assert_eq!(
                chords[0].raw_text.as_deref(),
                Some(if written { "Cmaj7/G" } else { "Bbmaj7/F" })
            );
            assert_eq!(chords[0].kind_text.as_deref(), Some("maj7"));
            assert!(chords[0].text_override.is_none());
            assert_eq!(
                chords[3].raw_text.as_deref(),
                Some(if written { "C7/G" } else { "Bb7/F" })
            );
            for (index, chord) in chords.iter().enumerate() {
                assert_eq!(chord.source_index, Some(index));
                assert_eq!(chord.source_part_index, Some(2));
                if index > 0 {
                    assert!(chord.root.is_none());
                    assert!(chord.quality.is_none());
                }
            }
            let dl = layout_with_mnx_scores(&score, &LayoutConfig::default(), 0);
            for (index, expected) in [
                if written { "C7/G" } else { "B7/F" },
                "  H#?!  ",
                "N.C.",
                if written { "C7/G" } else { "B7/F" },
            ]
            .iter()
            .enumerate()
            {
                let id = format!("m0/chord{index}");
                let runs = harmony_text_runs(&dl, &id);
                assert!(!runs.is_empty(), "missing {id}");
                let text: String = runs.iter().map(|(text, _)| *text).collect();
                assert_eq!(&text, expected, "written={written}, {id}");
                assert_eq!(
                    dl.element_bboxes
                        .iter()
                        .filter(|bbox| bbox.element_id == id)
                        .count(),
                    1,
                    "one canonical hit region for {id}"
                );
            }
            let raw_only_glyphs: Vec<_> = dl
                .commands
                .iter()
                .zip(&dl.element_ids)
                .filter_map(|(command, id)| match command {
                    RenderCommand::DrawGlyph { codepoint, .. }
                        if id.as_deref() == Some("m0/chord3") =>
                    {
                        Some(*codepoint)
                    }
                    _ => None,
                })
                .collect();
            assert_eq!(
                raw_only_glyphs,
                if written {
                    vec![]
                } else {
                    vec![smufl::CHORD_FLAT]
                }
            );
            let glyphs: Vec<_> = dl
                .commands
                .iter()
                .zip(&dl.element_ids)
                .filter_map(|(command, id)| match command {
                    RenderCommand::DrawGlyph {
                        codepoint, color, ..
                    } if id.as_deref() == Some("m0/chord0") => {
                        assert_eq!(color, "#000000");
                        Some(*codepoint)
                    }
                    _ => None,
                })
                .collect();
            assert_eq!(
                glyphs,
                if written {
                    vec![smufl::CHORD_MAJOR_SEVENTH]
                } else {
                    vec![smufl::CHORD_FLAT, smufl::CHORD_MAJOR_SEVENTH]
                }
            );
            let chord_text: Vec<_> = dl
                .commands
                .iter()
                .zip(&dl.element_ids)
                .filter_map(|(command, id)| match command {
                    RenderCommand::DrawText { text, size, y, .. }
                        if id.as_deref() == Some("m0/chord0") =>
                    {
                        Some((text.as_str(), *size, *y))
                    }
                    _ => None,
                })
                .collect();
            assert_eq!(chord_text.len(), 3);
            assert_eq!(chord_text[1].0, "7");
            assert!(chord_text[1].1 < chord_text[0].1);
            assert!(chord_text[1].2 < chord_text[0].2);
            assert_eq!(
                score.global.measures[0].chord_symbols().unwrap(),
                &canonical
            );
            assert_eq!(canonical[0].root.as_ref().unwrap().step, "B");
            assert_eq!(canonical[0].root.as_ref().unwrap().alter, Some(-1));
            assert_eq!(canonical[0].bass.as_ref().unwrap().step, "F");
            assert_eq!(canonical[0].raw_text.as_deref(), Some("Bbmaj7/F"));
        }
    }
}

#[test]
fn test_full_score_and_single_part_harmony_share_canonical_ids() {
    let value = harmony_layout_fixture(serde_json::json!([
        {"type": "staff", "sources": [{"part": "flute-source"}]}
    ]));
    let mut score = parse_mnx(&value.to_string()).unwrap();
    let config = LayoutConfig::default();
    assert_harmony_copies(&layout_full_score(&score, &config), 1);
    for (part, copies) in [0, 1, 0].into_iter().enumerate() {
        assert_harmony_copies(&layout_score(&score, part, &config), copies);
    }
    score.parts[0].chord_symbol_visibility = Some(ChordSymbolVisibility::Hide);
    assert_harmony_copies(&layout_full_score(&score, &config), 1);
    score.parts[1].chord_symbol_visibility = Some(ChordSymbolVisibility::Show);
    score.parts[2].chord_symbol_visibility = Some(ChordSymbolVisibility::Show);
    assert_harmony_copies(&layout_full_score(&score, &config), 2);
    assert_harmony_copies(&layout_score(&score, 0, &config), 0);
    assert_harmony_copies(&layout_score(&score, 1, &config), 1);
}

#[test]
fn test_harmony_visibility_without_mnx_layouts_uses_each_parts_first_staff() {
    let mut value = harmony_layout_fixture(serde_json::json!([]));
    value.as_object_mut().unwrap().remove("layouts");
    value.as_object_mut().unwrap().remove("scores");
    for page_width in [None, Some(1200.0)] {
        let config = LayoutConfig {
            page_width,
            ..LayoutConfig::default()
        };
        for (visibility, expected_staffs) in [
            (["auto", "auto", "auto"], vec![1]),
            (["hide", "auto", "auto"], vec![1]),
            (["show", "show", "show"], vec![0, 1, 3]),
            (["hide", "show", "hide"], vec![1]),
            (["hide", "hide", "hide"], vec![]),
        ] {
            for (part, visibility) in visibility.iter().enumerate() {
                value["parts"][part]["_x"]["viritura"]["chordSymbolVisibility"] =
                    serde_json::json!(visibility);
            }
            let score = parse_mnx(&value.to_string()).unwrap();
            for dl in [
                layout_full_score(&score, &config),
                layout_with_mnx_scores(&score, &config, 0),
            ] {
                assert_harmony_copies(&dl, expected_staffs.len());
                let lines = harmony_staff_lines(&dl);
                assert_eq!(lines.len(), 20);
                for id in ["m0/chord0", "m0/chord1"] {
                    let mut ys: Vec<_> =
                        harmony_text_runs(&dl, id).iter().map(|(_, y)| *y).collect();
                    ys.sort_by(f64::total_cmp);
                    for (y, staff) in ys.iter().zip(&expected_staffs) {
                        assert!(*y < lines[staff * 5]);
                        if *staff > 0 {
                            assert!(*y > lines[staff * 5 - 1]);
                        }
                    }
                }
            }
        }
    }
}

fn cached_harmony_matches_fresh(
    value: &serde_json::Value,
    config: &LayoutConfig,
    cache: &mut LayoutCache,
) -> DisplayList {
    let score = parse_mnx(&value.to_string()).unwrap();
    let fresh = layout_with_mnx_scores(&score, config, 0);
    for _ in 0..2 {
        let cached = layout_with_mnx_scores_cached(&score, config, 0, Some(&mut *cache));
        let snapshot = |dl: &DisplayList| {
            let commands: Vec<_> = dl
                .commands
                .iter()
                .zip(&dl.element_ids)
                .filter(|(_, id)| id.as_deref().is_some_and(|id| id.contains("/chord")))
                .collect();
            let bboxes: Vec<_> = dl
                .element_bboxes
                .iter()
                .filter(|bbox| bbox.element_id.contains("/chord"))
                .collect();
            serde_json::to_value((commands, bboxes)).unwrap()
        };
        assert_eq!(
            snapshot(&cached),
            snapshot(&fresh),
            "warm harmony commands and hit regions must match a fresh layout"
        );
    }
    fresh
}

#[test]
fn test_cached_global_chord_edit_matches_fresh() {
    for page_width in [None, Some(1200.0)] {
        let config = LayoutConfig {
            page_width,
            ..LayoutConfig::default()
        };
        let mut value = harmony_layout_fixture(serde_json::json!([
            {"type": "staff", "sources": [{"part": "flute-source"}]}
        ]));
        value["parts"][0]["_x"]["viritura"]["chordSymbolVisibility"] = serde_json::json!("show");
        let mut cache = LayoutCache::new();
        assert_harmony_copies(
            &cached_harmony_matches_fresh(&value, &config, &mut cache),
            1,
        );
        value["global"]["measures"][0]["_x"]["viritura"]["chordSymbols"][0]["root"]["step"] =
            serde_json::json!("G");
        let dl = cached_harmony_matches_fresh(&value, &config, &mut cache);
        assert_eq!(harmony_text_runs(&dl, "m0/chord0")[0].0, "G");
        value["global"]["measures"][0]["_x"]["viritura"]["chordSymbols"][0]["fretboards"] = serde_json::json!([{
            "partId": "flute-source", "frameStrings": 4, "frameFrets": 4,
            "frameNotes": [{"string": 1, "fret": 3}]
        }]);
        let diagram = cached_harmony_matches_fresh(&value, &config, &mut cache);
        assert!(diagram
            .commands
            .iter()
            .any(|command| matches!(command, RenderCommand::DrawCircle { .. })));
        value["global"]["measures"][0]["_x"]["viritura"]["chordSymbols"] = serde_json::json!([]);
        assert_harmony_copies(
            &cached_harmony_matches_fresh(&value, &config, &mut cache),
            0,
        );
    }
}

#[test]
fn test_fretboards_project_only_to_their_source_instrument() {
    let mut value = harmony_layout_fixture(serde_json::json!([
        {"type": "staff", "sources": [{"part": "keyboard-source", "staff": 1}]},
        {"type": "staff", "sources": [{"part": "keyboard-source", "staff": 2}]},
        {"type": "staff", "sources": [{"part": "clarinet-source"}]}
    ]));
    value["parts"][2]["_x"]["viritura"]["chordSymbolVisibility"] = serde_json::json!("show");
    value["global"]["measures"][0]["_x"]["viritura"]["chordSymbols"][0]["fretboards"] = serde_json::json!([
        {"partId": "keyboard-source", "frameStrings": 6, "frameFrets": 4, "frameNotes": [{"string": 1, "fret": 3}]},
        {"partId": "clarinet-source", "frameStrings": 4, "frameFrets": 4, "frameNotes": [{"string": 1, "fret": 2}, {"string": 2, "fret": 2}]}
    ]);
    let score = parse_mnx(&value.to_string()).unwrap();
    for part_index in [1, 2] {
        let resolved = resolve_measures(&score, part_index);
        let frames = &resolved[0].chord_symbols.as_ref().unwrap()[0].fretboards;
        assert_eq!(frames.len(), 1);
        assert_eq!(
            Some(frames[0].part_id.as_str()),
            score.parts[part_index].id.as_deref()
        );
    }
    let dl = layout_with_mnx_scores(&score, &LayoutConfig::default(), 0);
    let dots = dl
        .commands
        .iter()
        .zip(&dl.element_ids)
        .filter(|(command, id)| {
            matches!(command, RenderCommand::DrawCircle { .. })
                && id.as_deref().is_some_and(|id| id.starts_with("m0/chord0"))
        })
        .count();
    assert_eq!(
        dots, 3,
        "one keyboard diagram and one clarinet diagram, not a copy on every staff"
    );
    assert_eq!(
        score.global.measures[0].chord_symbols().unwrap()[0]
            .fretboards
            .len(),
        2
    );
}

#[test]
fn test_cached_global_chord_visibility_matches_fresh() {
    for page_width in [None, Some(1200.0)] {
        let config = LayoutConfig {
            page_width,
            ..LayoutConfig::default()
        };
        let mut value = harmony_layout_fixture(serde_json::json!([
            {"type": "staff", "sources": [{"part": "keyboard-source", "staff": 1}]},
            {"type": "staff", "sources": [{"part": "keyboard-source", "staff": 2}]},
            {"type": "staff", "sources": [{"part": "clarinet-source"}]}
        ]));
        let mut cache = LayoutCache::new();
        assert_harmony_copies(
            &cached_harmony_matches_fresh(&value, &config, &mut cache),
            1,
        );
        for (keyboard, clarinet, copies) in [
            ("hide", "auto", 0),
            ("hide", "show", 1),
            ("show", "show", 2),
            ("auto", "auto", 1),
        ] {
            value["parts"][1]["_x"]["viritura"]["chordSymbolVisibility"] =
                serde_json::json!(keyboard);
            value["parts"][2]["_x"]["viritura"]["chordSymbolVisibility"] =
                serde_json::json!(clarinet);
            assert_harmony_copies(
                &cached_harmony_matches_fresh(&value, &config, &mut cache),
                copies,
            );
        }
    }
}

#[test]
fn test_cached_automatic_harmony_tracks_instrument_identity_changes() {
    for page_width in [None, Some(1200.0)] {
        let config = LayoutConfig {
            page_width,
            ..LayoutConfig::default()
        };
        let mut value = harmony_layout_fixture(serde_json::json!([
            {"type": "staff", "sources": [{"part": "keyboard-source", "staff": 1}]},
            {"type": "staff", "sources": [{"part": "keyboard-source", "staff": 2}]}
        ]));
        let mut cache = LayoutCache::new();
        for (instrument, copies) in [
            ("keyboard.piano", 1),
            ("keyboard.organ", 0),
            ("pluck.guitar.electric", 1),
            ("wind.reed.clarinet.bass", 0),
            ("strings.contrabass", 1),
        ] {
            value["parts"][1]["_x"]["viritura"]["instrumentId"] = serde_json::json!(instrument);
            assert_harmony_copies(
                &cached_harmony_matches_fresh(&value, &config, &mut cache),
                copies,
            );
        }
    }
}

#[test]
fn test_cached_global_chord_source_reorder_matches_fresh() {
    for page_width in [None, Some(1200.0)] {
        let config = LayoutConfig {
            page_width,
            ..LayoutConfig::default()
        };
        let mut value = harmony_layout_fixture(serde_json::json!([
            {"type": "staff", "sources": [
                {"part": "flute-source"}, {"part": "clarinet-source"}
            ]}
        ]));
        value["scores"][0]["useWritten"] = serde_json::json!(true);
        for part in [0, 2] {
            value["parts"][part]["_x"] =
                serde_json::json!({"viritura": {"chordSymbolVisibility": "show"}});
        }
        let mut cache = LayoutCache::new();
        for expected_root in ["C", "D", "C"] {
            let dl = cached_harmony_matches_fresh(&value, &config, &mut cache);
            let runs = harmony_text_runs(&dl, "m0/chord0");
            assert_eq!(runs.len(), 1, "condensed harmony must not duplicate");
            assert_eq!(runs[0].0, expected_root);
            value["layouts"][0]["content"][0]["sources"]
                .as_array_mut()
                .unwrap()
                .swap(0, 1);
        }
    }
}

#[test]
fn test_cached_harmony_written_mode_and_secondary_source_transposition_match_fresh() {
    for page_width in [None, Some(1200.0)] {
        let config = LayoutConfig {
            page_width,
            ..LayoutConfig::default()
        };
        let mut value = harmony_layout_fixture(serde_json::json!([
            {"type": "staff", "sources": [
                {"part": "flute-source"}, {"part": "clarinet-source"}
            ]}
        ]));
        value["parts"][0]["_x"] =
            serde_json::json!({"viritura": {"chordSymbolVisibility": "hide"}});
        value["parts"][2]["_x"] =
            serde_json::json!({"viritura": {"chordSymbolVisibility": "show"}});
        value["global"]["measures"][0]["_x"]["viritura"]["chordSymbols"] = serde_json::json!([
            {"position": {"fraction": [1, 4]}, "root": {"step": "C"}, "bass": {"step": "G"}},
            {"position": {"fraction": [3, 4]}, "rawText": "  H#?!  "}
        ]);
        let mut cache = LayoutCache::new();
        for (written, staff_distance, half_steps, expected) in [
            (false, 1, 2, "C/G"),
            (true, 1, 2, "D/A"),
            (true, 2, 4, "E/B"),
            (false, 2, 4, "C/G"),
            (true, 1, 2, "D/A"),
        ] {
            value["scores"][0]["useWritten"] = serde_json::json!(written);
            value["parts"][2]["transposition"]["interval"] =
                serde_json::json!({"staffDistance": staff_distance, "halfSteps": half_steps});
            let dl = cached_harmony_matches_fresh(&value, &config, &mut cache);
            for (id, expected) in [("m0/chord0", expected), ("m0/chord1", "  H#?!  ")] {
                let text: String = harmony_text_runs(&dl, id)
                    .iter()
                    .map(|(text, _)| *text)
                    .collect();
                assert_eq!(text, expected);
                assert_eq!(
                    dl.element_bboxes
                        .iter()
                        .filter(|bbox| bbox.element_id == id)
                        .count(),
                    1,
                    "secondary condensed source must have one canonical hit region"
                );
            }
        }
    }
}

#[test]
fn test_grand_staff_brace_spans_from_top_to_bottom() {
    // The brace glyph should be vertically aligned so it spans from the
    // top of staff 1 to the bottom of staff 2.
    let json = std::fs::read_to_string(
        std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../../mnx/fixtures/notation/grand-staff.mnx"),
    )
    .unwrap();
    let score = parse_mnx(&json).unwrap();
    let config = LayoutConfig::default();
    let sp = config.sp;
    let dl = layout_score(&score, 0, &config);

    // Find the brace glyph
    let brace = dl
        .commands
        .iter()
        .find_map(|c| {
            if let RenderCommand::DrawStretchedGlyph {
                y, size, codepoint, ..
            } = c
            {
                if is_brace_glyph(*codepoint) {
                    Some((*y, *size))
                } else {
                    None
                }
            } else {
                None
            }
        })
        .expect("Should have a brace glyph");
    let (brace_y, brace_font_size) = brace;

    // Compute expected system extents from config
    // Inter-staff gap is dynamic: 11sp (dynamics+multivoice), 9sp (either), 7sp (neither)
    // Ref: full_score.rs inter_staff_gap computation
    let has_dynamics = score.parts.iter().any(|p| {
        p.measures
            .iter()
            .any(|m| m.dynamics.as_ref().is_some_and(|d| !d.is_empty()))
    });
    let has_multi_voice = score
        .parts
        .iter()
        .any(|p| p.measures.iter().any(|m| m.sequences.len() > 1));
    let inter_staff_gap = if has_dynamics && has_multi_voice {
        11.0 * sp
    } else if has_dynamics || has_multi_voice {
        9.0 * sp
    } else {
        7.0 * sp
    };
    let staff_height = 4.0 * sp;
    let margin_top = config.margin_top * sp;
    let system_top = margin_top; // first staff top
    let system_bottom = margin_top + staff_height + inter_staff_gap + staff_height;

    // The brace y (baseline) should be at the bottom of the system
    // (since brace glyph origin is at its bottom, bBoxSW.y = 0)
    assert!(
        (brace_y - system_bottom).abs() < 1.0,
        "Brace y ({}) should be at system bottom ({})",
        brace_y,
        system_bottom
    );

    // The brace visual top should be at the top of the first staff.
    // Visual top = brace_y - BRACE_GLYPH_HEIGHT * brace_font_size / 4.0
    let visual_top = brace_y - smufl::BRACE_GLYPH_HEIGHT * brace_font_size / 4.0;
    assert!(
        (visual_top - system_top).abs() < 1.0,
        "Brace visual top ({}) should be at system top ({})",
        visual_top,
        system_top
    );
}

#[test]
fn test_grand_staff_brace_font_size_scaling() {
    // Verify the brace font size is calculated correctly from the glyph height
    let json = std::fs::read_to_string(
        std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../../mnx/fixtures/notation/grand-staff.mnx"),
    )
    .unwrap();
    let score = parse_mnx(&json).unwrap();
    let config = LayoutConfig::default();
    let sp = config.sp;
    let dl = layout_score(&score, 0, &config);

    let brace = dl
        .commands
        .iter()
        .find_map(|c| {
            if let RenderCommand::DrawStretchedGlyph {
                y, size, codepoint, ..
            } = c
            {
                if is_brace_glyph(*codepoint) {
                    Some((*y, *size))
                } else {
                    None
                }
            } else {
                None
            }
        })
        .expect("Should have a brace glyph");
    let (_, brace_font_size) = brace;

    // For 2 staves: height = 2 * 4sp + gap
    // Inter-staff gap is dynamic — match full_score.rs logic
    let has_dynamics = score.parts.iter().any(|p| {
        p.measures
            .iter()
            .any(|m| m.dynamics.as_ref().is_some_and(|d| !d.is_empty()))
    });
    let has_multi_voice = score
        .parts
        .iter()
        .any(|p| p.measures.iter().any(|m| m.sequences.len() > 1));
    let inter_staff_gap = if has_dynamics && has_multi_voice {
        11.0 * sp
    } else if has_dynamics || has_multi_voice {
        9.0 * sp
    } else {
        7.0 * sp
    };
    let staff_height = 4.0 * sp;
    let brace_height = 2.0 * staff_height + inter_staff_gap;
    let expected_font_size = 4.0 * brace_height / smufl::BRACE_GLYPH_HEIGHT;

    assert!(
        (brace_font_size - expected_font_size).abs() < 0.1,
        "Brace font size ({}) should match expected ({})",
        brace_font_size,
        expected_font_size
    );
}

#[test]
fn test_grand_staff_brace_does_not_overlap_staves() {
    let json = include_str!("../../../../../mnx/fixtures/notation/grand-staff.mnx");
    let score = parse_mnx(json).unwrap();
    let config = LayoutConfig {
        page_width: Some(800.0),
        page_margin_left: 0.0,
        page_margin_right: 0.0,
        ..LayoutConfig::default()
    };

    // layout_score for a grand staff part (staves >= 2) calls layout_grand_staff_score
    let dl = layout_score(&score, 0, &config);

    // Find the brace command
    let brace_cmd = dl.commands.iter().find(
        |c| matches!(c, RenderCommand::DrawStretchedGlyph { codepoint, .. } if is_brace_glyph(*codepoint)),
    );
    assert!(brace_cmd.is_some(), "Should have a brace glyph");

    if let Some(RenderCommand::DrawStretchedGlyph {
        x: brace_x,
        size: brace_font_size,
        scale_x,
        codepoint,
        ..
    }) = brace_cmd
    {
        let design_width = crate::layout::staff_brace::brace_design_width(*codepoint);
        let glyph_right_edge = brace_x + design_width * brace_font_size / 4.0 * scale_x;
        let sp = config.sp;
        let brace_margin = 2.0 * sp;
        // page_margin_left replaces config.margin_left in page mode
        let page_margin_l = if config.page_width.is_some() {
            config.page_margin_left * sp
        } else {
            config.margin_left * sp
        };
        let margin_left = page_margin_l + brace_margin;

        assert!(
            glyph_right_edge < margin_left,
            "Brace right edge ({:.2}) must be left of margin_left ({:.2})",
            glyph_right_edge,
            margin_left
        );
    }
}

#[test]
fn test_grand_staff_mmr_count_and_range_use_shared_vertical_lanes() {
    let json = r#"{
        "mnx": {"version": 1},
        "global": {"measures": [
            {"id": "m1", "time": {"count": 4, "unit": 4}},
            {"id": "m2"},
            {"id": "m3"}
        ]},
        "parts": [{"id": "harp", "name": "Harp", "staves": 2, "measures": [
            {"sequences": [
                {"staff": 1, "content": [], "fullMeasure": {"visualDuration": {"base": "whole"}}},
                {"staff": 2, "content": [], "fullMeasure": {"visualDuration": {"base": "whole"}}}
            ]},
            {"sequences": [
                {"staff": 1, "content": [], "fullMeasure": {"visualDuration": {"base": "whole"}}},
                {"staff": 2, "content": [], "fullMeasure": {"visualDuration": {"base": "whole"}}}
            ]},
            {"sequences": [
                {"staff": 1, "content": [], "fullMeasure": {"visualDuration": {"base": "whole"}}},
                {"staff": 2, "content": [], "fullMeasure": {"visualDuration": {"base": "whole"}}}
            ]}
        ]}],
        "layouts": [{"id": "harp-part", "content": [
            {"type": "group", "symbol": "brace", "content": [
                {"type": "staff", "sources": [{"part": "harp", "staff": 1}]},
                {"type": "staff", "sources": [{"part": "harp", "staff": 2}]}
            ]}
        ]}],
        "scores": [{"name": "Harp", "layout": "harp-part"}]
    }"#;
    let score = parse_mnx(json).unwrap();
    let config = LayoutConfig {
        multimeasure_rests: true,
        ..LayoutConfig::default()
    };
    let dl = layout_with_mnx_scores(&score, &config, 0);
    let mut staff_ys: Vec<f64> = dl
        .measure_bounds
        .iter()
        .filter(|bounds| bounds.index == 0)
        .map(|bounds| bounds.y)
        .collect();
    staff_ys.sort_by(f64::total_cmp);
    staff_ys.dedup_by(|left, right| (*left - *right).abs() < 0.01);
    let group_center = (staff_ys[0] + staff_ys[1] + 4.0 * config.sp) * 0.5;
    let count_ys: Vec<f64> = dl
        .commands
        .iter()
        .filter_map(|command| match command {
            RenderCommand::DrawGlyph { codepoint, y, .. }
                if *codepoint == smufl::time_sig_digit(3) =>
            {
                Some(*y)
            }
            _ => None,
        })
        .collect();
    assert_eq!(
        count_ys.len(),
        1,
        "grand staff must render one MMR count, found {count_ys:?} for staves {staff_ys:?}"
    );
    assert!(
        (count_ys[0] - group_center).abs() < 0.01,
        "MMR count should be vertically centered between staves"
    );
    let range_y = dl
        .commands
        .iter()
        .find_map(|command| match command {
            RenderCommand::DrawText { text, y, .. } if text == "1\u{2013}3" => Some(*y),
            _ => None,
        })
        .expect("MMR range label");
    assert!(
        range_y > staff_ys[1] + 4.0 * config.sp,
        "MMR range label should sit below the bottom staff"
    );
    let count_boxes: Vec<_> = dl
        .element_bboxes
        .iter()
        .filter(|bbox| bbox.element_id.ends_with("/mmrcount"))
        .collect();
    assert_eq!(
        count_boxes.len(),
        1,
        "MMR count must publish one shared bbox"
    );
    assert!(
        (count_boxes[0].bbox.y + count_boxes[0].bbox.height * 0.5 - group_center).abs() < 0.01,
        "MMR count bbox should follow the centered count"
    );
    let range_box = dl
        .element_bboxes
        .iter()
        .find(|bbox| bbox.element_id.ends_with("/mnum"))
        .expect("MMR range bbox");
    assert!(
        range_box.bbox.y > staff_ys[1] + 4.0 * config.sp,
        "MMR range bbox should follow the bottom-staff label"
    );
}

#[test]
fn test_grand_staff_repeat_numbers_and_dynamics_use_distinct_shared_lanes() {
    let json = r#"{
        "mnx": {"version": 1},
        "global": {"measures": [
            {"id": "m1", "number": 10, "time": {"count": 4, "unit": 4}},
            {"id": "m2"}
        ]},
        "parts": [{"name": "Harp", "staves": 2, "measures": [
            {"sequences": [
                {"staff": 1, "content": [{"id": "top", "duration": {"base": "whole"},
                    "notes": [{"pitch": {"step": "C", "octave": 5}}]}]},
                {"staff": 2, "content": [{"id": "bottom", "duration": {"base": "whole"},
                    "notes": [{"pitch": {"step": "C", "octave": 3}}]}]}
            ]},
            {
                "measureRepeat": {"number": 1, "displayNumber": "yes", "counter": {"count": 2}},
                "sequences": [{"staff": 1, "content": []}, {"staff": 2, "content": []}],
                "dynamics": [
                    {"id": "repeat-p", "type": "immediate", "value": "p", "staff": 2,
                     "placement": "between", "position": {"fraction": [0, 1]}},
                    {"id": "repeat-cresc", "type": "gradual", "staff": 2, "placement": "between",
                     "position": {"fraction": [0, 1]},
                     "end": {"measure": "m2", "position": {"fraction": [1, 1]}},
                     "wedgeType": "increasing", "visuallyContinues": "repeat-p"}
                ],
                "text": [
                    {"type": "expression", "text": [{"text": "cresc."}], "position": {"fraction": [1, 2]}}
                ]
            }
        ]}]
    }"#;
    let score = parse_mnx(json).unwrap();
    let config = LayoutConfig::default();
    let dl = layout_score(&score, 0, &config);
    let mut staff_ys: Vec<f64> = dl
        .measure_bounds
        .iter()
        .filter(|bounds| bounds.index == 1)
        .map(|bounds| bounds.y)
        .collect();
    staff_ys.sort_by(f64::total_cmp);
    staff_ys.dedup_by(|left, right| (*left - *right).abs() < 0.01);
    let group_center = (staff_ys[0] + staff_ys[1] + 4.0 * config.sp) * 0.5;

    let counter_ys: Vec<f64> = dl
        .commands
        .iter()
        .enumerate()
        .filter_map(|(index, command)| {
            let is_repeat = dl
                .element_ids
                .get(index)
                .and_then(Option::as_deref)
                .is_some_and(|id| id.ends_with("/measurerepeat"));
            match command {
                RenderCommand::DrawText { text, y, .. } if is_repeat && text == "2" => Some(*y),
                _ => None,
            }
        })
        .collect();
    assert_eq!(
        counter_ys.len(),
        1,
        "repeat counter should render only once"
    );
    assert!(
        counter_ys[0] < staff_ys[0],
        "repeat counter should remain above the top staff"
    );
    let span_number_ys: Vec<f64> = dl
        .commands
        .iter()
        .enumerate()
        .filter_map(|(index, command)| {
            let is_repeat = dl
                .element_ids
                .get(index)
                .and_then(Option::as_deref)
                .is_some_and(|id| id.ends_with("/measurerepeat"));
            match command {
                RenderCommand::DrawGlyph { codepoint, y, .. }
                    if is_repeat && *codepoint == smufl::time_sig_digit(1) =>
                {
                    Some(*y)
                }
                _ => None,
            }
        })
        .collect();
    assert_eq!(
        span_number_ys.len(),
        1,
        "repeat span numeral should render only once"
    );
    assert!(
        span_number_ys[0] < staff_ys[0],
        "repeat span numeral should remain above the top staff"
    );
    let bar_number_y = dl
        .commands
        .iter()
        .find_map(|command| match command {
            RenderCommand::DrawText { text, y, .. } if text == "10" => Some(*y),
            _ => None,
        })
        .expect("system bar number");
    assert!(
        bar_number_y > staff_ys[1] + 4.0 * config.sp,
        "bar number should sit below the bottom staff"
    );

    let dynamic_baseline = dl
        .commands
        .iter()
        .enumerate()
        .find_map(|(index, command)| {
            let is_dynamic = dl
                .element_ids
                .get(index)
                .and_then(Option::as_deref)
                .is_some_and(|id| id.ends_with("/dynrepeat-p"));
            match command {
                RenderCommand::DrawGlyph { y, .. } if is_dynamic => Some(*y),
                _ => None,
            }
        })
        .expect("repeat dynamic");
    let (_, dynamic_y, _, dynamic_height) = smufl::glyph_bbox(smufl::DYNAMIC_PIANO);
    let dynamic_ink_center = dynamic_baseline + (dynamic_y + dynamic_height * 0.5) * config.sp;
    assert!(
        (dynamic_ink_center - group_center).abs() < 0.01,
        "dynamic should be optically centered between staves"
    );
    let expression_baseline = dl
        .commands
        .iter()
        .find_map(|command| match command {
            RenderCommand::DrawText { text, y, .. } if text == "cresc." => Some(*y),
            _ => None,
        })
        .expect("repeat expression");
    let expression_center = expression_baseline
        - crate::layout::text_styles::lowercase_center_offset_from_baseline(
            crate::layout::text_styles::FontFamily::Serif,
            2.0 * config.sp,
        );
    assert!(
        (expression_center - group_center).abs() < 0.01,
        "expression text should be optically centered between staves"
    );

    let hairpin_center = dl
        .commands
        .iter()
        .enumerate()
        .find_map(|(index, command)| {
            let is_hairpin = dl
                .element_ids
                .get(index)
                .and_then(Option::as_deref)
                .is_some_and(|id| id.ends_with("/hairpinrepeat-cresc"));
            match command {
                RenderCommand::DrawLine { y1, .. } if is_hairpin => Some(*y1),
                _ => None,
            }
        })
        .expect("repeat hairpin");
    assert!(
        (hairpin_center - group_center).abs() < 0.01,
        "hairpin should be centered between staves"
    );
}

#[test]
fn test_brace_glyph_width_constant() {
    assert!((smufl::BRACE_GLYPH_WIDTH - 0.328).abs() < 0.001);
    #[allow(clippy::assertions_on_constants)]
    // sanity guard against future refactor accidentally zeroing the const.
    {
        assert!(smufl::BRACE_GLYPH_WIDTH > 0.0);
    }
}

#[test]
fn test_brace_stretches_without_thickening() {
    // A grand staff whose staves sit further apart than the spacing the brace
    // design assumes: the glyph has to reach further, but that distance belongs
    // to its height alone. A brace that grew wider with the gap would read as a
    // heavier stroke for a reason that has nothing to do with the music.
    let json = include_str!("../../../../../mnx/fixtures/notation/grand-staff.mnx");
    let score = parse_mnx(json).unwrap();
    let config = LayoutConfig::default();
    let sp = config.sp;
    let dl = layout_score(&score, 0, &config);

    let (size, scale_x, codepoint) = dl
        .commands
        .iter()
        .find_map(|c| match c {
            RenderCommand::DrawStretchedGlyph {
                size,
                scale_x,
                codepoint,
                ..
            } if is_brace_glyph(*codepoint) => Some((*size, *scale_x, *codepoint)),
            _ => None,
        })
        .expect("Should have a brace glyph");

    // Two staves take the default cut.
    assert_eq!(codepoint, smufl::BRACE);

    // The layout opens this pair wider than the nominal 7sp gap, so the brace is
    // narrowed to compensate rather than drawn proportionally.
    assert!(
        scale_x < 1.0,
        "Brace over wider-than-nominal staves should be narrowed, got scale_x = {scale_x}"
    );

    // The drawn width is the width the same brace would have at nominal spacing.
    let nominal_span = (2.0 * 4.0 + 7.0) * sp;
    let nominal_width = smufl::BRACE_GLYPH_WIDTH * nominal_span / smufl::BRACE_GLYPH_HEIGHT;
    let drawn_width = smufl::BRACE_GLYPH_WIDTH * size / 4.0 * scale_x;
    assert!(
        (drawn_width - nominal_width).abs() < 0.01,
        "Brace width ({drawn_width:.3}) should be frozen at its nominal-spacing width ({nominal_width:.3})"
    );

    // …while the height still spans the staves exactly.
    let drawn_height = smufl::BRACE_GLYPH_HEIGHT * size / 4.0;
    assert!(
        drawn_height > nominal_span,
        "Brace height ({drawn_height:.1}) should follow the wider span (> {nominal_span:.1})"
    );
}
