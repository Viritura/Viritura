use std::collections::hash_map::DefaultHasher;
use std::hash::{Hash, Hasher};

use serde::Serialize;

use crate::model::clef::PositionedClef;
use crate::model::event::{Event, SequenceContent};
use crate::model::key::KeySignature;
use crate::model::measure::{PartMeasure, ResolvedMeasure};
use crate::model::staff_meter::{EffectiveStaffMeter, StaffMeterSynchronization};
use crate::model::time::TimeSignature;
use std::collections::{HashMap, HashSet};

/// Compute a content fingerprint for a ResolvedMeasure.
///
/// Hashes all content-affecting fields (global + part data, active time/key,
/// transposition) via serde JSON serialization. Positional data is excluded.
pub(crate) fn measure_content_hash(rm: &ResolvedMeasure) -> u64 {
    let mut hasher = DefaultHasher::new();
    let mut buffer = Vec::new();

    hash_json(&rm.global, &mut hasher, &mut buffer);
    hash_json(&rm.part, &mut hasher, &mut buffer);
    if !rm.part.projected_string_configs.is_empty() {
        hash_json(&rm.part.projected_string_configs, &mut hasher, &mut buffer);
    }
    // Derived (unserialized) context that changes how pedal changes print.
    for setting in rm.part.harp_pedals.iter().flatten() {
        hash_json(&setting.preceding_tuning, &mut hasher, &mut buffer);
    }
    if let Some(chords) = &rm.chord_symbols {
        hash_json(chords, &mut hasher, &mut buffer);
        for chord in chords {
            chord.source_index.hash(&mut hasher);
            chord.source_part_index.hash(&mut hasher);
        }
    }
    rm.measure_repeat_covered.hash(&mut hasher);
    rm.trailing_barline_kind.hash(&mut hasher);
    hash_json(&rm.prev_barline_type, &mut hasher, &mut buffer);
    rm.prev_has_repeat_end.hash(&mut hasher);
    hash_json(&rm.repeat_glissandos, &mut hasher, &mut buffer);
    hash_json(&rm.spanning_beams, &mut hasher, &mut buffer);
    rm.active_staff_lines.hash(&mut hasher);
    hash_json(&rm.active_time, &mut hasher, &mut buffer);
    hash_json(&rm.active_key, &mut hasher, &mut buffer);
    hash_json(&rm.system_end, &mut hasher, &mut buffer);
    rm.transposition.hash(&mut hasher);
    rm.written_diatonic_adjustment.hash(&mut hasher);
    rm.staff_has_lyrics.hash(&mut hasher);
    rm.staff_has_tablature.hash(&mut hasher);
    rm.staff_tablature_only.hash(&mut hasher);
    if let Some(ref kit) = rm.kit {
        hash_json(kit, &mut hasher, &mut buffer);
    }

    // Include derived grace indices and slur shapes omitted from serialized MNX.
    hash_event_metadata(&rm.part, &mut hasher, &mut buffer);
    hasher.finish()
}

fn hash_json(value: &impl Serialize, hasher: &mut DefaultHasher, buffer: &mut Vec<u8>) {
    buffer.clear();
    serde_json::to_writer(&mut *buffer, value)
        .expect("resolved layout fingerprint inputs must serialize");
    hasher.write(buffer);
    // Match str::hash's terminator, retaining the existing cache signatures.
    hasher.write_u8(0xff);
}

fn hash_event_metadata(pm: &PartMeasure, hasher: &mut DefaultHasher, buffer: &mut Vec<u8>) {
    for seq in &pm.sequences {
        hash_seq_content_metadata(&seq.content, hasher, buffer);
    }
}

fn hash_seq_content_metadata(
    content: &[SequenceContent],
    hasher: &mut DefaultHasher,
    buffer: &mut Vec<u8>,
) {
    for item in content {
        match item {
            SequenceContent::Event(ev) => hash_event_slur_shapes(ev, hasher, buffer),
            SequenceContent::Tuplet(t) => hash_seq_content_metadata(&t.content, hasher, buffer),
            SequenceContent::MultiNoteTremolo(t) => {
                for ev in &t.content {
                    hash_event_slur_shapes(ev, hasher, buffer);
                }
            }
            SequenceContent::Grace(g) => {
                g.source_grace_indices.hash(hasher);
                for ev in &g.content {
                    hash_event_slur_shapes(ev, hasher, buffer);
                }
            }
            SequenceContent::Space(_) | SequenceContent::Other(_) => {}
        }
    }
}

fn hash_event_slur_shapes(ev: &Event, hasher: &mut DefaultHasher, buffer: &mut Vec<u8>) {
    let Some(slurs) = &ev.slurs else { return };
    for slur in slurs {
        let Some(shape) = &slur.shape else { continue };
        if let Some(id) = &ev.id {
            id.hash(hasher);
        }
        slur.target.hash(hasher);
        hash_json(shape, hasher, buffer);
    }
}

/// Per-staff carried state crossing a measure boundary in the resolve pass.
#[derive(Clone, PartialEq)]
pub(crate) struct BoundaryState {
    pub active_time: TimeSignature,
    pub active_key: KeySignature,
    pub last_clef: Option<PositionedClef>,
    pub prev_display_key: KeySignature,
    pub active_staff_lines: u32,
    pub active_string_config: Option<crate::model::StringConfig>,
    pub effective_staff_meter: Option<EffectiveStaffMeter>,
    pub accidental_state: HashMap<(String, i32), i32>,
    pub tie_targets: HashSet<String>,
}

/// Compute a fingerprint over carried resolve state and staff transposition.
pub(crate) fn boundary_state_fingerprint(
    state: &BoundaryState,
    transposition: Option<(i32, i32)>,
    key_fifths_flip_at: Option<i32>,
) -> u64 {
    let mut h = DefaultHasher::new();
    let mut buffer = Vec::new();
    state.active_time.count.hash(&mut h);
    state.active_time.unit.hash(&mut h);
    match &state.active_time.display {
        None => 0u8.hash(&mut h),
        Some(display) => {
            1u8.hash(&mut h);
            hash_json(display, &mut h, &mut buffer);
        }
    }
    hash_key_signature(&state.active_key, &mut h);
    hash_key_signature(&state.prev_display_key, &mut h);
    match &state.last_clef {
        None => 0u8.hash(&mut h),
        Some(clef) => {
            1u8.hash(&mut h);
            hash_json(clef, &mut h, &mut buffer);
        }
    }
    state.active_staff_lines.hash(&mut h);
    hash_json(&state.active_string_config, &mut h, &mut buffer);
    let mut accidentals: Vec<_> = state.accidental_state.iter().collect();
    accidentals.sort_by(|left, right| left.0.cmp(right.0));
    for (pitch, alter) in accidentals {
        pitch.hash(&mut h);
        alter.hash(&mut h);
    }
    let mut tie_targets: Vec<_> = state.tie_targets.iter().collect();
    tie_targets.sort();
    for target in tie_targets {
        target.hash(&mut h);
    }
    match &state.effective_staff_meter {
        None => 0u8.hash(&mut h),
        Some(meter) => {
            1u8.hash(&mut h);
            meter.staff.hash(&mut h);
            meter.time_signature.count.hash(&mut h);
            meter.time_signature.unit.hash(&mut h);
            meter.time_signature.beat_structure.hash(&mut h);
            match meter.synchronization {
                StaffMeterSynchronization::SharedDuration => 0u8.hash(&mut h),
                StaffMeterSynchronization::FitMeasure => 1u8.hash(&mut h),
            }
            meter.ratio_to_global.num.hash(&mut h);
            meter.ratio_to_global.den.hash(&mut h);
        }
    }
    transposition.hash(&mut h);
    key_fifths_flip_at.hash(&mut h);
    h.finish()
}

fn hash_key_signature(key: &KeySignature, hasher: &mut DefaultHasher) {
    key.fifths.hash(hasher);
    key.color.hash(hasher);
    key.atonal.hash(hasher);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tablature_projected_tuning_and_original_grace_indices_invalidate_measure_cache() {
        let score = crate::parse::parse_mnx(
            r#"{
              "mnx":{"version":1},"global":{"measures":[{}]},
              "parts":[{"measures":[{"sequences":[{"content":[
                {"type":"grace","content":[{"duration":{"base":"eighth"},
                  "notes":[{"pitch":{"step":"C","octave":4}}]}]},
                {"duration":{"base":"whole"},"notes":[{"pitch":{"step":"D","octave":4}}]}
              ]}]}]}]
            }"#,
        )
        .unwrap();
        let measure = crate::layout::resolve::resolve_measures(&score, 0).remove(0);
        let original = measure_content_hash(&measure);

        let mut changed = measure.clone();
        let SequenceContent::Grace(grace) = &mut changed.part.sequences[0].content[0] else {
            panic!("expected grace group");
        };
        grace.source_grace_indices = Some(vec![2]);
        assert_ne!(original, measure_content_hash(&changed));

        changed = measure;
        changed.part.projected_string_configs.push(
            crate::model::tablature::ProjectedStringConfig {
                position: crate::model::StaffChangePosition {
                    fraction: (1, 2),
                    grace_index: Some(1),
                },
                config: None,
            },
        );
        assert_ne!(original, measure_content_hash(&changed));
    }

    #[test]
    fn buffered_fingerprints_match_serialized_strings() {
        let values = [
            serde_json::json!(null),
            serde_json::json!([]),
            serde_json::json!({"notes": [{"pitch": {"step": "C", "octave": 4}}]}),
            serde_json::json!({"text": "\u{e9}\u{1d11e}\n\"\\", "width": 12.345, "rest": false}),
            serde_json::json!({"content": vec!["abcdefghijk"; 2048]}),
        ];
        let mut streamed = DefaultHasher::new();
        let mut legacy = DefaultHasher::new();
        let mut buffer = Vec::new();
        for value in values {
            hash_json(&value, &mut streamed, &mut buffer);
            serde_json::to_string(&value).unwrap().hash(&mut legacy);
            assert_eq!(streamed.finish(), legacy.finish());
        }
    }

    #[test]
    #[ignore = "manual fingerprint throughput comparison"]
    fn fingerprint_throughput() {
        use std::hint::black_box;
        use std::time::Instant;

        let value = serde_json::json!({
            "sequences": [{"content": vec![
                serde_json::json!({"duration": {"base": "eighth"}, "notes": [
                    {"pitch": {"step": "C", "octave": 4, "alter": 1}},
                    {"pitch": {"step": "G", "octave": 4}}
                ]}); 16
            ]}]
        });
        for streamed in [false, true, false, true] {
            let start = Instant::now();
            let mut checksum = 0;
            let mut buffer = Vec::new();
            for _ in 0..20_000 {
                let mut hasher = DefaultHasher::new();
                if streamed {
                    hash_json(black_box(&value), &mut hasher, &mut buffer);
                } else {
                    serde_json::to_string(black_box(&value))
                        .unwrap()
                        .hash(&mut hasher);
                }
                checksum ^= black_box(hasher.finish());
            }
            println!(
                "streamed={streamed}: {:?}, checksum={checksum}",
                start.elapsed()
            );
        }
    }
}
