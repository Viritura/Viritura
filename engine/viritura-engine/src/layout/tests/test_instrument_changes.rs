use crate::layout::measure::layout_measure;
use crate::layout::resolve::{resolve_measures, resolve_measures_for_staff};
use crate::layout::{layout_score, layout_with_mnx_scores, LayoutConfig};
use crate::model::*;
use crate::parse::parse_mnx;
use crate::render::{smufl::smufl, DisplayList, RenderCommand};
use serde_json::{json, Value};

fn interval(half_steps: i32, staff_distance: i32) -> Value {
    json!({"interval": {"halfSteps": half_steps, "staffDistance": staff_distance}})
}

fn document() -> Value {
    let measure = json!({"sequences":[{"content":[
        {"duration":{"base":"whole"},"notes":[{"pitch":{"step":"C","octave":4}}]}
    ]}]});
    json!({
        "mnx":{"version":1},
        "global":{"measures":[
            {"id":"m1","time":{"count":4,"unit":4},"key":{"fifths":0}},
            {"id":"m2"}, {"id":"m3"}, {"id":"m4"}
        ]},
        "parts":[{
            "id":"p1","name":"Clarinet","shortName":"Cl.",
            "transposition":interval(2,1),
            "_x":{"viritura":{
                "initialInstrument":"clarinet",
                "instruments":{
                    "clarinet":{"instrumentId":"wind.reed.clarinet","name":"Clarinet","shortName":"Cl.","transposition":interval(2,1)},
                    "flute":{"instrumentId":"wind.flutes.flute","name":"Flute","shortName":"Fl."},
                    "horn":{"instrumentId":"brass.french-horn","name":"Horn","shortName":"Hn.","transposition":interval(7,4)}
                }
            }},
            "measures":[measure.clone(),measure.clone(),measure.clone(),measure]
        }],
        "layouts":[{"id":"score","content":[{"type":"staff","sources":[{"part":"p1"}],"labelRef":{"ref":"auto"}}]}],
        "scores":[{"name":"Written score","layout":"score","useWritten":true,"pages":[]}]
    })
}

fn parse(value: &Value) -> Score {
    parse_mnx(&value.to_string()).unwrap()
}

#[test]
fn cached_setup_tracks_notes_instrument_changes_and_transposition() {
    use super::test_helpers::{
        assert_cached_mnx_matches_fresh, set_classified_measure_edit, setup_cache_with_scoped_reuse,
    };
    use crate::layout::cache::DirtyRegion;
    use std::sync::Arc;

    for page_width in [None, Some(360.0)] {
        let config = LayoutConfig {
            page_width,
            horizon_chunk_width: page_width.is_none().then_some(200.0),
            ..LayoutConfig::default()
        };
        let mut value = document();
        let mut score = parse(&value);
        let mut cache = setup_cache_with_scoped_reuse();
        assert_cached_mnx_matches_fresh(&score, &config, &mut cache);
        let setup = Arc::clone(cache.score_setup.as_ref().unwrap());
        let timeline = cache.instrument_timeline().unwrap();

        let previous = score.parts[0].measures[1].clone();
        value["parts"][0]["measures"][1]["sequences"][0]["content"][0]["notes"][0]["pitch"]
            ["octave"] = json!(5);
        score = parse(&value);
        let changes = set_classified_measure_edit(&mut cache, &score, 0, 1, &previous);
        assert!(!changes.staff_topology);
        assert!(!changes.instrument_timeline);
        assert!(!changes.repeat_glissandos);
        assert_cached_mnx_matches_fresh(&score, &config, &mut cache);
        assert!(Arc::ptr_eq(&setup, cache.score_setup.as_ref().unwrap()));
        assert!(Arc::ptr_eq(
            &timeline,
            &cache.instrument_timeline().unwrap()
        ));

        let previous = score.parts[0].measures[1].clone();
        value["parts"][0]["measures"][1]["_x"] =
            json!({"viritura":{"instrumentChanges":[{"instrument":"flute"}]}});
        score = parse(&value);
        let changes = set_classified_measure_edit(&mut cache, &score, 0, 1, &previous);
        assert!(changes.instrument_timeline);
        assert!(changes.staff_topology);
        let changed = assert_cached_mnx_matches_fresh(&score, &config, &mut cache);
        assert!(texts(&changed).contains(&"Flute"));
        assert!(!Arc::ptr_eq(&setup, cache.score_setup.as_ref().unwrap()));
        assert!(!Arc::ptr_eq(
            &timeline,
            &cache.instrument_timeline().unwrap()
        ));

        let timeline = cache.instrument_timeline().unwrap();
        value["parts"][0]["transposition"] = interval(7, 4);
        score = parse(&value);
        cache.set_pending_dirty_region(Some(DirtyRegion::local_part_measures(0, 0, vec![true])));
        assert_cached_mnx_matches_fresh(&score, &config, &mut cache);
        assert!(!Arc::ptr_eq(
            &timeline,
            &cache.instrument_timeline().unwrap()
        ));

        let timeline = cache.instrument_timeline().unwrap();
        value["parts"][0]["_x"]["viritura"]["instruments"]["flute"]["name"] = json!("Piccolo");
        score = parse(&value);
        cache.set_pending_dirty_region(Some(DirtyRegion::local_part_measures(0, 0, vec![true])));
        let changed = assert_cached_mnx_matches_fresh(&score, &config, &mut cache);
        assert!(texts(&changed).contains(&"Piccolo"));
        assert!(!Arc::ptr_eq(
            &timeline,
            &cache.instrument_timeline().unwrap()
        ));

        let timeline = cache.instrument_timeline().unwrap();
        value["parts"][0]["measures"][1]["_x"]["viritura"]["instrumentChanges"][0]
            ["transposition"] = interval(-5, -3);
        score = parse(&value);
        cache.set_pending_dirty_region(Some(DirtyRegion::local_part_measures(1, 1, vec![true])));
        let transposed = assert_cached_mnx_matches_fresh(&score, &config, &mut cache);
        assert_ne!(
            serde_json::to_value(&changed).unwrap(),
            serde_json::to_value(&transposed).unwrap()
        );
        assert!(!Arc::ptr_eq(
            &timeline,
            &cache.instrument_timeline().unwrap()
        ));

        let previous = score.parts[0].measures[2].clone();
        let setup = Arc::clone(cache.score_setup.as_ref().unwrap());
        let timeline = cache.instrument_timeline().unwrap();
        value["parts"][0]["measures"][2]["_x"] = json!({"viritura":{"staffMeters":[{
            "staff":1, "meter":{"count":2,"unit":2}, "synchronization":"sharedDuration"
        }]}});
        score = parse(&value);
        let changes = set_classified_measure_edit(&mut cache, &score, 0, 2, &previous);
        assert!(changes.staff_topology);
        assert_cached_mnx_matches_fresh(&score, &config, &mut cache);
        assert!(!Arc::ptr_eq(&setup, cache.score_setup.as_ref().unwrap()));
        assert!(Arc::ptr_eq(
            &timeline,
            &cache.instrument_timeline().unwrap()
        ));

        let setup = Arc::clone(cache.score_setup.as_ref().unwrap());
        value["parts"][0]["measures"][2]
            .as_object_mut()
            .unwrap()
            .remove("_x");
        score = parse(&value);
        cache.set_pending_dirty_region(Some(DirtyRegion::local_part_measures(2, 2, vec![true])));
        assert_cached_mnx_matches_fresh(&score, &config, &mut cache);
        assert!(!Arc::ptr_eq(&setup, cache.score_setup.as_ref().unwrap()));
    }
}

#[test]
fn cached_auto_label_margins_follow_instruments_policies_styles_and_groups() {
    use super::test_helpers::{
        assert_cached_mnx_matches_fresh, set_classified_measure_edit, setup_cache_with_scoped_reuse,
    };

    for page_width in [None, Some(600.0)] {
        let mut config = LayoutConfig {
            page_width,
            horizon_chunk_width: page_width.is_none().then_some(200.0),
            ..LayoutConfig::default()
        };
        let mut value = document();
        add_other_staff(&mut value);
        value["scores"][0]["_x"]["viritura"]["instrumentNameDisplay"] =
            json!({"firstSystem":"full","subsequentSystems":"short"});
        value["parts"][0]["_x"]["viritura"]["instruments"]["flute"]["name"] =
            json!("Contrabass Flute with Extended Label");
        value["parts"][0]["_x"]["viritura"]["instruments"]["flute"]["shortName"] =
            json!("Extended Fl.");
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

        // Without classification the score setup is rebuilt, so the
        // setup-keyed margins are recomputed even for the same local edit.
        value["parts"][0]["measures"][2]["sequences"][0]["content"][0]["notes"][0]["pitch"]
            ["octave"] = json!(4);
        score = parse(&value);
        cache.set_pending_dirty_region(Some(
            crate::layout::cache::DirtyRegion::local_part_measures(
                2,
                2,
                vec![true; score.parts.len()],
            ),
        ));
        assert_cached_mnx_matches_fresh(&score, &config, &mut cache);
        let unclassified = cache.auto_label_margin_state().unwrap();
        assert_eq!(unclassified.0, initial.0);
        assert_eq!(unclassified.1, 0);

        let previous = score.parts[0].measures[1].clone();
        value["parts"][0]["measures"][1]["_x"] =
            json!({"viritura":{"instrumentChanges":[{"instrument":"flute"}]}});
        score = parse(&value);
        set_classified_measure_edit(&mut cache, &score, 0, 1, &previous);
        assert_cached_mnx_matches_fresh(&score, &config, &mut cache);
        let instrument_edit = cache.auto_label_margin_state().unwrap();
        assert!(instrument_edit.0 .0 > initial.0 .0);
        assert!(instrument_edit.0 .1 > initial.0 .1);
        assert_eq!(instrument_edit.1, 0);

        value["scores"][0]["_x"]["viritura"]["instrumentNameDisplay"]["subsequentSystems"] =
            json!("hidden");
        score = parse(&value);
        assert_cached_mnx_matches_fresh(&score, &config, &mut cache);
        let hidden = cache.auto_label_margin_state().unwrap().0;
        assert_eq!(hidden.0, instrument_edit.0 .0);
        assert_eq!(hidden.1, 0.0);

        config.text_styles.staff_label.size_sp *= 1.5;
        config.text_styles.staff_label.bold = true;
        assert_cached_mnx_matches_fresh(&score, &config, &mut cache);
        let styled = cache.auto_label_margin_state().unwrap().0;
        assert!(styled.0 > hidden.0);
        assert_eq!(styled.1, 0.0);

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

#[test]
fn cached_auto_label_margins_follow_undisplayed_instrument_targets() {
    use super::test_helpers::{
        assert_cached_mnx_matches_fresh, set_classified_measure_edit, setup_cache_with_scoped_reuse,
    };

    for page_width in [None, Some(600.0)] {
        let config = LayoutConfig {
            page_width,
            horizon_chunk_width: page_width.is_none().then_some(200.0),
            ..LayoutConfig::default()
        };
        let mut value = document();
        add_other_staff(&mut value);
        value["layouts"][0]["content"]
            .as_array_mut()
            .unwrap()
            .truncate(1);
        value["layouts"][0]["content"][0]["labelRef"] = json!({"ref":"name","target":"p2"});
        value["parts"][1]["_x"] = json!({"viritura":{"instruments":{
            "flute":{"instrumentId":"wind.flutes.flute","name":"Contrabass Flute with Extended Label"}
        }}});
        let mut score = parse(&value);
        let mut cache = setup_cache_with_scoped_reuse();
        assert_cached_mnx_matches_fresh(&score, &config, &mut cache);
        let initial = cache.auto_label_margin_state().unwrap().0;
        let salt = cache.instrument_timeline().unwrap().salt;

        let previous = score.parts[1].measures[1].clone();
        value["parts"][1]["measures"][1]["_x"] =
            json!({"viritura":{"instrumentChanges":[{"instrument":"flute"}]}});
        score = parse(&value);
        set_classified_measure_edit(&mut cache, &score, 1, 1, &previous);
        assert_cached_mnx_matches_fresh(&score, &config, &mut cache);
        assert_eq!(cache.instrument_timeline().unwrap().salt, salt);
        let changed = cache.auto_label_margin_state().unwrap();
        assert!(changed.0 .0 > initial.0);
        assert!(changed.0 .1 > initial.1);
        assert_eq!(changed.1, 0);

        let previous = score.parts[1].measures[1].clone();
        value["parts"][1]["measures"][1]
            .as_object_mut()
            .unwrap()
            .remove("_x");
        score = parse(&value);
        set_classified_measure_edit(&mut cache, &score, 1, 1, &previous);
        assert_cached_mnx_matches_fresh(&score, &config, &mut cache);
        assert_eq!(cache.auto_label_margin_state().unwrap().0, initial);
    }
}

#[test]
fn cached_dependency_facts_match_fresh_scans_after_every_patch_kind() {
    use super::test_helpers::{
        assert_cached_mnx_matches_fresh, set_classified_measure_edit, setup_cache_with_scoped_reuse,
    };
    use crate::layout::cache::{DirtyRegion, LayoutCache};
    use crate::layout::mnx_layout::{retained_and_fresh_dependency_facts, ScoreDependencyFacts};
    use std::sync::Arc;

    #[track_caller]
    fn facts(cache: &LayoutCache, score: &Score) -> ScoreDependencyFacts {
        let (retained, fresh) = retained_and_fresh_dependency_facts(cache, score)
            .expect("automatic flow gathers dependency facts");
        assert_eq!(retained, fresh, "retained facts must equal a fresh scan");
        retained
    }
    let rest = json!({"sequences":[{"content":[{"duration":{"base":"whole"},"rest":{}}]}]});

    for page_width in [None, Some(600.0)] {
        let mut config = LayoutConfig {
            page_width,
            horizon_chunk_width: page_width.is_none().then_some(200.0),
            ..LayoutConfig::default()
        };
        let mut value = document();
        add_other_staff(&mut value);
        value["global"]["measures"][1]["repeatEnd"] = json!({});
        for measure in 0..4 {
            value["parts"][0]["measures"][measure]["sequences"][0]["content"][0]["id"] =
                json!(format!("p1e{measure}"));
        }
        value["parts"][0]["measures"][2]["ottavas"] = json!([{"value":1,
            "position":{"fraction":[0,1]},
            "end":{"measure":"m3","position":{"fraction":[1,1]}}}]);
        let mut score = parse(&value);
        let mut cache = setup_cache_with_scoped_reuse();
        assert_cached_mnx_matches_fresh(&score, &config, &mut cache);
        let initial = facts(&cache, &score);

        // A note edit reuses every setup-derived fact.
        let previous = score.parts[1].measures[3].clone();
        value["parts"][1]["measures"][3]["sequences"][0]["content"][0]["notes"][0]["pitch"]
            ["octave"] = json!(5);
        score = parse(&value);
        let changes = set_classified_measure_edit(&mut cache, &score, 1, 3, &previous);
        assert!(!changes.ottavas);
        assert_cached_mnx_matches_fresh(&score, &config, &mut cache);
        let note = facts(&cache, &score);
        assert!(Arc::ptr_eq(
            &initial.setup.change_indices,
            &note.setup.change_indices
        ));

        let previous = score.parts[0].measures[2].clone();
        value["parts"][0]["measures"][2]["ottavas"][0]["value"] = json!(-1);
        score = parse(&value);
        assert!(set_classified_measure_edit(&mut cache, &score, 0, 2, &previous).ottavas);
        assert_cached_mnx_matches_fresh(&score, &config, &mut cache);
        let ottava = facts(&cache, &score);
        assert_ne!(ottava.paged_ottavas, note.paged_ottavas);
        assert!(Arc::ptr_eq(
            &note.setup.change_indices,
            &ottava.setup.change_indices
        ));

        let previous = score.parts[0].measures[1].clone();
        value["parts"][0]["measures"][1]["sequences"][0]["content"][0]["_x"] =
            json!({"viritura":{"glissandos":[{"target":"p1e2","style":"straight"}]}});
        score = parse(&value);
        assert!(set_classified_measure_edit(&mut cache, &score, 0, 1, &previous).repeat_glissandos);
        assert_cached_mnx_matches_fresh(&score, &config, &mut cache);
        let glissando = facts(&cache, &score);

        let previous = score.parts[0].measures[1].clone();
        value["parts"][0]["measures"][1]["_x"] =
            json!({"viritura":{"instrumentChanges":[{"instrument":"flute"}]}});
        score = parse(&value);
        set_classified_measure_edit(&mut cache, &score, 0, 1, &previous);
        assert_cached_mnx_matches_fresh(&score, &config, &mut cache);
        let instrument = facts(&cache, &score);
        assert_ne!(
            instrument.setup.change_indices,
            glissando.setup.change_indices
        );
        assert_ne!(instrument.setup.labels, glissando.setup.labels);

        value["parts"][0]["transposition"] = interval(7, 4);
        score = parse(&value);
        cache.set_pending_dirty_region(Some(DirtyRegion::local_part_measures(
            0,
            0,
            vec![true, true],
        )));
        assert_cached_mnx_matches_fresh(&score, &config, &mut cache);
        let transposed = facts(&cache, &score);
        assert_ne!(transposed.instrument_state, instrument.instrument_state);

        value["global"]["measures"]
            .as_array_mut()
            .unwrap()
            .insert(3, json!({"id":"m9"}));
        for part in value["parts"].as_array_mut().unwrap() {
            part["measures"]
                .as_array_mut()
                .unwrap()
                .insert(3, rest.clone());
        }
        score = parse(&value);
        assert_cached_mnx_matches_fresh(&score, &config, &mut cache);
        assert_ne!(
            facts(&cache, &score).setup.endings,
            transposed.setup.endings
        );
        value["global"]["measures"]
            .as_array_mut()
            .unwrap()
            .remove(3);
        for part in value["parts"].as_array_mut().unwrap() {
            part["measures"].as_array_mut().unwrap().remove(3);
        }
        score = parse(&value);
        assert_cached_mnx_matches_fresh(&score, &config, &mut cache);
        assert_eq!(
            facts(&cache, &score).setup.endings,
            transposed.setup.endings
        );

        let mut viola = value["parts"][1].clone();
        viola["id"] = json!("p3");
        viola["name"] = json!("Viola");
        viola["shortName"] = json!("Vla.");
        value["parts"].as_array_mut().unwrap().push(viola);
        value["layouts"][0]["content"]
            .as_array_mut()
            .unwrap()
            .push(json!({"type":"staff","sources":[{"part":"p3"}],"labelRef":{"ref":"auto"}}));
        score = parse(&value);
        assert_cached_mnx_matches_fresh(&score, &config, &mut cache);
        assert_ne!(facts(&cache, &score).setup.labels, transposed.setup.labels);
        value["parts"].as_array_mut().unwrap().pop();
        value["layouts"][0]["content"].as_array_mut().unwrap().pop();
        score = parse(&value);
        assert_cached_mnx_matches_fresh(&score, &config, &mut cache);
        assert_eq!(facts(&cache, &score).setup.labels, transposed.setup.labels);

        let content = value["layouts"][0]["content"].clone();
        value["layouts"][0]["content"] = json!([{
            "type":"group","label":"Ensemble","symbol":"bracket","content":content,
            "_x":{"viritura":{"showGroupName":true}}
        }]);
        score = parse(&value);
        assert_cached_mnx_matches_fresh(&score, &config, &mut cache);
        assert_ne!(facts(&cache, &score).setup.labels, transposed.setup.labels);

        config.sp *= 1.25;
        assert_cached_mnx_matches_fresh(&score, &config, &mut cache);
        facts(&cache, &score);
    }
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

    let mut value = document();
    let mut other = value["parts"][0].clone();
    other["id"] = json!("p2");
    other["name"] = json!("Clarinet 2");
    other["shortName"] = json!("Cl. 2");
    value["parts"].as_array_mut().unwrap().push(other);
    value["layouts"][0]["content"]
        .as_array_mut()
        .unwrap()
        .push(json!({"type":"staff","sources":[{"part":"p2"}],"labelRef":{"ref":"auto"}}));
    // Each part sounds at the start of bar 2 and rests until its bar-4 change,
    // so both reminders anchor in bar 2.
    for part in 0..2 {
        let measures = &mut value["parts"][part]["measures"];
        measures[1]["sequences"] = json!([{"content":[
            {"duration":{"base":"quarter"},"notes":[{"pitch":{"step":"D","octave":4}}]},
            {"duration":{"base":"half","dots":1},"rest":{}}
        ]}]);
        measures[2]["sequences"] = json!([{"content":[{"duration":{"base":"whole"},"rest":{}}]}]);
        measures[3]["_x"] = json!({"viritura":{"instrumentChanges":[{"instrument":"flute"}]}});
    }

    for page_width in [None, Some(600.0)] {
        let config = LayoutConfig {
            page_width,
            horizon_chunk_width: page_width.is_none().then_some(200.0),
            ..LayoutConfig::default()
        };
        let mut value = value.clone();
        let mut score = parse(&value);
        let mut cache = setup_cache_with_scoped_reuse();
        assert_cached_mnx_matches_fresh(&score, &config, &mut cache);
        let initial = instrument_state(&cache, &score, &[0, 1]);
        assert_eq!(
            reminder_expression(&resolve_measures(&score, 0)[1].part)
                .unwrap()
                .position
                .fraction,
            (0, 1)
        );

        // A distant pitch edit re-anchors only the edited part, and its
        // reminder stays put.
        let previous = score.parts[1].measures[0].clone();
        value["parts"][1]["measures"][0]["sequences"][0]["content"][0]["notes"][0]["pitch"]
            ["octave"] = json!(5);
        score = parse(&value);
        set_classified_measure_edit(&mut cache, &score, 1, 0, &previous);
        assert_cached_mnx_matches_fresh(&score, &config, &mut cache);
        assert_eq!(instrument_state(&cache, &score, &[1]), initial);

        // Silencing bar 2 of the first part moves its reminder two bars before
        // the edited bar's change, outside the dirty range.
        let previous = score.parts[0].measures[1].clone();
        value["parts"][0]["measures"][1]["sequences"] =
            json!([{"content":[{"duration":{"base":"whole"},"rest":{}}]}]);
        score = parse(&value);
        set_classified_measure_edit(&mut cache, &score, 0, 1, &previous);
        assert_cached_mnx_matches_fresh(&score, &config, &mut cache);
        assert_ne!(instrument_state(&cache, &score, &[0]), initial);
        let resolved = resolve_measures(&score, 0);
        assert!(has_reminder(&resolved[0].part));
        assert!(!has_reminder(&resolved[1].part));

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
fn cached_authored_timelines_follow_reminders_and_instrument_changes() {
    use super::test_helpers::{set_classified_measure_edit, setup_cache_with_scoped_reuse};
    use crate::layout::cache::{DirtyRegion, LayoutCache};
    use std::sync::Arc;

    for page_width in [None, Some(360.0)] {
        let config = LayoutConfig {
            page_width,
            ..LayoutConfig::default()
        };
        let mut value = document();
        value["scores"][0]["layout"].take();
        value["scores"][0]["pages"] =
            json!([{"layout":"score","systems":[{"measure":"m1"},{"measure":"m3"}]}]);
        sounding_then_rest(&mut value, 2);
        set_reminder(&mut value, 3, json!({}), json!({}));
        let mut score = parse(&value);
        let mut cache = setup_cache_with_scoped_reuse();
        let compare = |score: &Score, cache: &mut LayoutCache| {
            // Authored width paths can differ below the renderer's f32 precision.
            let cached =
                crate::layout::layout_with_mnx_scores_cached(score, &config, 0, Some(cache));
            let fresh = layout_with_mnx_scores(score, &config, 0);
            assert_eq!(cached.to_binary(), fresh.to_binary());
            cached
        };
        let before = compare(&score, &mut cache);
        assert!(texts(&before).contains(&"To Fl."));
        assert!(reminder_expression(&resolve_measures(&score, 0)[2].part).is_some());
        let setup = Arc::clone(cache.score_setup.as_ref().unwrap());
        let timeline = setup.authored_part_timeline(0).unwrap();

        let previous = score.parts[0].measures[2].clone();
        value["parts"][0]["measures"][2]["sequences"] =
            json!([{"content":[{"duration":{"base":"whole"},"rest":{}}]}]);
        score = parse(&value);
        let changes = set_classified_measure_edit(&mut cache, &score, 0, 2, &previous);
        assert!(!changes.instrument_timeline);
        let moved = compare(&score, &mut cache);
        assert!(texts(&moved).contains(&"To Fl."));
        let resolved = resolve_measures(&score, 0);
        assert!(reminder_expression(&resolved[2].part).is_none());
        assert!(reminder_expression(&resolved[1].part).is_some());
        assert!(Arc::ptr_eq(&setup, cache.score_setup.as_ref().unwrap()));
        assert!(std::ptr::eq(
            timeline,
            cache
                .score_setup
                .as_ref()
                .unwrap()
                .authored_part_timeline(0)
                .unwrap()
        ));

        let previous = score.parts[0].measures[3].clone();
        value["parts"][0]["measures"][3]["_x"]["viritura"]["instrumentChanges"][0]["instrument"] =
            json!("horn");
        score = parse(&value);
        let changes = set_classified_measure_edit(&mut cache, &score, 0, 3, &previous);
        assert!(changes.instrument_timeline);
        let changed = compare(&score, &mut cache);
        assert!(texts(&changed).contains(&"To Hn."));
        let changed_setup = Arc::clone(cache.score_setup.as_ref().unwrap());
        assert!(!Arc::ptr_eq(&setup, &changed_setup));
        assert!(!std::ptr::eq(
            timeline,
            changed_setup.authored_part_timeline(0).unwrap()
        ));

        value["parts"][0]["transposition"] = interval(7, 4);
        score = parse(&value);
        cache.set_pending_dirty_region(Some(DirtyRegion::local_part_measures(0, 0, vec![true])));
        compare(&score, &mut cache);
        assert!(!Arc::ptr_eq(
            &changed_setup,
            cache.score_setup.as_ref().unwrap()
        ));
    }
}

#[test]
fn cached_authored_retention_follows_distant_reminders_ottavas_and_endings() {
    use super::test_helpers::{set_classified_measure_edit, setup_cache_with_scoped_reuse};
    use crate::layout::cache::{DirtyRegion, LayoutCache};
    use std::sync::Arc;

    let rest = json!([{"content":[{"duration":{"base":"whole"},"rest":{}}]}]);
    for page_width in [None, Some(360.0)] {
        let config = LayoutConfig {
            page_width,
            ..LayoutConfig::default()
        };
        let mut value = document();
        value["scores"][0]["pages"] = json!([{"systems":[{"measure":"m1"},{"measure":"m3"}]}]);
        value["parts"][0]["measures"][1]["sequences"] = rest.clone();
        value["parts"][0]["measures"][2]["sequences"] = rest.clone();
        set_reminder(&mut value, 3, json!({}), json!({}));
        value["parts"][0]["measures"][0]["ottavas"] = json!([{"value":1,
            "position":{"fraction":[0,1]},
            "end":{"measure":"m2","position":{"fraction":[1,1]}}}]);
        let mut score = parse(&value);
        let mut cache = setup_cache_with_scoped_reuse();
        let compare = |score: &Score, cache: &mut LayoutCache| {
            let cached =
                crate::layout::layout_with_mnx_scores_cached(score, &config, 0, Some(cache));
            let fresh = layout_with_mnx_scores(score, &config, 0);
            assert_eq!(cached.to_binary(), fresh.to_binary());
            cached
        };
        assert!(texts(&compare(&score, &mut cache)).contains(&"To Fl."));
        let setup = Arc::clone(cache.score_setup.as_ref().unwrap());

        // The reminder anchors three bars before its change, on a separate system.
        let previous = score.parts[0].measures[0].clone();
        sounding_then_rest(&mut value, 0);
        score = parse(&value);
        let changes = set_classified_measure_edit(&mut cache, &score, 0, 0, &previous);
        assert!(!changes.instrument_timeline && !changes.staff_topology);
        assert!(texts(&compare(&score, &mut cache)).contains(&"To Fl."));
        assert!(reminder_expression(&resolve_measures(&score, 0)[0].part).is_some());
        assert!(Arc::ptr_eq(&setup, cache.score_setup.as_ref().unwrap()));

        let previous = score.parts[0].measures[0].clone();
        value["parts"][0]["measures"][0]["ottavas"][0]["value"] = json!(-1);
        score = parse(&value);
        assert!(set_classified_measure_edit(&mut cache, &score, 0, 0, &previous).ottavas);
        compare(&score, &mut cache);
        assert!(Arc::ptr_eq(&setup, cache.score_setup.as_ref().unwrap()));

        value["global"]["measures"][2]["ending"] = json!({"numbers":[1],"duration":1});
        value["global"]["measures"][2]["repeatEnd"] = json!({});
        score = parse(&value);
        cache.set_pending_dirty_region(Some(DirtyRegion::local_part_measures(2, 2, vec![true])));
        compare(&score, &mut cache);
        assert!(!Arc::ptr_eq(&setup, cache.score_setup.as_ref().unwrap()));
    }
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

fn glyph_count(display: &DisplayList, glyph: u32) -> usize {
    display
        .commands
        .iter()
        .filter(|command| {
            matches!(command,
        RenderCommand::DrawGlyph { codepoint, .. } if *codepoint == glyph)
        })
        .count()
}

#[test]
fn instrument_changes_resolve_defaults_overrides_and_sounding_invariance() {
    let mut value = document();
    value["parts"][0]["measures"][1]["_x"] =
        json!({"viritura":{"instrumentChanges":[{"instrument":"flute"}]}});
    value["parts"][0]["measures"][2]["_x"] =
        json!({"viritura":{"instrumentChanges":[{"transposition":interval(7,4)}]}});
    let score = parse(&value);
    let before = serde_json::to_value(&score.parts[0]).unwrap();
    let resolved = resolve_measures(&score, 0);
    assert_eq!(
        resolved.iter().map(|m| m.transposition).collect::<Vec<_>>(),
        vec![Some((1, 2)), None, Some((4, 7)), Some((4, 7))]
    );
    assert_eq!(
        resolved
            .iter()
            .map(|m| m.active_key.fifths)
            .collect::<Vec<_>>(),
        vec![2, 0, 1, 1]
    );
    assert_eq!(resolved[1].prev_key.fifths, 2);
    let display = layout_score(&score, 0, &LayoutConfig::default());
    assert!(texts(&display).contains(&"Flute"));
    assert!(texts(&display).contains(&"Flute in F"));
    assert_eq!(glyph_count(&display, smufl::ACCIDENTAL_NATURAL), 2);
    assert_eq!(serde_json::to_value(&score.parts[0]).unwrap(), before);
    assert_eq!(
        resolved[2].part.sequences[0].content[0]
            .as_event()
            .unwrap()
            .notes()[0]
            .pitch
            .step,
        "C"
    );
}

#[test]
fn instrument_changes_concert_mode_and_written_preference_are_dynamic() {
    let mut value = document();
    value["scores"][0]["useWritten"] = json!(false);
    let mut octave = interval(-12, -7);
    octave["prefersWrittenPitches"] = json!(true);
    value["parts"][0]["measures"][1]["_x"] =
        json!({"viritura":{"instrumentChanges":[{"transposition":octave}]}});
    value["parts"][0]["measures"][2]["_x"] =
        json!({"viritura":{"instrumentChanges":[{"instrument":"flute"}]}});
    let resolved = resolve_measures(&parse(&value), 0);
    assert_eq!(
        resolved.iter().map(|m| m.transposition).collect::<Vec<_>>(),
        vec![None, Some((-7, -12)), None, None]
    );
    assert!(resolved.iter().all(|m| m.active_key.fifths == 0));
}

fn set_reminder(value: &mut Value, measure: usize, reminder: Value, instruction: Value) {
    value["parts"][0]["measures"][measure]["_x"] = json!({"viritura":{"instrumentChanges":[{
        "instrument":"flute", "instruction":instruction, "reminder":reminder
    }]}});
}

fn sounding_then_rest(value: &mut Value, measure: usize) {
    value["parts"][0]["measures"][measure]["sequences"] = json!([{"content":[
        {"duration":{"base":"quarter","dots":1},"notes":[{"pitch":{"step":"C","octave":4}}]},
        {"duration":{"base":"half"},"rest":{}},
        {"duration":{"base":"eighth"},"rest":{}}
    ]}]);
}

fn has_reminder(measure: &PartMeasure) -> bool {
    reminder_expression(measure).is_some()
}

fn reminder_expression(measure: &PartMeasure) -> Option<&TextExpression> {
    measure
        .expressions
        .iter()
        .flatten()
        .find(|expression| expression.instrument_reminder)
}

#[test]
fn instrument_changes_switch_labels_omit_tuning_for_distinct_instruments() {
    let cases = [
        (
            json!({"instrumentId":"wind.reed.oboe","name":"Oboe","shortName":"Ob.","transposition":interval(0,0)}),
            json!({"instrumentId":"wind.reed.english-horn","name":"English Horn","shortName":"E.Hn.","transposition":interval(7,4)}),
            "E.Hn.",
            "English Horn",
        ),
        (
            json!({"instrumentId":"wind.reed.english-horn","name":"English Horn","shortName":"E.Hn.","transposition":interval(7,4)}),
            json!({"instrumentId":"wind.reed.oboe","name":"Oboe","shortName":"Ob.","transposition":interval(0,0)}),
            "Ob.",
            "Oboe",
        ),
        (
            json!({"instrumentId":"wind.flutes.flute","name":"Flute","shortName":"Fl.","transposition":interval(0,0)}),
            json!({"instrumentId":"wind.flutes.flute.piccolo","name":"Piccolo","shortName":"Picc.","transposition":interval(-12,-7)}),
            "Picc.",
            "Piccolo",
        ),
        (
            json!({"instrumentId":"wind.reed.clarinet.bflat","name":"Clarinet in B♭","shortName":"Cl.","transposition":interval(2,1)}),
            json!({"instrumentId":"wind.reed.clarinet.bass","name":"Bass Clarinet","shortName":"B.Cl.","transposition":interval(14,8)}),
            "B.Cl.",
            "Bass Clarinet",
        ),
        (
            json!({"instrumentId":"wind.reed.oboe","name":"Oboe","shortName":"Ob.","transposition":interval(0,0)}),
            json!({"instrumentId":"wind.reed.clarinet.a","name":"Clarinet in A","transposition":interval(3,2)}),
            "Cl.",
            "Clarinet",
        ),
    ];
    for (initial, destination, expected, arrival) in cases {
        let mut value = document();
        value["parts"][0]["name"] = initial["name"].clone();
        value["parts"][0]["shortName"] = initial["shortName"].clone();
        value["parts"][0]["transposition"] = initial["transposition"].clone();
        value["parts"][0]["_x"]["viritura"]["instruments"]["clarinet"] = initial;
        value["parts"][0]["_x"]["viritura"]["instruments"]["flute"] = destination;
        sounding_then_rest(&mut value, 0);
        set_reminder(&mut value, 1, json!({}), json!({}));
        let score = parse(&value);
        let resolved = resolve_measures(&score, 0);
        assert_eq!(
            reminder_expression(&resolved[0].part)
                .unwrap()
                .text
                .plain_text(),
            format!("To {expected}")
        );
        assert_eq!(
            resolved[1].part.expressions.as_ref().unwrap()[0]
                .text
                .plain_text(),
            arrival
        );
        for display in [
            layout_score(&score, 0, &LayoutConfig::default()),
            layout_with_mnx_scores(&score, &LayoutConfig::default(), 0),
        ] {
            for (id, text) in [
                ("p0/m1/expr-instchange0", arrival.to_string()),
                ("p0/m1/expr-instreminder0", format!("To {expected}")),
            ] {
                assert_eq!(tagged_text(&display, id), Some(text.as_str()), "{id}");
            }
        }
    }
}

#[test]
fn instrument_changes_keep_tuning_for_changes_within_an_instrument() {
    let cases = [
        (
            json!({"instrumentId":"wind.reed.clarinet.bflat","name":"Clarinet in B♭","shortName":"Cl.","transposition":interval(2,1)}),
            json!({"instrumentId":"wind.reed.clarinet.a","name":"Clarinet in A","shortName":"Cl.","transposition":interval(3,2)}),
            json!({"instrument":"flute"}),
            "Cl. in A",
            "Clarinet in A",
        ),
        (
            json!({"instrumentId":"brass.trumpet.bflat","name":"Trumpet in B♭","shortName":"Tpt.","transposition":interval(2,1)}),
            json!({"instrumentId":"brass.trumpet.c","name":"Trumpet in C","shortName":"Tpt.","transposition":interval(0,0)}),
            json!({"instrument":"flute"}),
            "Tpt. in C",
            "Trumpet in C",
        ),
        (
            json!({"instrumentId":"brass.french-horn","name":"Horn in F","shortName":"Hn.","transposition":interval(7,4)}),
            json!({"instrumentId":"wind.flutes.flute","name":"Flute","shortName":"Fl."}),
            json!({"transposition":interval(2,1)}),
            "Hn. in B♭ alto",
            "Horn in B♭ alto",
        ),
        (
            json!({"instrumentId":"wind.reed.clarinet.bflat","name":"Clarinet in B♭","shortName":"Cl.","transposition":interval(2,1)}),
            json!({"instrumentId":"wind.reed.clarinet.bflat","name":"Clarinet in B♭","shortName":"Cl.","transposition":interval(2,1)}),
            json!({"instrument":"flute"}),
            "Cl.",
            "Clarinet",
        ),
    ];
    for (initial, destination, change, expected, arrival) in cases {
        let mut value = document();
        value["parts"][0]["name"] = initial["name"].clone();
        value["parts"][0]["shortName"] = initial["shortName"].clone();
        value["parts"][0]["transposition"] = initial["transposition"].clone();
        value["parts"][0]["_x"]["viritura"]["instruments"]["clarinet"] = initial;
        value["parts"][0]["_x"]["viritura"]["instruments"]["flute"] = destination;
        value["parts"][0]["measures"][1]["_x"] = json!({"viritura":{"instrumentChanges":[change]}});
        sounding_then_rest(&mut value, 0);
        let resolved = resolve_measures(&parse(&value), 0);
        assert_eq!(
            reminder_expression(&resolved[0].part)
                .unwrap()
                .text
                .plain_text(),
            format!("To {expected}")
        );
        assert_eq!(
            resolved[1].part.expressions.as_ref().unwrap()[0]
                .text
                .plain_text(),
            arrival
        );
    }
}

#[test]
fn instrument_changes_preserve_custom_switch_labels() {
    let mut value = document();
    sounding_then_rest(&mut value, 0);
    set_reminder(
        &mut value,
        1,
        json!({"text":"To Fl. in C"}),
        json!({"text":"Fl. in C"}),
    );
    let resolved = resolve_measures(&parse(&value), 0);
    assert_eq!(
        reminder_expression(&resolved[0].part)
            .unwrap()
            .text
            .plain_text(),
        "To Fl. in C"
    );
    assert_eq!(
        resolved[1].part.expressions.as_ref().unwrap()[0]
            .text
            .plain_text(),
        "Fl. in C"
    );
}

#[test]
fn instrument_changes_legacy_transposition_and_first_bar_compare_initial_state() {
    let mut value = document();
    value["parts"][0].as_object_mut().unwrap().remove("_x");
    value["parts"][0]["name"] = json!("Horn in F");
    value["parts"][0]["shortName"] = json!("Hn.");
    value["parts"][0]["transposition"] = interval(7, 4);
    value["parts"][0]["measures"][0]["_x"] = json!({"viritura":{"instrumentChanges":[{
        "transposition":interval(2,1)
    }]}});
    let resolved = resolve_measures(&parse(&value), 0);
    assert_eq!(
        resolved[0].part.expressions.as_ref().unwrap()[0]
            .text
            .plain_text(),
        "Horn in B♭ alto"
    );
}

#[test]
fn instrument_changes_cached_labels_follow_the_immediately_previous_instrument() {
    let mut value = document();
    value["parts"][0]["_x"]["viritura"]["instruments"]["clarinet"]["instrumentId"] =
        json!("wind.reed.clarinet.bflat");
    value["parts"][0]["_x"]["viritura"]["instruments"]["clarinet-a"] = json!({
        "instrumentId":"wind.reed.clarinet.a","name":"Clarinet in A","shortName":"Cl.",
        "transposition":interval(3,2)
    });
    value["parts"][0]["measures"][1]["_x"] =
        json!({"viritura":{"instrumentChanges":[{"instrument":"flute"}]}});
    value["parts"][0]["measures"][2]["_x"] =
        json!({"viritura":{"instrumentChanges":[{"instrument":"clarinet-a"}]}});
    sounding_then_rest(&mut value, 1);
    let config = LayoutConfig::default();
    let mut cache = crate::layout::cache::LayoutCache::new();
    cache.set_range_scope(crate::layout::cache::RangeScope {
        scoped_resolve: true,
        ..Default::default()
    });
    let initial =
        crate::layout::layout_with_mnx_scores_cached(&parse(&value), &config, 0, Some(&mut cache));
    assert_eq!(
        tagged_text(&initial, "p0/m2/expr-instchange0"),
        Some("Clarinet")
    );
    assert_eq!(
        tagged_text(&initial, "p0/m2/expr-instreminder0"),
        Some("To Cl.")
    );

    value["parts"][0]["measures"][1]["_x"]["viritura"]["instrumentChanges"][0]["instrument"] =
        json!("clarinet");
    let score = parse(&value);
    cache.set_pending_dirty_region(Some(
        crate::layout::cache::DirtyRegion::local_part_measures(1, 1, vec![true]),
    ));
    let cached = crate::layout::layout_with_mnx_scores_cached(&score, &config, 0, Some(&mut cache));
    assert_eq!(
        tagged_text(&cached, "p0/m2/expr-instchange0"),
        Some("Clarinet in A")
    );
    assert_eq!(
        tagged_text(&cached, "p0/m2/expr-instreminder0"),
        Some("To Cl. in A")
    );
    assert_eq!(
        serde_json::to_value(cached).unwrap(),
        serde_json::to_value(layout_with_mnx_scores(&score, &config, 0)).unwrap()
    );
}

#[test]
fn instrument_changes_reminders_anchor_sounding_note_and_are_independent() {
    let mut value = document();
    sounding_then_rest(&mut value, 0);
    set_reminder(
        &mut value,
        1,
        json!({}),
        json!({"hidden":true,"text":"Do not print"}),
    );
    let score = parse(&value);
    let resolved = resolve_measures(&score, 0);
    let expression = reminder_expression(&resolved[0].part).unwrap();
    assert_eq!(expression.position.fraction, (0, 1));
    assert_eq!(expression.text.plain_text(), "To Fl.");
    assert!(resolved[1].part.expressions.is_none());
    for display in [
        layout_score(&score, 0, &LayoutConfig::default()),
        layout_with_mnx_scores(&score, &LayoutConfig::default(), 0),
    ] {
        assert_eq!(
            texts(&display)
                .iter()
                .filter(|text| **text == "To Fl.")
                .count(),
            1
        );
        assert!(!texts(&display).contains(&"Do not print"));
    }
    set_reminder(
        &mut value,
        1,
        json!({"hidden":true}),
        json!({"text":"Change now"}),
    );
    let resolved = resolve_measures(&parse(&value), 0);
    assert!(!has_reminder(&resolved[0].part));
    assert_eq!(
        resolved[1].part.expressions.as_ref().unwrap()[0]
            .text
            .plain_text(),
        "Change now"
    );
}

#[test]
fn instrument_changes_house_style_visibility_inherits_and_allows_explicit_overrides() {
    let mut value = document();
    sounding_then_rest(&mut value, 0);
    set_reminder(&mut value, 1, json!({}), json!({}));
    value["_x"] = json!({"viritura":{"instrumentChangeStyle":{
        "showChangeLabel": false, "showAdvanceReminder": false
    }}});
    let resolved = resolve_measures(&parse(&value), 0);
    assert!(!has_reminder(&resolved[0].part));
    assert!(resolved[0].part.expressions.is_none());
    assert!(resolved[1].part.expressions.is_none());
    set_reminder(
        &mut value,
        1,
        json!({"hidden":false}),
        json!({"hidden":false,"text":"Change now"}),
    );
    let resolved = resolve_measures(&parse(&value), 0);
    assert!(has_reminder(&resolved[0].part));
    assert_eq!(
        resolved[1].part.expressions.as_ref().unwrap()[0]
            .text
            .plain_text(),
        "Change now"
    );
    value["_x"]["viritura"]["instrumentChangeStyle"] =
        json!({"showChangeLabel":true,"showAdvanceReminder":true});
    set_reminder(
        &mut value,
        1,
        json!({"hidden":true}),
        json!({"hidden":true}),
    );
    let resolved = resolve_measures(&parse(&value), 0);
    assert!(!has_reminder(&resolved[0].part));
    assert!(resolved[1].part.expressions.is_none());
}

#[test]
fn instrument_changes_house_style_invalidates_cached_directions() {
    let mut value = document();
    sounding_then_rest(&mut value, 0);
    set_reminder(&mut value, 1, json!({}), json!({"text":"Change now"}));
    let mut cache = crate::layout::cache::LayoutCache::new();
    let config = LayoutConfig::default();
    crate::layout::layout_with_mnx_scores_cached(&parse(&value), &config, 0, Some(&mut cache));
    value["_x"] = json!({"viritura":{"instrumentChangeStyle":{
        "showChangeLabel":false,"showAdvanceReminder":false
    }}});
    let score = parse(&value);
    let cached = crate::layout::layout_with_mnx_scores_cached(&score, &config, 0, Some(&mut cache));
    let fresh = layout_with_mnx_scores(&score, &config, 0);
    assert_eq!(texts(&cached), texts(&fresh));
    assert!(!texts(&cached).contains(&"Change now"));
    assert!(!texts(&cached).contains(&"To Fl."));
}

#[test]
fn instrument_changes_invalid_house_style_is_reported() {
    let mut value = document();
    value["_x"] = json!({"viritura":{"instrumentChangeStyle":{"showChangeLabel":"yes"}}});
    let error = parse_mnx(&value.to_string()).unwrap_err();
    assert!(error.to_string().contains("instrumentChangeStyle"));
}

#[test]
fn instrument_changes_reminder_ink_follows_last_note_not_surrounding_rests() {
    let mut value = document();
    value["parts"][0]["measures"][0]["sequences"] = json!([
        {"voice":"1","content":[
            {"duration":{"base":"quarter"},"rest":{}},
            {"duration":{"base":"quarter"},"notes":[{"pitch":{"step":"C","octave":4}}]},
            {"duration":{"base":"half"},"rest":{}}
        ]},
        {"voice":"2","content":[{"duration":{"base":"whole"},"rest":{}}]}
    ]);
    set_reminder(
        &mut value,
        1,
        json!({"text":"To clarinet in A"}),
        json!({"hidden":true}),
    );
    let score = parse(&value);
    let resolved = resolve_measures(&score, 0);
    let expression = resolved[0]
        .part
        .expressions
        .as_ref()
        .unwrap()
        .iter()
        .find(|expression| expression.instrument_reminder)
        .unwrap();
    assert_eq!(expression.position.fraction, (1, 4));
    let config = LayoutConfig::default();
    let ml = layout_measure(&resolved[0], config.sp, 0.0, &config, None, &[], 1.0);
    let events = &ml.voice_layouts[0].events;
    let note_x = events.x(1);
    let rest_x = events.x(2);
    let mut dl = DisplayList::new(800.0, 200.0);
    crate::layout::render_annotations::render_text_expressions(
        &mut dl,
        &ml,
        100.0,
        config.sp,
        &config,
        &[],
        &[],
        None,
        None,
    );
    let text_x = dl
        .commands
        .iter()
        .find_map(|command| match command {
            RenderCommand::DrawText { text, x, .. } if text == "To clarinet in A" => Some(*x),
            _ => None,
        })
        .unwrap();
    assert!((text_x - note_x - 1.68 * config.sp).abs() < 1e-6);
    assert!(text_x > note_x && text_x < rest_x);
}

#[test]
fn instrument_changes_default_reminder_precedes_long_rest_passage_unless_hidden() {
    let mut value = document();
    sounding_then_rest(&mut value, 0);
    for index in 1..3 {
        value["parts"][0]["measures"][index]["sequences"] =
            json!([{"content":[{"duration":{"base":"whole"},"rest":{}}]}]);
    }
    value["parts"][0]["measures"][3]["_x"] = json!({"viritura":{"instrumentChanges":[{
        "transposition":interval(3,2)
    }]}});
    let score = parse(&value);
    let resolved = resolve_measures(&score, 0);
    let reminder = resolved[0]
        .part
        .expressions
        .as_ref()
        .unwrap()
        .iter()
        .find(|expression| expression.instrument_reminder)
        .unwrap();
    assert_eq!(reminder.position.fraction, (0, 1));
    assert_eq!(reminder.text.plain_text(), "To Cl. in A");
    assert!(resolved[3]
        .part
        .expressions
        .as_ref()
        .unwrap()
        .iter()
        .any(|expression| !expression.instrument_reminder
            && expression.text.plain_text() == "Clarinet in A"));
    value["parts"][0]["measures"][3]["_x"]["viritura"]["instrumentChanges"][0]["reminder"] =
        json!({"hidden":true});
    let resolved = resolve_measures(&parse(&value), 0);
    assert!(!has_reminder(&resolved[0].part));
}

#[test]
fn instrument_changes_concert_tuning_uses_short_reminder_and_full_change_name() {
    let mut value = document();
    sounding_then_rest(&mut value, 0);
    value["parts"][0]["_x"]["viritura"]["instruments"]["clarinet"]["name"] =
        json!("Clarinet in B♭");
    value["parts"][0]["_x"]["viritura"]["instruments"]["clarinet"]["shortName"] = json!("Cl");
    value["parts"][0]["measures"][1]["_x"] = json!({"viritura":{"instrumentChanges":[{
        "transposition":interval(0,0)
    }]}});
    let resolved = resolve_measures(&parse(&value), 0);
    assert_eq!(
        reminder_expression(&resolved[0].part)
            .unwrap()
            .text
            .plain_text(),
        "To Cl in C"
    );
    assert!(resolved[1]
        .part
        .expressions
        .iter()
        .flatten()
        .any(|expression| !expression.instrument_reminder
            && expression.text.plain_text() == "Clarinet in C"));
    assert!(resolved[0]
        .part
        .expressions
        .iter()
        .flatten()
        .any(|expression| !expression.instrument_reminder
            && expression.text.plain_text() == "Cl in B♭"));
    let names = crate::layout::page::resolve_required_part_display_names(&parse(&value).parts);
    assert_eq!(names[0].display_name, "Clarinet in B♭\nClarinet in C");
    value["parts"][0]["measures"][1]["_x"]["viritura"]["instrumentChanges"][0]["reminder"] =
        json!({"text":"Prepare C clarinet"});
    let resolved = resolve_measures(&parse(&value), 0);
    assert_eq!(
        reminder_expression(&resolved[0].part)
            .unwrap()
            .text
            .plain_text(),
        "Prepare C clarinet"
    );
}

#[test]
fn instrument_changes_short_label_fallback_uses_new_instrument_not_original_part() {
    let mut value = document();
    sounding_then_rest(&mut value, 0);
    value["parts"][0]["_x"]["viritura"]["instruments"]["flute"]
        .as_object_mut()
        .unwrap()
        .remove("shortName");
    set_reminder(&mut value, 1, json!({}), json!({}));
    let resolved = resolve_measures(&parse(&value), 0);
    assert_eq!(
        reminder_expression(&resolved[0].part)
            .unwrap()
            .text
            .plain_text(),
        "To Fl."
    );
    assert!(resolved[1]
        .part
        .expressions
        .iter()
        .flatten()
        .any(
            |expression| !expression.instrument_reminder && expression.text.plain_text() == "Flute"
        ));
}

#[test]
fn instrument_changes_implied_octaves_use_instrument_names_without_tuning() {
    for (name, short, instrument_id, half_steps, staff_distance, other, other_short, other_id) in [
        (
            "Piccolo",
            "Picc.",
            "wind.flutes.flute.piccolo",
            -12,
            -7,
            "Flute",
            "Fl.",
            "wind.flutes.flute",
        ),
        (
            "Double Bass",
            "Cb.",
            "strings.contrabass",
            12,
            7,
            "Cello",
            "Vc.",
            "strings.cello",
        ),
    ] {
        let mut value = document();
        let transposition = interval(half_steps, staff_distance);
        value["parts"][0]["name"] = json!(name);
        value["parts"][0]["shortName"] = json!(short);
        value["parts"][0]["transposition"] = transposition.clone();
        value["parts"][0]["_x"]["viritura"]["instruments"]["clarinet"] = json!({
            "instrumentId":instrument_id, "name":name, "shortName":short,
            "transposition":transposition
        });
        value["parts"][0]["_x"]["viritura"]["instruments"]["flute"] = json!({
            "instrumentId":other_id, "name":other, "shortName":other_short
        });
        sounding_then_rest(&mut value, 0);
        sounding_then_rest(&mut value, 1);
        set_reminder(&mut value, 1, json!({}), json!({}));
        value["parts"][0]["measures"][2]["_x"] =
            json!({"viritura":{"instrumentChanges":[{"instrument":"clarinet"}]}});

        let score = parse(&value);
        assert_eq!(
            crate::layout::page::initial_instrument_instruction(&score.parts[0]).as_deref(),
            Some(short)
        );
        assert_eq!(
            crate::layout::page::resolve_required_part_display_names(&score.parts)[0].display_name,
            format!("{name}\n{other}")
        );
        for index in [0, 2] {
            let active = crate::layout::page::resolve_part_display_names_at(&score.parts, index);
            assert_eq!(active[0].display_name, name);
            assert_eq!(active[0].display_short_name, short);
        }
        assert_eq!(
            resolve_measures(&score, 0)[0].transposition,
            Some((staff_distance, half_steps))
        );

        for display in [
            layout_score(&score, 0, &LayoutConfig::default()),
            layout_with_mnx_scores(&score, &LayoutConfig::default(), 0),
            crate::layout::layout_full_score(&score, &LayoutConfig::default()),
        ] {
            for (id, expected) in [
                ("p0/m0/expr-instinitial", short.to_string()),
                ("p0/m1/expr-instreminder0", format!("To {other_short}")),
                ("p0/m1/expr-instchange0", other.to_string()),
                ("p0/m2/expr-instreminder0", format!("To {short}")),
                ("p0/m2/expr-instchange0", name.to_string()),
            ] {
                assert_eq!(tagged_text(&display, id), Some(expected.as_str()), "{id}");
            }
        }

        value["parts"][0]["_x"]["viritura"]["instruments"]["clarinet"]["shortName"] =
            json!(format!("{short} in C"));
        assert_eq!(
            crate::layout::page::initial_instrument_instruction(&parse(&value).parts[0]),
            Some(format!("{short} in C"))
        );
        value["parts"][0]["_x"]["viritura"]["instruments"]["clarinet"]
            .as_object_mut()
            .unwrap()
            .remove("transposition");
        value["parts"][0]["measures"][2]["_x"]["viritura"]["instrumentChanges"][0]
            ["transposition"] = interval(half_steps, staff_distance);
        assert_eq!(
            crate::layout::page::initial_instrument_instruction(&parse(&value).parts[0]),
            Some(format!("{short} in C"))
        );
    }
}

#[test]
fn instrument_changes_noninitial_octave_override_is_not_an_implied_default() {
    let mut value = document();
    value["parts"][0]["name"] = json!("Piccolo");
    value["parts"][0]["shortName"] = json!("Picc.");
    value["parts"][0]["transposition"] = interval(-12, -7);
    value["parts"][0]["_x"]["viritura"]["instruments"]["clarinet"] = json!({
        "instrumentId":"wind.flutes.flute.piccolo", "name":"Piccolo", "shortName":"Picc.",
        "transposition":interval(-12,-7)
    });
    value["parts"][0]["measures"][1]["_x"] = json!({
        "viritura":{"instrumentChanges":[{"instrument":"flute","transposition":interval(-12,-7)}]}
    });
    let score = parse(&value);
    let active = crate::layout::page::resolve_part_display_names_at(&score.parts, 1);
    assert_eq!(
        active[0].display_name,
        "Flute in C (sounds C5 for written C4)"
    );
}

#[test]
fn instrument_changes_octave_tuning_changes_still_distinguish_the_same_instrument() {
    let mut value = document();
    value["parts"][0]["name"] = json!("Flute");
    value["parts"][0]["shortName"] = json!("Fl.");
    value["parts"][0]["transposition"] = interval(0, 0);
    value["parts"][0]["_x"]["viritura"]["instruments"]["clarinet"] = json!({
        "instrumentId":"wind.flutes.flute", "name":"Flute", "shortName":"Fl.",
        "transposition":interval(-12,-7)
    });
    sounding_then_rest(&mut value, 0);
    value["parts"][0]["measures"][1]["_x"] =
        json!({"viritura":{"instrumentChanges":[{"transposition":interval(-12,-7)}]}});
    let score = parse(&value);
    let resolved = resolve_measures(&score, 0);
    assert_eq!(
        reminder_expression(&resolved[0].part)
            .unwrap()
            .text
            .plain_text(),
        "To Fl. in C (sounds C5 for written C4)"
    );
    assert_eq!(
        resolved[1].part.expressions.as_ref().unwrap()[0]
            .text
            .plain_text(),
        "Flute in C (sounds C5 for written C4)"
    );
}

#[test]
fn instrument_changes_initial_label_clears_stems_after_opening_rest() {
    let mut value = document();
    value["parts"][0]["measures"][0]["sequences"] = json!([{"content":[
        {"duration":{"base":"eighth"},"rest":{}},
        {"duration":{"base":"eighth"},"stemDirection":"up","notes":[{"pitch":{"step":"D","octave":5}}]},
        {"duration":{"base":"half","dots":1},"rest":{}}
    ]}]);
    value["parts"][0]["measures"][3]["_x"] =
        json!({"viritura":{"instrumentChanges":[{"transposition":interval(3,2)}]}});
    let score = parse(&value);
    let mut resolved = resolve_measures(&score, 0);
    resolved[0]
        .part
        .expressions
        .as_mut()
        .unwrap()
        .retain(|expression| !expression.instrument_reminder);
    let config = LayoutConfig::default();
    let ml = layout_measure(&resolved[0], config.sp, 0.0, &config, None, &[], 1.0);
    let events = &ml.voice_layouts[0].events;
    assert!(events.stem_up(1));
    let top_position = events
        .note_positions(1)
        .iter()
        .copied()
        .fold(f64::INFINITY, f64::min);
    let stem_tip = 100.0 + top_position * config.sp * 0.5 - config.stem_length * config.sp;
    let mut dl = DisplayList::new(800.0, 200.0);
    crate::layout::render_annotations::render_text_expressions(
        &mut dl,
        &ml,
        100.0,
        config.sp,
        &config,
        &[],
        &[],
        None,
        None,
    );
    let baseline = dl
        .commands
        .iter()
        .find_map(|command| match command {
            RenderCommand::DrawText { text, y, .. } if text == "Cl. in B♭" => Some(*y),
            _ => None,
        })
        .unwrap();
    assert!(
        baseline < stem_tip - 0.1 * config.sp,
        "initial text must clear following stem: {baseline} versus {stem_tip}"
    );
}

#[test]
fn instrument_changes_reminders_require_a_sounding_anchor_and_a_gap() {
    let mut value = document();
    set_reminder(&mut value, 1, json!({}), json!({"hidden":true}));
    assert!(resolve_measures(&parse(&value), 0)
        .iter()
        .all(|m| !has_reminder(&m.part)));
    value["parts"][0]["measures"][0]["sequences"] =
        json!([{"content":[{"duration":{"base":"whole"},"rest":{}}]}]);
    assert!(resolve_measures(&parse(&value), 0)
        .iter()
        .all(|m| !has_reminder(&m.part)));
    set_reminder(&mut value, 0, json!({}), json!({"hidden":true}));
    assert!(!has_reminder(&resolve_measures(&parse(&value), 0)[0].part));
}

#[test]
fn instrument_changes_reminders_use_latest_polyphonic_release_and_tie_continuations() {
    let mut value = document();
    value["parts"][0]["measures"][0]["sequences"] = json!([
        {"voice":"1","content":[
            {"duration":{"base":"quarter"},"notes":[{"id":"a","pitch":{"step":"C","octave":4},"ties":[{"target":"b"}]}]},
            {"duration":{"base":"half","dots":1},"rest":{}}
        ]},
        {"voice":"2","content":[
            {"duration":{"base":"half","dots":1},"notes":[{"pitch":{"step":"E","octave":4}}]},
            {"duration":{"base":"quarter"},"rest":{}}
        ]}
    ]);
    value["parts"][0]["measures"][1]["sequences"] = json!([{"content":[
        {"duration":{"base":"half"},"notes":[{"id":"b","pitch":{"step":"C","octave":4}}]},
        {"duration":{"base":"half"},"rest":{}}
    ]}]);
    set_reminder(
        &mut value,
        2,
        json!({"text":"Ready"}),
        json!({"hidden":true}),
    );
    let resolved = resolve_measures(&parse(&value), 0);
    assert!(!has_reminder(&resolved[0].part));
    let expression = reminder_expression(&resolved[1].part).unwrap();
    assert_eq!(expression.position.fraction, (0, 1));
    assert_eq!(expression.text.plain_text(), "Ready");
    // A tie extending beyond the declaration leaves no safe advance gap.
    value["parts"][0]["measures"][1]["sequences"][0]["content"][0]["notes"][0]["ties"] =
        json!([{"target":"c"}]);
    value["parts"][0]["measures"][2]["sequences"][0]["content"][0]["notes"][0]["id"] = json!("c");
    assert!(!has_reminder(&resolve_measures(&parse(&value), 0)[1].part));
}

#[test]
fn instrument_changes_reminders_resolve_tuplets_and_boundary_releases() {
    let mut value = document();
    value["parts"][0]["measures"][0]["sequences"] = json!([{"content":[
        {"type":"tuplet","inner":{"duration":{"base":"eighth"},"multiple":3},
         "outer":{"duration":{"base":"eighth"},"multiple":2},"content":[
            {"duration":{"base":"eighth"},"notes":[{"pitch":{"step":"C","octave":4}}]},
            {"duration":{"base":"quarter"},"rest":{}}
         ]},
        {"duration":{"base":"half","dots":1},"rest":{}}
    ]}]);
    set_reminder(&mut value, 1, json!({}), json!({"hidden":true}));
    assert_eq!(
        reminder_expression(&resolve_measures(&parse(&value), 0)[0].part)
            .unwrap()
            .position
            .fraction,
        (0, 1)
    );
    value["parts"][0]["measures"][0]["sequences"] =
        document()["parts"][0]["measures"][0]["sequences"].clone();
    value["parts"][0]["measures"][1]["sequences"] =
        json!([{"content":[{"duration":{"base":"whole"},"rest":{}}]}]);
    value["parts"][0]["measures"][1]
        .as_object_mut()
        .unwrap()
        .remove("_x");
    set_reminder(&mut value, 3, json!({}), json!({"hidden":true}));
    value["parts"][0]["measures"][2]["sequences"] =
        json!([{"content":[{"duration":{"base":"whole"},"rest":{}}]}]);
    assert_eq!(
        reminder_expression(&resolve_measures(&parse(&value), 0)[0].part)
            .unwrap()
            .position
            .fraction,
        (0, 1)
    );
}

#[test]
fn instrument_changes_pitch_based_transposition_defaults_preserve_spelling_and_octaves() {
    let mut value = document();
    for (half_steps, staff_distance, expected) in [
        (9, 5, "Clarinet in E♭ alto"),
        (1, 1, "Clarinet in B"),
        (-1, 0, "Clarinet in C♯"),
        (-12, -7, "Clarinet in C (sounds C5 for written C4)"),
        (12, 7, "Clarinet in C (sounds C3 for written C4)"),
    ] {
        value["parts"][0]["measures"][1]["_x"] = json!({"viritura":{"instrumentChanges":[{
            "transposition":interval(half_steps,staff_distance)
        }]}});
        assert_eq!(
            resolve_measures(&parse(&value), 0)[1]
                .part
                .expressions
                .as_ref()
                .unwrap()[0]
                .text
                .plain_text(),
            expected
        );
    }
}

#[test]
fn instrument_changes_initial_definition_fallback_and_native_precedence() {
    let mut value = document();
    value["parts"][0]
        .as_object_mut()
        .unwrap()
        .remove("transposition");
    assert_eq!(
        resolve_measures(&parse(&value), 0)[0].transposition,
        Some((1, 2))
    );
    value["parts"][0]["transposition"] = interval(7, 4);
    assert_eq!(
        resolve_measures(&parse(&value), 0)[0].transposition,
        Some((4, 7))
    );
}

#[test]
fn instrument_changes_authored_hidden_and_zero_reset_survive_mnx_layout() {
    let mut value = document();
    value["parts"][0]["measures"][1]["_x"] = json!({"viritura":{"instrumentChanges":[{
        "instrument":"horn","transposition":interval(2,1),"instruction":{"text":"Take the other horn"}
    }]}});
    value["parts"][0]["measures"][2]["_x"] = json!({"viritura":{"instrumentChanges":[{
        "transposition":interval(0,0),"instruction":{"hidden":true}
    }]}});
    let score = parse(&value);
    let resolved = resolve_measures(&score, 0);
    assert_eq!(resolved[1].transposition, Some((1, 2)));
    assert_eq!(resolved[2].transposition, Some((0, 0)));
    assert_eq!(resolved[3].active_key.fifths, 0);
    let display = layout_with_mnx_scores(&score, &LayoutConfig::default(), 0);
    let text = texts(&display);
    assert!(text.contains(&"Take the other horn"));
    assert!(!text.contains(&"To Horn"));
    assert!(!text.contains(&"in C"));
    assert_eq!(glyph_count(&display, smufl::ACCIDENTAL_NATURAL), 2);
}

#[test]
fn instrument_changes_multistaff_state_shared_instruction_once() {
    let mut value = document();
    value["parts"][0]["staves"] = json!(2);
    value["parts"][0]["measures"][1]["_x"] =
        json!({"viritura":{"instrumentChanges":[{"instrument":"flute"}]}});
    let score = parse(&value);
    let upper = resolve_measures_for_staff(&score, 0, 1);
    let lower = resolve_measures_for_staff(&score, 0, 2);
    assert_eq!(upper[2].transposition, lower[2].transposition);
    assert!(upper[1]
        .part
        .expressions
        .as_ref()
        .is_some_and(|e| !e.is_empty()));
    assert!(lower[1].part.expressions.is_none());
}

#[test]
fn instrument_changes_fractional_positions_fail_full_parse_and_patch_promotion() {
    let mut value = document();
    for fraction in [[1, 4], [2, 4], [1, 1], [0, 0]] {
        value["parts"][0]["measures"][1]["_x"] = json!({"viritura":{"instrumentChanges":[{
            "position":{"fraction":fraction},"instrument":"flute","instruction":{"hidden":true}
        }]}});
        let error = parse_mnx(&value.to_string()).unwrap_err().to_string();
        assert!(error.contains("bar-start changes only"), "{error}");
        let patch_error =
            crate::promote::promote_part_measure_json(&value["parts"][0]["measures"][1])
                .unwrap_err();
        assert!(matches!(
            patch_error,
            crate::promote::PromoteError::UnsupportedInstrumentChange(_)
        ));
    }
    value["parts"][0]["measures"][1]["_x"] = json!({"viritura":{"instrumentChanges":[{
        "position":{"fraction":[0,8]},"instrument":"flute"
    }]}});
    assert!(resolve_measures(&parse(&value), 0)[1]
        .transposition
        .is_none());
}

#[test]
fn instrument_changes_incompatible_sources_get_independent_written_staves() {
    let mut value = document();
    let mut second = value["parts"][0].clone();
    second["id"] = json!("p2");
    value["parts"].as_array_mut().unwrap().push(second);
    value["layouts"][0]["content"][0]["sources"] = json!([{"part":"p1"},{"part":"p2"}]);
    value["parts"][1]["measures"][1]["_x"] =
        json!({"viritura":{"instrumentChanges":[{"instrument":"flute"}]}});
    let score = parse(&value);
    let display = layout_with_mnx_scores(&score, &LayoutConfig::default(), 0);
    // The opening clarinets share one notehead. After the change both voices
    // remain: source 1 displays D4; source 2 displays C4.
    assert_eq!(glyph_count(&display, smufl::NOTEHEAD_WHOLE), 7);
    assert_eq!(
        display
            .measure_bounds
            .iter()
            .filter(|bounds| bounds.index == 0)
            .count(),
        1
    );
    for index in 1..4 {
        assert_eq!(
            display
                .measure_bounds
                .iter()
                .filter(|bounds| bounds.index == index)
                .count(),
            2
        );
    }
    assert!(texts(&display).contains(&"Flute"));
}

#[test]
fn instrument_changes_separation_preserves_legacy_concert_pitch_source_layout() {
    let mut value = document();
    value["parts"][0].as_object_mut().unwrap().remove("_x");
    let mut second = value["parts"][0].clone();
    second["id"] = json!("p2");
    second.as_object_mut().unwrap().remove("transposition");
    value["parts"].as_array_mut().unwrap().push(second);
    value["layouts"][0]["content"][0]["sources"] = json!([{"part":"p1"},{"part":"p2"}]);
    let staff_count = |value: &Value| {
        let score = parse(value);
        layout_with_mnx_scores(&score, &LayoutConfig::default(), 0)
            .measure_bounds
            .iter()
            .map(|bound| bound.staff_index)
            .collect::<std::collections::HashSet<_>>()
            .len()
    };
    value["scores"][0]["useWritten"] = json!(false);
    assert_eq!(
        staff_count(&value),
        1,
        "compatible concert pitches must preserve the authored staff"
    );
    value["scores"][0]["useWritten"] = json!(true);
    assert_eq!(
        staff_count(&value),
        2,
        "incompatible written pitches require separate staves"
    );
    value["scores"][0]["useWritten"] = json!(false);
    // A timeline declaration requires independent source engraving even when
    // it is not on the first source and its printed instruction is hidden.
    value["parts"][1]["measures"][1]["_x"] = json!({"viritura":{"instrumentChanges":[{
        "transposition":interval(7,4),"instruction":{"hidden":true}
    }]}});
    assert_eq!(staff_count(&value), 2);
}

#[test]
fn instrument_changes_written_pitches_and_accidentals_follow_active_key() {
    let mut value = document();
    value["parts"][0]["measures"][1]["_x"] =
        json!({"viritura":{"instrumentChanges":[{"transposition":interval(7,4)}]}});
    for index in 0..4 {
        value["parts"][0]["measures"][index]["sequences"] = json!([{"content":[
            {"duration":{"base":"half"},"notes":[{"pitch":{"step":"C","octave":4,"alter":1}}]},
            {"duration":{"base":"half"},"notes":[{"pitch":{"step":"C","octave":4}}]}
        ]}]);
    }
    let score = parse(&value);
    let resolved = resolve_measures(&score, 0);
    let config = LayoutConfig::default();
    for (index, step) in [(0, "D"), (1, "G"), (2, "G"), (3, "G")] {
        let layout = layout_measure(&resolved[index], config.sp, 0.0, &config, None, &[], 1.0);
        let events = &layout.voice_layouts[0].events;
        assert_eq!(events.display_pitches(0)[0].step, step);
        assert_eq!(events.display_pitches(0)[0].alter, Some(1));
        assert_eq!(events.display_pitches(1)[0].alter.unwrap_or(0), 0);
    }
    let display = layout_score(&score, 0, &config);
    // Every bar explicitly sharpens and then restores its D/G.
    assert_eq!(glyph_count(&display, smufl::ACCIDENTAL_NATURAL), 4);
}

fn add_other_staff(value: &mut Value) {
    let mut other = value["parts"][0].clone();
    other["id"] = json!("p2");
    other["name"] = json!("Violin");
    other["shortName"] = json!("Vln.");
    other.as_object_mut().unwrap().remove("_x");
    other.as_object_mut().unwrap().remove("transposition");
    value["parts"].as_array_mut().unwrap().push(other);
    value["layouts"][0]["content"]
        .as_array_mut()
        .unwrap()
        .push(json!({"type":"staff","sources":[{"part":"p2"}],"labelRef":{"ref":"auto"}}));
    value["scores"][0]["_x"] = json!({"viritura":{"instrumentNameDisplay":{
        "firstSystem":"full","subsequentSystems":"full"
    }}});
}

#[test]
fn instrument_changes_system_labels_and_explicit_subset_keep_active_identity() {
    let mut value = document();
    add_other_staff(&mut value);
    value["parts"][0]["measures"][1]["_x"] =
        json!({"viritura":{"instrumentChanges":[{"instrument":"horn"}]}});
    value["scores"][0]["pages"] = json!([{"systems":[{"measure":"m1"},{"measure":"m3"}]}]);
    let config = LayoutConfig {
        page_width: Some(800.0),
        ..LayoutConfig::default()
    };
    let display = layout_with_mnx_scores(&parse(&value), &config, 0);
    assert!(texts(&display).contains(&"Horn"), "{:?}", texts(&display));
    assert!(texts(&display).contains(&"in F"));
    // An authored excerpt starts after the change and the original key/time.
    value["scores"][0]["pages"] = json!([{"systems":[{"measure":"m3"}]}]);
    let excerpt = layout_with_mnx_scores(&parse(&value), &config, 0);
    assert!(texts(&excerpt).contains(&"Horn"), "{:?}", texts(&excerpt));
    assert!(texts(&excerpt).contains(&"in F"));
    assert!(glyph_count(&excerpt, smufl::ACCIDENTAL_SHARP) >= 1);
}

#[test]
fn instrument_changes_auto_flow_labels_and_cached_edits_match_fresh_layout() {
    let mut value = document();
    add_other_staff(&mut value);
    value["scores"][0]["_x"]["viritura"]["layoutBreaks"] =
        json!([{"measure":"m3","kind":"system"}]);
    value["parts"][0]["measures"][1]["_x"] = json!({"viritura":{"instrumentChanges":[{"instrument":"horn","instruction":{"hidden":true}}]}});
    let config = LayoutConfig {
        page_width: Some(800.0),
        ..LayoutConfig::default()
    };
    let mut score = parse(&value);
    let mut cache = crate::layout::cache::LayoutCache::new();
    cache.set_range_scope(crate::layout::cache::RangeScope {
        scoped_resolve: true,
        ..Default::default()
    });
    let display =
        crate::layout::layout_with_mnx_scores_cached(&score, &config, 0, Some(&mut cache));
    assert!(texts(&display).contains(&"Horn"), "{:?}", texts(&display));
    assert!(texts(&display).contains(&"in F"));
    // Change identity but keep the same interval and hidden instruction: only
    // downstream labels, not notes or signatures, need different retained ink.
    score.parts[0]
        .instrument_extensions
        .instruments
        .get_mut("horn")
        .unwrap()
        .name = Some("Wagner tuba".into());
    cache.set_pending_dirty_region(Some(
        crate::layout::cache::DirtyRegion::local_part_measures(1, 1, vec![true, false]),
    ));
    let cached = crate::layout::layout_with_mnx_scores_cached(&score, &config, 0, Some(&mut cache));
    let fresh = layout_with_mnx_scores(&score, &config, 0);
    assert!(
        texts(&cached).contains(&"Wagner tuba"),
        "{:?}",
        texts(&cached)
    );
    assert!(texts(&cached).contains(&"in F"));
    assert_eq!(
        serde_json::to_value(&cached).unwrap(),
        serde_json::to_value(&fresh).unwrap()
    );
}

#[test]
fn instrument_changes_transposition_label_replaces_old_authored_suffix() {
    let mut value = document();
    value["parts"][0]["_x"]["viritura"]["instruments"]["clarinet"]["name"] =
        json!("Clarinet in B♭");
    value["parts"][0]["measures"][1]["_x"] =
        json!({"viritura":{"instrumentChanges":[{"transposition":interval(7,4)}]}});
    let score = parse(&value);
    let names = crate::layout::page::resolve_part_display_names_at(&score.parts, 1);
    assert_eq!(names[0].display_name, "Clarinet in F");
}

#[test]
fn instrument_changes_hidden_changes_interrupt_multimeasure_rests() {
    let mut value = document();
    for index in 0..4 {
        value["parts"][0]["measures"][index]["sequences"] =
            json!([{"content":[{"duration":{"base":"whole"},"rest":{}}]}]);
    }
    value["parts"][0]["measures"][2]["_x"] = json!({"viritura":{"instrumentChanges":[{
        "transposition":interval(14,8),"instruction":{"hidden":true}
    }]}});
    let score = parse(&value);
    let resolved = resolve_measures(&score, 0);
    assert_eq!(
        crate::layout::resolve::detect_multimeasure_rest_groups(&resolved),
        vec![(0, 2), (2, 2)]
    );
}

#[test]
fn instrument_changes_reminder_anchor_interrupts_multimeasure_rests() {
    let mut value = document();
    for index in 1..4 {
        value["parts"][0]["measures"][index]["sequences"] =
            json!([{"content":[{"duration":{"base":"whole"},"rest":{}}]}]);
    }
    set_reminder(&mut value, 3, json!({}), json!({"hidden":true}));
    let resolved = resolve_measures(&parse(&value), 0);
    assert!(resolved[0].part.expressions.is_some());
    assert!(!crate::layout::resolve::starts_new_mmr_group(&resolved, 2));
    let config = LayoutConfig {
        multimeasure_rests: true,
        ..LayoutConfig::default()
    };
    assert!(texts(&layout_with_mnx_scores(&parse(&value), &config, 0)).contains(&"To Fl."));
}

#[test]
fn instrument_changes_reminders_render_once_on_grand_staff_and_explicit_excerpts() {
    let mut value = document();
    sounding_then_rest(&mut value, 0);
    value["parts"][0]["staves"] = json!(2);
    value["parts"][0]["measures"][0]["sequences"]
        .as_array_mut()
        .unwrap()
        .push(json!({"staff":2,"content":[
            {"duration":{"base":"half","dots":1},"notes":[{"pitch":{"step":"C","octave":3}}]},
            {"duration":{"base":"quarter"},"rest":{}}
        ]}));
    set_reminder(
        &mut value,
        1,
        json!({"text":"Get flute"}),
        json!({"hidden":true}),
    );
    let score = parse(&value);
    let upper = resolve_measures_for_staff(&score, 0, 1);
    let lower = resolve_measures_for_staff(&score, 0, 2);
    assert_eq!(
        lower[0]
            .part
            .expressions
            .as_ref()
            .unwrap()
            .iter()
            .find(|expression| expression.instrument_reminder)
            .unwrap()
            .position
            .fraction,
        (0, 1)
    );
    assert!(!upper[0]
        .part
        .expressions
        .as_ref()
        .is_some_and(|expressions| expressions
            .iter()
            .any(|expression| expression.instrument_reminder)));
    assert_eq!(
        texts(&layout_score(&score, 0, &LayoutConfig::default()))
            .iter()
            .filter(|text| **text == "Get flute")
            .count(),
        1
    );
    value["layouts"][0]["content"] = json!([{"type":"group","symbol":"brace","content":[
        {"type":"staff","sources":[{"part":"p1","staff":1}]},
        {"type":"staff","sources":[{"part":"p1","staff":2}]}
    ]}]);
    value["scores"][0]["pages"] = json!([{"systems":[{"measure":"m1"}]}]);
    assert_eq!(
        texts(&layout_with_mnx_scores(
            &parse(&value),
            &LayoutConfig::default(),
            0
        ))
        .iter()
        .filter(|text| **text == "Get flute")
        .count(),
        1
    );
    value["scores"][0]["pages"] = json!([{"systems":[{"measure":"m2"}]}]);
    assert!(!texts(&layout_with_mnx_scores(
        &parse(&value),
        &LayoutConfig::default(),
        0
    ))
    .contains(&"Get flute"));
}

#[test]
fn instrument_changes_reminders_do_not_change_authored_expression_rest_boundaries() {
    let mut value = document();
    for index in 0..4 {
        value["parts"][0]["measures"][index]["sequences"] =
            json!([{"content":[{"duration":{"base":"whole"},"rest":{}}]}]);
    }
    value["parts"][0]["measures"][1]["text"] = json!([{
        "type":"expression", "text":[{"text":"dolce"}], "position":{"fraction":[0,1]}
    }]);
    let resolved = resolve_measures(&parse(&value), 0);
    assert!(!resolved[1].part.expressions.as_ref().unwrap()[0].instrument_reminder);
    assert_eq!(
        crate::layout::resolve::detect_multimeasure_rest_groups(&resolved),
        vec![(0, 4)]
    );
    assert!(!crate::layout::resolve::starts_new_mmr_group(&resolved, 1));
    assert!(!crate::layout::resolve::starts_new_mmr_group(&resolved, 2));
}

#[test]
fn instrument_changes_cached_return_to_original_tuning_updates_later_systems() {
    for system_reuse in [false, true] {
        let mut value = document();
        let measure = value["parts"][0]["measures"][0].clone();
        value["parts"][0]["measures"] = json!(vec![measure; 24]);
        value["global"]["measures"] = json!((0..24)
            .map(|index| {
                if index == 0 {
                    json!({"id":"m1","time":{"count":4,"unit":4},"key":{"fifths":-3}})
                } else {
                    json!({"id":format!("m{}", index + 1)})
                }
            })
            .collect::<Vec<_>>());
        value["parts"][0]["measures"][4]["_x"] =
            json!({"viritura":{"instrumentChanges":[{"transposition":interval(0,0)}]}});
        add_other_staff(&mut value);
        value["scores"][0]["_x"]["viritura"]["layoutBreaks"] =
            json!([{"measure":"m9","kind":"system"},{"measure":"m17","kind":"system"}]);
        let config = LayoutConfig {
            page_width: Some(1400.0),
            ..LayoutConfig::default()
        };
        let mut cache = crate::layout::cache::LayoutCache::new();
        cache.set_range_scope(crate::layout::cache::RangeScope {
            scoped_resolve: true,
            scoped_precompute: true,
            ..Default::default()
        });
        cache.set_system_layout_reuse_enabled(system_reuse);
        cache.set_patch_frame_enabled(true);
        let score = parse(&value);
        crate::layout::layout_with_mnx_scores_cached(&score, &config, 0, Some(&mut cache));
        let initial_patch = cache.take_pending_patch().expect("initial auto-flow patch");
        let (_, mut segments) = super::test_patch_frame::reconstruct(&initial_patch, &[]);
        for target in [Some((2, 1)), Some((3, 2)), None, Some((2, 1))] {
            if let Some((half_steps, staff_distance)) = target {
                value["parts"][0]["measures"][10]["_x"] = json!({"viritura":{
                    "instrumentChanges":[{"transposition":interval(half_steps,staff_distance)}]
                }});
            } else {
                value["parts"][0]["measures"][10]
                    .as_object_mut()
                    .unwrap()
                    .remove("_x");
            }
            let score = parse(&value);
            cache.set_pending_dirty_region(Some(
                crate::layout::cache::DirtyRegion::local_part_measures(10, 10, vec![true, false]),
            ));
            crate::layout::layout_with_mnx_scores_cached(&score, &config, 0, Some(&mut cache));
            let patch = cache.take_pending_patch().expect("edited auto-flow patch");
            let (cached, next_segments) = super::test_patch_frame::reconstruct(&patch, &segments);
            segments = next_segments;
            let fresh = layout_with_mnx_scores(&score, &config, 0);
            assert!(
                serde_json::to_value(cached).unwrap() == serde_json::to_value(fresh).unwrap(),
                "timeline insertion/edit/removal must update later systems; target={target:?}, system reuse={system_reuse}"
            );
        }
    }
}

#[test]
fn instrument_changes_cached_reminder_edits_and_release_moves_match_fresh_layout() {
    let mut value = document();
    add_other_staff(&mut value);
    sounding_then_rest(&mut value, 0);
    set_reminder(
        &mut value,
        2,
        json!({"text":"Prepare"}),
        json!({"hidden":true}),
    );
    // Rest until the declaration, so an earlier measure supplies the anchor.
    value["parts"][0]["measures"][1]["sequences"] =
        json!([{"content":[{"duration":{"base":"whole"},"rest":{}}]}]);
    let config = LayoutConfig {
        page_width: Some(800.0),
        ..LayoutConfig::default()
    };
    let mut cache = crate::layout::cache::LayoutCache::new();
    cache.set_range_scope(crate::layout::cache::RangeScope {
        scoped_resolve: true,
        ..Default::default()
    });
    let mut score = parse(&value);
    crate::layout::layout_with_mnx_scores_cached(&score, &config, 0, Some(&mut cache));
    score.parts[0].measures[2]
        .instrument_changes
        .as_mut()
        .unwrap()[0]
        .reminder
        .as_mut()
        .unwrap()
        .text = Some("Take flute".into());
    cache.set_pending_dirty_region(Some(
        crate::layout::cache::DirtyRegion::local_part_measures(2, 2, vec![true, false]),
    ));
    let cached = crate::layout::layout_with_mnx_scores_cached(&score, &config, 0, Some(&mut cache));
    assert!(texts(&cached).contains(&"Take flute"));
    assert_eq!(
        serde_json::to_value(cached).unwrap(),
        serde_json::to_value(layout_with_mnx_scores(&score, &config, 0)).unwrap()
    );
    value["parts"][0]["measures"][1]["sequences"] = json!([{"content":[
        {"duration":{"base":"quarter"},"notes":[{"pitch":{"step":"D","octave":4}}]},
        {"duration":{"base":"half","dots":1},"rest":{}}
    ]}]);
    let timeline = cache.instrument_timeline().unwrap();
    let previous = score.parts[0].measures[1].clone();
    score.parts[0].measures[1] = parse(&value).parts[0].measures[1].clone();
    let changes =
        super::test_helpers::set_classified_measure_edit(&mut cache, &score, 0, 1, &previous);
    assert!(!changes.instrument_timeline);
    let cached = crate::layout::layout_with_mnx_scores_cached(&score, &config, 0, Some(&mut cache));
    assert!(std::sync::Arc::ptr_eq(
        &timeline,
        &cache.instrument_timeline().unwrap()
    ));
    let resolved = resolve_measures(&score, 0);
    assert!(!has_reminder(&resolved[0].part));
    assert_eq!(
        reminder_expression(&resolved[1].part)
            .unwrap()
            .position
            .fraction,
        (0, 1)
    );
    assert_eq!(
        serde_json::to_value(cached).unwrap(),
        serde_json::to_value(layout_with_mnx_scores(&score, &config, 0)).unwrap()
    );
}

#[test]
fn instrument_changes_labels_have_ids_distinct_from_authored_expressions() {
    let mut value = document();
    sounding_then_rest(&mut value, 0);
    set_reminder(&mut value, 1, json!({}), json!({}));
    value["parts"][0]["measures"][1]["text"] = json!([{
        "type":"expression", "text":[{"text":"dolce"}], "position":{"fraction":[0,1]}
    }]);
    let score = parse(&value);
    for display in [
        layout_score(&score, 0, &LayoutConfig::default()),
        layout_with_mnx_scores(&score, &LayoutConfig::default(), 0),
    ] {
        let id_of = |wanted: &str| {
            display.commands.iter().zip(&display.element_ids).find_map(
                |(command, id)| match command {
                    RenderCommand::DrawText { text, .. } if text == wanted => id.clone(),
                    _ => None,
                },
            )
        };
        assert_eq!(id_of("Flute").as_deref(), Some("p0/m1/expr-instchange0"));
        assert_eq!(id_of("To Fl.").as_deref(), Some("p0/m1/expr-instreminder0"));
        assert_eq!(id_of("dolce").as_deref(), Some("p0/m1/expr0"));
        let mut masked_ids: Vec<_> = display
            .commands
            .iter()
            .zip(&display.element_ids)
            .filter_map(|(cmd, id)| match cmd {
                RenderCommand::EraseRect { .. } => id.as_deref(),
                _ => None,
            })
            .collect();
        masked_ids.sort_unstable();
        assert_eq!(
            masked_ids,
            [
                "p0/m0/expr-instinitial",
                "p0/m1/expr-instchange0",
                "p0/m1/expr-instreminder0",
            ]
        );
    }
}

#[test]
fn instrument_changes_saxophone_reminder_clears_rehearsal_at_multimeasure_rest() {
    let mut value = document();
    value["parts"][0]["_x"]["viritura"]["instruments"]["flute"] = json!({
        "instrumentId":"wind.reed.saxophone.alto", "name":"Alto Saxophone", "shortName":"A. Sax.",
        "transposition":interval(9,5)
    });
    value["parts"][0]["measures"][0]["sequences"] = json!([{"content":[
        {"duration":{"base":"half","dots":1},"rest":{}},
        {"duration":{"base":"eighth"},"notes":[{"pitch":{"step":"C","octave":5}}]},
        {"duration":{"base":"eighth"},"rest":{}}
    ]}]);
    for index in 1..3 {
        value["parts"][0]["measures"][index]["sequences"] =
            json!([{"content":[],"fullMeasure":{"visualDuration":{"base":"whole"}}}]);
    }
    value["global"]["measures"][1]["_x"] =
        json!({"viritura":{"rehearsalMark":{"text":[{"text":"I"}],"style":"boxed"}}});
    value["global"]["measures"][3]["tempos"] = json!([{
        "bpm":135,"value":{"base":"quarter"},"_x":{"viritura":{"text":[{"text":"Blue"}]}}
    }]);
    set_reminder(&mut value, 3, json!({}), json!({}));
    let config = LayoutConfig {
        multimeasure_rests: true,
        page_width: Some(900.0),
        ..LayoutConfig::default()
    };
    for authored in [false, true] {
        let reminder_id = if authored {
            value["parts"][0]["measures"][3]["_x"]["viritura"]["instrumentChanges"][0]
                ["reminder"] = json!({"hidden":true});
            value["parts"][0]["measures"][0]["text"] = json!([{
                "type":"expression","text":[{"text":"To A. Sax."}],
                "position":{"fraction":[3,4]},"placement":"above","manualOffset":[1.68,0]
            }]);
            "p0/m0/expr0"
        } else {
            "p0/m3/expr-instreminder0"
        };
        let score = parse(&value);
        for display in [
            layout_score(&score, 0, &config),
            layout_with_mnx_scores(&score, &config, 0),
        ] {
            assert_eq!(tagged_text(&display, reminder_id), Some("To A. Sax."));
            assert_eq!(
                tagged_text(&display, "p0/m3/expr-instchange0"),
                Some("Alto Saxophone")
            );
            let bbox = |id: &str| {
                &display
                    .element_bboxes
                    .iter()
                    .find(|b| b.element_id == id)
                    .unwrap()
                    .bbox
            };
            let reminder = bbox(reminder_id);
            let mark = bbox("m1/rehearsal");
            let clearance = config
                .placement
                .resolve(crate::render::ElementKind::RehearsalMark)
                .padding
                .vertical
                * config.sp;
            assert!(
                reminder.x + reminder.width <= mark.x
                    || mark.x + mark.width <= reminder.x
                    || mark.y + mark.height + clearance <= reminder.y + 1e-6,
                "reminder {reminder:?} must clear rehearsal mark {mark:?}"
            );
            let label = bbox("p0/m3/expr-instchange0");
            let tempo = bbox("m3/tempo0");
            assert!(
                label.x + label.width <= tempo.x
                    || tempo.x + tempo.width <= label.x
                    || label.y + label.height <= tempo.y
                    || tempo.y + tempo.height <= label.y,
                "change label must clear Blue"
            );
        }
    }
}

fn scoped_cache(score: &Score, config: &LayoutConfig) -> crate::layout::cache::LayoutCache {
    let mut cache = super::test_helpers::setup_cache_with_scoped_reuse();
    crate::layout::layout_with_mnx_scores_cached(score, config, 0, Some(&mut cache));
    cache
}

fn scoped_edit(
    cache: &mut crate::layout::cache::LayoutCache,
    score: &Score,
    config: &LayoutConfig,
    measure: usize,
) -> DisplayList {
    cache.set_pending_dirty_region(Some(
        crate::layout::cache::DirtyRegion::local_part_measures(measure, measure, vec![true, false]),
    ));
    crate::layout::layout_with_mnx_scores_cached(score, config, 0, Some(cache))
}

#[test]
fn instrument_changes_reminders_keep_unrelated_edits_scoped() {
    let mut value = document();
    let mut other = value["parts"][0].clone();
    other["id"] = json!("p2");
    value["parts"].as_array_mut().unwrap().push(other);
    value["layouts"][0]["content"]
        .as_array_mut()
        .unwrap()
        .push(json!({"type":"staff","sources":[{"part":"p2"}]}));
    sounding_then_rest(&mut value, 2);
    set_reminder(&mut value, 3, json!({}), json!({}));
    let config = LayoutConfig {
        page_width: Some(816.0),
        ..LayoutConfig::default()
    };
    let mut cache = scoped_cache(&parse(&value), &config);

    // A pitch edit far from the change leaves the reminder anchor in place, so
    // the unaffected part keeps its cached resolve.
    value["parts"][0]["measures"][0]["sequences"][0]["content"][0]["notes"][0]["pitch"]["step"] =
        json!("D");
    let score = parse(&value);
    let display = scoped_edit(&mut cache, &score, &config, 0);
    assert!(cache.last_resolved_span() < cache.last_resolved_full_span());
    assert_eq!(
        serde_json::to_value(&display).unwrap(),
        serde_json::to_value(layout_with_mnx_scores(&score, &config, 0)).unwrap()
    );

    // Silencing the anchor bar moves the reminder to an earlier bar outside
    // the dirty range; the cached layout must follow it.
    value["parts"][0]["measures"][2]["sequences"] =
        json!([{"content":[{"duration":{"base":"whole"},"rest":{}}]}]);
    let score = parse(&value);
    let display = scoped_edit(&mut cache, &score, &config, 2);
    let fresh = layout_with_mnx_scores(&score, &config, 0);
    assert!(texts(&fresh).contains(&"To Fl."));
    assert_eq!(
        serde_json::to_value(&display).unwrap(),
        serde_json::to_value(fresh).unwrap()
    );
}

/// A long two-flute score whose first flute switches to horn halfway through,
/// so later system labels differ from the first system's.
fn label_epoch_document(count: usize) -> Value {
    let measure = json!({"sequences":[{"content":[
        {"duration":{"base":"whole"},"notes":[{"pitch":{"step":"C","octave":5}}]}
    ]}]});
    let mut globals = vec![json!({}); count];
    globals[0] = json!({"time":{"count":4,"unit":4}});
    let part = |id: &str| {
        json!({
            "id":id,"name":"Flute","shortName":"Fl.",
            "_x":{"viritura":{
                "initialInstrument":"flute",
                "instruments":{
                    "flute":{"instrumentId":"wind.flutes.flute","name":"Flute","shortName":"Fl."},
                    "horn":{"instrumentId":"brass.french-horn","name":"Horn","shortName":"Hn.","transposition":interval(7,4)}
                }
            }},
            "measures":vec![measure.clone(); count]
        })
    };
    let mut value = json!({
        "mnx":{"version":1},
        "global":{"measures":globals},
        "parts":[part("p1"), part("p2")],
        "layouts":[{"id":"score","content":[
            {"type":"staff","sources":[{"part":"p1"}],"labelRef":{"ref":"auto"}},
            {"type":"staff","sources":[{"part":"p2"}],"labelRef":{"ref":"auto"}}
        ]}],
        "scores":[{"name":"Score","layout":"score","pages":[]}]
    });
    value["parts"][0]["measures"][count / 2]["_x"] =
        json!({"viritura":{"instrumentChanges":[{"instrument":"horn"}]}});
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
            "editor page",
            LayoutConfig {
                sp: 15.0,
                page_width: Some(2520.0),
                page_height: 297.0 / 1.25,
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
        for count in [24, 72, 240] {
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
                assert_eq!(
                    resolutions, 0,
                    "{label} bars={count}: a pitch edit re-resolved instrument labels"
                );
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
