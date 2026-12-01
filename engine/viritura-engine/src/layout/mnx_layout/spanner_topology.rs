use super::resolve_condensing::ResolvedStaffSnapshot;
use crate::model::{Event, SequenceContent};
use std::collections::hash_map::DefaultHasher;
use std::collections::HashSet;
use std::hash::{Hash, Hasher};

fn visit_content<'a>(content: &'a [SequenceContent], visit: &mut impl FnMut(&'a Event)) {
    for item in content {
        match item {
            SequenceContent::Event(event) => visit(event),
            SequenceContent::Tuplet(tuplet) => visit_content(&tuplet.content, visit),
            SequenceContent::MultiNoteTremolo(tremolo) => {
                for event in &tremolo.content {
                    visit(event);
                }
            }
            SequenceContent::Grace(grace) => {
                for event in &grace.content {
                    visit(event);
                }
            }
            SequenceContent::Space(_) | SequenceContent::Other(_) => {}
        }
    }
}

fn visit_events<'a>(
    staves: &'a [ResolvedStaffSnapshot],
    mut visit: impl FnMut(usize, usize, usize, usize, &'a Event),
) {
    for (staff_index, staff) in staves.iter().enumerate() {
        for (measure_index, measure) in staff.iter().enumerate() {
            for (sequence_index, sequence) in measure.part.sequences.iter().enumerate() {
                let mut event_index = 0;
                visit_content(&sequence.content, &mut |event| {
                    visit(
                        staff_index,
                        measure_index,
                        sequence_index,
                        event_index,
                        event,
                    );
                    event_index += 1;
                });
            }
        }
    }
}

/// Fingerprint sources and target locations, not pitch or engraving style.
pub(super) fn spanner_topology_hash(staves: &[ResolvedStaffSnapshot]) -> u64 {
    let mut hasher = DefaultHasher::new();
    let mut event_targets = HashSet::new();
    let mut note_targets = HashSet::new();
    visit_events(staves, |staff, measure, sequence, index, event| {
        let location = (staff, measure, sequence, index, &event.id, event.staff);
        for slur in event.slurs.iter().flatten() {
            0u8.hash(&mut hasher);
            location.hash(&mut hasher);
            slur.target.hash(&mut hasher);
            slur.start_note.hash(&mut hasher);
            slur.end_note.hash(&mut hasher);
            event_targets.insert(slur.target.as_str());
            note_targets.extend(slur.start_note.as_deref());
            note_targets.extend(slur.end_note.as_deref());
        }
        for glissando in event.glissandos.iter().flatten() {
            1u8.hash(&mut hasher);
            location.hash(&mut hasher);
            glissando.target.hash(&mut hasher);
            event_targets.insert(glissando.target.as_str());
        }
        for (note_index, note) in event.notes.iter().flatten().enumerate() {
            for tie in note.ties.iter().flatten() {
                2u8.hash(&mut hasher);
                location.hash(&mut hasher);
                note_index.hash(&mut hasher);
                note.id.hash(&mut hasher);
                note.staff.hash(&mut hasher);
                tie.target.hash(&mut hasher);
                tie.target_type.hash(&mut hasher);
                tie.lv.hash(&mut hasher);
                note_targets.extend(tie.target.as_deref());
            }
        }
    });
    if !event_targets.is_empty() || !note_targets.is_empty() {
        visit_events(staves, |staff, measure, sequence, index, event| {
            let location = (staff, measure, sequence, index, &event.id, event.staff);
            if event
                .id
                .as_deref()
                .is_some_and(|id| event_targets.contains(id))
            {
                3u8.hash(&mut hasher);
                location.hash(&mut hasher);
                event.notes().len().hash(&mut hasher);
            }
            for (note_index, note) in event.notes.iter().flatten().enumerate() {
                if note
                    .id
                    .as_deref()
                    .is_some_and(|id| note_targets.contains(id))
                {
                    4u8.hash(&mut hasher);
                    location.hash(&mut hasher);
                    note_index.hash(&mut hasher);
                    note.id.hash(&mut hasher);
                    note.staff.hash(&mut hasher);
                }
            }
        });
    }
    hasher.finish()
}
