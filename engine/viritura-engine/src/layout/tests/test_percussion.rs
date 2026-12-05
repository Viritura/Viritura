// Percussion (drum kit) layout/render tests.

use super::test_helpers::{is_beam_polygon, is_flag_glyph};
use crate::layout::config::LayoutConfig;
use crate::layout::layout_score;
use crate::layout::mnx_layout::layout_with_mnx_scores;
use crate::parse::parse_mnx;
use crate::render::smufl::smufl;
use crate::render::*;

const DRUM_KIT_MNX: &str = r#"{
    "mnx": {"version": 1},
    "global": {
        "measures": [{"time": {"count": 4, "unit": 4}}],
        "sounds": {
            "snd-kick":  {"midiNumber": 35, "name": "Bass Drum"},
            "snd-snare": {"midiNumber": 38, "name": "Snare"}
        }
    },
    "parts": [{
        "id": "p1",
        "name": "Drums",
        "kit": {
            "kick":  {"name": "Kick",  "sound": "snd-kick",  "staffPosition": -4},
            "snare": {"name": "Snare", "sound": "snd-snare", "staffPosition": 0,
                      "notehead": {"shape": "x"}}
        },
        "measures": [{
            "clefs": [{"clef": {"sign": "P", "staffPosition": 0}}],
            "sequences": [{"content": [
                {"duration": {"base": "quarter"}, "kitNotes": [{"kitComponent": "kick"}]},
                {"duration": {"base": "quarter"}, "kitNotes": [{"kitComponent": "snare"}]},
                {"duration": {"base": "quarter"}, "kitNotes": [{"kitComponent": "kick"}]},
                {"duration": {"base": "quarter"}, "kitNotes": [{"kitComponent": "snare"}]}
            ]}]
        }]
    }]
}"#;

fn glyph_codepoints(dl: &DisplayList) -> Vec<u32> {
    dl.commands
        .iter()
        .filter_map(|c| match c {
            RenderCommand::DrawGlyph { codepoint, .. } => Some(*codepoint),
            _ => None,
        })
        .collect()
}

#[test]
fn test_percussion_clef_renders() {
    let score = parse_mnx(DRUM_KIT_MNX).unwrap();
    let dl = layout_score(&score, 0, &LayoutConfig::default());
    let cps = glyph_codepoints(&dl);
    assert!(
        cps.contains(&smufl::UNPITCHED_PERCUSSION_CLEF_1),
        "Expected unpitchedPercussionClef1 (0x{:X}) in render commands",
        smufl::UNPITCHED_PERCUSSION_CLEF_1
    );
}

/// A native percussion clef combined with a single-line `staffConfig` (the
/// conventional notation for a single unpitched instrument, e.g. a hi-hat or
/// bass-drum part) must render both the percussion clef glyph and exactly one
/// staff line together.
#[test]
fn test_percussion_clef_on_single_line_staff_renders() {
    const SINGLE_LINE_DRUM_MNX: &str = r#"{
        "mnx": {"version": 1},
        "global": {
            "measures": [{"time": {"count": 4, "unit": 4}}],
            "sounds": {"snd-kick": {"midiNumber": 35, "name": "Bass Drum"}}
        },
        "parts": [{
            "id": "p1",
            "name": "Bass Drum",
            "kit": {"kick": {"name": "Kick", "sound": "snd-kick", "staffPosition": 0}},
            "measures": [{
                "clefs": [{"clef": {"sign": "P", "staffPosition": 0}}],
                "staffConfigs": [{"config": {"lines": 1}}],
                "sequences": [{"content": [
                    {"duration": {"base": "quarter"}, "kitNotes": [{"kitComponent": "kick"}]},
                    {"duration": {"base": "quarter"}, "kitNotes": [{"kitComponent": "kick"}]},
                    {"duration": {"base": "quarter"}, "kitNotes": [{"kitComponent": "kick"}]},
                    {"duration": {"base": "quarter"}, "kitNotes": [{"kitComponent": "kick"}]}
                ]}]
            }]
        }]
    }"#;

    let config = LayoutConfig::default();
    let score = parse_mnx(SINGLE_LINE_DRUM_MNX).unwrap();
    let dl = layout_score(&score, 0, &config);

    let cps = glyph_codepoints(&dl);
    assert!(
        cps.contains(&smufl::UNPITCHED_PERCUSSION_CLEF_1),
        "Expected unpitchedPercussionClef1 (0x{:X}) in render commands",
        smufl::UNPITCHED_PERCUSSION_CLEF_1
    );

    let expected_width = config.staff_line_width * config.sp;
    let staff_line_count = dl
        .commands
        .iter()
        .filter(|command| match command {
            RenderCommand::DrawLine {
                y1, y2, width, x2, ..
            } => {
                let x1 = match command {
                    RenderCommand::DrawLine { x1, .. } => *x1,
                    _ => unreachable!(),
                };
                (y1 - y2).abs() < 0.001 && (*width - expected_width).abs() < 0.001 && *x2 > x1
            }
            _ => false,
        })
        .count();
    assert_eq!(staff_line_count, 1, "expected exactly one staff line");
}

#[test]
fn test_kit_note_x_notehead_renders() {
    let score = parse_mnx(DRUM_KIT_MNX).unwrap();
    let dl = layout_score(&score, 0, &LayoutConfig::default());
    let cps = glyph_codepoints(&dl);
    // Snare uses notehead "x" → noteheadXBlack for quarter notes
    assert!(
        cps.contains(&smufl::NOTEHEAD_X_BLACK),
        "Expected noteheadXBlack for snare quarter-note kit-notes; got codepoints: {:?}",
        cps
    );
}

#[test]
fn test_kit_note_default_notehead_renders() {
    let score = parse_mnx(DRUM_KIT_MNX).unwrap();
    let dl = layout_score(&score, 0, &LayoutConfig::default());
    let cps = glyph_codepoints(&dl);
    // Kick has no notehead override → noteheadBlack for quarter notes
    assert!(
        cps.contains(&smufl::NOTEHEAD_BLACK),
        "Expected noteheadBlack for kick quarter-note kit-notes"
    );
}

#[test]
fn test_kit_notes_no_accidentals() {
    let score = parse_mnx(DRUM_KIT_MNX).unwrap();
    let dl = layout_score(&score, 0, &LayoutConfig::default());
    let cps = glyph_codepoints(&dl);
    // Kit-notes carry placeholder C4 internally; the renderer must not emit
    // any accidental glyphs for them.
    let acc_codepoints = [
        smufl::ACCIDENTAL_FLAT,
        smufl::ACCIDENTAL_NATURAL,
        smufl::ACCIDENTAL_SHARP,
        smufl::ACCIDENTAL_DOUBLE_FLAT,
        smufl::ACCIDENTAL_DOUBLE_SHARP,
    ];
    for cp in cps {
        assert!(
            !acc_codepoints.contains(&cp),
            "Unexpected accidental glyph 0x{:X} rendered for kit-notes",
            cp
        );
    }
}

#[test]
fn test_shaped_notehead_glyph_selector() {
    use crate::model::kit::NoteheadShape;
    use crate::model::NoteValueBase::*;

    assert_eq!(
        smufl::shaped_notehead_glyph(None, &Quarter),
        smufl::NOTEHEAD_BLACK
    );
    assert_eq!(
        smufl::shaped_notehead_glyph(Some(&NoteheadShape::Normal), &Half),
        smufl::NOTEHEAD_HALF
    );
    assert_eq!(
        smufl::shaped_notehead_glyph(Some(&NoteheadShape::X), &Quarter),
        smufl::NOTEHEAD_X_BLACK
    );
    assert_eq!(
        smufl::shaped_notehead_glyph(Some(&NoteheadShape::X), &Whole),
        smufl::NOTEHEAD_X_WHOLE
    );
    assert_eq!(
        smufl::shaped_notehead_glyph(Some(&NoteheadShape::Diamond), &Half),
        smufl::NOTEHEAD_DIAMOND_HALF
    );
    assert_eq!(
        smufl::shaped_notehead_glyph(Some(&NoteheadShape::CircleX), &Quarter),
        smufl::NOTEHEAD_CIRCLE_X
    );
    assert_eq!(
        smufl::shaped_notehead_glyph(Some(&NoteheadShape::Slash), &Quarter),
        smufl::NOTEHEAD_SLASH_BLACK
    );
    assert_eq!(
        smufl::shaped_notehead_glyph(Some(&NoteheadShape::TriangleUp), &Quarter),
        smufl::NOTEHEAD_TRIANGLE_UP_BLACK
    );
    assert_eq!(
        smufl::shaped_notehead_glyph(Some(&NoteheadShape::TriangleDown), &Quarter),
        smufl::NOTEHEAD_TRIANGLE_DOWN_BLACK
    );
}

#[test]
fn test_kit_notes_render_at_distinct_staff_positions() {
    // Kick is staffPosition=-4 (below staff), snare is 0 (middle line).
    // The renderer must produce visibly different Y-coordinates for the two
    // noteheads — if both render at the same Y, kit lookup is broken.
    let score = parse_mnx(DRUM_KIT_MNX).unwrap();
    let dl = layout_score(&score, 0, &LayoutConfig::default());

    // Collect notehead glyph Y-positions (kick = noteheadBlack, snare = noteheadXBlack).
    let mut kick_ys: Vec<f64> = Vec::new();
    let mut snare_ys: Vec<f64> = Vec::new();
    for cmd in &dl.commands {
        if let RenderCommand::DrawGlyph { codepoint, y, .. } = cmd {
            if *codepoint == smufl::NOTEHEAD_BLACK {
                kick_ys.push(*y);
            } else if *codepoint == smufl::NOTEHEAD_X_BLACK {
                snare_ys.push(*y);
            }
        }
    }
    assert!(!kick_ys.is_empty(), "no kick noteheads found");
    assert!(!snare_ys.is_empty(), "no snare noteheads found");
    let kick_y = kick_ys[0];
    let snare_y = snare_ys[0];
    assert!(
        (kick_y - snare_y).abs() > 1.0,
        "kick and snare noteheads collapsed to same Y (kick={}, snare={}) — kit staffPosition not honored",
        kick_y,
        snare_y
    );
    // Kick (staffPosition=-4, below staff) should render BELOW snare (staffPosition=0).
    // Canvas Y grows downward, so kick_y > snare_y.
    assert!(
        kick_y > snare_y,
        "kick (staffPosition=-4) should render below snare (staffPosition=0): kick_y={}, snare_y={}",
        kick_y,
        snare_y
    );
}

// Drum-kit MNX with layouts + scores — exercises layout_with_mnx_scores, the
// path the editor uses for the full-score view. Regression test for the bug
// where build_virtual_part_measure dropped the part's kit, causing all
// kit-notes to render at staff_position=0.
const DRUM_KIT_MNX_WITH_LAYOUT: &str = r#"{
    "mnx": {"version": 1},
    "global": {
        "measures": [{"time": {"count": 4, "unit": 4}}],
        "sounds": {
            "snd-kick":  {"midiNumber": 35, "name": "Bass Drum"},
            "snd-snare": {"midiNumber": 38, "name": "Snare"}
        }
    },
    "parts": [{
        "id": "p1",
        "name": "Drums",
        "kit": {
            "kick":  {"name": "Kick",  "sound": "snd-kick",  "staffPosition": -4},
            "snare": {"name": "Snare", "sound": "snd-snare", "staffPosition": 0}
        },
        "measures": [{
            "clefs": [{"clef": {"sign": "P", "staffPosition": 0}}],
            "sequences": [{"content": [
                {"duration": {"base": "quarter"}, "kitNotes": [{"kitComponent": "kick"}]},
                {"duration": {"base": "quarter"}, "kitNotes": [{"kitComponent": "snare"}]},
                {"duration": {"base": "quarter"}, "kitNotes": [{"kitComponent": "kick"}]},
                {"duration": {"base": "quarter"}, "kitNotes": [{"kitComponent": "snare"}]}
            ]}]
        }]
    }],
    "layouts": [{"id": "L1", "content": [{"type": "staff", "sources": [{"part": "p1"}]}]}],
    "scores": [{"name": "Full Score", "layout": "L1"}]
}"#;

#[test]
fn test_kit_notes_distinct_positions_via_layout_with_mnx_scores() {
    // This is the code path used by the editor's full-score view. Before the
    // fix, build_virtual_part_measure constructed ResolvedMeasure with
    // kit: None, collapsing all kit-notes to staff_position=0 (middle line).
    let score = parse_mnx(DRUM_KIT_MNX_WITH_LAYOUT).unwrap();
    let dl = layout_with_mnx_scores(&score, &LayoutConfig::default(), 0);

    let mut notehead_ys: Vec<f64> = Vec::new();
    for cmd in &dl.commands {
        if let RenderCommand::DrawGlyph { codepoint, y, .. } = cmd {
            if *codepoint == smufl::NOTEHEAD_BLACK {
                notehead_ys.push(*y);
            }
        }
    }
    assert!(
        notehead_ys.len() >= 4,
        "expected 4 noteheads, got {}",
        notehead_ys.len()
    );
    let max_y = notehead_ys
        .iter()
        .cloned()
        .fold(f64::NEG_INFINITY, f64::max);
    let min_y = notehead_ys.iter().cloned().fold(f64::INFINITY, f64::min);
    assert!(
        (max_y - min_y).abs() > 1.0,
        "kit-notes collapsed to same Y via layout_with_mnx_scores (max={}, min={}) — kit not propagated to ResolvedMeasure",
        max_y,
        min_y
    );
}

const KIT_CONNECTIONS_MNX: &str = r#"{
    "mnx": {"version": 1},
    "global": {
        "measures": [{"time": {"count": 2, "unit": 4}}],
        "sounds": {
            "snd-kick":  {"midiNumber": 35, "name": "Bass Drum"},
            "snd-tom":   {"midiNumber": 50, "name": "High Tom"}
        }
    },
    "parts": [{
        "id": "p1",
        "name": "Drums",
        "kit": {
            "kick": {"name": "Kick", "sound": "snd-kick", "staffPosition": -4},
            "tom":  {"name": "Tom",  "sound": "snd-tom",  "staffPosition": 4}
        },
        "measures": [{
            "clefs": [{"clef": {"sign": "P", "staffPosition": 0}}],
            "sequences": [{"content": [
                {"id": "k1", "duration": {"base": "eighth"}, "kitNotes": [{"kitComponent": "kick"}],
                 "slurs": [{"target": "t2"}],
                 "_x": {"viritura": {"glissandos": [{"target": "t2", "style": "straight"}]}}},
                {"id": "t2", "duration": {"base": "eighth"}, "kitNotes": [{"kitComponent": "tom"}]},
                {"id": "k3", "duration": {"base": "eighth"}, "kitNotes": [{"kitComponent": "kick"}]},
                {"id": "t4", "duration": {"base": "eighth"}, "kitNotes": [{"kitComponent": "tom"}]}
            ]}]
        }]
    }]
}"#;

#[test]
fn kit_notes_beam_slur_and_glissando_like_pitched_notes() {
    let score = parse_mnx(KIT_CONNECTIONS_MNX).unwrap();
    let dl = layout_score(&score, 0, &LayoutConfig::default());

    assert!(
        dl.commands.iter().any(is_beam_polygon),
        "kit eighths should auto-beam"
    );
    assert!(
        !dl.commands.iter().any(is_flag_glyph),
        "beamed kit eighths should not draw flags"
    );

    let tagged = |id: &str| -> Vec<&RenderCommand> {
        dl.commands
            .iter()
            .enumerate()
            .filter_map(|(index, command)| {
                (dl.element_ids.get(index).and_then(Option::as_deref) == Some(id))
                    .then_some(command)
            })
            .collect()
    };
    assert!(!tagged("slur/k1/t2").is_empty(), "kit slur should render");
    let gliss = tagged("gliss/k1/t2");
    let Some(RenderCommand::DrawLine { x1, y1, x2, y2, .. }) = gliss.first() else {
        panic!("kit glissando should render a straight line, got {gliss:?}");
    };
    assert!(x1 < x2, "glissando should run left to right");
    assert!(
        y1 > y2,
        "kick (low) to tom (high) should rise: y1={y1:.2}, y2={y2:.2}"
    );
}

#[test]
fn kit_note_slides_render_from_the_vendor_extension() {
    let json = KIT_CONNECTIONS_MNX.replace(
        r#"{"id": "k3", "duration": {"base": "eighth"}, "kitNotes": [{"kitComponent": "kick"}]}"#,
        r#"{"id": "k3", "duration": {"base": "eighth"}, "kitNotes": [{"kitComponent": "kick",
            "_x": {"viritura": {"markings": {"slideIn": {"type": "scoop"}, "slideOut": {"type": "falloff"}}}}}]}"#,
    );
    assert_ne!(
        json, KIT_CONNECTIONS_MNX,
        "fixture replacement should apply"
    );
    let score = parse_mnx(&json).unwrap();
    let dl = layout_score(&score, 0, &LayoutConfig::default());

    for (id, glyph) in [
        ("k3/n0/slideIn", smufl::BRASS_SCOOP),
        ("k3/n0/slideOut", smufl::BRASS_FALL_LIP_SHORT),
    ] {
        let index = dl
            .element_ids
            .iter()
            .position(|tag| tag.as_deref().is_some_and(|tag| tag.ends_with(id)))
            .unwrap_or_else(|| panic!("{id} should be tagged"));
        assert!(
            matches!(&dl.commands[index], RenderCommand::DrawGlyph { codepoint, .. } if *codepoint == glyph),
            "{id} should draw its slide glyph"
        );
    }
}
