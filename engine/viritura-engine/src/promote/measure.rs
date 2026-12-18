//! Promote MNX `MeasureGlobal` and `PartMeasure` into the engine model.
//!
//! `PartMeasure.sequences` contains `raw::Sequence`s, but each Sequence's
//! `content` is a `SequenceContent` whose item type
//! (`SequenceContentItem`) is a broken typify flatten-union. So we accept
//! the raw JSON for the part-measure (or at least its `sequences` slot)
//! and route each sequence's content through
//! [`super::event::promote_sequence`].
//!
//! Navigation markers are read and promoted only from their native MNX
//! global-measure fields.

use crate::model::clef::RhythmicPosition as ModelRhythmicPosition;
use crate::model::event::ArpeggioDirection as ModelArpeggioDirection;
use crate::model::measure::{
    GlobalMeasure as ModelGlobalMeasure, GlobalMeasureExtensions, IdPair as ModelIdPair,
    MeasureRepeat as ModelMeasureRepeat, MeasureRepeatCounter as ModelMeasureRepeatCounter,
    MnxArpeggio as ModelMnxArpeggio, NonArpeggio as ModelNonArpeggio,
    PartMeasure as ModelPartMeasure, PositionedStaffConfig as ModelPositionedStaffConfig,
    StaffConfig as ModelStaffConfig, VendorExtensions as ModelVendorExtensions,
};
use crate::promote::barline::promote_barline;
use crate::promote::beam::promote_beam;
use crate::promote::clef::{promote_positioned_clef, promote_rhythmic_position};
use crate::promote::direction::{
    promote_coda, promote_dynamic_group, promote_fine, promote_jump, promote_ottava, promote_segno,
    promote_tempo,
};
use crate::promote::event::promote_sequence;
use crate::promote::key::promote_key;
use crate::promote::repeat::{promote_ending, promote_repeat_end, promote_repeat_start_with_json};
use crate::promote::time::promote_time;
use crate::promote::vendor_directions::promote_positioned_text;
use crate::promote::vendor_directions::{
    extract_global_measure_vendor, extract_part_measure_vendor_with_fallback,
};
use crate::promote::PromoteError;
use crate::{raw, raw_viritura};

fn promote_id_pair(r: raw::IdPair) -> ModelIdPair {
    ModelIdPair {
        start: String::from(r.start),
        end: String::from(r.end),
    }
}

fn promote_up_down_auto(r: raw::UpDownAuto) -> ModelArpeggioDirection {
    match r {
        raw::UpDownAuto::Up => ModelArpeggioDirection::Up,
        raw::UpDownAuto::Down => ModelArpeggioDirection::Down,
        raw::UpDownAuto::Auto => ModelArpeggioDirection::Auto,
    }
}

fn promote_mnx_arpeggio(r: raw::Arpeggio) -> ModelMnxArpeggio {
    ModelMnxArpeggio {
        position: promote_rhythmic_position(r.position),
        span: promote_id_pair(r.span),
        direction: r.direction.map(promote_up_down_auto),
        arrow: r.arrow,
        id: r.id.map(String::from),
    }
}

fn promote_non_arpeggio(r: raw::NonArpeggio) -> ModelNonArpeggio {
    ModelNonArpeggio {
        position: ModelRhythmicPosition {
            fraction: promote_rhythmic_position(r.position).fraction,
        },
        span: promote_id_pair(r.span),
        id: r.id.map(String::from),
    }
}

fn promote_positioned_staff_config(r: raw::PositionedStaffConfig) -> ModelPositionedStaffConfig {
    ModelPositionedStaffConfig {
        config: ModelStaffConfig {
            lines: r
                .config
                .lines
                .map(|value| u32::try_from(value.0).unwrap_or(u32::MAX)),
        },
        position: r.position.map(promote_rhythmic_position),
        staff: r.staff.map(|staff| u32::try_from(staff.0).unwrap_or(1)),
    }
}

/// Promote an MNX `measure-repeat` (simile marking) into the engine model.
fn promote_measure_repeat(r: raw::MeasureRepeat) -> ModelMeasureRepeat {
    ModelMeasureRepeat {
        // A simile marking always covers at least the bar it sits in.
        number: u32::try_from(*r.number).unwrap_or(1).max(1),
        counter: r.counter.map(|c| ModelMeasureRepeatCounter {
            count: u32::try_from(*c.count).unwrap_or(1),
            placement: c.placement,
        }),
        display_number: r.display_number,
        staff_position: r.staff_position.map(|p| i32::try_from(*p).unwrap_or(0)),
    }
}

fn vec_or_none<T>(values: Vec<T>) -> Option<Vec<T>> {
    (!values.is_empty()).then_some(values)
}

fn reject_retired_navigation_extensions(
    original_json: Option<&serde_json::Value>,
) -> Result<(), PromoteError> {
    let Some(viritura) = original_json
        .and_then(|value| value.pointer("/_x/viritura"))
        .and_then(serde_json::Value::as_object)
    else {
        return Ok(());
    };
    let retired = ["coda", "jump"]
        .into_iter()
        .filter(|key| viritura.contains_key(*key))
        .map(|key| format!("_x.viritura.{key}"))
        .collect::<Vec<_>>();
    if retired.is_empty() {
        return Ok(());
    }
    Err(PromoteError::UnsupportedNavigationExtension(format!(
        "{} must use native MNX coda and jump fields",
        retired.join(", ")
    )))
}

#[cfg(test)]
pub(crate) fn promote_global_measure(
    r: raw::MeasureGlobal,
) -> Result<ModelGlobalMeasure, PromoteError> {
    promote_global_measure_with_json(r, None)
}

pub(crate) fn promote_global_measure_with_json(
    r: raw::MeasureGlobal,
    original_json: Option<&serde_json::Value>,
) -> Result<ModelGlobalMeasure, PromoteError> {
    reject_retired_navigation_extensions(original_json)?;
    let repeat_start_json = original_json.and_then(|v| v.get("repeatStart"));
    let vendor = extract_global_measure_vendor(r.x.as_ref())?;
    let fermatas = super::global_fermatas::extract_fermatas(r.x.as_ref())?;
    let system_text = super::system_text::extract_system_text(r.x.as_ref())?;
    let gradual_tempo = super::vendor_ext::read_viritura_ext(r.x.as_ref())
        .and_then(|vendor| vendor.get("gradualTempo"))
        .cloned();
    let jump = r.jump.map(promote_jump);
    if let Some(text) = vendor.marker_text.as_ref() {
        let orphan = [
            (text.segno.is_some() && r.segno.is_none(), "segno"),
            (text.coda.is_some() && r.coda.is_none(), "coda"),
            (text.fine.is_some() && r.fine.is_none(), "fine"),
            (text.jump.is_some() && jump.is_none(), "jump"),
        ]
        .into_iter()
        .find_map(|(missing, owner)| missing.then_some(owner));
        if let Some(owner) = orphan {
            return Err(PromoteError::MarkerTextWithoutOwner(owner));
        }
    }
    let tempos = r
        .tempos
        .into_iter()
        .map(promote_tempo)
        .collect::<Result<Vec<_>, _>>()?;
    let vendor_tempos = super::direction::promote_vendor_tempos(r.x.as_ref())?;
    if vendor_tempos.is_some() && !tempos.is_empty() {
        return Err(PromoteError::InvalidTempoInstruction(
            "vendor tempos cannot coexist with standard measure tempos".into(),
        ));
    }
    let tempos = vendor_tempos.or_else(|| vec_or_none(tempos));
    let mut time = r.time.map(promote_time);
    if vendor.senza_misura == Some(true) {
        if let Some(time) = time.as_mut() {
            time.display = Some(crate::model::time::TimeSignatureDisplay::SenzaMisura);
        }
    }
    // Preserve _x roundtrip if any viritura content present.
    let extensions = (vendor.rehearsal_mark.is_some()
        || vendor.marker_text.is_some()
        || vendor.senza_misura.is_some()
        || vendor.chord_symbols.is_some()
        || system_text.is_some()
        || gradual_tempo.is_some()
        || fermatas.is_some())
    .then_some(ModelVendorExtensions {
        viritura: Some(GlobalMeasureExtensions {
            fermatas,
            rehearsal_mark: vendor.rehearsal_mark,
            marker_text: vendor.marker_text,
            senza_misura: vendor.senza_misura,
            chord_symbols: vendor.chord_symbols,
            system_text,
            gradual_tempo,
        }),
    });
    Ok(ModelGlobalMeasure {
        caesura: r
            .caesura
            .map(|caesura| crate::model::measure::GlobalCaesura {
                marking: super::articulation::promote_caesura(caesura.shape, caesura.marks),
                id: caesura.id.map(String::from),
                class: caesura.c.map(String::from),
                extensions: caesura
                    .x
                    .map(|value| serde_json::to_value(value).expect("vendor JSON")),
            }),
        id: r.id.map(String::from),
        number: r.number.map(|n| n.0 as i32),
        time,
        key: r.key.map(promote_key),
        barline: r.barline.map(promote_barline),
        repeat_start: r
            .repeat_start
            .map(|rs| promote_repeat_start_with_json(rs, repeat_start_json)),
        repeat_end: r.repeat_end.map(promote_repeat_end),
        ending: r.ending.map(promote_ending),
        tempos,
        segno: r.segno.map(promote_segno),
        fine: r.fine.map(promote_fine),
        jump,
        coda: r.coda.map(promote_coda),
        extensions,
    })
}

/// Promote a part-measure. `original_json` is the original JSON object for
/// this part measure (so we can recover sequence content past the broken
/// typify flatten union on `SequenceContentItem`).
pub(crate) fn promote_part_measure(
    r: raw::PartMeasure,
    original_json: &serde_json::Value,
) -> Result<ModelPartMeasure, PromoteError> {
    super::staff_text_frame::validate_presentations(original_json)?;
    let sequences_json = original_json
        .get("sequences")
        .and_then(|s| s.as_array())
        .cloned()
        .unwrap_or_default();
    let mut sequences = Vec::with_capacity(sequences_json.len());
    for seq_json in sequences_json {
        // Stub `content` so raw::Sequence parses.
        let mut obj = match seq_json.clone() {
            serde_json::Value::Object(m) => m,
            _ => continue,
        };
        let content_json = obj
            .remove("content")
            .unwrap_or_else(|| serde_json::Value::Array(Vec::new()));
        obj.insert("content".into(), serde_json::Value::Array(Vec::new()));
        let raw_seq: raw::Sequence = serde_json::from_value(serde_json::Value::Object(obj))
            .map_err(|e| PromoteError::UnsupportedNoteValueBase(format!("sequence: {e}")))?;
        sequences.push(promote_sequence(raw_seq, content_json)?);
    }

    let clefs = vec_or_none(r.clefs.into_iter().map(promote_positioned_clef).collect());
    let beams = r
        .beams
        .map(|b| b.0.into_iter().map(promote_beam).collect::<Vec<_>>());
    let dynamics = r
        .dynamics
        .map(|groups| {
            groups
                .0
                .into_iter()
                .map(promote_dynamic_group)
                .collect::<Result<Vec<_>, _>>()
        })
        .transpose()?
        .and_then(vec_or_none);
    let ottavas = vec_or_none(r.ottavas.into_iter().map(promote_ottava).collect());
    let arpeggios = vec_or_none(r.arpeggios.into_iter().map(promote_mnx_arpeggio).collect());
    let non_arpeggios = vec_or_none(
        r.non_arpeggios
            .into_iter()
            .map(promote_non_arpeggio)
            .collect(),
    );
    let measure_repeat = r.measure_repeat.map(promote_measure_repeat);
    let staff_configs = vec_or_none(
        r.staff_configs
            .into_iter()
            .map(promote_positioned_staff_config)
            .collect(),
    );
    let native_text = r
        .text
        .into_iter()
        .map(promote_positioned_text)
        .collect::<Result<Vec<_>, _>>()?;

    let vendor = extract_part_measure_vendor_with_fallback(r.x.as_ref(), Some(original_json));
    let harp_pedals: Option<Vec<crate::model::HarpPedalSetting>> = original_json
        .pointer("/_x/viritura/harpPedals")
        .map(|settings| serde_json::from_value(settings.clone()))
        .transpose()
        .map_err(|error| PromoteError::InvalidHarpPedals(error.to_string()))?;
    let mut positions = Vec::new();
    let mut ids = std::collections::HashSet::new();
    for setting in harp_pedals.iter().flatten() {
        let (n, d) = setting.position.fraction;
        if setting.id.is_empty() || !ids.insert(&setting.id) {
            return Err(PromoteError::InvalidHarpPedals(
                "setting IDs must be non-empty and unique".into(),
            ));
        }
        if d == 0 || setting.staff == Some(0) {
            return Err(PromoteError::InvalidHarpPedals(
                "denominator and staff must be positive".into(),
            ));
        }
        if positions
            .iter()
            .any(|&(pn, pd)| u64::from(n) * u64::from(pd) == u64::from(pn) * u64::from(d))
        {
            return Err(PromoteError::InvalidHarpPedals(
                "setting positions must be unique within a part measure".into(),
            ));
        }
        positions.push((n, d));
    }
    let instrument_changes: Option<Vec<crate::model::InstrumentChange>> = original_json
        .pointer("/_x/viritura/instrumentChanges")
        .map(|changes| serde_json::from_value(changes.clone()))
        .transpose()
        .map_err(|error| PromoteError::UnsupportedInstrumentChange(error.to_string()))?;
    for (index, change) in instrument_changes.iter().flatten().enumerate() {
        let (numerator, denominator) = change.fraction();
        if numerator != 0 || denominator == 0 {
            return Err(PromoteError::UnsupportedInstrumentChange(format!(
                "instrumentChanges[{index}] position [{numerator},{denominator}]: \
                 engraving supports bar-start changes only (fraction numerator must be zero \
                 and denominator must be positive)"
            )));
        }
        if change.instrument.is_none() && change.transposition.is_none() {
            return Err(PromoteError::UnsupportedInstrumentChange(format!(
                "instrumentChanges[{index}] must specify instrument or transposition"
            )));
        }
    }
    let condensing_labels: Option<Vec<crate::model::CondensingLabelOverride>> = original_json
        .pointer("/_x/viritura/condensingLabels")
        .map(|labels| serde_json::from_value(labels.clone()))
        .transpose()
        .map_err(|error| PromoteError::InvalidCondensingLabels(error.to_string()))?;
    let mut label_slots = Vec::new();
    for label in condensing_labels.iter().flatten() {
        if label_slots.contains(&label.slot) {
            return Err(PromoteError::InvalidCondensingLabels(format!(
                "slot '{}' appears more than once in a part measure",
                label.slot.as_str()
            )));
        }
        label_slots.push(label.slot);
    }

    Ok(ModelPartMeasure {
        clefs,
        sequences,
        arpeggios,
        non_arpeggios,
        beams,
        dynamics,
        ottavas,
        measure_repeat,
        staff_configs,
        string_configs: vec_or_none(r.string_configs.into_iter().map(Into::into).collect()),
        projected_string_configs: Vec::new(),
        pedals: vendor.pedals,
        harp_pedals,
        expressions: (!native_text.is_empty()).then_some(native_text),
        condensing_override: vendor.condensing_override,
        grouping_display_overrides: vendor.grouping_display_overrides,
        staff_meters: vendor.staff_meters,
        instrument_changes,
        condensing_labels,
    })
}

// Quiet unused-import lint for `raw_viritura`: we may want it later if we
// add additional vendor fields; keep symmetry with sibling modules.
#[allow(dead_code)]
fn _touch_raw_viritura(_: Option<raw_viritura::PartMeasureExtensions>) {}

#[cfg(test)]
mod tests {
    use super::*;

    fn parse_global(json: &str) -> ModelGlobalMeasure {
        let r: raw::MeasureGlobal = serde_json::from_str(json).unwrap();
        promote_global_measure(r).unwrap()
    }

    fn parse_part(json: &str) -> ModelPartMeasure {
        let v: serde_json::Value = serde_json::from_str(json).unwrap();
        // Stub `sequences` empty for the raw parse; full sequences flow via JSON.
        let mut obj = v.as_object().unwrap().clone();
        obj.insert("sequences".into(), serde_json::Value::Array(Vec::new()));
        let r: raw::PartMeasure = serde_json::from_value(serde_json::Value::Object(obj)).unwrap();
        promote_part_measure(r, &v).unwrap()
    }

    #[test]
    fn promotes_minimal_global_measure() {
        let g = parse_global(r#"{"number": 1}"#);
        assert_eq!(g.number, Some(1));
        assert!(g.tempos.is_none());
        assert!(g.jump.is_none());
    }

    #[test]
    fn promotes_native_jump() {
        let g = parse_global(r#"{"jump":{"type":"dsAlCoda","location":{"fraction":[0,1]}}}"#);
        let jt = g.jump.expect("jump promoted");
        let s = serde_json::to_string(&jt.jump_type).unwrap();
        assert_eq!(s, r#""dsAlCoda""#);
    }

    #[test]
    fn rejects_retired_vendor_navigation_fields() {
        let json: serde_json::Value =
            serde_json::from_str(r#"{"_x":{"viritura":{"coda":{"location":{"fraction":[0,1]}}}}}"#)
                .unwrap();
        let raw: raw::MeasureGlobal = serde_json::from_value(json.clone()).unwrap();
        let error = promote_global_measure_with_json(raw, Some(&json)).unwrap_err();
        assert!(matches!(
            error,
            PromoteError::UnsupportedNavigationExtension(_)
        ));
    }

    #[test]
    fn promotes_part_measure_with_empty_sequences() {
        let p = parse_part(r#"{"sequences": []}"#);
        assert_eq!(p.sequences.len(), 0);
    }

    #[test]
    fn promotes_part_measure_with_a_sequence() {
        let p = parse_part(
            r#"{
                "sequences": [
                    {"content": [{"duration":{"base":"quarter"},"rest":{}}]}
                ]
            }"#,
        );
        assert_eq!(p.sequences.len(), 1);
        assert_eq!(p.sequences[0].content.len(), 1);
    }

    #[test]
    fn promotes_part_measure_with_empty_vendor_extensions() {
        let p = parse_part(r#"{"sequences": [], "_x": {"viritura": {}}}"#);
        assert!(p.pedals.is_none());
        assert!(p.expressions.is_none());
    }

    #[test]
    fn promotes_native_positioned_text_and_chunk_style() {
        let p = parse_part(
            r#"{
                "sequences": [],
                "text": [{
                    "id": "direction-1",
                    "type": "expression",
                    "text": [{
                        "text": "dolce",
                        "_x": {"viritura": {"style": {"fontStyle": "italic"}}}
                    }],
                    "position": {"fraction": [1, 4]},
                    "_x": {"viritura": {"manualOffset": [1, -0.5]}}
                }]
            }"#,
        );
        let text = &p.expressions.as_ref().unwrap()[0];
        assert_eq!(text.id.as_deref(), Some("direction-1"));
        assert_eq!(text.text_type, crate::model::PositionedTextType::Expression);
        assert_eq!(text.manual_offset, Some([1.0, -0.5]));
        let crate::model::text::TextContentChunk::Text(run) = &text.text.0[0] else {
            panic!("native text chunk is text");
        };
        assert_eq!(
            run.style.as_ref().unwrap().font_style,
            Some(crate::model::text::TextFontStyle::Italic)
        );
    }
}
