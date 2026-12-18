use super::super::super::enclosures::same_displayed_accidental;
use crate::layout::types::VoiceLayout;

pub(super) type VoiceEventSnapshot = (f64, Vec<f64>, bool, u32);

pub(super) fn snapshot_voice_events(voice_layouts: &[VoiceLayout]) -> Vec<Vec<VoiceEventSnapshot>> {
    voice_layouts
        .iter()
        .map(|voice| {
            (0..voice.events.len())
                .map(|index| {
                    let event = voice.events.event(index);
                    (
                        voice.events.x(index),
                        voice.events.note_positions(index).to_vec(),
                        voice.events.stem_up(index),
                        event.staff.unwrap_or(voice.events.sequence_staff(index)),
                    )
                })
                .collect()
        })
        .collect()
}

pub(super) fn separation_target(
    voice_layouts: &[VoiceLayout],
    voice_i: usize,
    voice_j: usize,
    event_i: usize,
    event_j: usize,
    positions_i: &[f64],
    positions_j: &[f64],
    default_target_voice: usize,
) -> Option<(usize, usize, Vec<usize>)> {
    let (mut unison, mut second) = (false, false);
    for &position_i in positions_i {
        for &position_j in positions_j {
            let distance = (position_i - position_j).abs();
            unison |= distance < 0.001;
            second |= (0.001..=1.001).contains(&distance);
        }
    }
    if !unison || second {
        return None;
    }

    let event_a = voice_layouts[voice_i].events.event(event_i);
    let event_b = voice_layouts[voice_j].events.event(event_j);
    let dots_a = event_a.duration.dots.unwrap_or_default();
    let dots_b = event_b.duration.dots.unwrap_or_default();
    let target_voice = if dots_a != dots_b {
        if dots_a > dots_b {
            voice_i
        } else {
            voice_j
        }
    } else {
        default_target_voice
    };
    let target_event = if target_voice == voice_i {
        event_i
    } else {
        event_j
    };
    let (
        target_model,
        target_positions,
        target_display,
        source_model,
        source_positions,
        source_display,
    ) = if target_voice == voice_i {
        (
            event_a,
            positions_i,
            voice_layouts[voice_i].events.display_pitches(event_i),
            event_b,
            positions_j,
            voice_layouts[voice_j].events.display_pitches(event_j),
        )
    } else {
        (
            event_b,
            positions_j,
            voice_layouts[voice_j].events.display_pitches(event_j),
            event_a,
            positions_i,
            voice_layouts[voice_i].events.display_pitches(event_i),
        )
    };
    let mut shared_accidentals = Vec::new();
    for (target_note, &target_position) in target_positions.iter().enumerate() {
        for (source_note, &source_position) in source_positions.iter().enumerate() {
            if (target_position - source_position).abs() < 0.001
                && same_displayed_accidental(
                    target_model,
                    target_display,
                    target_note,
                    source_model,
                    source_display,
                    source_note,
                )
            {
                shared_accidentals.push(target_note);
            }
        }
    }
    Some((target_voice, target_event, shared_accidentals))
}
