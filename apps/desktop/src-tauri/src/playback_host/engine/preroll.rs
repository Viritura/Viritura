//! Offline pre-roll before the transport origin.
//!
//! Mappers move note-ons and keyswitches earlier than the notation so a slow
//! attack or legato transition is heard on the beat. Starting or seeking exactly
//! on such a note would otherwise replay it at the origin, late by its whole lead.
//! Instead the host rebuilds plugin state a short time before the origin and
//! renders up to the origin faster than real time, discarding that audio, so
//! notes with a lead are already under way when the first real block plays.

use std::collections::{HashMap, HashSet};

use crate::mapper::MAX_LEAD_SECONDS;

use super::super::mixer::MixerCore;
use super::super::transport_tempo::TempoFollower;
use super::super::{BLOCK_SIZE, OUTPUT_CHANNELS, SAMPLE_RATE};
use super::part_routing::{dispatch_event, seek_slot, SlotSeq};

const BLOCK_SECONDS: f64 = BLOCK_SIZE as f64 / SAMPLE_RATE;

/// Whole blocks rendered before the origin; covers every lead a mapper can schedule.
fn preroll_blocks() -> usize {
    (MAX_LEAD_SECONDS / BLOCK_SECONDS).ceil() as usize
}

/// Rebuild every slot's state before `origin`, then render up to `origin` offline
/// so each slot's next block starts exactly there. Holds the mixer for the whole
/// pre-roll so the audio callback cannot interleave audible blocks.
pub(super) fn relocate(
    slots: &mut HashMap<String, SlotSeq>,
    core: &mut MixerCore,
    tempo: &mut TempoFollower,
    muted: &HashSet<u32>,
    origin: f64,
    mark_playing: bool,
) {
    let blocks = preroll_blocks();
    let from = origin - blocks as f64 * BLOCK_SECONDS;
    for (key, seq) in slots.iter_mut() {
        let Some(strip) = core.strip_mut(key) else {
            continue;
        };
        seek_slot(seq, strip, from, muted);
        if mark_playing {
            strip.set_playing(true);
        }
    }
    tempo.follow(core, from, true);

    let mut discard = vec![0.0; BLOCK_SIZE * OUTPUT_CHANNELS];
    for block in 0..blocks {
        // Measured back from the origin so the final boundary is the origin exactly.
        let remaining = (blocks - block) as f64;
        let block_start = origin - remaining * BLOCK_SECONDS;
        let block_end = origin - (remaining - 1.0) * BLOCK_SECONDS;
        for (key, seq) in slots.iter_mut() {
            let Some(strip) = core.strip_mut(key) else {
                continue;
            };
            while let Some(event) = seq.schedule.get(seq.cursor).copied() {
                if event.at_seconds >= block_end {
                    break;
                }
                let offset = (((event.at_seconds - block_start) * SAMPLE_RATE).round())
                    .clamp(0.0, (BLOCK_SIZE - 1) as f64) as i32;
                dispatch_event(seq, strip, event, offset, muted);
                seq.cursor += 1;
            }
        }
        core.render(&mut discard, OUTPUT_CHANNELS);
        tempo.follow(core, block_end, false);
    }
}

#[cfg(test)]
mod tests {
    use vst3_host::MidiEvent;

    use super::*;
    use crate::playback_host::mixer::tests::{audition_core, routing_midi};
    use crate::playback_host::schedule::{ResolvedEvent, ResolvedMidi, ResolvedNoteId};

    fn note_on(at_seconds: f64, note: u8) -> ResolvedEvent {
        ResolvedEvent {
            at_seconds,
            part: 0,
            midi: ResolvedMidi::NoteOn {
                channel: 0,
                note,
                velocity: 90,
            },
            note_id: Some(ResolvedNoteId(usize::from(note))),
            note_off_at: None,
        }
    }

    fn slots(schedule: Vec<ResolvedEvent>) -> HashMap<String, SlotSeq> {
        HashMap::from([(
            "a".to_owned(),
            SlotSeq {
                identity: "a".to_owned(),
                schedule,
                cursor: 0,
                active: Vec::new(),
                sustain: HashSet::new(),
                attacks: Default::default(),
                controllers: Default::default(),
            },
        )])
    }

    /// Notes the strip was asked to attack, rendered or still queued.
    fn attacked(core: &mut MixerCore) -> Vec<u8> {
        routing_midi(core.strip_mut("a").unwrap())
            .into_iter()
            .filter_map(|(event, _)| match event {
                MidiEvent::NoteOn { note, .. } => Some(note),
                _ => None,
            })
            .collect()
    }

    #[test]
    fn notes_led_before_the_origin_sound_before_playback_starts() {
        let mut slots = slots(vec![
            note_on(-0.6, 50),
            note_on(0.89, 60),
            note_on(0.99, 62),
            note_on(1.0, 64),
        ]);
        let mut core = audition_core(&["a"]);
        let mut tempo = TempoFollower::default();

        relocate(
            &mut slots,
            &mut core,
            &mut tempo,
            &HashSet::new(),
            1.0,
            true,
        );

        // Notes before the pre-roll are rebuilt, then the led notes play offline;
        // the note on the origin waits for the first real block.
        assert_eq!(attacked(&mut core), vec![50, 60, 62]);
        assert_eq!(slots["a"].cursor, 3);
    }

    #[test]
    fn a_score_start_plays_notes_scheduled_before_zero() {
        let mut slots = slots(vec![note_on(-0.11, 60), note_on(0.0, 62)]);
        let mut core = audition_core(&["a"]);
        let mut tempo = TempoFollower::default();

        relocate(
            &mut slots,
            &mut core,
            &mut tempo,
            &HashSet::new(),
            0.0,
            true,
        );

        assert_eq!(attacked(&mut core), vec![60]);
        assert_eq!(slots["a"].cursor, 1);
    }
}
