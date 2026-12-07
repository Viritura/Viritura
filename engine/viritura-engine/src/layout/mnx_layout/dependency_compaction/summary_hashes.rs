//! Per-system summary hashes recorded alongside compacted slur data.

use super::super::super::slurs::GlobalSlurEvent;
use super::super::super::ties::GlobalTieNote;
use super::staff_key;
use std::collections::hash_map::DefaultHasher;
use std::hash::{Hash, Hasher};

fn hash_one(value: impl Hash) -> u64 {
    let mut hasher = DefaultHasher::new();
    value.hash(&mut hasher);
    hasher.finish()
}

/// Hash what identifies an event's slurs: their targets and note endpoints.
fn hash_slur_endpoints(event: &GlobalSlurEvent, hasher: &mut DefaultHasher) {
    event.slurs.len().hash(hasher);
    for slur in &event.slurs {
        (&slur.target, &slur.start_note, &slur.end_note).hash(hasher);
    }
}

/// Sum of per-source hashes: slur and glissando events and tied notes.
pub(super) fn source_hash(events: &[GlobalSlurEvent], notes: &[GlobalTieNote]) -> u64 {
    let mut sum = 0u64;
    for event in events {
        if event.slurs.is_empty() && event.glissandos.is_empty() {
            continue;
        }
        let mut hasher = DefaultHasher::new();
        (0u8, staff_key(event), event.event_id.as_ref()).hash(&mut hasher);
        hash_slur_endpoints(event, &mut hasher);
        event.glissandos.len().hash(&mut hasher);
        for glissando in &event.glissandos {
            glissando.target.hash(&mut hasher);
        }
        sum = sum.wrapping_add(hasher.finish());
    }
    for note in notes.iter().filter(|note| !note.ties.is_empty()) {
        let mut hasher = DefaultHasher::new();
        (1u8, note.ties.len()).hash(&mut hasher);
        for tie in &note.ties {
            tie.target.hash(&mut hasher);
        }
        sum = sum.wrapping_add(hasher.finish());
    }
    sum
}

/// Sum of hashes of the events located at a predicate target.
pub(super) fn target_hash(events: &[GlobalSlurEvent], is_target: impl Fn(&str) -> bool) -> u64 {
    events
        .iter()
        .filter(|event| is_target(&event.event_id))
        .fold(0u64, |sum, event| {
            sum.wrapping_add(hash_one((2u8, event.event_id.as_ref(), staff_key(event))))
        })
}

/// Ordered hash of everything slur planning reads from `events`.
pub(super) fn plan_hash(events: &[GlobalSlurEvent]) -> u64 {
    let mut hasher = DefaultHasher::new();
    events.len().hash(&mut hasher);
    for event in events {
        (
            event.event_id.as_ref(),
            staff_key(event),
            event.endpoint.mag < 1.0,
        )
            .hash(&mut hasher);
        hash_slur_endpoints(event, &mut hasher);
        event.note_positions.len().hash(&mut hasher);
        for (note_id, _, _) in &event.note_positions {
            note_id.as_ref().hash(&mut hasher);
        }
        event.tie_links.len().hash(&mut hasher);
        for (source, target) in &event.tie_links {
            (source.as_ref(), target.as_ref()).hash(&mut hasher);
        }
    }
    hasher.finish()
}
