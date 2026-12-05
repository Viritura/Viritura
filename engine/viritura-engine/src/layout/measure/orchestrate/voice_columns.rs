use crate::layout::enclosures::{has_note_enclosure, pack_voice_clearances, VoiceClearance};
use crate::layout::spacing::BeatKey;
use crate::layout::types::VoiceLayout;
use std::collections::HashSet;

pub(super) type EventIndex = (usize, usize);

pub(super) struct VoiceColumns {
    enclosed: HashSet<EventIndex>,
    clearances: Vec<VoiceClearance<EventIndex>>,
    shifts: Vec<Vec<f64>>,
}

impl VoiceColumns {
    pub(super) fn new(voices: &[VoiceLayout]) -> Self {
        let onset = |voice: &VoiceLayout, index| {
            let event = voice.events.event(index);
            (
                BeatKey::new(voice.events.beat_position(index)),
                event.staff.unwrap_or(voice.events.sequence_staff(index)),
            )
        };
        let marked: HashSet<_> = voices
            .iter()
            .flat_map(|voice| {
                (0..voice.events.len())
                    .filter(|&i| has_note_enclosure(voice.events.event(i)))
                    .map(|i| onset(voice, i))
            })
            .collect();
        let mut enclosed = HashSet::new();
        if !marked.is_empty() {
            for (voice_index, voice) in voices.iter().enumerate() {
                enclosed.extend(
                    (0..voice.events.len())
                        .filter(|&i| marked.contains(&onset(voice, i)))
                        .map(|i| (voice_index, i)),
                );
            }
        }
        Self {
            enclosed,
            clearances: Vec::new(),
            shifts: voices
                .iter()
                .map(|voice| vec![0.0; voice.events.len()])
                .collect(),
        }
    }

    pub(super) fn constrain(
        &mut self,
        left: EventIndex,
        right: EventIndex,
        stem_up: bool,
        gap: f64,
    ) {
        if self.enclosed.contains(&left) || self.enclosed.contains(&right) {
            self.clearances.push(VoiceClearance {
                left,
                right,
                left_order: (!stem_up, left.0),
                gap,
            });
        } else {
            self.shifts[right.0][right.1] = self.shifts[right.0][right.1].max(gap);
        }
    }

    pub(super) fn resolve(mut self) -> Vec<Vec<f64>> {
        for ((voice, event), shift) in pack_voice_clearances(self.clearances) {
            self.shifts[voice][event] = shift;
        }
        self.shifts
    }

    pub(super) fn has_enclosure_at(&self, event: EventIndex) -> bool {
        self.enclosed.contains(&event)
    }
}
