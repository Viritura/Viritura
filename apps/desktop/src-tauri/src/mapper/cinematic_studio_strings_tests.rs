//! Golden tests for the bundled Cinematic Studio Strings mapper.

use super::{
    compile_and_dispatch_for, probe, Articulations, Connection, LegatoSpeed, MidiMessage,
    NotationNote, PlaybackEvent, PlayingState, ScheduledMidi, Technique,
};

const CSS: &str =
    include_str!("../../../../editor/public/articulations/cinematic_studio_strings.lua");

const KEYSWITCH_CC: u8 = 58;
const REBOW_CC: u8 = 64;
const SUSTAIN: u8 = 3;
const SPICCATO: u8 = 13;
const BARTOK: u8 = 38;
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
        technique: None,
        connection: None,
        next_connection: None,
        legato_speed: None,
    }
}

fn slurred(mut note: NotationNote) -> NotationNote {
    note.articulations.legato = true;
    note
}

fn compile(notes: &[NotationNote]) -> Vec<ScheduledMidi> {
    compile_for(notes, None)
}

fn compile_for(notes: &[NotationNote], instrument: Option<&str>) -> Vec<ScheduledMidi> {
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
    compile_and_dispatch_for(CSS, &events, instrument).expect("CSS mapper compiles and dispatches")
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
        (b_on - 1.71).abs() < 1e-9,
        "legato delay compensated: {b_on}"
    );
    assert_eq!(b_velocity, 80, "medium legato speed zone (65-100)");
    assert!(
        note_off(&actions, "a") > b_on,
        "transition overlaps the next note"
    );
}

#[test]
fn lower_sections_lead_legato_transitions_longer() {
    let phrase = [slurred(note("a", 1.0, 1.0, 48)), note("b", 2.0, 1.0, 50)];
    let lead = |instrument| {
        let actions = compile_for(&phrase, instrument);
        2.0 - note_on(&actions, "b").0
    };

    let violin = lead(Some("strings.violin"));
    assert!((violin - 0.29).abs() < 1e-9, "violin lead: {violin}");
    assert!(
        (lead(None) - violin).abs() < 1e-9,
        "no instrument plays as violins"
    );
    assert!((lead(Some("strings.cello")) - violin - 0.09).abs() < 1e-9);
    assert!((lead(Some("strings.contrabass")) - violin - 0.17).abs() < 1e-9);
    // Attacks match across sections.
    let first = |instrument| note_on(&compile_for(&phrase, instrument), "a").0;
    assert!((first(Some("strings.contrabass")) - first(None)).abs() < 1e-9);
}

#[test]
fn detached_sustains_attack_in_legato_mode_after_the_previous_note_stops() {
    let actions = compile(&[note("a", 1.0, 1.0, 60), note("b", 2.0, 1.0, 62)]);

    // Legato mode keeps detached sustains level with slurred ones, so a must stop before b's
    // keyswitches, and b keeps its full attack lead.
    let a_off = note_off(&actions, "a");
    let (b_on, _, velocity) = note_on(&actions, "b");
    assert!((b_on - 1.8625).abs() < 1e-9, "b on time: {b_on}");
    assert!(a_off < b_on - 0.02, "a clears b's keyswitches: {a_off}");
    assert_eq!(velocity, 80, "an attack, not a transition");
    let before_b = controller_values_before(&actions, KEYSWITCH_CC, b_on);
    assert_eq!(before_b.iter().rev().nth(1), Some(&LEGATO_ON));
}

#[test]
fn long_notes_hold_into_a_polyphonic_attack() {
    let a = note("a", 1.0, 1.0, 60);
    let mut b = note("b", 2.0, 1.0, 62);
    b.technique = Some(Technique::Tremolo);
    let actions = compile(&[a, b]);

    // Tremolo plays with legato off, so a can ring until just before b's beat.
    let a_off = note_off(&actions, "a");
    let b_on = note_on(&actions, "b").0;
    assert!((a_off - 1.96).abs() < 1e-9, "release {a_off}");
    assert!(b_on < a_off, "b attacks early while a still sounds: {b_on}");
    let before_b = controller_values_before(&actions, KEYSWITCH_CC, b_on);
    assert!(before_b.contains(&LEGATO_OFF));
}

#[test]
fn short_notes_are_early_and_pin_their_type_on_the_dynamics_selector() {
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
    // CSS takes the short type from whichever of CC58 and CC1 arrived last.
    assert_eq!(controller_values_before(&actions, 1, on), vec![0]);
}

#[test]
fn staggered_divisi_keeps_the_held_note_and_plays_both_voices_without_legato() {
    let actions = compile(&[note("held", 0.5, 1.5, 60), note("entry", 1.0, 1.0, 64)]);

    let (held_on, _, _) = note_on(&actions, "held");
    let (entry_on, _, _) = note_on(&actions, "entry");
    assert!(
        (note_off(&actions, "held") - 1.96).abs() < 1e-9,
        "the held note is not cut for the entry"
    );
    for at in [held_on, entry_on] {
        let before = controller_values_before(&actions, KEYSWITCH_CC, at);
        let last_toggle = before
            .iter()
            .rev()
            .find(|value| **value == LEGATO_ON || **value == LEGATO_OFF);
        assert_eq!(last_toggle, Some(&LEGATO_OFF), "legato off by {at}");
        assert_eq!(before.last(), Some(&SUSTAIN));
    }
}

#[test]
fn a_slur_out_of_a_divisi_note_re_attacks() {
    let actions = compile(&[
        note("held", 0.5, 1.5, 60),
        slurred(note("entry", 1.0, 1.0, 64)),
        note("next", 2.0, 1.0, 65),
    ]);

    let (next_on, _, _) = note_on(&actions, "next");
    assert!(
        (next_on - 1.8625).abs() < 1e-9,
        "an attack lead, not a transition: {next_on}"
    );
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
    assert_eq!(starts, vec![(0.87, 70), (0.87, 72)]);
    assert_eq!(
        controller_values_before(&actions, KEYSWITCH_CC, 0.87).last(),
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

/// Two contiguous long notes joined by `connection`, as the editor resolves them.
fn joined(connection: Connection, from: u8, to: u8) -> [NotationNote; 2] {
    let mut a = note("a", 1.0, 1.0, from);
    let mut b = note("b", 2.0, 1.0, to);
    for n in [&mut a, &mut b] {
        n.technique = Some(Technique::Sustain);
    }
    a.connection = Some(Connection::Attack);
    a.next_connection = Some(connection);
    b.connection = Some(connection);
    [a, b]
}

fn controller_between(actions: &[ScheduledMidi], controller: u8, from: f64, to: f64) -> Vec<u8> {
    actions
        .iter()
        .filter(|action| action.at_seconds > from && action.at_seconds < to)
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
fn resolved_techniques_select_their_keyswitch() {
    let mut bartok = note("p", 1.0, 0.5, 55);
    bartok.technique = Some(Technique::Bartok);
    let actions = compile(&[bartok]);

    let (on, _, _) = note_on(&actions, "p");
    assert!((on - 0.94).abs() < 1e-9, "short-note delay: {on}");
    assert_eq!(
        controller_values_before(&actions, KEYSWITCH_CC, on).last(),
        Some(&BARTOK)
    );
}

#[test]
fn legato_speed_and_portamento_choose_transition_velocity_and_delay() {
    let mut fast = joined(Connection::Legato, 60, 64);
    fast[1].legato_speed = Some(LegatoSpeed::Fast);
    let (on, _, velocity) = note_on(&compile(&fast), "b");
    assert_eq!(velocity, 120);
    assert!((on - 1.76).abs() < 1e-9, "fast transition delay: {on}");

    let actions = compile(&joined(Connection::Portamento, 60, 64));
    let (on, _, velocity) = note_on(&actions, "b");
    assert_eq!(velocity, 10, "portamento velocity zone");
    assert!(note_off(&actions, "a") > on, "portamento overlaps");
}

#[test]
fn rebowing_a_repeated_pitch_holds_cc64_without_resending_state() {
    let actions = compile(&joined(Connection::Rebow, 62, 62));

    let a_on = note_on(&actions, "a").0;
    let a_off = note_off(&actions, "a");
    let (b_on, _, _) = note_on(&actions, "b");
    assert!(a_off < b_on, "same key releases first: {a_off} {b_on}");
    assert!(controller_values_before(&actions, KEYSWITCH_CC, a_on).contains(&LEGATO_ON));
    assert!(controller_between(&actions, KEYSWITCH_CC, a_on, b_on).is_empty());
    assert_eq!(
        controller_between(&actions, REBOW_CC, a_on, b_on),
        vec![127]
    );
    assert_eq!(controller_between(&actions, REBOW_CC, b_on, 10.0), vec![0]);
}

#[test]
fn rebowing_onto_a_new_pitch_is_a_fresh_legato_mode_attack() {
    let actions = compile(&joined(Connection::Rebow, 60, 64));

    let a_off = note_off(&actions, "a");
    let (b_on, _, velocity) = note_on(&actions, "b");
    // A note-on over the held note would slur, so the old bow stops before the new one's
    // keyswitches; the new bow still lands on the beat.
    assert!(
        a_off < b_on - 0.02,
        "no accidental transition: {a_off} {b_on}"
    );
    assert_eq!(velocity, 80, "long attack, not a transition");
    let switches = controller_between(&actions, KEYSWITCH_CC, a_off, b_on);
    assert!(switches.contains(&LEGATO_ON));
    assert_eq!(switches.last(), Some(&SUSTAIN));
}

#[test]
fn an_attack_that_opens_a_slur_cuts_the_held_note_instead_of_waiting() {
    let mut a = note("a", 1.0, 1.0, 60);
    a.technique = Some(Technique::Marcato);
    a.connection = Some(Connection::Attack);
    a.next_connection = Some(Connection::Detached);
    let mut b = note("b", 2.0, 1.0, 64);
    b.technique = Some(Technique::Sustain);
    b.dynamics = 0.1;
    b.connection = Some(Connection::Detached);
    b.next_connection = Some(Connection::Legato);
    let c = note("c", 3.0, 1.0, 65);
    let actions = compile(&[a, b, c]);

    // In legato mode an attack over a held note would become a transition, so the marcato stops
    // before b's Legato On switch, and b keeps its full sustain lead.
    let b_on = note_on(&actions, "b").0;
    assert!((b_on - (2.0 - 0.1755)).abs() < 1e-9, "b on time: {b_on}");
    let legato_on = actions
        .iter()
        .rev()
        .find(|action| {
            action.at_seconds < b_on
                && matches!(action.message, MidiMessage::ControlChange { controller, value, .. }
                if controller == KEYSWITCH_CC && value == LEGATO_ON)
        })
        .expect("legato on")
        .at_seconds;
    assert!(note_off(&actions, "a") < legato_on && legato_on < b_on);
}

#[test]
fn a_repeated_pitch_cuts_the_previous_note_at_the_next_note_on() {
    let mut a = note("a", 1.0, 1.0, 60);
    a.technique = Some(Technique::Trill);
    let mut b = note("b", 2.0, 1.0, 60);
    b.technique = Some(Technique::Harmonic);
    let actions = compile(&[a, b]);

    let b_on = note_on(&actions, "b").0;
    assert!(
        (b_on - 1.75).abs() < 1e-9,
        "harmonic keeps its lead: {b_on}"
    );
    assert!(note_off(&actions, "a") < b_on);
}

#[test]
fn a_held_note_is_emitted_when_no_successor_arrives() {
    let mut a = note("a", 1.0, 1.0, 60);
    a.next_connection = Some(Connection::Attack);
    let actions = compile(&[a]);
    assert!((note_off(&actions, "a") - 1.96).abs() < 1e-9);
}

#[test]
fn marcato_legato_ignores_the_speed_zones() {
    let mut pair = joined(Connection::Legato, 60, 64);
    for n in &mut pair {
        n.technique = Some(Technique::Marcato);
    }
    pair[1].legato_speed = Some(LegatoSpeed::Slow);
    let (on, _, velocity) = note_on(&compile(&pair), "b");
    assert!((on - 1.82).abs() < 1e-9, "marcato transition delay: {on}");
    assert_eq!(velocity, 70, "unaccented marcato stays below 76");
}

#[test]
fn the_first_note_of_a_score_leads_before_zero_after_the_reset_state() {
    let actions = compile(&[note("a", 0.0, 1.0, 60)]);

    let (a_on, _, _) = note_on(&actions, "a");
    assert!(a_on < 0.0, "sent early even at the score start: {a_on}");
    let vibrato_at = actions
        .iter()
        .find(|action| {
            matches!(
                action.message,
                MidiMessage::ControlChange { controller: 2, .. }
            )
        })
        .expect("vibrato reset")
        .at_seconds;
    assert!(
        vibrato_at < a_on,
        "reset state precedes the note: {vibrato_at}"
    );
}

#[test]
fn sustain_attacks_lead_more_at_soft_dynamics() {
    let mut soft = note("s", 1.0, 1.0, 60);
    soft.dynamics = 0.2;
    let mut loud = note("l", 1.0, 1.0, 60);
    loud.dynamics = 0.9;
    let soft_on = note_on(&compile(&[soft]), "s").0;
    let loud_on = note_on(&compile(&[loud]), "l").0;
    assert!(soft_on < loud_on && loud_on < 1.0, "{soft_on} {loud_on}");
}
