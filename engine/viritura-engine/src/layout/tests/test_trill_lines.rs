use crate::layout::{layout_score, LayoutConfig};
use crate::parse::parse_mnx;
use crate::render::smufl::smufl;
use crate::render::{DisplayList, ElementBBox, RenderCommand, SlurGeometry};

fn layout_trill(show_symbol: bool, target: &str) -> crate::render::DisplayList {
    let json = format!(
        r#"{{
            "mnx": {{"version": 1}},
            "global": {{"measures": [{{"time": {{"count": 4, "unit": 4}}}}]}},
            "parts": [{{"measures": [{{
                "clefs": [{{"clef": {{"sign": "G", "staffPosition": -2}}}}],
                "sequences": [{{"content": [
                    {{"id": "trill-start", "duration": {{"base": "quarter"}},
                     "markings": {{"_x": {{"viritura": {{"trill": {{
                         "showSymbol": {show_symbol},
                         "extension": {{"target": "{target}", "targetEdge": "end"}}
                     }}}}}}}},
                     "notes": [{{"pitch": {{"step": "E", "octave": 5}}}}]}},
                    {{"id": "trill-end", "duration": {{"base": "dotted-half"}},
                     "notes": [{{"pitch": {{"step": "D", "octave": 5}}}}]}}
                ]}}]
            }}]}}]
        }}"#
    );
    let score = parse_mnx(&json).unwrap();
    layout_score(&score, 0, &LayoutConfig::default())
}

#[test]
fn renders_trill_symbol_and_extension() {
    let display_list = layout_trill(true, "trill-start");
    let trill_symbols = display_list
        .commands
        .iter()
        .filter(|command| {
            matches!(
                command,
                RenderCommand::DrawGlyph { codepoint, .. } if *codepoint == smufl::ORNAMENT_TRILL
            )
        })
        .count();
    let wiggles = display_list
        .commands
        .iter()
        .filter(|command| {
            matches!(
                command,
                RenderCommand::DrawGlyph { codepoint, .. } if *codepoint == smufl::WIGGLE_TRILL
            )
        })
        .count();

    assert_eq!(trill_symbols, 1);
    assert!(wiggles > 0, "Expected a repeated trill-extension line");
    assert!(display_list
        .element_ids
        .iter()
        .flatten()
        .any(|id| id == "trill-line/trill-start/trill-start"));
    let hitbox = display_list
        .element_bboxes
        .iter()
        .find(|bbox| bbox.element_id == "trill-line/trill-start/trill-start")
        .expect("Expected an engine hitbox for the complete trill extension");
    assert!(hitbox.bbox.width > smufl::WIGGLE_TRILL_SEGMENT_WIDTH);
    assert!(hitbox.bbox.height > 0.0);
}

#[test]
fn renders_extension_without_initial_symbol() {
    let display_list = layout_trill(false, "trill-start");
    assert!(!display_list.commands.iter().any(|command| {
        matches!(
            command,
            RenderCommand::DrawGlyph { codepoint, .. } if *codepoint == smufl::ORNAMENT_TRILL
        )
    }));
    assert!(display_list.commands.iter().any(|command| {
        matches!(
            command,
            RenderCommand::DrawGlyph { codepoint, .. } if *codepoint == smufl::WIGGLE_TRILL
        )
    }));
}

#[test]
fn extension_without_symbol_moves_outside_a_colliding_slur() {
    let mut display = DisplayList::new(100.0, 100.0);
    let id = "trill-line/source/target";
    let command = RenderCommand::DrawGlyph {
        x: 10.0,
        y: 20.0,
        codepoint: smufl::WIGGLE_TRILL,
        font: "Bravura".into(),
        size: 4.0,
        color: "#000000".into(),
        rotation: 0.0,
    };
    let original = command.bbox().unwrap();
    display.push(command);
    display.tag_command(0, id.into());
    display.push_element_bbox_with_shape(ElementBBox {
        element_id: id.into(),
        bbox: original.clone(),
    });
    let center_y = original.y + original.height * 0.5;
    display.slur_geometries.push(SlurGeometry {
        element_id: "slur/source/target".into(),
        p0_x: original.x,
        p0_y: center_y,
        p1_x: original.x + original.width / 3.0,
        p1_y: center_y,
        p2_x: original.x + original.width * 2.0 / 3.0,
        p2_y: center_y,
        p3_x: original.x + original.width,
        p3_y: center_y,
        thickness: 1.0,
        curve_dir: -1.0,
        sp: 1.0,
    });
    crate::layout::render_annotations::push_marks_outside_curves(&mut display, 0, 0, 1.0);
    let cleared = display
        .element_bboxes
        .iter()
        .find(|bbox| bbox.element_id == id)
        .unwrap()
        .bbox
        .clone();
    assert!(
        cleared.y < original.y,
        "extension-only trill must move outward from the slur: original={original:?}, cleared={cleared:?}"
    );
}

#[test]
fn skips_unresolved_trill_extension_target() {
    let display_list = layout_trill(true, "missing");
    assert!(!display_list.commands.iter().any(|command| {
        matches!(
            command,
            RenderCommand::DrawGlyph { codepoint, .. } if *codepoint == smufl::WIGGLE_TRILL
        )
    }));
}
