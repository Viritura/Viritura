use crate::layout::resolve::resolve_measures;
use crate::layout::{layout_with_mnx_scores, LayoutConfig};
use crate::model::*;
use crate::parse::parse_mnx;
use crate::render::{DisplayList, RenderCommand};
use serde_json::{json, Value};

fn interval(half_steps: i32, staff_distance: i32) -> Value {
    json!({"interval": {"halfSteps": half_steps, "staffDistance": staff_distance}})
}

fn note_measure() -> Value {
    json!({"sequences":[{"content":[
        {"duration":{"base":"whole"},"notes":[{"pitch":{"step":"C","octave":4}}]}
    ]}]})
}

fn rest_measure() -> Value {
    json!({"sequences":[{"content":[{"duration":{"base":"whole"},"rest":{}}]}]})
}

fn part(
    id: &str,
    name: &str,
    short: Option<&str>,
    instrument: &str,
    transposition: Value,
) -> Value {
    let mut part = json!({
        "id": id, "name": name,
        "_x": {"viritura": {"instrumentId": instrument}}
    });
    if let Some(short) = short {
        part["shortName"] = json!(short);
    }
    if !transposition.is_null() {
        part["transposition"] = transposition;
    }
    part
}

fn clarinet() -> Value {
    part(
        "p1",
        "Clarinet",
        Some("Cl."),
        "wind.reed.clarinet",
        interval(2, 1),
    )
}

fn flute() -> Value {
    part("p2", "Flute", Some("Fl."), "wind.flutes.flute", Value::Null)
}

/// One player who plays `parts[plan[bar]]` in each bar, written as separate
/// MNX parts with a switching performer and one shared layout staff.
fn performer_document(parts: Vec<Value>, plan: &[usize]) -> Value {
    let mut parts = parts;
    for (index, part) in parts.iter_mut().enumerate() {
        part["measures"] = plan
            .iter()
            .map(|&active| {
                if active == index {
                    note_measure()
                } else {
                    rest_measure()
                }
            })
            .collect();
    }
    let mut changes = Vec::new();
    for (bar, &active) in plan.iter().enumerate() {
        if bar == 0 || plan[bar - 1] != active {
            changes.push(json!({
                "location": {"measure": format!("m{}", bar + 1), "position": {"fraction": [0, 1]}},
                "part": parts[active]["id"].clone()
            }));
        }
    }
    let ids: Vec<Value> = parts.iter().map(|part| part["id"].clone()).collect();
    let mut measures: Vec<Value> = (1..=plan.len())
        .map(|bar| json!({"id": format!("m{bar}")}))
        .collect();
    measures[0]["time"] = json!({"count": 4, "unit": 4});
    measures[0]["key"] = json!({"fifths": 0});
    let mut performer = json!({"id": "player", "parts": ids.clone()});
    if changes.len() >= 2 {
        performer["instrumentChanges"] = Value::Array(changes);
    }
    json!({
        "mnx": {"version": 1},
        "global": {"measures": measures},
        "parts": parts,
        "performers": [performer],
        "layouts": [{"id": "score", "content": [{
            "type": "staff",
            "labelRef": {"ref": "auto"},
            "sources": ids.iter().map(|id| json!({"part": id})).collect::<Vec<_>>()
        }]}],
        "scores": [{"name": "Written score", "layout": "score", "useWritten": true, "pages": []}]
    })
}

/// Clarinet in bar 1 (sounding then resting), flute from bar 2.
fn document() -> Value {
    let mut value = performer_document(vec![clarinet(), flute()], &[0, 1, 1, 1]);
    sounding_then_rest(&mut value, 0, 0);
    value
}

fn sounding_then_rest(value: &mut Value, part: usize, measure: usize) {
    value["parts"][part]["measures"][measure]["sequences"] = json!([{"content":[
        {"duration":{"base":"quarter","dots":1},"notes":[{"pitch":{"step":"C","octave":4}}]},
        {"duration":{"base":"half"},"rest":{}},
        {"duration":{"base":"eighth"},"rest":{}}
    ]}]);
}

fn set_override(value: &mut Value, part: usize, measure: usize, labels: Value) {
    value["parts"][part]["measures"][measure]["_x"] =
        json!({"viritura": {"condensingLabels": labels}});
}

fn parse(value: &Value) -> Score {
    parse_mnx(&value.to_string()).unwrap()
}

fn texts(display: &DisplayList) -> Vec<&str> {
    display
        .commands
        .iter()
        .filter_map(|command| match command {
            RenderCommand::DrawText { text, .. } => Some(text.as_str()),
            _ => None,
        })
        .collect()
}

fn tagged_text<'a>(display: &'a DisplayList, id: &str) -> Option<&'a str> {
    display
        .commands
        .iter()
        .zip(&display.element_ids)
        .find_map(|(command, tag)| match command {
            RenderCommand::DrawText { text, .. } if tag.as_deref() == Some(id) => {
                Some(text.as_str())
            }
            _ => None,
        })
}

fn reminder_expression(measure: &PartMeasure) -> Option<&TextExpression> {
    measure
        .expressions
        .iter()
        .flatten()
        .find(|expression| expression.instrument_reminder)
}

fn change_label(measure: &PartMeasure) -> Option<String> {
    measure
        .expressions
        .iter()
        .flatten()
        .find(|expression| expression.instrument_change)
        .map(|expression| expression.text.plain_text())
}

const ENTRY: &str = "p1/m1/expr-condlabel-entry";
const REMINDER: &str = "p1/m1/expr-condlabel-reminder";

#[test]
fn performer_changes_label_distinct_instruments_without_tuning() {
    let cases = [
        (
            part("p1", "Oboe", Some("Ob."), "wind.reed.oboe", Value::Null),
            part(
                "p2",
                "English Horn",
                Some("E.Hn."),
                "wind.reed.english-horn",
                interval(7, 4),
            ),
            "E.Hn.",
            "English Horn",
        ),
        (
            part(
                "p1",
                "English Horn",
                Some("E.Hn."),
                "wind.reed.english-horn",
                interval(7, 4),
            ),
            part("p2", "Oboe", Some("Ob."), "wind.reed.oboe", Value::Null),
            "Ob.",
            "Oboe",
        ),
        (
            part("p1", "Flute", Some("Fl."), "wind.flutes.flute", Value::Null),
            part(
                "p2",
                "Piccolo",
                Some("Picc."),
                "wind.flutes.flute.piccolo",
                interval(-12, -7),
            ),
            "Picc.",
            "Piccolo",
        ),
        (
            part(
                "p1",
                "Clarinet in B♭",
                Some("Cl."),
                "wind.reed.clarinet.bflat",
                interval(2, 1),
            ),
            part(
                "p2",
                "Bass Clarinet",
                Some("B.Cl."),
                "wind.reed.clarinet.bass",
                interval(14, 8),
            ),
            "B.Cl.",
            "Bass Clarinet",
        ),
        (
            part("p1", "Oboe", Some("Ob."), "wind.reed.oboe", Value::Null),
            part(
                "p2",
                "Clarinet in A",
                None,
                "wind.reed.clarinet.a",
                interval(3, 2),
            ),
            "Cl.",
            "Clarinet",
        ),
    ];
    for (outgoing, incoming, reminder, arrival) in cases {
        let mut value = performer_document(vec![outgoing, incoming], &[0, 1, 1, 1]);
        sounding_then_rest(&mut value, 0, 0);
        let score = parse(&value);
        let reminder_text = format!("To {reminder}");
        assert_eq!(
            reminder_expression(&resolve_measures(&score, 0)[0].part)
                .unwrap()
                .text
                .plain_text(),
            reminder_text
        );
        assert_eq!(
            change_label(&resolve_measures(&score, 1)[1].part).as_deref(),
            Some(arrival)
        );
        let display = layout_with_mnx_scores(&score, &LayoutConfig::default(), 0);
        assert_eq!(tagged_text(&display, ENTRY), Some(arrival));
        assert_eq!(
            tagged_text(&display, REMINDER),
            Some(reminder_text.as_str())
        );
    }
}

#[test]
fn performer_changes_name_tuning_within_one_instrument() {
    let cases = [
        (
            part(
                "p1",
                "Clarinet in B♭",
                Some("Cl."),
                "wind.reed.clarinet.bflat",
                interval(2, 1),
            ),
            part(
                "p2",
                "Clarinet in A",
                Some("Cl."),
                "wind.reed.clarinet.a",
                interval(3, 2),
            ),
            "Cl. in A",
            "Clarinet in A",
        ),
        (
            part(
                "p1",
                "Trumpet in B♭",
                Some("Tpt."),
                "brass.trumpet.bflat",
                interval(2, 1),
            ),
            part(
                "p2",
                "Trumpet in C",
                Some("Tpt."),
                "brass.trumpet.c",
                Value::Null,
            ),
            "Tpt. in C",
            "Trumpet in C",
        ),
        (
            part(
                "p1",
                "Horn in F",
                Some("Hn."),
                "brass.french-horn",
                interval(7, 4),
            ),
            part(
                "p2",
                "Horn",
                Some("Hn."),
                "brass.french-horn",
                interval(2, 1),
            ),
            "Hn. in B♭ alto",
            "Horn in B♭ alto",
        ),
    ];
    for (outgoing, incoming, reminder, arrival) in cases {
        let mut value = performer_document(vec![outgoing, incoming], &[0, 1, 1, 1]);
        sounding_then_rest(&mut value, 0, 0);
        let score = parse(&value);
        assert_eq!(
            reminder_expression(&resolve_measures(&score, 0)[0].part)
                .unwrap()
                .text
                .plain_text(),
            format!("To {reminder}")
        );
        assert_eq!(
            change_label(&resolve_measures(&score, 1)[1].part).as_deref(),
            Some(arrival)
        );
    }
}

#[test]
fn performer_change_overrides_replace_hide_and_show_generated_labels() {
    let mut value = document();
    set_override(
        &mut value,
        1,
        1,
        json!([{"slot":"entry","text":"Fl. in C"},{"slot":"reminder","text":"To Fl. in C"}]),
    );
    let score = parse(&value);
    let display = layout_with_mnx_scores(&score, &LayoutConfig::default(), 0);
    assert_eq!(tagged_text(&display, ENTRY), Some("Fl. in C"));
    assert_eq!(tagged_text(&display, REMINDER), Some("To Fl. in C"));

    set_override(
        &mut value,
        1,
        1,
        json!([{"slot":"entry","hidden":true,"text":"Do not print"}]),
    );
    let display = layout_with_mnx_scores(&parse(&value), &LayoutConfig::default(), 0);
    assert_eq!(tagged_text(&display, ENTRY), None);
    assert!(!texts(&display).contains(&"Do not print"));
    assert_eq!(tagged_text(&display, REMINDER), Some("To Fl."));

    value["_x"] = json!({"viritura":{"instrumentChangeStyle":{
        "showChangeLabel": false, "showAdvanceReminder": false
    }}});
    value["parts"][1]["measures"][1]
        .as_object_mut()
        .unwrap()
        .remove("_x");
    let display = layout_with_mnx_scores(&parse(&value), &LayoutConfig::default(), 0);
    assert_eq!(tagged_text(&display, ENTRY), None);
    assert_eq!(tagged_text(&display, REMINDER), None);

    set_override(
        &mut value,
        1,
        1,
        json!([{"slot":"entry","hidden":false},{"slot":"reminder","hidden":false}]),
    );
    let display = layout_with_mnx_scores(&parse(&value), &LayoutConfig::default(), 0);
    assert_eq!(tagged_text(&display, ENTRY), Some("Flute"));
    assert_eq!(tagged_text(&display, REMINDER), Some("To Fl."));
}

#[test]
fn performer_and_instrument_label_settings_apply_to_every_change() {
    let mut value = document();
    value["parts"][1]["_x"]["viritura"]["changeLabelText"] = json!("Take Fl.");
    value["parts"][1]["_x"]["viritura"]["changeReminderText"] = json!("Muta in Fl.");
    let display = layout_with_mnx_scores(&parse(&value), &LayoutConfig::default(), 0);
    assert_eq!(tagged_text(&display, ENTRY), Some("Take Fl."));
    assert_eq!(tagged_text(&display, REMINDER), Some("Muta in Fl."));

    value["performers"][0]["_x"] = json!({"viritura":{
        "changeLabelTemplate": "Switch to {instrument}", "changeReminderTemplate": "Prepare {instrument}"
    }});
    let display = layout_with_mnx_scores(&parse(&value), &LayoutConfig::default(), 0);
    assert_eq!(tagged_text(&display, ENTRY), Some("Switch to Flute"));
    assert_eq!(tagged_text(&display, REMINDER), Some("Prepare Fl."));

    // The performer's setting outranks the house style; one change's override outranks both.
    value["_x"] = json!({"viritura":{"instrumentChangeStyle":{"showChangeLabel": false}}});
    value["performers"][0]["_x"] = json!({"viritura":{
        "showChangeLabel": true, "showAdvanceReminder": false, "changeReminderTemplate": "Prepare {instrument}"
    }});
    let display = layout_with_mnx_scores(&parse(&value), &LayoutConfig::default(), 0);
    assert_eq!(tagged_text(&display, ENTRY), Some("Take Fl."));
    assert_eq!(tagged_text(&display, REMINDER), None);

    set_override(
        &mut value,
        1,
        1,
        json!([{"slot":"entry","hidden":true},{"slot":"reminder","hidden":false,"text":"To flute"}]),
    );
    let display = layout_with_mnx_scores(&parse(&value), &LayoutConfig::default(), 0);
    assert_eq!(tagged_text(&display, ENTRY), None);
    assert_eq!(tagged_text(&display, REMINDER), Some("To flute"));
}

#[test]
fn entry_label_name_overrides_saved_text_but_not_the_warning_or_one_change_override() {
    let mut value = document();
    value["parts"][1]["_x"]["viritura"]["changeLabelText"] = json!("Take Fl.");
    value["performers"][0]["_x"] = json!({"viritura":{
        "changeLabelTemplate": "Switch to {instrument}", "changeReminderTemplate": "Prepare {instrument}"
    }});
    let config = LayoutConfig::default();
    let mut cache = crate::layout::cache::LayoutCache::new();
    for (name, expected) in [("short", "Fl."), ("long", "Flute")] {
        value["performers"][0]["_x"]["viritura"]["changeLabelName"] = json!(name);
        let display = crate::layout::layout_with_mnx_scores_cached(
            &parse(&value),
            &config,
            0,
            Some(&mut cache),
        );
        assert_eq!(tagged_text(&display, ENTRY), Some(expected));
        assert_eq!(tagged_text(&display, REMINDER), Some("Prepare Fl."));
    }

    set_override(
        &mut value,
        1,
        1,
        json!([{"slot":"entry","text":"Fl. solo"}]),
    );
    let display = layout_with_mnx_scores(&parse(&value), &config, 0);
    assert_eq!(tagged_text(&display, ENTRY), Some("Fl. solo"));
}

#[test]
fn instrument_change_label_settings_invalidate_cached_directions() {
    let config = LayoutConfig::default();
    let mut value = document();
    let mut cache = crate::layout::cache::LayoutCache::new();
    crate::layout::layout_with_mnx_scores_cached(&parse(&value), &config, 0, Some(&mut cache));
    value["parts"][1]["_x"]["viritura"]["changeReminderText"] = json!("Muta in Fl.");
    let score = parse(&value);
    let cached = crate::layout::layout_with_mnx_scores_cached(&score, &config, 0, Some(&mut cache));
    assert_eq!(
        texts(&cached),
        texts(&layout_with_mnx_scores(&score, &config, 0))
    );
    assert_eq!(tagged_text(&cached, REMINDER), Some("Muta in Fl."));

    value["performers"][0]["_x"] = json!({"viritura":{"showAdvanceReminder": false}});
    let score = parse(&value);
    let cached = crate::layout::layout_with_mnx_scores_cached(&score, &config, 0, Some(&mut cache));
    assert_eq!(
        texts(&cached),
        texts(&layout_with_mnx_scores(&score, &config, 0))
    );
    assert_eq!(tagged_text(&cached, REMINDER), None);
}

#[test]
fn performer_house_style_invalidates_cached_directions() {
    let value = document();
    let mut cache = crate::layout::cache::LayoutCache::new();
    let config = LayoutConfig::default();
    crate::layout::layout_with_mnx_scores_cached(&parse(&value), &config, 0, Some(&mut cache));
    let mut value = value;
    value["_x"] = json!({"viritura":{"instrumentChangeStyle":{
        "showChangeLabel":false,"showAdvanceReminder":false
    }}});
    let score = parse(&value);
    let cached = crate::layout::layout_with_mnx_scores_cached(&score, &config, 0, Some(&mut cache));
    let fresh = layout_with_mnx_scores(&score, &config, 0);
    assert_eq!(texts(&cached), texts(&fresh));
    assert!(!texts(&cached).contains(&"Flute"));
    assert!(!texts(&cached).contains(&"To Fl."));
}

#[test]
fn performer_edits_revalidate_cached_labels() {
    let config = LayoutConfig::default();
    let mut value = document();
    let mut cache = crate::layout::cache::LayoutCache::new();
    crate::layout::layout_with_mnx_scores_cached(&parse(&value), &config, 0, Some(&mut cache));
    value["parts"][1]["name"] = json!("Piccolo");
    value["parts"][1]["shortName"] = json!("Picc.");
    let score = parse(&value);
    let cached = crate::layout::layout_with_mnx_scores_cached(&score, &config, 0, Some(&mut cache));
    assert_eq!(tagged_text(&cached, ENTRY), Some("Piccolo"));
    assert_eq!(tagged_text(&cached, REMINDER), Some("To Picc."));
    assert_eq!(
        serde_json::to_value(&cached).unwrap(),
        serde_json::to_value(layout_with_mnx_scores(&score, &config, 0)).unwrap()
    );

    value["performers"][0]["instrumentChanges"][1]["location"]["measure"] = json!("m3");
    value["parts"][0]["measures"][1] = rest_measure();
    value["parts"][1]["measures"][1] = rest_measure();
    let score = parse(&value);
    let cached = crate::layout::layout_with_mnx_scores_cached(&score, &config, 0, Some(&mut cache));
    assert_eq!(tagged_text(&cached, ENTRY), None);
    assert_eq!(
        tagged_text(&cached, "p1/m2/expr-condlabel-entry"),
        Some("Piccolo")
    );
    assert_eq!(
        serde_json::to_value(&cached).unwrap(),
        serde_json::to_value(layout_with_mnx_scores(&score, &config, 0)).unwrap()
    );
}

#[test]
fn performer_reminder_anchors_after_last_sounding_note() {
    let mut value = document();
    value["parts"][0]["measures"][0]["sequences"] = json!([
        {"voice":"1","content":[
            {"duration":{"base":"quarter"},"rest":{}},
            {"duration":{"base":"quarter"},"notes":[{"pitch":{"step":"C","octave":4}}]},
            {"duration":{"base":"half"},"rest":{}}
        ]},
        {"voice":"2","content":[{"duration":{"base":"whole"},"rest":{}}]}
    ]);
    let resolved = resolve_measures(&parse(&value), 0);
    let reminder = reminder_expression(&resolved[0].part).unwrap();
    assert_eq!(reminder.position.fraction, (1, 4));
    assert_eq!(
        reminder.id.as_deref(),
        Some("p1/m1/expr-condlabel-reminder")
    );
}

#[test]
fn performer_reminder_precedes_long_rest_passage_and_breaks_multimeasure_rests() {
    let mut value = performer_document(vec![clarinet(), flute()], &[0, 0, 0, 1]);
    sounding_then_rest(&mut value, 0, 0);
    value["parts"][0]["measures"][1] = rest_measure();
    value["parts"][0]["measures"][2] = rest_measure();
    let score = parse(&value);
    let resolved = resolve_measures(&score, 0);
    let reminder = reminder_expression(&resolved[0].part).unwrap();
    assert_eq!(reminder.text.plain_text(), "To Fl.");
    let config = LayoutConfig {
        multimeasure_rests: true,
        ..LayoutConfig::default()
    };
    let display = layout_with_mnx_scores(&score, &config, 0);
    assert!(texts(&display).contains(&"To Fl."));
    assert!(texts(&display).contains(&"Flute"));
}

#[test]
fn performer_change_label_breaks_multimeasure_rests() {
    let mut value = performer_document(vec![clarinet(), flute()], &[0, 0, 1, 1]);
    for part in 0..2 {
        for bar in 0..4 {
            value["parts"][part]["measures"][bar] = rest_measure();
        }
    }
    set_override(&mut value, 1, 2, json!([{"slot":"entry","hidden":true}]));
    let resolved = resolve_measures(&parse(&value), 1);
    assert!(change_label(&resolved[2].part).is_none());
    value["parts"][1]["measures"][2]
        .as_object_mut()
        .unwrap()
        .remove("_x");
    let resolved = resolve_measures(&parse(&value), 1);
    assert_eq!(
        crate::layout::resolve::detect_multimeasure_rest_groups(&resolved),
        vec![(0, 2), (2, 2)]
    );
}

#[test]
fn performer_staff_engraves_active_part_without_condensing_labels() {
    let value = document();
    let score = parse(&value);
    let display = layout_with_mnx_scores(&score, &LayoutConfig::default(), 0);
    let texts = texts(&display);
    for condensing in ["a 2", "1.", "2.", "Solo"] {
        assert!(!texts.contains(&condensing), "{condensing}");
    }
    assert_eq!(texts.iter().filter(|text| **text == "Flute").count(), 1);
    assert!(texts.contains(&"Clarinet"));
}

#[test]
fn performer_staff_uses_active_transposition_and_restores_clefs() {
    let mut value = performer_document(
        vec![
            clarinet(),
            part(
                "p2",
                "Bassoon",
                Some("Bsn."),
                "wind.reed.bassoon",
                Value::Null,
            ),
        ],
        &[0, 1, 1, 1],
    );
    value["parts"][1]["measures"][0]["clefs"] = json!([{"clef":{"sign":"F","staffPosition":2}}]);
    let score = parse(&value);
    let config = LayoutConfig {
        page_width: Some(1000.0),
        ..LayoutConfig::default()
    };
    let display = layout_with_mnx_scores(&score, &config, 0);
    let clefs = display
        .commands
        .iter()
        .filter(|command| {
            matches!(command, RenderCommand::DrawGlyph { codepoint, .. }
                if *codepoint == crate::render::smufl::smufl::F_CLEF)
        })
        .count();
    assert!(clefs >= 1, "the bassoon clef is restated at the switch");
}

#[test]
fn performer_required_names_list_parts_in_first_use_order() {
    let value = performer_document(
        vec![
            clarinet(),
            flute(),
            part(
                "p3",
                "Horn",
                Some("Hn."),
                "brass.french-horn",
                interval(7, 4),
            ),
        ],
        &[1, 0, 2, 1],
    );
    let score = parse(&value);
    let names = crate::layout::page::resolve_required_part_display_names(&score);
    assert_eq!(names[0].display_name, "Flute\nClarinet in B♭\nHorn in F");
}

#[test]
fn performer_system_labels_follow_the_active_part() {
    let mut value = performer_document(vec![clarinet(), flute()], &[0; 24]);
    let measures = (0..24)
        .map(|bar| if bar < 12 { 0 } else { 1 })
        .collect::<Vec<usize>>();
    value = {
        let mut next = performer_document(vec![clarinet(), flute()], &measures);
        next["scores"] = value["scores"].clone();
        next
    };
    let config = LayoutConfig {
        page_width: Some(816.0),
        ..LayoutConfig::default()
    };
    let display = layout_with_mnx_scores(&parse(&value), &config, 0);
    let texts = texts(&display);
    assert!(
        texts.contains(&"Clarinet") && texts.contains(&"in B♭"),
        "{texts:?}"
    );
    assert!(texts.contains(&"Fl."));
}

#[test]
fn label_ref_to_performer_uses_performer_names() {
    let mut value = performer_document(vec![clarinet(), flute()], &[0, 1, 1, 1]);
    value["performers"][0]["name"] = json!("Player 1");
    value["performers"][0]["shortName"] = json!("Pl. 1");
    value["layouts"][0]["content"][0]["labelRef"] = json!({"ref":"name","target":"player"});
    let display = layout_with_mnx_scores(&parse(&value), &LayoutConfig::default(), 0);
    assert!(texts(&display).contains(&"Player 1"));

    value["layouts"][0]["content"][0]["labelRef"] = json!({"ref":"shortName","target":"player"});
    let display = layout_with_mnx_scores(&parse(&value), &LayoutConfig::default(), 0);
    assert!(texts(&display).contains(&"Pl. 1"));

    let source_ref = json!({"ref":"name","target":"player"});
    value["layouts"][0]["content"][0]
        .as_object_mut()
        .unwrap()
        .remove("labelRef");
    value["layouts"][0]["content"][0]["sources"][0]["labelRef"] = source_ref;
    let display = layout_with_mnx_scores(&parse(&value), &LayoutConfig::default(), 0);
    assert!(texts(&display).contains(&"Player 1"));
}

fn upstream_example(name: &str) -> Score {
    let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../mnx/upstream/examples")
        .join(name);
    parse_mnx(&std::fs::read_to_string(path).unwrap()).unwrap()
}

#[test]
fn upstream_instrument_doubling_labels_the_staff_change() {
    let score = upstream_example("instrument-doubling.mnx");
    assert_eq!(score.performers.len(), 1);
    let display = layout_with_mnx_scores(&score, &LayoutConfig::default(), 0);
    let picc = score
        .parts
        .iter()
        .position(|part| part.name == "Piccolo")
        .unwrap();
    let change = score.performers[0].changes[1].measure;
    let id = crate::layout::element_id::condensing_label(picc, change, CondensingLabelSlot::Entry);
    assert_eq!(tagged_text(&display, &id), Some("Piccolo"));
}

#[test]
fn upstream_multi_percussion_labels_each_change() {
    let score = upstream_example("multi-percussion.mnx");
    let display = layout_with_mnx_scores(&score, &LayoutConfig::default(), 0);
    assert!(texts(&display).contains(&"Snare Drum"));
}

/// Two players who each switch from clarinet to flute in bar 4, sounding at
/// the start of bar 2 and resting until the change, so both reminders anchor
/// in bar 2.
fn two_player_document() -> Value {
    let mut value = performer_document(vec![clarinet(), flute()], &[0, 0, 0, 1]);
    let mut second = performer_document(vec![clarinet(), flute()], &[0, 0, 0, 1]);
    second["parts"][0]["id"] = json!("p3");
    second["parts"][1]["id"] = json!("p4");
    let parts = value["parts"].as_array_mut().unwrap();
    parts.extend(second["parts"].as_array().unwrap().iter().cloned());
    let mut performer = value["performers"][0].clone();
    performer["id"] = json!("player2");
    performer["parts"] = json!(["p3", "p4"]);
    performer["instrumentChanges"][0]["part"] = json!("p3");
    performer["instrumentChanges"][1]["part"] = json!("p4");
    value["performers"].as_array_mut().unwrap().push(performer);
    value["layouts"][0]["content"]
        .as_array_mut()
        .unwrap()
        .push(json!({"type":"staff","labelRef":{"ref":"auto"},
            "sources":[{"part":"p3"},{"part":"p4"}]}));
    for part in [0, 2] {
        let measures = &mut value["parts"][part]["measures"];
        measures[1]["sequences"] = json!([{"content":[
            {"duration":{"base":"quarter"},"notes":[{"pitch":{"step":"D","octave":4}}]},
            {"duration":{"base":"half","dots":1},"rest":{}}
        ]}]);
        measures[2] = rest_measure();
    }
    value
}

#[test]
fn cached_reminder_anchors_recompute_only_touched_parts() {
    use super::test_helpers::{
        assert_cached_mnx_matches_fresh, set_classified_measure_edit, setup_cache_with_scoped_reuse,
    };
    use crate::layout::cache::{DirtyRegion, LayoutCache, ScorePatchChanges};
    use crate::layout::mnx_layout::retained_and_fresh_dependency_facts;

    #[track_caller]
    fn instrument_state(cache: &LayoutCache, score: &Score, recomputed: &[usize]) -> u64 {
        let (retained, fresh) = retained_and_fresh_dependency_facts(cache, score)
            .expect("automatic flow gathers dependency facts");
        assert_eq!(retained, fresh, "retained facts must equal a fresh scan");
        assert_eq!(
            cache.recomputed_reminder_parts().as_deref(),
            Some(recomputed),
            "only touched parts recompute reminder anchors"
        );
        retained.instrument_state
    }

    for page_width in [None, Some(600.0)] {
        let config = LayoutConfig {
            page_width,
            horizon_chunk_width: page_width.is_none().then_some(200.0),
            ..LayoutConfig::default()
        };
        let mut value = two_player_document();
        let mut score = parse(&value);
        let mut cache = setup_cache_with_scoped_reuse();
        assert_cached_mnx_matches_fresh(&score, &config, &mut cache);
        let initial = instrument_state(&cache, &score, &[0, 2]);
        assert_eq!(
            reminder_expression(&resolve_measures(&score, 0)[1].part)
                .unwrap()
                .position
                .fraction,
            (0, 1),
            "the reminder attaches to the last sounding note"
        );

        // A distant pitch edit re-anchors only the edited part, and its
        // reminder stays put.
        let previous = score.parts[2].measures[0].clone();
        value["parts"][2]["measures"][0]["sequences"][0]["content"][0]["notes"][0]["pitch"]
            ["octave"] = json!(5);
        score = parse(&value);
        set_classified_measure_edit(&mut cache, &score, 2, 0, &previous);
        assert_cached_mnx_matches_fresh(&score, &config, &mut cache);
        assert_eq!(instrument_state(&cache, &score, &[2]), initial);

        // Silencing bar 2 of the first player moves its reminder to bar 1,
        // outside the dirty range.
        let previous = score.parts[0].measures[1].clone();
        value["parts"][0]["measures"][1] = rest_measure();
        score = parse(&value);
        set_classified_measure_edit(&mut cache, &score, 0, 1, &previous);
        assert_cached_mnx_matches_fresh(&score, &config, &mut cache);
        assert_ne!(instrument_state(&cache, &score, &[0]), initial);
        let resolved = resolve_measures(&score, 0);
        assert!(reminder_expression(&resolved[0].part).is_some());
        assert!(reminder_expression(&resolved[1].part).is_none());

        // An unchanged relayout reuses every part's anchors.
        cache.set_pending_classified_dirty_region(
            DirtyRegion::unchanged(score.parts.len()),
            ScorePatchChanges::default(),
        );
        assert_cached_mnx_matches_fresh(&score, &config, &mut cache);
        instrument_state(&cache, &score, &[]);
    }
}

#[test]
fn cached_label_override_edits_revalidate_change_labels() {
    use super::test_helpers::{
        assert_cached_mnx_matches_fresh, set_classified_measure_edit, setup_cache_with_scoped_reuse,
    };

    let config = LayoutConfig {
        page_width: Some(600.0),
        ..LayoutConfig::default()
    };
    let mut value = document();
    let mut score = parse(&value);
    let mut cache = setup_cache_with_scoped_reuse();
    assert_cached_mnx_matches_fresh(&score, &config, &mut cache);
    let previous = score.parts[1].measures[1].clone();
    set_override(
        &mut value,
        1,
        1,
        json!([{"slot":"reminder","text":"Muta in Fl."}]),
    );
    score = parse(&value);
    let changes = set_classified_measure_edit(&mut cache, &score, 1, 1, &previous);
    assert!(changes.instrument_timeline);
    let display = assert_cached_mnx_matches_fresh(&score, &config, &mut cache);
    assert_eq!(tagged_text(&display, REMINDER), Some("Muta in Fl."));
}

/// A long score of two flutes whose first player switches to horn halfway
/// through, so later system labels differ from the first system's.
fn label_epoch_document(count: usize) -> Value {
    let mut plan = vec![0; count];
    for active in plan.iter_mut().skip(count / 2) {
        *active = 1;
    }
    let mut value = performer_document(
        vec![
            part("p1", "Flute", Some("Fl."), "wind.flutes.flute", Value::Null),
            part(
                "p3",
                "Horn",
                Some("Hn."),
                "brass.french-horn",
                interval(7, 4),
            ),
        ],
        &plan,
    );
    let mut second = part("p2", "Flute", Some("Fl."), "wind.flutes.flute", Value::Null);
    second["measures"] = Value::Array(vec![note_measure(); count]);
    value["parts"].as_array_mut().unwrap().push(second);
    value["layouts"][0]["content"]
        .as_array_mut()
        .unwrap()
        .push(json!({"type":"staff","sources":[{"part":"p2"}],"labelRef":{"ref":"auto"}}));
    value["scores"][0]["useWritten"] = json!(false);
    value
}

/// Pitch edits rerender the edited system's chrome from labels resolved once
/// per instrument epoch, so label resolution stays flat as the score grows and
/// systems after the change still show the changed instrument.
#[test]
fn fresh_system_labels_resolve_once_per_instrument_epoch() {
    use super::test_helpers::{set_classified_measure_edit, setup_cache_with_scoped_reuse};
    use crate::layout::layout_with_mnx_scores_cached;
    use crate::layout::mnx_layout::label_resolution_count;

    let configs = [
        (
            "page",
            LayoutConfig {
                page_width: Some(816.0),
                ..LayoutConfig::default()
            },
        ),
        (
            "horizon",
            LayoutConfig {
                horizon_chunk_width: Some(300.0),
                ..LayoutConfig::default()
            },
        ),
    ];
    for (label, config) in configs {
        for count in [24, 72] {
            let mut value = label_epoch_document(count);
            let mut score = parse(&value);
            let mut cache = setup_cache_with_scoped_reuse();
            layout_with_mnx_scores_cached(&score, &config, 0, Some(&mut cache));
            for (step, edit) in [3, 4, 5].into_iter().enumerate() {
                let previous = score.parts[0].measures[edit].clone();
                value["parts"][0]["measures"][edit]["sequences"][0]["content"][0]["notes"][0]
                    ["pitch"]["step"] = json!(["D", "E", "F"][step]);
                score = parse(&value);
                set_classified_measure_edit(&mut cache, &score, 0, edit, &previous);
                let before = label_resolution_count();
                let cached = layout_with_mnx_scores_cached(&score, &config, 0, Some(&mut cache));
                let resolutions = label_resolution_count() - before;
                let expected = if config.horizon_chunk_width.is_some() {
                    let mut cold = cache.fresh_cache_with_horizon_partition(&config);
                    layout_with_mnx_scores_cached(&score, &config, 0, Some(&mut cold))
                } else {
                    layout_with_mnx_scores(&score, &config, 0)
                };
                assert_eq!(
                    serde_json::to_value(&cached).unwrap(),
                    serde_json::to_value(&expected).unwrap(),
                    "{label} bars={count} step={step}"
                );
                assert_eq!(resolutions, 0, "{label} bars={count}");
                if label != "horizon" {
                    assert!(
                        serde_json::to_string(&cached).unwrap().contains("Hn."),
                        "{label} bars={count}: systems after the change show the horn"
                    );
                }
            }
        }
    }
}
#[test]
fn cached_auto_label_margins_follow_performers_policies_styles_and_groups() {
    use super::test_helpers::{
        assert_cached_mnx_matches_fresh, set_classified_measure_edit, setup_cache_with_scoped_reuse,
    };

    for page_width in [None, Some(600.0)] {
        let mut config = LayoutConfig {
            page_width,
            horizon_chunk_width: page_width.is_none().then_some(200.0),
            ..LayoutConfig::default()
        };
        let mut long_flute = flute();
        long_flute["name"] = json!("Contrabass Flute with Extended Label");
        long_flute["shortName"] = json!("Extended Fl.");
        let mut value = performer_document(vec![clarinet(), flute()], &[0, 0, 0, 0, 0, 0, 0, 1]);
        value["scores"][0]["_x"] = json!({"viritura":{"instrumentNameDisplay":
            {"firstSystem":"full","subsequentSystems":"short"}}});
        let mut score = parse(&value);
        let mut cache = setup_cache_with_scoped_reuse();
        assert_cached_mnx_matches_fresh(&score, &config, &mut cache);
        let initial = cache.auto_label_margin_state().unwrap();
        assert_eq!(initial.1, 0);

        let previous = score.parts[0].measures[2].clone();
        value["parts"][0]["measures"][2]["sequences"][0]["content"][0]["notes"][0]["pitch"]
            ["octave"] = json!(5);
        score = parse(&value);
        set_classified_measure_edit(&mut cache, &score, 0, 2, &previous);
        assert_cached_mnx_matches_fresh(&score, &config, &mut cache);
        let note_edit = cache.auto_label_margin_state().unwrap();
        assert_eq!(note_edit.0, initial.0);
        assert_eq!(note_edit.1, initial.1 + 1);

        // A performer edit is a root edit: the setup is rebuilt and the
        // margins follow the long flute name from the change onward.
        value = performer_document(
            vec![clarinet(), long_flute.clone()],
            &[0, 1, 1, 1, 1, 1, 1, 1],
        );
        value["scores"][0]["_x"] = json!({"viritura":{"instrumentNameDisplay":
            {"firstSystem":"full","subsequentSystems":"short"}}});
        score = parse(&value);
        assert_cached_mnx_matches_fresh(&score, &config, &mut cache);
        let performer_edit = cache.auto_label_margin_state().unwrap();
        assert!(performer_edit.0 .1 > initial.0 .1);
        assert_eq!(performer_edit.1, 0);

        value["scores"][0]["_x"]["viritura"]["instrumentNameDisplay"]["subsequentSystems"] =
            json!("hidden");
        score = parse(&value);
        assert_cached_mnx_matches_fresh(&score, &config, &mut cache);
        let hidden = cache.auto_label_margin_state().unwrap().0;
        assert_eq!(hidden.1, 0.0);

        config.text_styles.staff_label.size_sp *= 1.5;
        config.text_styles.staff_label.bold = true;
        assert_cached_mnx_matches_fresh(&score, &config, &mut cache);
        let styled = cache.auto_label_margin_state().unwrap().0;
        assert!(styled.0 > hidden.0);

        config.sp *= 1.25;
        assert_cached_mnx_matches_fresh(&score, &config, &mut cache);
        let scaled = cache.auto_label_margin_state().unwrap().0;
        assert!(scaled.0 > styled.0);

        let content = value["layouts"][0]["content"].clone();
        value["layouts"][0]["content"] = json!([{
            "type":"group","label":"Woodwinds","symbol":"bracket","content":content,
            "_x":{"viritura":{"showGroupName":true}}
        }]);
        score = parse(&value);
        let grouped = assert_cached_mnx_matches_fresh(&score, &config, &mut cache);
        assert!(grouped.commands.iter().any(|command| matches!(command,
            RenderCommand::DrawRotatedText { text, .. } if text == "Woodwinds"
        )));
        assert!(cache.auto_label_margin_state().unwrap().0 .0 > scaled.0);
    }
}

/// Flute in bars 1 and 3, piccolo in bar 2, each with one whole note at
/// sounding C5, C6, and C5.
fn flute_piccolo_document(use_written: bool, prefers_written: bool) -> Value {
    let mut transposition = interval(-12, -7);
    if prefers_written {
        transposition["prefersWrittenPitches"] = json!(true);
    }
    let mut value = performer_document(
        vec![
            flute(),
            part(
                "picc",
                "Piccolo",
                Some("Picc."),
                "wind.flutes.flute.piccolo",
                transposition,
            ),
        ],
        &[0, 1, 0],
    );
    for (part, bar, octave) in [(0, 0, 5), (1, 1, 6), (0, 2, 5)] {
        value["parts"][part]["measures"][bar]["sequences"][0]["content"][0]["notes"][0]["pitch"]
            ["octave"] = json!(octave);
    }
    value["scores"][0]["useWritten"] = json!(use_written);
    value
}

/// Vertical positions of the three whole notes, in bar order.
fn whole_note_ys(value: &Value) -> Vec<f64> {
    let display = layout_with_mnx_scores(&parse(value), &LayoutConfig::default(), 0);
    let mut heads: Vec<(f64, f64)> = display
        .commands
        .iter()
        .filter_map(|command| match command {
            RenderCommand::DrawGlyph {
                x, y, codepoint, ..
            } if *codepoint == crate::render::smufl::smufl::NOTEHEAD_WHOLE => Some((*x, *y)),
            _ => None,
        })
        .collect();
    heads.sort_by(|a, b| a.0.total_cmp(&b.0));
    heads.into_iter().map(|(_, y)| y).collect()
}

#[test]
fn performer_staff_writes_the_active_parts_octave_transposition() {
    // Written view: the piccolo's sounding C6 is written C5, level with the
    // flute's C5 on either side; the switch back restores no transposition.
    let ys = whole_note_ys(&flute_piccolo_document(true, false));
    assert_eq!(ys.len(), 3);
    assert!((ys[0] - ys[1]).abs() < 1e-6, "{ys:?}");
    assert!((ys[2] - ys[0]).abs() < 1e-6, "{ys:?}");
}

#[test]
fn performer_staff_shows_sounding_pitch_in_concert_view() {
    let ys = whole_note_ys(&flute_piccolo_document(false, false));
    assert_eq!(ys.len(), 3);
    assert!(
        ys[1] < ys[0] - 1.0,
        "the piccolo sounds an octave higher: {ys:?}"
    );
    assert!((ys[2] - ys[0]).abs() < 1e-6, "{ys:?}");
}

#[test]
fn performer_staff_honours_prefers_written_pitches_in_concert_view() {
    let ys = whole_note_ys(&flute_piccolo_document(false, true));
    assert_eq!(ys.len(), 3);
    assert!((ys[0] - ys[1]).abs() < 1e-6, "{ys:?}");
    assert!((ys[2] - ys[0]).abs() < 1e-6, "{ys:?}");
}
