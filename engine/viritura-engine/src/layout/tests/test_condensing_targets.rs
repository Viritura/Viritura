// Condensing targets: the engine's condensed staff compared with the
// hand-written target staff of each worked example in
// docs/spec/condensing-and-doubling.md (sources in mnx/fixtures/condensing/).
// Fixtures also hold a hand-written `wrong` or `alternative` part, shown in the
// spec only; alternatives become targets once their house-style option exists.
//
// Each fixture holds two player parts, a hand-written `intended` part, and a
// `condensed` layout that puts the players on one staff. The comparison
// engraves the intended part alone and the condensed layout, then compares
// per measure: glyphs (noteheads, rests, dots, accidentals, clefs) and stems
// by staff position, grouped into rhythmic columns, plus the label text.

use crate::layout::config::LayoutConfig;
use crate::layout::layout_with_mnx_scores;
use crate::parse::parse_mnx;
use crate::render::*;
use serde_json::{json, Value};

const EXAMPLES: [(&str, &str); 25] = [
    (
        "unison",
        include_str!("../../../../../mnx/fixtures/condensing/unison.mnx"),
    ),
    (
        "shared-stem",
        include_str!("../../../../../mnx/fixtures/condensing/shared-stem.mnx"),
    ),
    (
        "split-stems",
        include_str!("../../../../../mnx/fixtures/condensing/split-stems.mnx"),
    ),
    (
        "crossing",
        include_str!("../../../../../mnx/fixtures/condensing/crossing.mnx"),
    ),
    (
        "short-figure",
        include_str!("../../../../../mnx/fixtures/condensing/short-figure.mnx"),
    ),
    (
        "cadence-split",
        include_str!("../../../../../mnx/fixtures/condensing/cadence-split.mnx"),
    ),
    (
        "brief-rest",
        include_str!("../../../../../mnx/fixtures/condensing/brief-rest.mnx"),
    ),
    (
        "solo-entry",
        include_str!("../../../../../mnx/fixtures/condensing/solo-entry.mnx"),
    ),
    (
        "top-clef",
        include_str!("../../../../../mnx/fixtures/condensing/top-clef.mnx"),
    ),
    (
        "passing-chord",
        include_str!("../../../../../mnx/fixtures/condensing/passing-chord.mnx"),
    ),
    (
        "rhythmic-blip",
        include_str!("../../../../../mnx/fixtures/condensing/rhythmic-blip.mnx"),
    ),
    (
        "overlapping-handoff",
        include_str!("../../../../../mnx/fixtures/condensing/overlapping-handoff.mnx"),
    ),
    (
        "rhythm-flips",
        include_str!("../../../../../mnx/fixtures/condensing/rhythm-flips.mnx"),
    ),
    (
        "solo-gap",
        include_str!("../../../../../mnx/fixtures/condensing/solo-gap.mnx"),
    ),
    (
        "doubling-shared",
        include_str!("../../../../../mnx/fixtures/condensing/doubling-shared.mnx"),
    ),
    (
        "doubling-joins-group",
        include_str!("../../../../../mnx/fixtures/condensing/doubling-joins-group.mnx"),
    ),
    (
        "double-stop-divisi",
        include_str!("../../../../../mnx/fixtures/condensing/double-stop-divisi.mnx"),
    ),
    (
        "three-players",
        include_str!("../../../../../mnx/fixtures/condensing/three-players.mnx"),
    ),
    (
        "vocal-duet",
        include_str!("../../../../../mnx/fixtures/condensing/vocal-duet.mnx"),
    ),
    (
        "soloist-joins-chorus",
        include_str!("../../../../../mnx/fixtures/condensing/soloist-joins-chorus.mnx"),
    ),
    (
        "flute-piccolo",
        include_str!("../../../../../mnx/fixtures/condensing/flute-piccolo.mnx"),
    ),
    (
        "bassoons-contrabassoon",
        include_str!("../../../../../mnx/fixtures/condensing/bassoons-contrabassoon.mnx"),
    ),
    (
        "cellos-basses",
        include_str!("../../../../../mnx/fixtures/condensing/cellos-basses.mnx"),
    ),
    (
        "passing-chords",
        include_str!("../../../../../mnx/fixtures/condensing/passing-chords.mnx"),
    ),
    (
        "crossing-whole-notes",
        include_str!("../../../../../mnx/fixtures/condensing/crossing-whole-notes.mnx"),
    ),
];

/// Examples whose engine output already matches the hand-written target.
/// This is a ratchet: when the segment solver (spec §8a) makes another example
/// match, add it here; an example that stops matching fails the test.
const MATCHING: &[&str] = &[
    "unison",
    "shared-stem",
    "split-stems",
    "crossing",
    "brief-rest",
    "solo-entry",
    "overlapping-handoff",
    "rhythm-flips",
    "solo-gap",
];

#[derive(Debug, PartialEq)]
enum Ink {
    Glyph(u32, i32),
    Stem(i32, i32),
}

#[derive(Debug, PartialEq)]
struct MeasureInk {
    columns: Vec<Vec<Ink>>,
    labels: Vec<String>,
}

fn config() -> LayoutConfig {
    LayoutConfig {
        page_width: Some(2000.0),
        ..LayoutConfig::default()
    }
}

/// The fixture with a single score: the hand-written target staff alone, or
/// the players condensed by the engine. A fixture whose target changes staff
/// count between systems authors its own `Target` score.
fn view(fixture: &str, target: bool) -> Value {
    let mut document: Value = serde_json::from_str(fixture).unwrap();
    let scores = document["scores"].as_array().unwrap();
    let condensed = scores
        .iter()
        .find(|score| score["layout"] == "condensed")
        .unwrap()
        .clone();
    let authored_target = scores
        .iter()
        .find(|score| score["name"] == "Target")
        .cloned();
    if let (true, Some(score)) = (target, authored_target) {
        document["scores"] = json!([score]);
    } else if target {
        let label = document["layouts"]
            .as_array()
            .unwrap()
            .iter()
            .find(|layout| layout["id"] == "condensed")
            .unwrap()["content"][0]["label"]
            .clone();
        document["layouts"].as_array_mut().unwrap().push(json!({
            "id": "target",
            "content": [{ "type": "staff", "label": label, "sources": [{ "part": "intended" }] }],
        }));
        let mut score = condensed;
        score["name"] = json!("Target");
        score["layout"] = json!("target");
        document["scores"] = json!([score]);
    } else {
        document["scores"] = json!([condensed]);
    }
    document
}

fn engrave(document: &Value) -> Vec<MeasureInk> {
    let score = parse_mnx(&document.to_string()).unwrap();
    let config = config();
    let display = layout_with_mnx_scores(&score, &config, 0);
    let stem_width = config.stem_width * config.sp;
    let bounds = &display.measure_bounds;
    // Measures on different systems share x ranges, so take the measure whose
    // staff is vertically nearest among those spanning x.
    let measure_at = |x: f64, y: f64| {
        bounds
            .iter()
            .enumerate()
            .filter(|(_, b)| x >= b.x && x < b.x + b.width)
            .min_by(|(_, a), (_, b)| {
                let distance = |m: &MeasureBounds| (y - (m.y + m.height / 2.0)).abs();
                distance(a).total_cmp(&distance(b))
            })
            .map(|(index, _)| index)
    };
    let staff_label = document["layouts"][0]["content"][0]["label"]
        .as_str()
        .unwrap_or_default();
    let half_spaces = |measure: usize, y: f64| {
        let b = &bounds[measure];
        ((y - b.y) / (b.height / 8.0)).round() as i32
    };

    let mut items: Vec<Vec<(f64, Ink)>> = bounds.iter().map(|_| Vec::new()).collect();
    let mut labels: Vec<Vec<String>> = bounds.iter().map(|_| Vec::new()).collect();
    for command in &display.commands {
        match command {
            RenderCommand::DrawGlyph {
                x, y, codepoint, ..
            } => {
                if let Some(m) = measure_at(*x, *y) {
                    items[m].push((*x, Ink::Glyph(*codepoint, half_spaces(m, *y))));
                }
            }
            RenderCommand::DrawLine {
                x1,
                x2,
                y1,
                y2,
                width,
                ..
            } if (x1 - x2).abs() < 0.01
                && (y1 - y2).abs() > 1.0
                && (width - stem_width).abs() < 0.01 =>
            {
                if let Some(m) = measure_at(*x1, (y1 + y2) / 2.0) {
                    let (top, bottom) = (y1.min(*y2), y1.max(*y2));
                    let b = &bounds[m];
                    // Barlines span exactly the staff.
                    if (top - b.y).abs() < 0.01 && (bottom - b.y - b.height).abs() < 0.01 {
                        continue;
                    }
                    items[m].push((*x1, Ink::Stem(half_spaces(m, top), half_spaces(m, bottom))));
                }
            }
            RenderCommand::DrawText { x, y, text, .. } => {
                // Staff names and measure numbers are not condensing labels.
                let is_label = text != staff_label && !text.chars().all(|c| c.is_ascii_digit());
                if let (true, Some(m)) = (is_label, measure_at(*x, *y)) {
                    labels[m].push(text.clone());
                }
            }
            _ => {}
        }
    }

    // Group ink into rhythmic columns: a gap wider than 1.5 staff spaces
    // starts a new column, so a notehead keeps its stem and displaced second.
    let column_gap = 1.5 * config.sp;
    items
        .into_iter()
        .zip(labels)
        .map(|(mut ink, labels)| {
            ink.sort_by(|a, b| a.0.total_cmp(&b.0));
            let mut columns: Vec<Vec<Ink>> = Vec::new();
            let mut last_x = f64::NEG_INFINITY;
            for (x, item) in ink {
                if x - last_x > column_gap || columns.is_empty() {
                    columns.push(Vec::new());
                }
                columns.last_mut().unwrap().push(item);
                last_x = x;
            }
            for column in &mut columns {
                column.sort_by_key(|item| match item {
                    Ink::Glyph(codepoint, y) => (0, *codepoint as i64, *y as i64),
                    Ink::Stem(top, bottom) => (1, *top as i64, *bottom as i64),
                });
            }
            MeasureInk { columns, labels }
        })
        .collect()
}

#[test]
fn condensing_targets_match_engine_output_where_the_engine_is_ready() {
    let mut matching = Vec::new();
    for (name, fixture) in EXAMPLES {
        let target = engrave(&view(fixture, true));
        let engine = engrave(&view(fixture, false));
        assert!(
            target.iter().any(|m| !m.columns.is_empty()),
            "{name}: target engraved no ink"
        );
        if target == engine {
            matching.push(name);
            continue;
        }
        for (index, (want, got)) in target.iter().zip(&engine).enumerate() {
            if want.labels != got.labels {
                eprintln!(
                    "{name} m{index}: labels: target {:?}, engine {:?}",
                    want.labels, got.labels
                );
            }
            if want.columns != got.columns {
                eprintln!(
                    "{name} m{index}: ink: target {:?}\n{name} m{index}: ink: engine {:?}",
                    want.columns, got.columns
                );
            }
        }
    }
    eprintln!("matching targets: {matching:?}");
    assert_eq!(matching, MATCHING);
}
