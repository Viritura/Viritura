use crate::model::{Event, ResolvedMeasure, SequenceContent};

mod score_combination;
mod staff_summary;
pub(in crate::layout) use score_combination::SpannerTopology;
pub(in crate::layout) use staff_summary::StaffSpanners;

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

fn visit_measure<'a>(
    measure_index: usize,
    measure: &'a ResolvedMeasure,
    visit: &mut impl FnMut(usize, usize, usize, &'a Event),
) {
    for (sequence_index, sequence) in measure.part.sequences.iter().enumerate() {
        let mut event_index = 0;
        visit_content(&sequence.content, &mut |event| {
            visit(measure_index, sequence_index, event_index, event);
            event_index += 1;
        });
    }
}

#[cfg(test)]
fn visit_staff<'a>(
    staff: &'a [ResolvedMeasure],
    mut visit: impl FnMut(usize, usize, usize, &'a Event),
) {
    for (measure_index, measure) in staff.iter().enumerate() {
        visit_measure(measure_index, measure, &mut visit);
    }
}

/// Whole-score reference fingerprint. The retained [`SpannerTopology`] must
/// change exactly when this does.
#[cfg(test)]
pub(in crate::layout) fn legacy_spanner_topology_hash(
    staves: &[std::sync::Arc<[ResolvedMeasure]>],
) -> u64 {
    use std::collections::hash_map::DefaultHasher;
    use std::collections::HashSet;
    use std::hash::{Hash, Hasher};

    let visit_events = |visit: &mut dyn FnMut(usize, usize, usize, usize, &Event)| {
        for (staff_index, staff) in staves.iter().enumerate() {
            visit_staff(staff, |measure, sequence, index, event| {
                visit(staff_index, measure, sequence, index, event);
            });
        }
    };
    let mut hasher = DefaultHasher::new();
    let mut event_targets = HashSet::new();
    let mut note_targets = HashSet::new();
    visit_events(&mut |staff, measure, sequence, index, event| {
        let location = (staff, measure, sequence, index, &event.id, event.staff);
        for slur in event.slurs.iter().flatten() {
            0u8.hash(&mut hasher);
            location.hash(&mut hasher);
            slur.target.hash(&mut hasher);
            slur.start_note.hash(&mut hasher);
            slur.end_note.hash(&mut hasher);
            event_targets.insert(slur.target.clone());
            note_targets.extend(slur.start_note.clone());
            note_targets.extend(slur.end_note.clone());
        }
        for glissando in event.glissandos.iter().flatten() {
            1u8.hash(&mut hasher);
            location.hash(&mut hasher);
            glissando.target.hash(&mut hasher);
            event_targets.insert(glissando.target.clone());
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
                note_targets.extend(tie.target.clone());
            }
        }
    });
    if !event_targets.is_empty() || !note_targets.is_empty() {
        visit_events(&mut |staff, measure, sequence, index, event| {
            let location = (staff, measure, sequence, index, &event.id, event.staff);
            if event
                .id
                .as_ref()
                .is_some_and(|id| event_targets.contains(id))
            {
                3u8.hash(&mut hasher);
                location.hash(&mut hasher);
                event.notes().len().hash(&mut hasher);
            }
            for (note_index, note) in event.notes.iter().flatten().enumerate() {
                if note.id.as_ref().is_some_and(|id| note_targets.contains(id)) {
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
