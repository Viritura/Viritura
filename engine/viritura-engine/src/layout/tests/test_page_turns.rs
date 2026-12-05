// Integration coverage for the opt-in auto page-turn pagination path.
//
// These tests drive real MNX fixtures through the full layout pipeline with
// `page_turns.enabled = true`, exercising the model-extraction and optimizer
// wiring end-to-end (not just the synthetic unit tests in the page_turn
// module). They assert the enabled path never panics and still produces a
// valid, non-empty DisplayList for every fixture.

use crate::layout::config::LayoutConfig;
use crate::layout::mnx_layout::layout_with_mnx_scores;
use crate::parse::parse_mnx;
use std::path::PathBuf;

#[test]
fn explicit_title_page_policy_replans_with_the_constraint() {
    use crate::layout::page_turn::{
        optimize_natural_part, MeasureInk, PageGeometry, PageTurnConfig, SystemHeights,
        TitlePagePolicy, TurnAnnotation, TurnQuality, TurnWindow,
    };

    let visible: Vec<_> = (0..12).collect();
    let baseline: Vec<_> = (0..4)
        .map(|system| (system * 3..system * 3 + 3).collect())
        .collect();
    let ink = [MeasureInk {
        core: 40.0,
        ..MeasureInk::default()
    }; 12];
    let geometry = PageGeometry {
        usable_height: 100.0,
        title_height: 40.0,
        inter_system_spacing: 0.0,
    };
    for (comfortable_boundary, automatic_title) in [(2, false), (5, true)] {
        let windows: Vec<_> = (0..11)
            .map(|boundary| {
                let comfortable = boundary == comfortable_boundary;
                TurnWindow {
                    boundary_index: boundary,
                    turn_seconds: if comfortable { 12.0 } else { 0.0 },
                    tail_seconds: if comfortable { 12.0 } else { 0.0 },
                    head_seconds: 0.0,
                    head_rest_measures: 0,
                    quality: if comfortable {
                        TurnQuality::Comfortable
                    } else {
                        TurnQuality::Impossible
                    },
                    structural: false,
                    fermata_blocked: false,
                    annotation: TurnAnnotation::None,
                }
            })
            .collect();
        let plan = |title_page| {
            optimize_natural_part(
                &[30.0; 12],
                &[],
                100.0,
                100.0,
                &baseline,
                &SystemHeights { ink: &ink, sp: 0.0 },
                &visible,
                12,
                &windows,
                &geometry,
                &PageTurnConfig {
                    title_page,
                    first_page_recto: Some(true),
                    allow_intentional_blanks: false,
                    ..PageTurnConfig::default()
                },
            )
            .expect("constrained plan")
        };
        let automatic = plan(TitlePagePolicy::Auto);
        let on = plan(TitlePagePolicy::Always);
        let off = plan(TitlePagePolicy::Never);
        assert_eq!(automatic.title_page, automatic_title);
        assert!(on.title_page);
        assert!(!off.title_page);
        assert_eq!(on.page_starts, vec![0, 2]);
        assert_eq!(off.page_starts[1], 1);
        assert_eq!(
            automatic,
            if automatic_title {
                on.clone()
            } else {
                off.clone()
            }
        );
        let opposite = if automatic_title { off } else { on };
        assert_ne!(
            opposite.page_starts, automatic.page_starts,
            "forcing the opposite title policy must recast pages, not just toggle a cover"
        );
    }
}

#[test]
fn pagination_debug_reports_rest_windows_and_preserves_engraving() {
    let played = serde_json::json!({
        "duration": {"base": "quarter"},
        "notes": [{"pitch": {"step": "C", "octave": 5}}]
    });
    let rest = serde_json::json!({"duration": {"base": "half"}});
    let measure = serde_json::json!({
        "sequences": [{"content": [played.clone(), played, rest]}]
    });
    let global: Vec<_> = (0..48)
        .map(|index| {
            if index == 0 {
                serde_json::json!({
                    "id": "m0", "time": {"count": 4, "unit": 4},
                    "tempos": [{"bpm": 120, "value": {"base": "quarter"}}]
                })
            } else {
                serde_json::json!({"id": format!("m{index}")})
            }
        })
        .collect();
    let score = parse_mnx(
        &serde_json::json!({
            "mnx": {"version": 1},
            "global": {"measures": global},
            "parts": [{"id": "p", "measures": vec![measure; 48]}],
            "layouts": [{"id": "l", "content": [{"type": "staff", "sources": [{"part": "p"}]}]}],
            "scores": [{"name": "Diagnostic part", "layout": "l"}]
        })
        .to_string(),
    )
    .expect("diagnostic fixture parses");
    for title in [
        crate::layout::page_turn::TitlePagePolicy::Never,
        crate::layout::page_turn::TitlePagePolicy::Always,
    ] {
        let mut config = LayoutConfig {
            sp: 10.0,
            page_width: Some(400.0),
            page_height: 50.0,
            page_margin_top: 5.0,
            page_margin_bottom: 5.0,
            page_margin_left: 3.0,
            page_margin_right: 3.0,
            ..LayoutConfig::default()
        };
        config.page_turns.enabled = true;
        config.page_turns.title_page = title;
        config.page_turns.allow_intentional_blanks = false;
        let plain = layout_with_mnx_scores(&score, &config, 0);
        assert!(plain.layout_debug.is_none());
        config.emit_layout_debug = true;
        let diagnostic = layout_with_mnx_scores(&score, &config, 0);
        assert_eq!(
            serde_json::to_value(&plain.commands).unwrap(),
            serde_json::to_value(&diagnostic.commands).unwrap(),
            "debug emission must not change engraving"
        );
        assert_eq!(
            serde_json::to_value(&plain.pages).unwrap(),
            serde_json::to_value(&diagnostic.pages).unwrap()
        );
        let info = diagnostic.layout_debug.unwrap();
        let pagination = info.pagination.expect("pagination diagnostics emitted");
        assert!(pagination.pages.len() > 1);
        assert_eq!(pagination.systems.len(), info.systems.len());
        assert!(pagination.pages.iter().all(|p| p.capacity > 0.0));
        for system in &pagination.systems {
            assert!(system.natural_width > 0.0 && system.available_width > 0.0);
            if system.last_measure == 47 {
                assert!(system.boundary.is_none());
                assert!(!system.page_break_after && !system.physical_turn_after);
                continue;
            }
            let boundary = system.boundary.as_ref().expect("non-final boundary");
            assert!((boundary.tail_seconds - 1.0).abs() < 1e-6);
            assert_eq!(boundary.head_seconds, 0.0);
            assert_eq!(boundary.quality, "tight");
            let page_index = info.systems[system.system_index].page_index;
            assert_eq!(
                system.physical_turn_after,
                system.page_break_after && page_index.is_multiple_of(2)
            );
        }
        if title == crate::layout::page_turn::TitlePagePolicy::Always {
            assert_eq!(pagination.pages[0].kind, "title");
            assert!(!pagination.pages[0].physical_turn_after);
        }
    }
}

#[test]
fn pagination_debug_rates_jump_crossings_by_playback() {
    let sound = serde_json::json!({
        "duration": {"base": "whole"},
        "notes": [{"pitch": {"step": "C", "octave": 5}}]
    });
    let short = serde_json::json!({
        "duration": {"base": "half"},
        "notes": [{"pitch": {"step": "C", "octave": 5}}]
    });
    let rest = serde_json::json!({"duration": {"base": "half"}, "rest": {}});
    let global: Vec<_> = (0..48)
        .map(|index| match index {
            0 => serde_json::json!({
                "time": {"count": 4, "unit": 4},
                "tempos": [{"bpm": 120, "value": {"base": "quarter"}}],
                "segno": {"location": {"fraction": [0, 1]}}
            }),
            35 => serde_json::json!({
                "jump": {"type": "segno", "location": {"fraction": [1, 1]}}
            }),
            _ => serde_json::json!({}),
        })
        .collect();
    let measures: Vec<_> = (0..48)
        .map(|index| {
            let content = if index == 0 || index == 35 {
                vec![sound.clone()]
            } else {
                vec![short.clone(), rest.clone()]
            };
            serde_json::json!({"sequences": [{"content": content}]})
        })
        .collect();
    let score = parse_mnx(
        &serde_json::json!({
            "mnx": {"version": 1},
            "global": {"measures": global},
            "parts": [{"id": "p", "measures": measures}],
            "layouts": [{"id": "l", "content": [{"type": "staff", "sources": [{"part": "p"}]}]}],
            "scores": [{"name": "Jump part", "layout": "l"}]
        })
        .to_string(),
    )
    .expect("fixture parses");
    let mut config = LayoutConfig {
        sp: 10.0,
        page_width: Some(400.0),
        page_height: 50.0,
        page_margin_top: 5.0,
        page_margin_bottom: 5.0,
        page_margin_left: 3.0,
        page_margin_right: 3.0,
        emit_layout_debug: true,
        ..LayoutConfig::default()
    };
    config.page_turns.enabled = true;
    let layout = layout_with_mnx_scores(&score, &config, 0);
    let debug = layout.layout_debug.unwrap().pagination.unwrap();
    let crossings: Vec<_> = debug
        .systems
        .iter()
        .filter(|system| system.last_measure > 0 && system.last_measure < 35)
        .collect();
    assert!(!crossings.is_empty());
    for system in crossings {
        let boundary = system.boundary.as_ref().unwrap();
        assert_eq!(boundary.quality, "impossible");
        assert!(boundary.structural);
    }
}

#[test]
#[ignore = "requires VIRITURA_PAGE_TURN_SCORE pointing to a local MNX score"]
fn local_score_page_turn_regression() {
    let path = std::env::var("VIRITURA_PAGE_TURN_SCORE").expect("local MNX path");
    let json = std::fs::read_to_string(path).expect("read local MNX");
    let mut raw: serde_json::Value = serde_json::from_str(&json).expect("MNX JSON");
    for definition in raw["scores"].as_array_mut().expect("score definitions") {
        if let Some(ext) = definition
            .get_mut("_x")
            .and_then(|ext| ext.get_mut("viritura"))
            .and_then(serde_json::Value::as_object_mut)
        {
            ext.remove("layoutBreaks");
        }
    }
    let score = parse_mnx(&raw.to_string()).expect("parse local MNX");
    let mut checked = 0;
    for index in 2..score.scores.len() {
        let definition = &raw["scores"][index];
        let setup = &definition["_x"]["viritura"]["pageSetup"];
        if setup["pageTurns"]["enabled"] != false {
            continue;
        }
        let spatium = setup["spatiumMm"].as_f64().unwrap_or(1.625);
        let mut config = LayoutConfig {
            sp: spatium * 12.0,
            page_width: Some(setup["width"].as_f64().unwrap_or(210.0) * 12.0),
            page_height: setup["height"].as_f64().unwrap_or(297.0) / spatium,
            page_margin_top: 15.0 / spatium,
            page_margin_bottom: 15.0 / spatium,
            page_margin_left: 15.0 / spatium,
            page_margin_right: 15.0 / spatium,
            ..LayoutConfig::default()
        };
        let greedy = layout_with_mnx_scores(&score, &config, index);
        config.page_turns.enabled = true;
        let planned = layout_with_mnx_scores(&score, &config, index);
        eprintln!(
            "{}: off {:?}, on {:?}",
            definition["name"],
            greedy
                .pages
                .iter()
                .map(|p| p.system_indices.len())
                .collect::<Vec<_>>(),
            planned
                .pages
                .iter()
                .map(|p| p.system_indices.len())
                .collect::<Vec<_>>(),
        );
        assert_eq!(system_count(&planned), system_count(&greedy));
        for page in planned
            .pages
            .iter()
            .take(planned.pages.len().saturating_sub(1))
        {
            assert_ne!(
                page.system_indices.len(),
                1,
                "{}: optimization stranded a system on page {}",
                definition["name"],
                page.page_number + 1
            );
        }
        checked += 1;
    }
    assert!(
        checked > 0,
        "score must contain parts with optimization disabled"
    );
}

fn scores_dir() -> PathBuf {
    let manifest = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    manifest
        .join("..")
        .join("..")
        .join("packages")
        .join("format")
        .join("fixtures")
        .join("mnx")
}

fn mnx_files() -> Vec<PathBuf> {
    let dir = scores_dir();
    let mut files: Vec<_> = std::fs::read_dir(&dir)
        .unwrap_or_else(|e| panic!("Cannot read scores dir {}: {e}", dir.display()))
        .filter_map(|entry| {
            let path = entry.ok()?.path();
            (path.extension().and_then(|e| e.to_str()) == Some("mnx")).then_some(path)
        })
        .collect();
    files.sort();
    files
}

/// With page turns enabled, every fixture must still lay out without panicking
/// and yield a non-empty DisplayList.
#[test]
fn page_turns_enabled_lays_out_all_fixtures() {
    let mut config = LayoutConfig {
        page_width: Some(800.0),
        ..LayoutConfig::default()
    };
    config.page_turns.enabled = true;

    let mut failures: Vec<String> = Vec::new();
    for path in mnx_files() {
        let file_name = path.file_name().unwrap().to_string_lossy().to_string();
        let json = std::fs::read_to_string(&path)
            .unwrap_or_else(|e| panic!("Cannot read {file_name}: {e}"));
        if matches!(
            file_name.as_str(),
            "multiple-layouts.mnx" | "organ-layout.mnx"
        ) {
            assert!(
                parse_mnx(&json).is_err(),
                "legacy layoutChanges must be rejected"
            );
            continue;
        }
        let score = match parse_mnx(&json) {
            Ok(s) => s,
            Err(e) => {
                failures.push(format!("{file_name}: parse failed: {e}"));
                continue;
            }
        };
        let score_count = if score.scores.is_empty() {
            1
        } else {
            score.scores.len()
        };
        for score_idx in 0..score_count {
            let dl = layout_with_mnx_scores(&score, &config, score_idx);
            if dl.commands.is_empty() {
                failures.push(format!(
                    "{file_name} (score {score_idx}): no render commands"
                ));
            }
            if dl.width <= 0.0 || dl.height <= 0.0 {
                failures.push(format!(
                    "{file_name} (score {score_idx}): non-positive dimensions"
                ));
            }
        }
    }

    assert!(
        failures.is_empty(),
        "{} page-turn failure(s):\n  {}",
        failures.len(),
        failures.join("\n  ")
    );
}

/// The enabled path must be a strict superset of the default packer's behavior:
/// since forced starts only ADD breaks (and the packer still breaks on
/// overflow), an enabled layout must never have FEWER pages than the disabled
/// one for the same score.
#[test]
fn page_turns_never_reduce_page_count() {
    let disabled = LayoutConfig {
        page_width: Some(800.0),
        ..LayoutConfig::default()
    };
    let mut enabled = disabled.clone();
    enabled.page_turns.enabled = true;

    for path in mnx_files() {
        let file_name = path.file_name().unwrap().to_string_lossy().to_string();
        let json = std::fs::read_to_string(&path).unwrap();
        let Ok(score) = parse_mnx(&json) else {
            continue;
        };
        let dl_off = layout_with_mnx_scores(&score, &disabled, 0);
        let dl_on = layout_with_mnx_scores(&score, &enabled, 0);
        assert!(
            dl_on.pages.len() >= dl_off.pages.len(),
            "{file_name}: enabled page count {} < disabled {}",
            dl_on.pages.len(),
            dl_off.pages.len()
        );
    }
}

/// Regression: a page that ENDS on a collapsed multimeasure rest, followed by
/// a page that opens with NOTES, must not emit a courtesy "N bars rest" hint
/// that counts the bars hidden inside that trailing MMR.
///
/// This is the end-to-end companion to
/// [`crate::layout::page_turn::tests`]'s unit coverage of
/// `system_measure_range`. The bug read the turn boundary at the *start*
/// measure of a system's last visible block; for a collapsed MMR that counted
/// the still-on-this-page interior rests (a 3-bar MMR at the foot produced a
/// bogus "⊢2⊣" even though the next page opened with notes).
///
/// The fixture has exactly one run of whole-bar rests (a single 3-bar MMR)
/// sandwiched between melody, so the only musically-correct nonzero hint is
/// `⊢3⊣` (a page OPENING with the whole MMR). Any emitted count of 1 or 2
/// means the boundary landed inside the MMR — the bug.
#[test]
fn page_turn_hint_never_counts_into_a_trailing_mmr() {
    fn quarter(step: &str) -> String {
        format!(
            "{{\"duration\":{{\"base\":\"quarter\"}},\"notes\":[{{\"pitch\":{{\"step\":\"{step}\",\"octave\":5}}}}]}}"
        )
    }

    fn melody() -> String {
        let c = [quarter("C"), quarter("D"), quarter("E"), quarter("F")].join(",");
        format!("{{\"sequences\":[{{\"content\":[{c}]}}]}}")
    }
    fn whole_rest() -> String {
        "{\"sequences\":[{\"content\":[{\"duration\":{\"base\":\"whole\"}}]}]}".to_string()
    }

    // 18 measures: melody[0..=6], 3-bar MMR[7..=9], melody[10..=17].
    let mmr_start = 7usize;
    let mmr_len = 3usize;
    let total = 18usize;
    let global: Vec<String> = (0..total)
        .map(|i| {
            if i == 0 {
                "{\"id\":\"m1\",\"time\":{\"count\":4,\"unit\":4},\"key\":{\"fifths\":0}}"
                    .to_string()
            } else {
                format!("{{\"id\":\"m{}\"}}", i + 1)
            }
        })
        .collect();

    let mut measures: Vec<String> = Vec::new();
    measures.push(format!(
        "{{\"clefs\":[{{\"clef\":{{\"sign\":\"G\",\"staffPosition\":-2}}}}],\"sequences\":[{{\"content\":[{}]}}]}}",
        [quarter("C"), quarter("D"), quarter("E"), quarter("F")].join(",")
    ));
    for i in 1..total {
        if (mmr_start..mmr_start + mmr_len).contains(&i) {
            measures.push(whole_rest());
        } else {
            measures.push(melody());
        }
    }

    let json = format!(
        "{{\"mnx\":{{\"version\":1}},\"global\":{{\"measures\":[{}]}},\"parts\":[{{\"id\":\"vn\",\"name\":\"Violin\",\"measures\":[{}]}}]}}",
        global.join(","),
        measures.join(",")
    );
    let score = parse_mnx(&json).expect("fixture parses");

    // Sweep page geometry so a variety of pagination boundaries are exercised;
    // the invariant must hold for every one of them.
    for &page_w in &[260.0_f64, 520.0, 900.0] {
        for &page_h in &[20.0_f64, 28.0, 34.0, 42.0, 55.0] {
            let mut config = LayoutConfig {
                page_width: Some(page_w),
                page_height: page_h,
                multimeasure_rests: true,
                ..LayoutConfig::default()
            };
            config.page_turns.enabled = true;

            let dl = layout_with_mnx_scores(&score, &config, 0);
            for cmd in &dl.commands {
                if let crate::render::RenderCommand::DrawText { text, .. } = cmd {
                    if let Some(rest) = text.strip_prefix('\u{22A2}') {
                        let digits: String =
                            rest.chars().take_while(|c| c.is_ascii_digit()).collect();
                        let n: usize = digits.parse().unwrap_or(0);
                        assert!(
                            n == 0 || n == mmr_len,
                            "page {page_w}x{page_h}: hint counted {n} bars, but the only rest \
                             run is a {mmr_len}-bar MMR — a count of 1 or 2 means the turn \
                             boundary landed inside the trailing MMR (the bug)"
                        );
                    }
                }
            }
        }
    }
}

fn system_count(dl: &crate::render::DisplayList) -> usize {
    dl.measure_bounds
        .iter()
        .map(|bound| bound.system_index)
        .max()
        .map_or(0, |index| index + 1)
}

/// Systems followed by a physical page turn, from the pagination diagnostics.
fn physical_turns(dl: &crate::render::DisplayList) -> Vec<&crate::render::PaginationSystemDebug> {
    dl.layout_debug
        .as_ref()
        .and_then(|info| info.pagination.as_ref())
        .expect("pagination diagnostics emitted")
        .systems
        .iter()
        .filter(|system| system.physical_turn_after)
        .collect()
}

fn turn_quality(system: &crate::render::PaginationSystemDebug) -> &str {
    system
        .boundary
        .as_ref()
        .map_or("none", |boundary| boundary.quality.as_str())
}

#[test]
fn page_turns_leave_full_scores_and_authored_pagination_unchanged() {
    fn assert_unchanged(json: &str, score_index: usize) {
        let score = parse_mnx(json).expect("fixture parses");
        let disabled = LayoutConfig {
            page_width: Some(800.0),
            ..LayoutConfig::default()
        };
        let mut enabled = disabled.clone();
        enabled.page_turns.enabled = true;
        let before = layout_with_mnx_scores(&score, &disabled, score_index);
        let after = layout_with_mnx_scores(&score, &enabled, score_index);

        assert_eq!(
            serde_json::to_value(after).expect("display list serializes"),
            serde_json::to_value(before).expect("display list serializes")
        );
    }

    assert_unchanged(
        include_str!("../../../../../packages/format/fixtures/mnx/parts.mnx"),
        0,
    );
    assert_unchanged(
        include_str!("../../../../../packages/format/fixtures/mnx/system-layouts.mnx"),
        0,
    );
}

#[test]
fn beethoven_flute_bassoons_and_violins_keep_dense_natural_casting() {
    let json = include_str!(
        "../../../../../packages/format/fixtures/mnx/beethoven-symphony-5-movement-1.mnx"
    );
    let score = parse_mnx(json).expect("Beethoven fixture parses");
    let sp = 1.625 * 12.0;
    let base = LayoutConfig {
        sp,
        page_width: Some(210.0 * 12.0),
        page_height: 297.0 / 1.625,
        page_margin_top: 15.0 / 1.625,
        page_margin_bottom: 15.0 / 1.625,
        page_margin_left: 15.0 / 1.625,
        page_margin_right: 15.0 / 1.625,
        ..LayoutConfig::default()
    };
    let mut planned_config = base.clone();
    planned_config.page_turns.enabled = true;
    planned_config.page_turns.allow_intentional_blanks = false;

    for score_index in [2, 8, 9, 15, 16] {
        let greedy = layout_with_mnx_scores(&score, &base, score_index);
        let planned = layout_with_mnx_scores(&score, &planned_config, score_index);
        assert_eq!(
            system_count(&planned),
            system_count(&greedy),
            "{} must retain its natural system count",
            score.scores[score_index].name.as_deref().unwrap_or("part")
        );
        assert!(planned.pages.iter().all(|page| {
            page.system_indices.is_empty()
                || page.system_indices.len() > 1
                || page.page_number + 1 == planned.pages.len()
        }));
    }

    // Flute 1 fits three dense music pages; its one turn needs no tight rest.
    let mut flute_config = planned_config.clone();
    flute_config.emit_layout_debug = true;
    let flute_layout = layout_with_mnx_scores(&score, &flute_config, 2);
    assert_eq!(
        flute_layout.pages.len(),
        3,
        "Flute 1 should fill three music pages"
    );
    let turns: Vec<_> = physical_turns(&flute_layout)
        .into_iter()
        .map(turn_quality)
        .collect();
    assert_eq!(turns, ["quick"], "Flute 1 should need one playable turn");
}
#[test]
fn beethoven_bassoon_one_keeps_mmr_before_page_break() {
    let score = parse_mnx(include_str!(
        "../../../../../packages/format/fixtures/mnx/beethoven-symphony-5-movement-1.mnx"
    ))
    .expect("fixture parses");
    let mut config = LayoutConfig {
        sp: 1.625 * 12.0,
        page_width: Some(210.0 * 12.0),
        page_height: 297.0 / 1.625,
        page_margin_top: 15.0 / 1.625,
        page_margin_bottom: 15.0 / 1.625,
        page_margin_left: 15.0 / 1.625,
        page_margin_right: 15.0 / 1.625,
        ..LayoutConfig::default()
    };
    config.page_turns.enabled = true;
    config.page_turns.allow_intentional_blanks = false;
    let layout = layout_with_mnx_scores(&score, &config, 8);
    let rest = score.scores[8]
        .multimeasure_rests
        .iter()
        .find(|rest| rest.duration == 10)
        .expect("Bassoon 1 has the target MMR");
    let rest_start = score
        .global
        .measures
        .iter()
        .position(|measure| measure.id.as_deref() == Some(rest.start.as_str()))
        .expect("MMR start is global");
    let after_rest = rest_start + rest.duration as usize;
    let rest_system = layout
        .measure_bounds
        .iter()
        .find(|bound| bound.index == rest_start)
        .map(|bound| bound.system_index)
        .expect("MMR has a visible measure bound");
    let after_rest_system = layout
        .measure_bounds
        .iter()
        .find(|bound| bound.index == after_rest)
        .map(|bound| bound.system_index)
        .expect("music after the MMR is visible");
    let rest_page = layout
        .pages
        .iter()
        .position(|page| page.system_indices.contains(&rest_system))
        .expect("MMR belongs to a page");
    assert_eq!(
        rest_page, 2,
        "the long Bassoon 1 rest should end printed page 3"
    );
    assert_eq!(
        layout.pages[rest_page].system_indices.last(),
        Some(&rest_system),
        "the MMR system must sit at the outgoing page foot"
    );
    assert_eq!(
        layout.pages[rest_page + 1].system_indices.first(),
        Some(&after_rest_system),
        "music after the MMR must begin the incoming page"
    );
}

#[test]
fn beethoven_oboe_two_leaves_sparse_space_on_final_page() {
    let score = parse_mnx(include_str!(
        "../../../../../packages/format/fixtures/mnx/beethoven-symphony-5-movement-1.mnx"
    ))
    .expect("fixture parses");
    let mut config = LayoutConfig {
        sp: 1.625 * 12.0,
        page_width: Some(210.0 * 12.0),
        page_height: 297.0 / 1.625,
        page_margin_top: 15.0 / 1.625,
        page_margin_bottom: 15.0 / 1.625,
        page_margin_left: 15.0 / 1.625,
        page_margin_right: 15.0 / 1.625,
        ..LayoutConfig::default()
    };
    config.page_turns.enabled = true;
    config.page_turns.allow_intentional_blanks = false;
    let layout = layout_with_mnx_scores(&score, &config, 5);
    let final_page = layout.pages.last().expect("Oboe 2 has pages");
    let penultimate = &layout.pages[layout.pages.len() - 2];
    assert!(
        penultimate.system_indices.len() > final_page.system_indices.len(),
        "Oboe 2 should leave the sparse space on its final page ({} vs {} systems)",
        penultimate.system_indices.len(),
        final_page.system_indices.len()
    );
}

#[test]
fn beethoven_dense_strings_turn_after_printed_mmrs() {
    let score = parse_mnx(include_str!(
        "../../../../../packages/format/fixtures/mnx/beethoven-symphony-5-movement-1.mnx"
    ))
    .expect("fixture parses");
    let measure_index = |id: &str| {
        score
            .global
            .measures
            .iter()
            .position(|measure| measure.id.as_deref() == Some(id))
            .expect("MMR start is global")
    };
    for score_index in [15, 16, 17] {
        let mut config = LayoutConfig {
            sp: 1.625 * 12.0,
            page_width: Some(210.0 * 12.0),
            page_height: 297.0 / 1.625,
            page_margin_top: 15.0 / 1.625,
            page_margin_bottom: 15.0 / 1.625,
            page_margin_left: 15.0 / 1.625,
            page_margin_right: 15.0 / 1.625,
            emit_layout_debug: true,
            ..LayoutConfig::default()
        };
        config.page_turns.enabled = true;
        config.page_turns.allow_intentional_blanks = false;
        let layout = layout_with_mnx_scores(&score, &config, score_index);
        let definition = &score.scores[score_index];
        let name = definition.name.as_deref().unwrap_or("string part");
        assert_eq!(
            layout.pages.len(),
            5,
            "{name} uses a title page plus four music pages"
        );
        assert!(
            layout.pages[0].system_indices.is_empty(),
            "{name} should use the title page so one turn serves both spreads"
        );
        let turns = physical_turns(&layout);
        assert_eq!(turns.len(), 1, "{name} should need a single physical turn");
        let turn = turns[0];
        assert_eq!(
            layout.pages[2].system_indices.last(),
            Some(&turn.system_index),
            "{name} turns after its first spread"
        );
        let printed_mmr_ends: Vec<_> = definition
            .multimeasure_rests
            .iter()
            .map(|rest| measure_index(&rest.start) + rest.duration as usize - 1)
            .collect();
        assert!(
            printed_mmr_ends.contains(&turn.last_measure),
            "{name}'s turn must follow a printed MMR, not measure {}",
            turn.last_measure + 1
        );
        assert!(
            layout.pages[1..4]
                .iter()
                .all(|page| page.system_indices.len() >= 10),
            "{name} should keep non-final music pages naturally dense"
        );
    }
}
#[test]
fn beethoven_every_part_keeps_acceptable_physical_turns() {
    let score = parse_mnx(include_str!(
        "../../../../../packages/format/fixtures/mnx/beethoven-symphony-5-movement-1.mnx"
    ))
    .expect("fixture parses");
    let sp = 1.625 * 12.0;
    let mut config = LayoutConfig {
        sp,
        page_width: Some(210.0 * 12.0),
        page_height: 297.0 / 1.625,
        page_margin_top: 15.0 / 1.625,
        page_margin_bottom: 15.0 / 1.625,
        page_margin_left: 15.0 / 1.625,
        page_margin_right: 15.0 / 1.625,
        ..LayoutConfig::default()
    };
    config.page_turns.enabled = true;
    config.page_turns.allow_intentional_blanks = false;

    let mut failures = Vec::new();
    for score_index in 2..score.scores.len() {
        let definition = &score.scores[score_index];
        let name = definition.name.as_deref().unwrap_or("unnamed part");
        let layout = layout_with_mnx_scores(&score, &config, score_index);
        let Some(warnings) = layout.page_turn_warnings.as_ref() else {
            failures.push(format!("{name}: page-turn planning did not run"));
            continue;
        };

        let mut visible: Vec<_> = layout
            .measure_bounds
            .iter()
            .map(|bound| bound.index)
            .collect();
        visible.sort_unstable();
        visible.dedup();
        let acceptable_mmr_boundaries: Vec<_> = visible
            .windows(2)
            .filter_map(|pair| (pair[1] >= pair[0] + 4).then_some(pair[1] - 1))
            .collect();
        for warning in warnings {
            let accepted_printed_mmr = matches!(warning.kind.as_str(), "tight" | "impossible")
                && acceptable_mmr_boundaries.contains(&warning.boundary_measure);
            if !accepted_printed_mmr {
                failures.push(format!(
                    "{name}: {} turn after measure {} ({:.2}s)",
                    warning.kind,
                    warning.boundary_measure + 1,
                    warning.turn_seconds
                ));
            }
        }
    }

    assert!(
        failures.is_empty(),
        "Beethoven part-turn regressions:\n  {}",
        failures.join("\n  ")
    );
}

#[test]
fn beethoven_cello_dense_turn_pages_remain_vertically_justified() {
    let json = include_str!(
        "../../../../../packages/format/fixtures/mnx/beethoven-symphony-5-movement-1.mnx"
    );
    let score = parse_mnx(json).expect("Beethoven fixture parses");
    let sp = 1.625 * 12.0;
    let mut config = LayoutConfig {
        sp,
        page_width: Some(210.0 * 12.0),
        page_height: 297.0 / 1.625,
        page_margin_top: 15.0 / 1.625,
        page_margin_bottom: 15.0 / 1.625,
        page_margin_left: 15.0 / 1.625,
        page_margin_right: 15.0 / 1.625,
        emit_layout_debug: true,
        ..LayoutConfig::default()
    };
    config.page_turns.enabled = true;
    config.page_turns.allow_intentional_blanks = false;

    let layout = layout_with_mnx_scores(&score, &config, 18);
    assert_eq!(
        layout.pages.len(),
        5,
        "Cello should use a title plus four music pages"
    );
    assert!(
        layout
            .pages
            .first()
            .is_some_and(|page| page.system_indices.is_empty()),
        "Cello should use the title page to shift turn parity"
    );
    let turns = physical_turns(&layout);
    assert_eq!(turns.len(), 1, "Cello should need a single physical turn");
    assert_eq!(
        layout.pages[2].system_indices.last(),
        Some(&turns[0].system_index),
        "Cello turns after its first spread"
    );
    assert!(
        matches!(turn_quality(turns[0]), "comfortable" | "quick"),
        "Cello's turn should follow a playable rest, got {}",
        turn_quality(turns[0])
    );
    assert!(
        layout
            .pages
            .iter()
            .skip(1)
            .all(|page| !page.system_indices.is_empty()),
        "all Cello music pages must contain systems"
    );
    let debug = layout.layout_debug.as_ref().expect("layout debug enabled");
    let usable = (config.page_height - config.page_margin_top - config.page_margin_bottom) * sp;

    for (page_index, page) in layout.pages.iter().enumerate() {
        if page_index + 1 == layout.pages.len() || page.system_indices.len() < 2 {
            continue;
        }
        let page_systems: Vec<_> = debug
            .systems
            .iter()
            .filter(|system| system.page_index == page_index)
            .collect();
        let first = page_systems.first().expect("music page has systems");
        let last = page_systems.last().expect("music page has systems");
        let final_fill = (last.bbox_bottom_y - first.bbox_top_y) / usable;
        if final_fill >= config.page_turns.min_fill_fraction {
            assert!(
                final_fill >= 0.97,
                "Cello page {page_index} is {final_fill:.3} full but does not reach the bottom margin"
            );
        }
    }
}

/// Beethoven 5, movement I is the production-scale regression for global part
/// casting. Clarinet 2 must avoid the apparently comfortable rest inside the
/// exposition: the repeat return crosses that cut with insufficient turn time.
#[test]
fn beethoven_clarinet_two_recasts_beyond_exposition_repeat() {
    let json = include_str!(
        "../../../../../packages/format/fixtures/mnx/beethoven-symphony-5-movement-1.mnx"
    );
    let score = parse_mnx(json).expect("Beethoven fixture parses");
    let score_index = 7;
    let definition = &score.scores[score_index];
    let long_mmr = definition
        .multimeasure_rests
        .iter()
        .find(|range| range.duration == 33)
        .expect("Clarinet 2 has the target 33-bar MMR");
    let mmr_start = score
        .global
        .measures
        .iter()
        .position(|measure| measure.id.as_deref() == Some(long_mmr.start.as_str()))
        .expect("MMR start is a global measure");

    // Match the editor's A4 part setup (Rastral 3, 1.625 mm spatium).
    let sp = 1.625 * 12.0;
    let mut config = LayoutConfig {
        sp,
        page_width: Some(210.0 * 12.0),
        page_height: 297.0 / 1.625,
        page_margin_top: 15.0 / 1.625,
        page_margin_bottom: 15.0 / 1.625,
        page_margin_left: 15.0 / 1.625,
        page_margin_right: 15.0 / 1.625,
        emit_layout_debug: true,
        ..LayoutConfig::default()
    };
    let greedy = layout_with_mnx_scores(&score, &config, score_index);
    config.page_turns.enabled = true;
    config.page_turns.allow_intentional_blanks = false;
    let windows = crate::layout::page_turn::analyze_turn_windows(
        &score.global.measures,
        &score.parts[5].measures,
        &config.page_turns,
    );
    assert_eq!(
        windows[81].quality,
        crate::layout::page_turn::TurnQuality::Tight
    );
    assert!(windows[81].turn_seconds < config.page_turns.min_acceptable_secs);
    assert!(windows[81].structural);
    let planned = layout_with_mnx_scores(&score, &config, score_index);

    assert_eq!(
        system_count(&planned),
        system_count(&greedy),
        "global alternatives must preserve the natural baseline system count"
    );
    let mmr_system = planned
        .measure_bounds
        .iter()
        .find(|bound| bound.index == mmr_start)
        .map(|bound| bound.system_index)
        .expect("collapsed MMR has a visible measure bound");
    assert!(
        mmr_system < 30,
        "the original system near 21 must not become a synthetic system {mmr_system}"
    );
    assert!(
        planned
            .pages
            .first()
            .is_some_and(|page| !page.system_indices.is_empty()),
        "Auto should omit a title page that cannot improve turn quality"
    );
    assert_eq!(
        planned.pages.len(),
        3,
        "Clarinet 2 should fill three music pages"
    );
    let turns = physical_turns(&planned);
    assert_eq!(turns.len(), 1);
    assert!(
        turns[0].last_measure >= 124,
        "the physical turn must follow the exposition repeat"
    );
    assert_eq!(
        turn_quality(turns[0]),
        "tight",
        "the limited rest after the exposition must not be mislabeled comfortable"
    );
    assert!(!turns[0].boundary.as_ref().unwrap().structural);
    let first_spread_counts = (
        planned.pages[1].system_indices.len(),
        planned.pages[2].system_indices.len(),
    );
    assert!(
        first_spread_counts.0.abs_diff(first_spread_counts.1) <= 1,
        "the first spread should balance its systems, got {first_spread_counts:?}"
    );

    let debug = planned.layout_debug.as_ref().expect("layout debug enabled");
    let usable = (config.page_height - config.page_margin_top - config.page_margin_bottom) * sp;
    for (page_index, page) in planned.pages.iter().enumerate() {
        if page_index + 1 == planned.pages.len() || page.system_indices.is_empty() {
            continue;
        }
        let page_systems: Vec<_> = debug
            .systems
            .iter()
            .filter(|system| system.page_index == page_index)
            .collect();
        let first = page_systems.first().expect("music page has systems");
        let last = page_systems.last().expect("music page has systems");
        let fill = (last.bbox_bottom_y - first.bbox_top_y) / usable;
        if fill < 0.65 {
            assert!(
                fill >= 0.5,
                "non-final music page {page_index} fill {fill:.3} is too sparse for a partial-page fallback"
            );
            assert!(
                page_systems.iter().all(|system| {
                    system
                        .inter_system_gap_to_next
                        .as_ref()
                        .is_none_or(|gap| !gap.justified)
                }),
                "sub-floor music page {page_index} must remain ragged rather than stretch its systems"
            );
        } else if fill < config.page_turns.min_fill_fraction {
            assert!(
                fill >= 0.98,
                "near-floor music page {page_index} fill {fill:.3} should still vertically justify"
            );
        }
    }
}

/// The joint natural-casting DP (`natural_geometry::run_joint_dp`) must pick
/// the same page/system membership every time for identical inputs. It once
/// stored DP layer states in a `HashMap`, whose iteration order is randomized
/// per process; tied-cost candidates then resolved arbitrarily, so the same
/// score could paginate differently across reloads. `StateKey` now derives
/// `Ord` and layers use a `BTreeMap` so tie-breaking is input-derived only.
#[test]
fn beethoven_flute_two_pagination_is_deterministic() {
    let json = include_str!(
        "../../../../../packages/format/fixtures/mnx/beethoven-symphony-5-movement-1.mnx"
    );
    let score = parse_mnx(json).expect("Beethoven fixture parses");
    let sp = 1.625 * 12.0;
    let mut config = LayoutConfig {
        sp,
        page_width: Some(210.0 * 12.0),
        page_height: 297.0 / 1.625,
        page_margin_top: 15.0 / 1.625,
        page_margin_bottom: 15.0 / 1.625,
        page_margin_left: 15.0 / 1.625,
        page_margin_right: 15.0 / 1.625,
        ..LayoutConfig::default()
    };
    config.page_turns.enabled = true;
    config.page_turns.allow_intentional_blanks = false;

    let score_index = 3; // Flute 2
    let first: Vec<Vec<usize>> = layout_with_mnx_scores(&score, &config, score_index)
        .pages
        .iter()
        .map(|page| page.system_indices.clone())
        .collect();
    for _ in 0..9 {
        let repeat: Vec<Vec<usize>> = layout_with_mnx_scores(&score, &config, score_index)
            .pages
            .iter()
            .map(|page| page.system_indices.clone())
            .collect();
        assert_eq!(
            repeat, first,
            "Flute 2 pagination must be identical across repeated runs of the same score"
        );
    }
}

#[test]
fn beethoven_flute_two_uses_viable_balanced_turn() {
    let score = parse_mnx(include_str!(
        "../../../../../packages/format/fixtures/mnx/beethoven-symphony-5-movement-1.mnx"
    ))
    .expect("fixture parses");
    let sp = 1.625 * 12.0;
    let mut config = LayoutConfig {
        sp,
        page_width: Some(210.0 * 12.0),
        page_height: 297.0 / 1.625,
        page_margin_top: 15.0 / 1.625,
        page_margin_bottom: 15.0 / 1.625,
        page_margin_left: 15.0 / 1.625,
        page_margin_right: 15.0 / 1.625,
        ..LayoutConfig::default()
    };
    config.page_turns.enabled = true;
    config.page_turns.allow_intentional_blanks = false;
    let layout = layout_with_mnx_scores(&score, &config, 3);
    let part_index = 1;
    let mut visible: Vec<_> = layout
        .measure_bounds
        .iter()
        .map(|bound| bound.index)
        .collect();
    visible.sort_unstable();
    visible.dedup();
    let windows = crate::layout::page_turn::analyze_turn_windows_for_visible_blocks(
        &score.global.measures,
        &score.parts[part_index].measures,
        &visible,
        &config.page_turns,
    );
    let rest = score.scores[3]
        .multimeasure_rests
        .iter()
        .find(|rest| rest.duration == 20)
        .expect("Flute 2 has the page-1 20-bar MMR");
    let rest_start = score
        .global
        .measures
        .iter()
        .position(|measure| measure.id.as_deref() == Some(rest.start.as_str()))
        .expect("MMR start is global");
    let rest_system = layout
        .measure_bounds
        .iter()
        .find(|bound| bound.index == rest_start)
        .map(|bound| bound.system_index)
        .expect("MMR has a visible bound");
    assert_eq!(
        layout.pages.len(),
        3,
        "Flute 2 should use three music pages"
    );
    assert!(
        layout
            .pages
            .first()
            .is_some_and(|page| !page.system_indices.is_empty()),
        "Flute 2 should not use a dedicated title page"
    );
    let outgoing = &layout.pages[0];
    assert_eq!(
        outgoing.system_indices.last(),
        Some(&rest_system),
        "Flute 2 must turn at the best-fitting MMR after page 1"
    );
    assert_eq!(
        layout.pages[1].system_indices.first(),
        Some(&(rest_system + 1)),
        "music after the long MMR must begin the incoming page"
    );
    let boundary = rest_start + rest.duration as usize - 1;
    let window = &windows[boundary];
    assert!(
        matches!(
            window.quality,
            crate::layout::page_turn::TurnQuality::Comfortable
                | crate::layout::page_turn::TurnQuality::Vs
        ),
        "Flute 2 must use a viable physical turn, got {:?}",
        window.quality
    );
    assert!(
        window.turn_seconds >= config.page_turns.min_acceptable_secs,
        "Flute 2 turn {:.2}s is below the configured threshold",
        window.turn_seconds
    );
    assert!(
        layout.pages[1].system_indices.len() > layout.pages[2].system_indices.len(),
        "Flute 2 should flow the remaining music naturally, leaving the final page sparse"
    );
}
