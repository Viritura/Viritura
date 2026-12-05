//! Promote MNX `part` into the engine model.
//!
//! Each part's measures need the original part JSON so we can recover
//! sequence content past typify's broken `SequenceContentItem` dispatch
//! (see [`super::event`] and [`super::measure`]).

use crate::model::part::{
    Interval as ModelInterval, Part as ModelPart, Transposition as ModelTransposition,
};
use crate::promote::kit::promote_kit_component;
use crate::promote::measure::promote_part_measure;
use crate::promote::vendor_ext::read_viritura_ext;
use crate::promote::PromoteError;
use crate::{raw, raw_viritura};

fn promote_interval(r: raw::Interval) -> ModelInterval {
    ModelInterval {
        half_steps: r.half_steps.0 as i32,
        staff_distance: r.staff_distance.0 as i32,
    }
}

fn promote_transposition(r: raw::PartTransposition) -> ModelTransposition {
    ModelTransposition {
        interval: promote_interval(r.interval),
        key_fifths_flip_at: r.key_fifths_flip_at.map(|v| v.0 as i32),
        prefers_written_pitches: r.prefers_written_pitches,
    }
}

/// Promote a part. `original_json` is the original JSON for this part
/// (so its measures' sequences can be promoted from raw JSON).
pub(crate) fn promote_part(
    r: raw::Part,
    original_json: &serde_json::Value,
) -> Result<ModelPart, PromoteError> {
    let measures_json = original_json
        .get("measures")
        .and_then(|v| v.as_array())
        .cloned()
        .unwrap_or_default();

    let mut measures = Vec::with_capacity(r.measures.len());
    for (idx, raw_pm) in r.measures.into_iter().enumerate() {
        let measure_json = measures_json
            .get(idx)
            .cloned()
            .unwrap_or(serde_json::Value::Null);
        measures.push(promote_part_measure(raw_pm, &measure_json)?);
    }

    let kit = r.kit.map(|k| {
        k.0.into_iter()
            .map(|(k, v)| (String::from(k), promote_kit_component(v)))
            .collect()
    });

    let chord_symbol_visibility = read_viritura_ext(r.x.as_ref())
        .and_then(|json| {
            serde_json::from_value::<raw_viritura::PartExtensions>(serde_json::Value::Object(
                json.clone(),
            ))
            .ok()
        })
        .and_then(|ext| ext.chord_symbol_visibility);

    Ok(ModelPart {
        id: r.id.map(String::from),
        name: r.name.map(|n| n.0).unwrap_or_default(),
        short_name: r.short_name.map(|n| n.0),
        measures,
        staves: r
            .staves
            .map(|s| u32::try_from(s.0).unwrap_or(1))
            .unwrap_or(1),
        transposition: r.transposition.map(promote_transposition),
        instrument_extensions: read_viritura_ext(r.x.as_ref())
            .and_then(|json| serde_json::from_value(serde_json::Value::Object(json.clone())).ok())
            .unwrap_or_default(),
        chord_symbol_visibility,
        kit,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn parse(json: &str) -> ModelPart {
        let v: serde_json::Value = serde_json::from_str(json).unwrap();
        // Strip sequences from all measures so raw::Part parses (broken typify).
        let mut obj = v.as_object().unwrap().clone();
        if let Some(serde_json::Value::Array(ms)) = obj.get_mut("measures") {
            for m in ms.iter_mut() {
                if let serde_json::Value::Object(mo) = m {
                    mo.insert("sequences".into(), serde_json::Value::Array(Vec::new()));
                }
            }
        }
        let r: raw::Part = serde_json::from_value(serde_json::Value::Object(obj)).unwrap();
        promote_part(r, &v).unwrap()
    }

    #[test]
    fn promotes_minimal_part() {
        let p = parse(
            r#"{"id":"p1","name":"Violin",
                "measures":[{"sequences":[{"content":[]}]},
                            {"sequences":[]}]}"#,
        );
        assert_eq!(p.id.as_deref(), Some("p1"));
        assert_eq!(p.name, "Violin");
        assert_eq!(p.staves, 1);
        assert_eq!(p.measures.len(), 2);
        assert!(p.chord_symbol_visibility.is_none());
        assert!(serde_json::to_value(&p)
            .unwrap()
            .get("chordSymbolVisibility")
            .is_none());
    }

    #[test]
    fn promotes_source_part_chord_symbol_visibility() {
        use crate::model::part::ChordSymbolVisibility;

        for (text, expected) in [
            ("auto", ChordSymbolVisibility::Auto),
            ("show", ChordSymbolVisibility::Show),
            ("hide", ChordSymbolVisibility::Hide),
        ] {
            let json = serde_json::json!({
                "measures": [],
                "staves": 2,
                "_x": {"viritura": {"chordSymbolVisibility": text}}
            });
            let part = parse(&json.to_string());
            assert_eq!(part.chord_symbol_visibility, Some(expected));
            assert_eq!(part.staves, 2);
            assert_eq!(
                serde_json::to_value(part).unwrap()["chordSymbolVisibility"],
                text
            );
        }
    }

    #[test]
    fn promotes_transposition_in_name() {
        use crate::model::TranspositionInName;

        let part = parse(
            r#"{"measures":[],"_x":{"viritura":{
                "instrumentId":"brass.trumpet.c","transpositionInName":"hide"}}}"#,
        );
        let ext = &part.instrument_extensions;
        assert_eq!(ext.instrument_id.as_deref(), Some("brass.trumpet.c"));
        assert_eq!(ext.transposition_in_name, Some(TranspositionInName::Hide));
    }

    #[test]
    fn automatic_chord_visibility_uses_recognized_instrument_identity() {
        use crate::model::part::ChordSymbolVisibility;

        for (instrument_id, visible) in [
            (Some("keyboard.piano"), true),
            (Some("keyboard.piano.electric"), true),
            (Some("pluck.guitar"), true),
            (Some("pluck.guitar.electric"), true),
            (Some("pluck.bass.electric"), true),
            (Some("strings.contrabass"), true),
            (Some("wind.reed.clarinet.bass"), false),
            (Some("voice.bass"), false),
            (Some("keyboard.organ"), false),
            (Some("keyboard.pianoforte"), false),
            (Some("strings.contrabassoon"), false),
            (Some("unknown"), false),
            (None, false),
        ] {
            let mut json = serde_json::json!({"name": "Piano", "measures": []});
            if let Some(id) = instrument_id {
                json["_x"] = serde_json::json!({"viritura": {"instrumentId": id}});
            }
            let mut part = parse(&json.to_string());
            assert_eq!(part.shows_chord_symbols(), visible, "{instrument_id:?}");
            part.chord_symbol_visibility = Some(ChordSymbolVisibility::Auto);
            assert_eq!(part.shows_chord_symbols(), visible, "{instrument_id:?}");
            part.chord_symbol_visibility = Some(ChordSymbolVisibility::Show);
            assert!(part.shows_chord_symbols(), "{instrument_id:?}");
            part.chord_symbol_visibility = Some(ChordSymbolVisibility::Hide);
            assert!(!part.shows_chord_symbols(), "{instrument_id:?}");
        }
    }

    #[test]
    fn automatic_chord_visibility_uses_initial_instrument_definition() {
        let json = serde_json::json!({
            "measures": [],
            "_x": {"viritura": {
                "initialInstrument": "guitar",
                "instruments": {
                    "guitar": {"instrumentId": "pluck.guitar.electric"},
                    "flute": {"instrumentId": "wind.flutes.flute"}
                }
            }}
        });
        let mut part = parse(&json.to_string());
        assert!(part.shows_chord_symbols());
        part.instrument_extensions.initial_instrument = Some("flute".into());
        assert!(!part.shows_chord_symbols());
        part.instrument_extensions.initial_instrument = Some("missing".into());
        assert!(!part.shows_chord_symbols());
    }

    #[test]
    fn does_not_read_top_level_or_other_vendor_visibility() {
        let part = parse(
            r#"{"measures":[],"chordSymbolVisibility":"show",
                "_x":{"other":{"chordSymbolVisibility":"hide"}}}"#,
        );
        assert!(part.chord_symbol_visibility.is_none());
    }

    #[test]
    fn promotes_part_with_transposition() {
        let p = parse(
            r#"{"name":"Bb Trumpet","measures":[],
                "transposition":{"interval":{"halfSteps":-2,"staffDistance":-1}}}"#,
        );
        let t = p.transposition.expect("transposition");
        assert_eq!(t.interval.half_steps, -2);
        assert_eq!(t.interval.staff_distance, -1);
    }
}
