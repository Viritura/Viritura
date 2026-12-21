use crate::layout::page::{
    instrument_change_name, resolve_part_display_names, resolve_required_part_display_names,
};
use crate::layout::resolve::resolve_measures;
use crate::layout::{layout_with_mnx_scores, LayoutConfig};
use crate::model::Score;
use crate::parse::parse_mnx;
use crate::render::{DisplayList, RenderCommand};
use serde_json::{json, Value};

fn interval(half_steps: i32, staff_distance: i32) -> Value {
    json!({"interval":{"halfSteps":half_steps,"staffDistance":staff_distance}})
}

fn note_measure() -> Value {
    json!({"sequences":[{"content":[
        {"duration":{"base":"whole"},"notes":[{"pitch":{"step":"C","octave":4}}]}
    ]}]})
}

fn rest_measure() -> Value {
    json!({"sequences":[{"content":[{"duration":{"base":"whole"},"rest":{}}]}]})
}

/// A clarinet and a violin on separate staves, with authored systems at bars
/// 1 and 3.
fn document() -> Value {
    json!({
        "mnx":{"version":1},
        "global":{"measures":[
            {"id":"m1","time":{"count":4,"unit":4}},{"id":"m2"},{"id":"m3"},{"id":"m4"}
        ]},
        "parts":[
            {"id":"p1","name":"Clarinet","shortName":"Cl.","transposition":interval(2,1),
             "_x":{"viritura":{"instrumentId":"wind.reed.clarinet"}},
             "measures":[note_measure(),note_measure(),note_measure(),note_measure()]},
            {"id":"p2","name":"Violin","shortName":"Vln.",
             "measures":[note_measure(),note_measure(),note_measure(),note_measure()]}
        ],
        "layouts":[{"id":"score","content":[
            {"type":"staff","sources":[{"part":"p1"}],"labelRef":{"ref":"auto"}},
            {"type":"staff","sources":[{"part":"p2"}],"labelRef":{"ref":"auto"}}
        ]}],
        "scores":[{"name":"Score","layout":"score","pages":[{"systems":[{"measure":"m1"},{"measure":"m3"}]}]}]
    })
}

fn part(
    id: &str,
    name: &str,
    short: Option<&str>,
    instrument: Option<&str>,
    transposition: Value,
) -> Value {
    let mut part = json!({"id":id,"name":name});
    if let Some(short) = short {
        part["shortName"] = json!(short);
    }
    if let Some(instrument) = instrument {
        part["_x"] = json!({"viritura":{"instrumentId":instrument}});
    }
    if !transposition.is_null() {
        part["transposition"] = transposition;
    }
    part
}

fn flute(id: &str) -> Value {
    part(
        id,
        "Flute",
        Some("Fl."),
        Some("wind.flutes.flute"),
        Value::Null,
    )
}

fn clarinet_in_a(id: &str) -> Value {
    part(
        id,
        "Clarinet",
        Some("Cl."),
        Some("wind.reed.clarinet"),
        interval(3, 2),
    )
}

/// Make `members` one switching performer who plays `members[plan[bar]]` in
/// each bar, shown on layout staff `staff`. Members replace parts with the
/// same id or are appended.
fn double(value: &mut Value, performer: &str, staff: usize, members: Vec<Value>, plan: &[usize]) {
    let mut changes = Vec::new();
    for (bar, &active) in plan.iter().enumerate() {
        if bar == 0 || plan[bar - 1] != active {
            changes.push(json!({
                "location":{"measure":format!("m{}", bar + 1),"position":{"fraction":[0,1]}},
                "part":members[active]["id"].clone()
            }));
        }
    }
    let ids: Vec<Value> = members.iter().map(|member| member["id"].clone()).collect();
    for (index, mut member) in members.into_iter().enumerate() {
        member["measures"] = plan
            .iter()
            .map(|&active| {
                if active == index {
                    note_measure()
                } else {
                    rest_measure()
                }
            })
            .collect();
        let parts = value["parts"].as_array_mut().unwrap();
        match parts.iter().position(|part| part["id"] == member["id"]) {
            Some(existing) => parts[existing] = member,
            None => parts.push(member),
        }
    }
    value["layouts"][0]["content"][staff]["sources"] =
        ids.iter().map(|id| json!({"part":id})).collect();
    if value["performers"].is_null() {
        value["performers"] = json!([]);
    }
    value["performers"].as_array_mut().unwrap().push(json!({
        "id":performer,"parts":ids,"instrumentChanges":changes
    }));
}

fn clarinet(value: &Value) -> Value {
    let mut part = value["parts"][0].clone();
    part.as_object_mut().unwrap().remove("measures");
    part
}

fn hide_change_labels(value: &mut Value) {
    value["_x"] = json!({"viritura":{"instrumentChangeStyle":{
        "showChangeLabel":false,"showAdvanceReminder":false
    }}});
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

fn part_index(score: &Score, id: &str) -> usize {
    score
        .parts
        .iter()
        .position(|part| part.id.as_deref() == Some(id))
        .unwrap()
}

/// Two clarinet players who each change from B-flat to A clarinet in bar 2;
/// the score shows the first player only.
fn part_header_document(authored: bool) -> Value {
    let mut value = document();
    let first = clarinet(&value);
    let mut second = first.clone();
    second["id"] = json!("p2");
    double(
        &mut value,
        "player1",
        0,
        vec![first, clarinet_in_a("p1a")],
        &[0, 1, 1, 1],
    );
    value["layouts"][0]["content"][1]["sources"] = json!([{"part":"p2"}]);
    double(
        &mut value,
        "player2",
        1,
        vec![second, clarinet_in_a("p2a")],
        &[0, 1, 1, 1],
    );
    value["layouts"][0]["content"]
        .as_array_mut()
        .unwrap()
        .truncate(1);
    value["scores"][0]["name"] = json!("Clarinet in B\u{266d} 1");
    if !authored {
        value["scores"][0].as_object_mut().unwrap().remove("pages");
    }
    value
}

#[test]
fn instrument_names_part_header_resolves_required_tunings_and_keeps_custom_titles() {
    use crate::layout::page::resolve_part_score_name;
    use crate::model::layout::PageSetupRole;

    let score = parse(&part_header_document(false));
    let player = [part_index(&score, "p1"), part_index(&score, "p1a")];
    let resolve = |score: &Score, name: Option<&str>, shown: &[usize], role| {
        let mut definition = score.scores[0].clone();
        definition.name = name.map(str::to_string);
        definition.page_setup_role = role;
        resolve_part_score_name(&definition, score, shown)
    };
    for name in [
        None,
        Some("Clarinet"),
        Some("Clarinet 1"),
        Some("Clarinet in B\u{266d} 1"),
    ] {
        assert_eq!(
            resolve(&score, name, &player, None).as_deref(),
            Some("Clarinet in B\u{266d} 1\nClarinet in A 1"),
        );
    }
    assert_eq!(
        resolve(&score, Some("Reeds player"), &player, None).as_deref(),
        Some("Reeds player"),
    );
    assert_eq!(resolve(&score, Some("Score"), &[0, 1, 2, 3], None), None);
    assert_eq!(resolve(&score, Some("Score"), &[], None), None);
    assert_eq!(
        resolve(&score, Some("Score"), &player, Some(PageSetupRole::Score)),
        None
    );
    assert_eq!(
        resolve(
            &score,
            Some("Combined part"),
            &[0, 1],
            Some(PageSetupRole::Part)
        ),
        Some("Combined part".to_string())
    );
    let mut static_value = document();
    static_value["parts"][0]["name"] = json!("Clarinet 1");
    static_value["parts"][0]
        .as_object_mut()
        .unwrap()
        .remove("_x");
    let static_score = parse(&static_value);
    assert_eq!(
        resolve(&static_score, Some("Clarinet 1"), &[0], None).as_deref(),
        Some("Clarinet in B\u{266d} 1"),
    );
}

#[test]
fn instrument_names_solo_part_uses_header_without_repeating_staff_labels() {
    for authored in [false, true] {
        let mut value = document();
        value["parts"].as_array_mut().unwrap().truncate(1);
        value["parts"][0]["staves"] = json!(2);
        value["layouts"][0]["content"] = json!([{
            "type":"group", "symbol":"brace", "label":"Clarinet",
            "content":[
                {"type":"staff","sources":[{"part":"p1","staff":1,"labelRef":{"ref":"auto"}}]},
                {"type":"staff","sources":[{"part":"p1","staff":2,"labelRef":{"ref":"auto"}}]}
            ]
        }]);
        value["scores"][0]["name"] = json!("Clarinet");
        value["scores"][0]["_x"] = json!({"viritura":{
            "pageSetupRole":"part",
            "instrumentNameDisplay":{"firstSystem":"hidden","subsequentSystems":"hidden"}
        }});
        if !authored {
            value["scores"][0].as_object_mut().unwrap().remove("pages");
        }
        let config = LayoutConfig {
            page_width: Some(800.0),
            ..LayoutConfig::default()
        };
        let display = layout_with_mnx_scores(&parse(&value), &config, 0);
        let labels: Vec<_> = texts(&display)
            .into_iter()
            .filter(|text| text.starts_with("Clarinet") || *text == "Cl.")
            .collect();
        assert_eq!(labels, ["Clarinet in B\u{266d}"], "authored={authored}");

        value["scores"][0]["_x"]["viritura"]["pageSetupRole"] = json!("score");
        let score_display = layout_with_mnx_scores(&parse(&value), &config, 0);
        assert!(
            !texts(&score_display)
                .iter()
                .any(|text| text.starts_with("Clarinet") || *text == "Cl."),
            "full-score roles must not gain a part header, authored={authored}"
        );
    }
}

#[test]
fn instrument_names_group_policy_uses_one_configured_name_per_system() {
    let mut value = document();
    value["parts"].as_array_mut().unwrap().truncate(1);
    value["parts"][0]["name"] = json!("Piano");
    value["parts"][0]["shortName"] = json!("Pno.");
    value["parts"][0]["staves"] = json!(2);
    value["parts"][0].as_object_mut().unwrap().remove("_x");
    value["parts"][0]
        .as_object_mut()
        .unwrap()
        .remove("transposition");
    value["layouts"][0]["content"] = json!([{
        "type":"group", "symbol":"brace", "label":"Keyboard",
        "content":[
            {"type":"staff","sources":[{"part":"p1","staff":1}],"labelRef":{"ref":"auto"}},
            {"type":"staff","sources":[{"part":"p1","staff":2}],"labelRef":{"ref":"auto"}}
        ]
    }]);
    value["scores"][0]["_x"] = json!({"viritura":{
        "pageSetupRole":"score",
        "instrumentNameDisplay":{"firstSystem":"full","subsequentSystems":"short"}
    }});
    let display = layout_with_mnx_scores(
        &parse(&value),
        &LayoutConfig {
            page_width: Some(1000.0),
            ..LayoutConfig::default()
        },
        0,
    );
    let labels: Vec<_> = texts(&display)
        .into_iter()
        .filter(|text| ["Piano", "Pno.", "Keyboard"].contains(text))
        .collect();
    assert_eq!(labels, ["Piano", "Pno."]);
}

/// The text drawn at the part-header frame's left edge.
fn header<'a>(display: &'a DisplayList, config: &LayoutConfig) -> Vec<(f64, &'a str)> {
    display
        .commands
        .iter()
        .filter_map(|command| match command {
            RenderCommand::DrawText { x, y, text, .. }
                if (*x - (config.page_margin_left + 0.6) * config.sp).abs() < 0.01 =>
            {
                Some((*y, text.as_str()))
            }
            _ => None,
        })
        .collect()
}

#[test]
fn instrument_names_part_header_is_multiline_on_authored_inline_and_title_pages() {
    use crate::layout::page::FirstPageHeader;
    use crate::layout::page_turn::TitlePagePolicy;

    for (authored, credits, cover) in [
        (true, false, false),
        (false, false, false),
        (false, true, false),
        (false, true, true),
    ] {
        let mut value = part_header_document(authored);
        if cover {
            value["global"]["measures"] = json!((0..24)
                .map(|index| {
                    if index == 0 {
                        value["global"]["measures"][0].clone()
                    } else {
                        json!({"id":format!("m{}", index + 1)})
                    }
                })
                .collect::<Vec<_>>());
            for part in value["parts"].as_array_mut().unwrap() {
                let measures = part["measures"].as_array_mut().unwrap();
                measures.resize(24, measures[3].clone());
            }
        }
        if credits {
            value["_x"] = json!({"viritura":{"metadata":{"title":"Custom work title"}}});
        }
        let score = parse(&value);
        let mut config = LayoutConfig {
            page_width: Some(1000.0),
            emit_layout_debug: true,
            ..LayoutConfig::default()
        };
        config.page_turns.enabled = cover;
        config.page_turns.title_page = if cover {
            TitlePagePolicy::Always
        } else {
            TitlePagePolicy::Never
        };
        let display = layout_with_mnx_scores(&score, &config, 0);
        let header = header(&display, &config);
        assert_eq!(
            header.len(),
            2,
            "authored={authored}, cover={cover}: {header:?}"
        );
        assert_eq!(header[0].1, "Clarinet in B\u{266d} 1");
        assert_eq!(header[1].1, "Clarinet in A 1");
        assert!(header[1].0 > header[0].0);
        assert!(header
            .iter()
            .all(|(y, text)| *y < config.page_height * config.sp && !text.contains('\n')));
        if credits {
            assert!(texts(&display).contains(&"Custom work title"));
        }
        let first_system = &display.layout_debug.as_ref().unwrap().systems[0];
        if cover {
            assert!(first_system.staff_top_y > config.page_height * config.sp);
        } else {
            let reserved = FirstPageHeader::new(
                score.metadata(),
                Some("Clarinet in B\u{266d} 1\nClarinet in A 1"),
                &config,
            )
            .height();
            assert!(first_system.staff_top_y >= config.page_margin_top * config.sp + reserved);
        }
    }
}

#[test]
fn instrument_names_piccolo_flute_part_header_omits_redundant_concert_tuning() {
    for (authored, explicit_zero, flute_first) in [
        (false, false, false),
        (true, false, false),
        (false, true, false),
        (false, false, true),
    ] {
        let mut value = document();
        let piccolo = part(
            "picc",
            "Piccolo",
            Some("Picc."),
            Some("wind.flutes.flute.piccolo"),
            interval(-12, -7),
        );
        let mut flute = flute("fl");
        if explicit_zero {
            flute["transposition"] = interval(0, 0);
        }
        let (members, expected) = if flute_first {
            (vec![flute, piccolo], ["Flute", "Piccolo"])
        } else {
            (vec![piccolo, flute], ["Piccolo", "Flute"])
        };
        value["parts"] = json!([]);
        value["layouts"][0]["content"]
            .as_array_mut()
            .unwrap()
            .truncate(1);
        double(&mut value, "player", 0, members, &[0, 1, 1, 1]);
        value["scores"][0]["name"] = json!(expected[0]);
        value["scores"][0]["_x"] = json!({"viritura":{"pageSetupRole":"part"}});
        if !authored {
            value["scores"][0].as_object_mut().unwrap().remove("pages");
        }
        let score = parse(&value);
        assert_eq!(
            resolve_required_part_display_names(&score)[0].display_name,
            expected.join("\n")
        );
        let config = LayoutConfig {
            page_width: Some(1000.0),
            ..LayoutConfig::default()
        };
        let display = layout_with_mnx_scores(&score, &config, 0);
        let header: Vec<_> = header(&display, &config)
            .into_iter()
            .map(|(_, text)| text)
            .collect();
        assert_eq!(header, expected);
    }
}

#[test]
fn instrument_names_authored_concert_tuning_is_preserved() {
    let mut value = document();
    let mut flute = flute("fl");
    flute["name"] = json!("Flute in C");
    flute["shortName"] = json!("Fl. in C");
    let first = clarinet(&value);
    double(&mut value, "player", 0, vec![first, flute], &[0, 1, 1, 1]);
    let score = parse(&value);
    let names = resolve_part_display_names(&score.parts);
    let flute = part_index(&score, "fl");
    assert_eq!(names[flute].display_name, "Flute in C");
    assert_eq!(names[flute].display_short_name, "Fl. in C");
}

#[test]
fn instrument_names_custom_part_header_and_layout_label_are_preserved() {
    for authored in [false, true] {
        let mut value = part_header_document(authored);
        value["scores"][0]["name"] = json!("Reeds player");
        value["scores"][0]["_x"] = json!({"viritura":{"pageSetupRole":"part","instrumentNameDisplay":{
            "firstSystem":"full","subsequentSystems":"full"
        }}});
        value["layouts"][0]["content"][0]
            .as_object_mut()
            .unwrap()
            .remove("labelRef");
        value["layouts"][0]["content"][0]["label"] = json!("Custom staff");
        let second_staff = json!({"type":"staff","label":"Custom staff",
            "sources":[{"part":"p2"},{"part":"p2a"}]});
        value["layouts"][0]["content"]
            .as_array_mut()
            .unwrap()
            .push(second_staff);
        let config = LayoutConfig {
            page_width: Some(1000.0),
            ..LayoutConfig::default()
        };
        let display = layout_with_mnx_scores(&parse(&value), &config, 0);
        let ink = texts(&display);
        assert!(ink.contains(&"Reeds player"));
        assert!(ink.contains(&"Custom staff"));
        assert!(!ink.contains(&"Reeds player in B\u{266d}"));
    }
}

#[test]
fn instrument_names_staff_labels_use_system_start_part_while_frontmatter_lists_all_parts() {
    let mut value = document();
    let first = clarinet(&value);
    double(
        &mut value,
        "player",
        0,
        vec![first, flute("fl")],
        &[0, 1, 0, 0],
    );
    hide_change_labels(&mut value);
    let score = parse(&value);
    let required = resolve_required_part_display_names(&score);
    assert_eq!(required[0].display_name, "Clarinet in B\u{266d}\nFlute");
    assert!(resolve_measures(&score, 0)
        .iter()
        .all(|measure| measure.part.expressions.is_none()));
    let display = layout_with_mnx_scores(
        &score,
        &LayoutConfig {
            page_width: Some(1000.0),
            ..LayoutConfig::default()
        },
        0,
    );
    let ink = texts(&display);
    for text in ["Clarinet", "Cl.", "in B\u{266d}"] {
        assert!(ink.contains(&text), "{text}: {ink:?}");
    }
    assert!(!ink.contains(&"Flute"));
    assert!(!ink.contains(&"Fl."));
    // The legacy full-score path names each part's staff.
    let display = crate::layout::full_score::layout_full_score(&score, &LayoutConfig::default());
    assert!(
        texts(&display).iter().any(|text| text.starts_with("Cl")),
        "{:?}",
        texts(&display)
    );
}

#[test]
fn instrument_names_render_only_system_start_part_on_authored_pages_and_auto_breaks() {
    for authored in [true, false] {
        for policy in ["full", "short"] {
            let mut value = document();
            let horn = part(
                "hn",
                "Horn",
                Some("Hn."),
                Some("brass.french-horn"),
                interval(7, 4),
            );
            let first = clarinet(&value);
            double(
                &mut value,
                "player",
                0,
                vec![first, flute("fl"), horn],
                &[0, 1, 1, 2],
            );
            hide_change_labels(&mut value);
            value["scores"][0]["_x"] = json!({"viritura":{
                "instrumentNameDisplay":{"firstSystem":policy,"subsequentSystems":policy},
                "layoutBreaks":[{"measure":"m3","kind":"system"}]
            }});
            if authored {
                value["scores"][0]["pages"] = json!([
                    {"systems":[{"measure":"m1"}]},
                    {"systems":[{"measure":"m3"}]}
                ]);
            } else {
                value["scores"][0].as_object_mut().unwrap().remove("pages");
            }
            let display = layout_with_mnx_scores(
                &parse(&value),
                &LayoutConfig {
                    page_width: Some(800.0),
                    ..LayoutConfig::default()
                },
                0,
            );
            let ink = texts(&display);
            let (clarinet, flute) = if policy == "full" {
                ("Clarinet", "Flute")
            } else {
                ("Cl.", "Fl.")
            };
            assert_eq!(
                ink.iter().filter(|text| **text == clarinet).count(),
                1,
                "{ink:?}"
            );
            assert_eq!(
                ink.iter().filter(|text| **text == flute).count(),
                1,
                "{ink:?}"
            );
            assert!(!ink.contains(&"in C"), "{ink:?}");
            assert!(
                !ink.contains(&"in F"),
                "mid-system change must not change staff label: {ink:?}"
            );
            assert!(!ink.iter().any(|text| text.contains('\n')), "{ink:?}");
        }
    }
}

#[test]
fn instrument_names_octave_tunings_are_musically_distinct() {
    for (name, first, second, expected, reminder) in [
        (
            "Horn",
            interval(2, 1),
            interval(14, 8),
            "Horn in B\u{266d} alto\nHorn in B\u{266d} basso",
            "Hn. in B\u{266d} basso",
        ),
        (
            "Clarinet",
            interval(-3, -2),
            interval(9, 5),
            "Clarinet in E\u{266d} piccolo\nClarinet in E\u{266d} alto",
            "Cl. in E\u{266d} alto",
        ),
        (
            "Flute",
            interval(0, 0),
            interval(-12, -7),
            "Flute in C (sounds C4 for written C4)\nFlute in C (sounds C5 for written C4)",
            "Fl. in C (sounds C5 for written C4)",
        ),
    ] {
        let mut value = document();
        double(
            &mut value,
            "player",
            0,
            vec![
                part("a", name, None, None, first),
                part("b", name, None, None, second),
            ],
            &[0, 1, 0, 0],
        );
        let score = parse(&value);
        let a = part_index(&score, "a");
        assert_eq!(
            resolve_required_part_display_names(&score)[a].display_name,
            expected
        );
        let b = &score.parts[part_index(&score, "b")];
        assert_eq!(instrument_change_name(b, true, true), reminder);
    }
}

#[test]
fn instrument_names_keep_authored_layout_labels_under_every_policy() {
    let mut value = document();
    let first = clarinet(&value);
    double(
        &mut value,
        "player",
        0,
        vec![first, flute("fl")],
        &[0, 1, 1, 1],
    );
    value["layouts"][0]["content"][0]["label"] = json!("Reeds player");
    let config = LayoutConfig {
        page_width: Some(1000.0),
        ..LayoutConfig::default()
    };
    for policy in ["full", "short"] {
        value["scores"][0]["_x"] = json!({"viritura":{"instrumentNameDisplay":{
            "firstSystem":policy,"subsequentSystems":policy
        }}});
        let display = layout_with_mnx_scores(&parse(&value), &config, 0);
        let ink = texts(&display);
        assert_eq!(
            ink.iter().filter(|text| **text == "Reeds player").count(),
            2
        );
        assert!(ink.contains(&"Flute"), "the change label names the flute");
    }
}

#[test]
fn instrument_names_native_static_labels_are_unchanged() {
    let mut value = document();
    value["parts"][0].as_object_mut().unwrap().remove("_x");
    let score = parse(&value);
    let names = resolve_part_display_names(&score.parts);
    assert_eq!(names[0].display_name, "Clarinet in B\u{266d}");
    assert_eq!(names[0].display_short_name, "Cl. in B\u{266d}");
    assert!(resolve_measures(&score, 0)[0].part.expressions.is_none());
}

#[test]
fn instrument_names_number_plain_and_doubling_catalog_instruments_together() {
    let mut value = document();
    let mut plain = clarinet(&value);
    plain["id"] = json!("p2");
    plain["measures"] = json!([
        note_measure(),
        note_measure(),
        note_measure(),
        note_measure()
    ]);
    value["parts"][1] = plain;
    let first = clarinet(&value);
    double(
        &mut value,
        "player",
        0,
        vec![first, flute("fl")],
        &[0, 1, 1, 1],
    );
    let score = parse(&value);
    let names = resolve_part_display_names(&score.parts);
    assert_eq!(names[0].number, Some(1));
    assert_eq!(names[1].number, Some(2));
    let names = resolve_required_part_display_names(&score);
    assert_eq!(names[0].number, None);
    assert_eq!(names[1].number, None);
}

#[test]
fn instrument_names_doubling_players_are_numbered_once_per_player() {
    let mut value = document();
    let mut second = clarinet(&value);
    second["id"] = json!("p2");
    let mut flute_one = flute("fl1");
    flute_one.as_object_mut().unwrap().remove("shortName");
    let mut flute_two = flute_one.clone();
    flute_two["id"] = json!("fl2");
    let first = clarinet(&value);
    double(
        &mut value,
        "player1",
        0,
        vec![first, flute_one],
        &[0, 1, 1, 1],
    );
    double(
        &mut value,
        "player2",
        1,
        vec![second, flute_two],
        &[0, 1, 1, 1],
    );
    let score = parse(&value);
    let names = resolve_part_display_names(&score.parts);
    let (one, two) = (part_index(&score, "fl1"), part_index(&score, "fl2"));
    assert_eq!(names[one].display_name, "Flute 1");
    assert_eq!(names[one].display_short_name, "Fl. 1");
    assert_eq!(names[two].display_short_name, "Fl. 2");
    let required = resolve_required_part_display_names(&score);
    for (index, number) in [(0, 1), (one, 1), (part_index(&score, "p2"), 2), (two, 2)] {
        assert_eq!(required[index].number, Some(number), "part {index}");
    }
}

#[test]
fn instrument_names_rewrite_authored_tuning_and_register_in_both_names() {
    let mut value = document();
    let alto = part(
        "alto",
        "Horn in B\u{266d} alto",
        Some("Hn. in B\u{266d} alto"),
        Some("brass.french-horn"),
        interval(2, 1),
    );
    let mut basso = alto.clone();
    basso["id"] = json!("basso");
    basso["transposition"] = interval(14, 8);
    double(&mut value, "player", 0, vec![alto, basso], &[0, 1, 1, 1]);
    let score = parse(&value);
    let names = resolve_required_part_display_names(&score);
    let alto = part_index(&score, "alto");
    assert_eq!(
        names[alto].display_name,
        "Horn in B\u{266d} alto\nHorn in B\u{266d} basso"
    );
    assert_eq!(
        names[alto].display_short_name,
        "Hn. in B\u{266d} alto\nHn. in B\u{266d} basso"
    );
    assert_eq!(
        instrument_change_name(&score.parts[part_index(&score, "basso")], true, true),
        "Hn. in B\u{266d} basso"
    );
}

#[test]
fn instrument_names_split_sources_keep_each_players_labels() {
    let mut value = document();
    let first = clarinet(&value);
    double(
        &mut value,
        "player",
        0,
        vec![first, flute("fl")],
        &[0, 0, 1, 1],
    );
    hide_change_labels(&mut value);
    value["layouts"][0]["content"] = json!([{
        "type":"staff","sources":[
            {"part":"p1","labelRef":{"ref":"shortName"}},
            {"part":"fl","labelRef":{"ref":"shortName"}},
            {"part":"p2","labelRef":{"ref":"shortName"}}
        ]
    }]);
    let score = parse(&value);
    let display = layout_with_mnx_scores(
        &score,
        &LayoutConfig {
            page_width: Some(1000.0),
            ..LayoutConfig::default()
        },
        0,
    );
    let ink = texts(&display);
    for text in ["Cl.", "Fl.", "Vln."] {
        assert!(ink.contains(&text), "{text}: {ink:?}");
    }
    assert!(!ink.contains(&"Clarinet"));
}
