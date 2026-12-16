//! Unison condensing draws several sources as one voice: notes sounding at
//! the same beat become a single chord on the first source's rhythm.

use super::super::element_id;
use crate::model::*;

/// Merge events from multiple sequences into a single sequence by combining notes
/// at the same rhythmic position into chords. Events are aligned by cumulative beat
/// position. When multiple sources have events at the same beat, their notes are merged.
/// Rests are dropped when a note event exists at the same position from another source.
pub(super) fn merge_sequences_as_chords(
    sequences: &[Sequence],
    measure_index: usize,
) -> Vec<Sequence> {
    if sequences.is_empty() {
        return Vec::new();
    }
    if sequences.len() == 1 {
        return sequences.to_vec();
    }

    // Use the first sequence as a structural template (preserving Grace, Space, Tuplet nodes).
    // Merge notes from other sequences at each Event beat position.
    // This ensures grace notes, tuplets, etc. survive the merge.

    struct BeatEvent {
        beat: f64,
        event_index: usize,
        event: Event,
    }

    let template = &sequences[0];
    let any_full_measure = sequences.iter().find_map(|s| s.full_measure.clone());

    // Extract beat-positioned events from non-template sequences for merging
    let mut other_beat_events: Vec<Vec<BeatEvent>> = Vec::new();
    for seq in &sequences[1..] {
        let mut beat_cursor = 0.0;
        let mut beat_events = Vec::new();
        let mut event_index = 0;
        for item in &seq.content {
            match item {
                SequenceContent::Event(ev) => {
                    beat_events.push(BeatEvent {
                        beat: beat_cursor,
                        event_index,
                        event: ev.clone(),
                    });
                    event_index += 1;
                    beat_cursor += ev.duration.total_beats();
                }
                SequenceContent::Space(sp) => {
                    beat_cursor += sp.total_beats();
                }
                SequenceContent::Tuplet(tuplet) => {
                    let outer_beats =
                        tuplet.outer.duration.total_beats() * tuplet.outer.multiple as f64;
                    beat_cursor += outer_beats;
                }
                _ => {} // Grace doesn't advance beat
            }
        }
        other_beat_events.push(beat_events);
    }

    // Walk the template, merging notes from other sources at each Event
    let mut merged_content: Vec<SequenceContent> = Vec::new();
    let mut beat_cursor = 0.0;
    let mut template_event_index = 0;

    for item in &template.content {
        match item {
            SequenceContent::Event(ev) => {
                let beat_pos = beat_cursor;
                beat_cursor += ev.duration.total_beats();
                let event_suffix = element_id::event_suffix(ev.id.as_deref(), template_event_index);
                template_event_index += 1;

                let mut merged_notes: Vec<Note> = Vec::new();
                let mut base_event = ev.clone();
                let mut merged_slurs: Vec<Slur> = Vec::new();

                // Collect notes from template event
                if !ev.is_rest() {
                    if let Some(notes) = &ev.notes {
                        let src_part = template.source_part_index;
                        for (ni, note) in notes.iter().enumerate() {
                            let mut n = note.clone();
                            n.source_part_index = src_part;
                            n.source_event_id =
                                src_part
                                    .zip(template.source_seq_index)
                                    .map(|(part, sequence)| {
                                        element_id::event(
                                            part,
                                            measure_index,
                                            sequence,
                                            &event_suffix,
                                        )
                                    });
                            n.source_note_index = Some(ni);
                            merged_notes.push(n);
                        }
                    }
                }
                if let Some(ref slurs) = ev.slurs {
                    merged_slurs.extend(slurs.iter().cloned());
                }

                // Merge from other sources
                for (src_idx, source_events) in other_beat_events.iter().enumerate() {
                    let src_part = sequences[src_idx + 1].source_part_index;
                    for be in source_events {
                        if (be.beat - beat_pos).abs() < 1e-9 {
                            if !be.event.is_rest() {
                                if let Some(notes) = &be.event.notes {
                                    for (ni, note) in notes.iter().enumerate() {
                                        let mut n = note.clone();
                                        n.source_part_index = src_part;
                                        n.source_event_id = src_part
                                            .zip(sequences[src_idx + 1].source_seq_index)
                                            .map(|(part, sequence)| {
                                                element_id::event(
                                                    part,
                                                    measure_index,
                                                    sequence,
                                                    &element_id::event_suffix(
                                                        be.event.id.as_deref(),
                                                        be.event_index,
                                                    ),
                                                )
                                            });
                                        n.source_note_index = Some(ni);
                                        merged_notes.push(n);
                                    }
                                }
                            }
                            if let Some(ref slurs) = be.event.slurs {
                                merged_slurs.extend(slurs.iter().cloned());
                            }
                            break;
                        }
                    }
                }

                if !merged_notes.is_empty() {
                    // Deduplicate notes by pitch ΓÇö in unison mode, all sources play the same
                    // pitches, so we only need one notehead per pitch.
                    merged_notes.sort_by_key(|n| n.pitch.diatonic_position());
                    merged_notes.dedup_by(|a, b| a.pitch == b.pitch);
                    base_event.notes = Some(merged_notes);
                    base_event.rest = None;
                }
                if !merged_slurs.is_empty() {
                    base_event.slurs = Some(merged_slurs);
                } else {
                    base_event.slurs = None;
                }
                merged_content.push(SequenceContent::Event(base_event));
            }
            SequenceContent::Space(sp) => {
                beat_cursor += sp.total_beats();
                merged_content.push(item.clone());
            }
            SequenceContent::Tuplet(tuplet) => {
                let outer_beats =
                    tuplet.outer.duration.total_beats() * tuplet.outer.multiple as f64;
                beat_cursor += outer_beats;
                merged_content.push(item.clone());
            }
            // Grace, MultiNoteTremolo, Other ΓÇö pass through from template
            _ => {
                merged_content.push(item.clone());
            }
        }
    }

    vec![Sequence {
        content: merged_content,
        full_measure: any_full_measure,
        staff: None,
        voice: if sequences
            .iter()
            .all(|sequence| sequence.voice == template.voice)
        {
            template.voice.clone()
        } else {
            None
        },
        direction_hint: None,
        forced_stem_up: None,
        source_part_index: None,
        source_seq_index: None,
    }]
}
