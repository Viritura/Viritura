use std::collections::hash_map::DefaultHasher;
use std::hash::{Hash, Hasher};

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

    if let Ok(json) = serde_json::to_string(&rm.global) {
        json.hash(&mut hasher);
    }
    if let Ok(json) = serde_json::to_string(&rm.part) {
        json.hash(&mut hasher);
    }
    // Derived (unserialized) context that changes how pedal changes print.
    for setting in rm.part.harp_pedals.iter().flatten() {
        if let Ok(json) = serde_json::to_string(&setting.preceding_tuning) {
            json.hash(&mut hasher);
        }
    }
    if let Some(chords) = &rm.chord_symbols {
        if let Ok(json) = serde_json::to_string(chords) {
            json.hash(&mut hasher);
        }
        for chord in chords {
            chord.source_index.hash(&mut hasher);
            chord.source_part_index.hash(&mut hasher);
        }
    }
    rm.measure_repeat_covered.hash(&mut hasher);
    rm.next_has_repeat_start.hash(&mut hasher);
    rm.next_has_key_change_repeat.hash(&mut hasher);
    if let Ok(json) = serde_json::to_string(&rm.trailing_barline_fallback) {
        json.hash(&mut hasher);
    }
    if let Ok(json) = serde_json::to_string(&rm.prev_barline_type) {
        json.hash(&mut hasher);
    }
    rm.prev_has_repeat_end.hash(&mut hasher);
    serde_json::to_string(&rm.repeat_glissandos)
        .expect("resolved repeat glissandos must serialize")
        .hash(&mut hasher);
    serde_json::to_string(&rm.spanning_beams)
        .expect("resolved spanning beams must serialize")
        .hash(&mut hasher);
    rm.active_staff_lines.hash(&mut hasher);
    if let Ok(json) = serde_json::to_string(&rm.active_time) {
        json.hash(&mut hasher);
    }
    if let Ok(json) = serde_json::to_string(&rm.active_key) {
        json.hash(&mut hasher);
    }
    if let Ok(json) = serde_json::to_string(&rm.system_end) {
        json.hash(&mut hasher);
    }
    rm.transposition.hash(&mut hasher);
    rm.written_diatonic_adjustment.hash(&mut hasher);
    rm.staff_has_lyrics.hash(&mut hasher);
    if let Some(ref kit) = rm.kit {
        if let Ok(json) = serde_json::to_string(kit) {
            json.hash(&mut hasher);
        }
    }

    // Slur shape is skipped by the parent model's serialization, so fold it in
    // explicitly to invalidate retained segments after an engrave-handle drag.
    hash_slur_shapes(&rm.part, &mut hasher);
    hasher.finish()
}

fn hash_slur_shapes(pm: &PartMeasure, hasher: &mut DefaultHasher) {
    for seq in &pm.sequences {
        hash_seq_content_slur_shapes(&seq.content, hasher);
    }
}

fn hash_seq_content_slur_shapes(content: &[SequenceContent], hasher: &mut DefaultHasher) {
    for item in content {
        match item {
            SequenceContent::Event(ev) => hash_event_slur_shapes(ev, hasher),
            SequenceContent::Tuplet(t) => hash_seq_content_slur_shapes(&t.content, hasher),
            SequenceContent::MultiNoteTremolo(t) => {
                for ev in &t.content {
                    hash_event_slur_shapes(ev, hasher);
                }
            }
            SequenceContent::Grace(g) => {
                for ev in &g.content {
                    hash_event_slur_shapes(ev, hasher);
                }
            }
            SequenceContent::Space(_) | SequenceContent::Other(_) => {}
        }
    }
}

fn hash_event_slur_shapes(ev: &Event, hasher: &mut DefaultHasher) {
    let Some(slurs) = &ev.slurs else { return };
    for slur in slurs {
        let Some(shape) = &slur.shape else { continue };
        if let Some(id) = &ev.id {
            id.hash(hasher);
        }
        slur.target.hash(hasher);
        if let Ok(json) = serde_json::to_string(shape) {
            json.hash(hasher);
        }
    }
}

/// Per-staff carried state crossing a measure boundary in the resolve pass.
#[derive(Clone)]
pub(crate) struct BoundaryState {
    pub active_time: TimeSignature,
    pub active_key: KeySignature,
    pub last_clef: Option<PositionedClef>,
    pub prev_display_key: KeySignature,
    pub active_staff_lines: u32,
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
    state.active_time.count.hash(&mut h);
    state.active_time.unit.hash(&mut h);
    match &state.active_time.display {
        None => 0u8.hash(&mut h),
        Some(display) => {
            1u8.hash(&mut h);
            if let Ok(serialized) = serde_json::to_string(display) {
                serialized.hash(&mut h);
            }
        }
    }
    hash_key_signature(&state.active_key, &mut h);
    hash_key_signature(&state.prev_display_key, &mut h);
    match &state.last_clef {
        None => 0u8.hash(&mut h),
        Some(clef) => {
            1u8.hash(&mut h);
            if let Ok(serialized) = serde_json::to_string(clef) {
                serialized.hash(&mut h);
            }
        }
    }
    state.active_staff_lines.hash(&mut h);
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
