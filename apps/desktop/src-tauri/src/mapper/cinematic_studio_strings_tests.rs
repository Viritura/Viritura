//! Golden tests for the bundled Cinematic Studio Strings mapper.

use super::{
    compile_and_dispatch, probe, Articulations, MidiMessage, NotationNote, PlaybackEvent,
    PlayingState, ScheduledMidi,
};

const CSS: &str =
    include_str!("../../../../editor/public/articulations/cinematic_studio_strings.lua");

const KEYSWITCH_CC: u8 = 58;
const SUSTAIN: u8 = 3;
const SPICCATO: u8 = 13;
const TRILL: u8 = 48;
const LEGATO_ON: u8 = 78;
const LEGATO_OFF: u8 = 83;

fn note(id: &str, start: f64, duration: f64, pitch: u8) -> NotationNote {
    NotationNote {
        id: id.to_owned(),
        start_time: start,
        duration,
        pitch,
        dynamics: 0.5,
        articulations: Articulations::default(),
        state: PlayingState::default(),
    }
}

fn slurred(mut note: NotationNote) -> NotationNote {
    note.articulations.legato = true;
    note
}

fn compile(notes: &[NotationNote]) -> Vec<ScheduledMidi> {
    let mut events = vec![PlaybackEvent::Reset { time: 0.0 }];
    for note in notes {
        events.push(PlaybackEvent::NoteOn {
            time: note.start_time,
            note: note.clone(),
        });
    }
    for note in notes {
        events.push(PlaybackEvent::NoteOff {
            time: note.start_time + note.duration,
            note: note.clone(),
        });
    }
    events.sort_by(|a, b| a.time().total_cmp(&b.time()));
    compile_and_dispatch(CSS, &events).expect("CSS mapper compiles and dispatches")
}

fn note_on(actions: &[ScheduledMidi], id: &str) -> (f64, u8, u8) {
    actions
        .iter()
        .find_map(|action| match &action.message {
            MidiMessage::NoteOn {
                note_id,
                note,
                velocity,
                ..
            } if note_id == id => Some((action.at_seconds, *note, *velocity)),
            _ => None,
        })
        .unwrap_or_else(|| panic!("no note-on for {id}"))
}

fn note_off(actions: &[ScheduledMidi], id: &str) -> f64 {
    actions
        .iter()
        .find_map(|action| match &action.message {
            MidiMessage::NoteOff { note_id } if note_id == id => Some(action.at_seconds),
            _ => None,
        })
        .unwrap_or_else(|| panic!("no note-off for {id}"))
}

fn controller_values_before(actions: &[ScheduledMidi], controller: u8, time: f64) -> Vec<u8> {
    actions
        .iter()
        .filter(|action| action.at_seconds < time)
        .filter_map(|action| match action.message {
            MidiMessage::ControlChange {
                controller: c,
                value,
                ..
            } if c == controller => Some(value),
            _ => None,
        })
        .collect()
}

#[test]
fn passes_the_probe() {
    probe(CSS).expect("CSS mapper passes the probe");
}

#[test]
fn slurred_notes_trigger_a_compensated_legato_transition() {
    let actions = compile(&[slurred(note("a", 1.0, 1.0, 60)), note("b", 2.0, 1.0, 62)]);

    let (a_on, _, _) = note_on(&actions, "a");
    let (b_on, _, b_velocity) = note_on(&actions, "b");
    let before_a = controller_values_before(&actions, KEYSWITCH_CC, a_on);
    assert!(before_a.contains(&LEGATO_ON));
    assert_eq!(before_a.last(), Some(&SUSTAIN));
    assert!(
        (b_on - 1.85).abs() < 1e-9,
        "legato delay compensated: {b_on}"
    );
    assert_eq!(b_velocity, 60, "medium legato speed");
    assert!(
        note_off(&actions, "a") > b_on,
        "transition overlaps the next note"
    );
}

#[test]
fn detached_long_notes_release_before_the_next_attack() {
    let actions = compile(&[note("a", 1.0, 1.0, 60), note("b", 2.0, 1.0, 62)]);

    assert!(note_off(&actions, "a") < note_on(&actions, "b").0);
    let before_b = controller_values_before(&actions, KEYSWITCH_CC, note_on(&actions, "b").0);
    assert!(before_b.contains(&LEGATO_OFF));
}

#[test]
fn short_notes_are_early_and_leave_the_dynamics_selector_alone() {
    let mut short = note("s", 1.0, 0.1, 67);
    short.articulations.staccato = true;
    let actions = compile(&[short]);

    let (on, _, velocity) = note_on(&actions, "s");
    assert!(
        (on - 0.94).abs() < 1e-9,
        "short-note delay compensated: {on}"
    );
    assert_eq!(velocity, 64);
    assert_eq!(
        controller_values_before(&actions, KEYSWITCH_CC, on).last(),
        Some(&SPICCATO)
    );
    assert!(controller_values_before(&actions, 1, 10.0).is_empty());
}

#[test]
fn chords_switch_legato_off_and_keep_the_articulation_last() {
    let actions = compile(&[
        slurred(note("low", 1.0, 1.0, 60)),
        slurred(note("high", 1.0, 1.0, 64)),
    ]);

    let (low_on, _, _) = note_on(&actions, "low");
    assert_eq!(note_on(&actions, "high").0, low_on);
    let before = controller_values_before(&actions, KEYSWITCH_CC, low_on);
    let legato_toggles: Vec<u8> = before
        .iter()
        .copied()
        .filter(|value| *value == LEGATO_ON || *value == LEGATO_OFF)
        .collect();
    assert_eq!(legato_toggles.last(), Some(&LEGATO_OFF));
    assert_eq!(before.last(), Some(&SUSTAIN));
}

#[test]
fn trills_press_both_keys_together() {
    let mut trill = note("t", 1.0, 2.0, 70);
    trill.state.trill = true;
    let actions = compile(&[trill]);

    let starts: Vec<(f64, u8)> = actions
        .iter()
        .filter_map(|action| match action.message {
            MidiMessage::NoteOn { note, .. } => Some((action.at_seconds, note)),
            _ => None,
        })
        .collect();
    assert_eq!(starts, vec![(1.0, 70), (1.0, 72)]);
    assert_eq!(
        controller_values_before(&actions, KEYSWITCH_CC, 1.0).last(),
        Some(&TRILL)
    );
}

#[test]
fn fast_transitions_never_precede_the_previous_attack() {
    let actions = compile(&[
        slurred(note("a", 1.0, 0.1, 60)),
        slurred(note("b", 1.1, 0.1, 62)),
        note("c", 1.2, 0.1, 64),
    ]);

    let a = note_on(&actions, "a").0;
    let b = note_on(&actions, "b").0;
    let c = note_on(&actions, "c").0;
    assert!(a < b && b < c, "attacks keep notated order: {a} {b} {c}");
    assert!(note_off(&actions, "a") > b);
}
