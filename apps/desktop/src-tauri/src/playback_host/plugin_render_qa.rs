//! Manual, machine-local QA for a real VST3 instrument and its Lua mapper.
//!
//! These tests are ignored by default: they need an installed plugin and its
//! sample library, and the capture test opens a native editor window. They
//! exercise the same pieces the app uses (editor state capture, the Lua mapper,
//! schedule resolution, sample-accurate MIDI delivery) and report where each
//! note actually becomes audible, so a mapper's latency compensation can be
//! checked against the real library.
//!
//! Capture a patch (the editor opens; load the instrument, then close it):
//!
//! ```text
//! $env:VIRITURA_QA_PLUGIN = 'C:\Program Files\Common Files\VST3\Kontakt 8.vst3'
//! $env:VIRITURA_QA_STATE_OUT = "$env:TEMP\css-violins-1.bin"
//! cargo test --lib plugin_render_qa::capture -- --ignored --nocapture
//! ```
//!
//! Render a short mapped phrase through it and measure the audio:
//!
//! ```text
//! $env:VIRITURA_QA_STATE = "$env:TEMP\css-violins-1.bin"
//! $env:VIRITURA_QA_SCRIPT = 'apps\editor\public\articulations\cinematic_studio_strings.lua'
//! $env:VIRITURA_QA_WAV_OUT = "$env:TEMP\css-violins-1.wav"   # optional
//! $env:VIRITURA_QA_PITCH_OFFSET = '-12'                        # optional, per-section range
//! cargo test --lib plugin_render_qa::render -- --ignored --nocapture
//! ```
//!
//! `render_midi` plays a raw MIDI event file (`VIRITURA_QA_MIDI`, format in
//! [`parse_midi_script`]) without the mapper, for measuring the library itself.
//! `render_events` maps a captured part event stream (`VIRITURA_QA_EVENTS`)
//! through `VIRITURA_QA_SCRIPT` and renders it.

use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use vst3_host::{AudioBuffers, MidiChannel, MidiEvent};

use super::schedule::{resolve_schedule, PartScheduledMidi, ResolvedMidi};
use super::{BLOCK_SIZE, OUTPUT_CHANNELS, SAMPLE_RATE};
use crate::mapper::{
    compile_and_dispatch, Articulations, Connection, NotationNote, PlaybackEvent, PlayingState,
    Technique,
};

/// Silence rendered before the phrase so mapper pre-roll (negative offsets) fits.
const LEAD_IN: f64 = 1.0;
/// Tail rendered after the last note so releases are captured.
const TAIL: f64 = 2.0;
/// How long to wait for a streaming sampler to finish loading its instrument.
const LOAD_TIMEOUT: Duration = Duration::from_secs(300);
/// Envelope analysis frame.
const FRAME_SECONDS: f64 = 0.005;
/// Peak level below which the plugin is considered silent.
const SILENCE: f32 = 1.0e-3;

fn env_path(name: &str) -> PathBuf {
    PathBuf::from(std::env::var(name).unwrap_or_else(|_| panic!("set {name}")))
}

#[test]
#[ignore = "opens a native plugin editor; needs a locally installed VST3"]
fn capture() {
    let plugin = env_path("VIRITURA_QA_PLUGIN");
    let out = env_path("VIRITURA_QA_STATE_OUT");
    let existing = std::env::var("VIRITURA_QA_STATE")
        .ok()
        .map(|path| std::fs::read(path).expect("read existing state"));
    let state = crate::vst::capture_state(&plugin, existing).expect("capture state");
    std::fs::write(&out, &state).expect("write state");
    println!("QA captured {} bytes -> {}", state.len(), out.display());
}

/// One note of the QA phrase and how its onset should be judged.
struct PhraseNote {
    note: NotationNote,
    /// Whether the note starts with a fresh attack (legato arrivals do not).
    attack: bool,
}

fn phrase_note(
    id: &str,
    start: f64,
    duration: f64,
    pitch: u8,
    technique: Technique,
    connection: Connection,
    next: Option<Connection>,
) -> PhraseNote {
    PhraseNote {
        note: NotationNote {
            id: id.to_owned(),
            start_time: start,
            duration,
            pitch,
            dynamics: 0.6,
            articulations: Articulations {
                legato: matches!(connection, Connection::Legato)
                    || matches!(next, Some(Connection::Legato)),
                ..Articulations::default()
            },
            state: PlayingState {
                pizzicato: matches!(technique, Technique::Pizzicato),
                ..PlayingState::default()
            },
            technique: Some(technique),
            connection: Some(connection),
            next_connection: next,
            legato_speed: None,
        },
        attack: !matches!(connection, Connection::Legato),
    }
}

/// Sustain, a slurred pair, spiccato eighths, and a pizzicato: the long, legato,
/// and short families with their different compensation delays.
fn phrase(offset: i16) -> Vec<PhraseNote> {
    let p = |pitch: i16| u8::try_from(pitch + offset).expect("pitch in MIDI range");
    use Connection::{Attack, Detached, Legato};
    use Technique::{Pizzicato, Spiccato, Sustain};
    vec![
        phrase_note("sustain", 0.0, 1.0, p(67), Sustain, Attack, None),
        phrase_note("slur-1", 1.5, 0.5, p(69), Sustain, Attack, Some(Legato)),
        phrase_note("slur-2", 2.0, 0.75, p(71), Sustain, Legato, None),
        phrase_note(
            "spicc-1",
            3.25,
            0.15,
            p(74),
            Spiccato,
            Attack,
            Some(Detached),
        ),
        phrase_note(
            "spicc-2",
            3.5,
            0.15,
            p(72),
            Spiccato,
            Detached,
            Some(Detached),
        ),
        phrase_note(
            "spicc-3",
            3.75,
            0.15,
            p(71),
            Spiccato,
            Detached,
            Some(Detached),
        ),
        phrase_note("spicc-4", 4.0, 0.15, p(69), Spiccato, Detached, None),
        phrase_note("pizz", 4.75, 0.5, p(62), Pizzicato, Attack, None),
    ]
}

fn playback_events(notes: &[PhraseNote]) -> Vec<PlaybackEvent> {
    let mut events = vec![
        PlaybackEvent::Reset { time: 0.0 },
        PlaybackEvent::Dynamics {
            time: 0.0,
            value: 0.6,
        },
    ];
    for PhraseNote { note, .. } in notes {
        events.push(PlaybackEvent::NoteOn {
            time: note.start_time,
            note: note.clone(),
        });
        events.push(PlaybackEvent::NoteOff {
            time: note.start_time + note.duration,
            note: note.clone(),
        });
    }
    events.sort_by(|a, b| a.time().total_cmp(&b.time()));
    events
}

fn to_vst(midi: ResolvedMidi) -> MidiEvent {
    let channel = |index| MidiChannel::from_index(index).expect("MIDI channel");
    match midi {
        ResolvedMidi::NoteOn {
            channel: c,
            note,
            velocity,
        } => MidiEvent::NoteOn {
            channel: channel(c),
            note,
            velocity,
        },
        ResolvedMidi::NoteOff { channel: c, note } => MidiEvent::NoteOff {
            channel: channel(c),
            note,
            velocity: 0,
        },
        ResolvedMidi::ControlChange {
            channel: c,
            controller,
            value,
        } => MidiEvent::ControlChange {
            channel: channel(c),
            controller,
            value,
        },
    }
}

/// Renders a plugin block by block at the real-time rate, so a streaming
/// sampler sees the same disk-streaming deadlines it would in the app.
struct Renderer {
    plugin: vst3_host::plugin::Plugin,
    buffers: AudioBuffers,
    started: Instant,
    rendered_frames: u64,
}

impl Renderer {
    fn block(&mut self, events: &[(MidiEvent, i32)], out: &mut Vec<[f32; 2]>) {
        for (event, offset) in events {
            self.plugin
                .send_midi_event_at(*event, *offset)
                .expect("send MIDI");
        }
        for channel in &mut self.buffers.outputs {
            channel.fill(0.0);
        }
        self.plugin
            .process_audio(&mut self.buffers)
            .expect("process audio");
        let (left, right) = (&self.buffers.outputs[0], &self.buffers.outputs[1]);
        out.extend(left.iter().zip(right).map(|(l, r)| [*l, *r]));
        self.rendered_frames += BLOCK_SIZE as u64;
        let due = Duration::from_secs_f64(self.rendered_frames as f64 / SAMPLE_RATE);
        if let Some(wait) = due.checked_sub(self.started.elapsed()) {
            std::thread::sleep(wait);
        }
    }

    fn silence(&mut self, seconds: f64) -> Vec<[f32; 2]> {
        let mut out = Vec::new();
        for _ in 0..blocks(seconds) {
            self.block(&[], &mut out);
        }
        out
    }
}

fn blocks(seconds: f64) -> usize {
    (seconds * SAMPLE_RATE / BLOCK_SIZE as f64).ceil() as usize
}

fn peak(audio: &[[f32; 2]]) -> f32 {
    audio
        .iter()
        .flat_map(|frame| frame.iter())
        .fold(0.0, |max, sample| max.max(sample.abs()))
}

/// Play a probe note until the instrument answers, i.e. its samples have loaded.
fn wait_until_loaded(renderer: &mut Renderer, probe_pitch: u8) {
    let channel = MidiChannel::from_index(0).expect("channel");
    let deadline = Instant::now() + LOAD_TIMEOUT;
    let mut attempts = 0;
    loop {
        attempts += 1;
        let mut out = Vec::new();
        let on = [
            (
                MidiEvent::ControlChange {
                    channel,
                    controller: 1,
                    value: 90,
                },
                0,
            ),
            (
                MidiEvent::NoteOn {
                    channel,
                    note: probe_pitch,
                    velocity: 100,
                },
                1,
            ),
        ];
        renderer.block(&on, &mut out);
        for _ in 0..blocks(0.8) {
            renderer.block(&[], &mut out);
        }
        let off = [(
            MidiEvent::NoteOff {
                channel,
                note: probe_pitch,
                velocity: 0,
            },
            0,
        )];
        renderer.block(&off, &mut out);
        let level = peak(&out);
        println!("QA load probe {attempts}: peak {level:.4}");
        if level > SILENCE {
            return;
        }
        assert!(
            Instant::now() < deadline,
            "the instrument never produced sound; is a patch loaded in the state?"
        );
        renderer.silence(1.0);
    }
}

fn render_schedule(
    renderer: &mut Renderer,
    events: &[PartScheduledMidi],
    end: f64,
) -> Vec<[f32; 2]> {
    let resolved = resolve_schedule(events);
    let mut cursor = 0;
    let mut out = Vec::new();
    for block in 0..blocks(LEAD_IN + end + TAIL) {
        let block_start = (block * BLOCK_SIZE) as f64 / SAMPLE_RATE - LEAD_IN;
        let block_end = block_start + BLOCK_SIZE as f64 / SAMPLE_RATE;
        let mut due = Vec::new();
        while cursor < resolved.len() && resolved[cursor].at_seconds < block_end {
            let event = &resolved[cursor];
            let offset = ((event.at_seconds - block_start).max(0.0) * SAMPLE_RATE) as i32;
            due.push((to_vst(event.midi), offset.min(BLOCK_SIZE as i32 - 1)));
            cursor += 1;
        }
        renderer.block(&due, &mut out);
    }
    out
}

/// Mono RMS envelope in [`FRAME_SECONDS`] frames.
fn envelope(audio: &[[f32; 2]]) -> Vec<f32> {
    let frame = (FRAME_SECONDS * SAMPLE_RATE) as usize;
    audio
        .chunks(frame)
        .map(|chunk| {
            let sum: f32 = chunk
                .iter()
                .map(|[l, r]| {
                    let mono = 0.5 * (l + r);
                    mono * mono
                })
                .sum();
            (sum / chunk.len() as f32).sqrt()
        })
        .collect()
}

fn frame_of(seconds: f64) -> usize {
    ((seconds + LEAD_IN) / FRAME_SECONDS).max(0.0) as usize
}

fn db(level: f32) -> f32 {
    20.0 * level.max(1.0e-9).log10()
}

/// Attack of a note: the steepest level rise between 100 ms before and 150 ms
/// after the written start (robust to the previous note still ringing), and the
/// loudest level in the note's first 200 ms.
fn measure_attack(env: &[f32], start: f64) -> (f64, f32) {
    let from = frame_of(start - 0.1).max(1);
    let to = frame_of(start + 0.15).min(env.len());
    let rise = (from..to)
        .max_by(|a, b| {
            let gain = |i: usize| db(env[i]) - db(env[i - 1]);
            gain(*a).total_cmp(&gain(*b))
        })
        .unwrap_or(from);
    let level = env[frame_of(start)..frame_of(start + 0.2).min(env.len())]
        .iter()
        .copied()
        .fold(0.0, f32::max);
    (rise as f64 * FRAME_SECONDS - LEAD_IN - start, level)
}

fn write_wav(path: &Path, audio: &[[f32; 2]]) {
    let data_len = (audio.len() * OUTPUT_CHANNELS * 4) as u32;
    let mut bytes = Vec::with_capacity(44 + data_len as usize);
    bytes.extend_from_slice(b"RIFF");
    bytes.extend_from_slice(&(36 + data_len).to_le_bytes());
    bytes.extend_from_slice(b"WAVEfmt ");
    bytes.extend_from_slice(&16u32.to_le_bytes());
    bytes.extend_from_slice(&3u16.to_le_bytes()); // IEEE float
    bytes.extend_from_slice(&(OUTPUT_CHANNELS as u16).to_le_bytes());
    bytes.extend_from_slice(&(SAMPLE_RATE as u32).to_le_bytes());
    bytes.extend_from_slice(&((SAMPLE_RATE as u32) * 8).to_le_bytes());
    bytes.extend_from_slice(&8u16.to_le_bytes());
    bytes.extend_from_slice(&32u16.to_le_bytes());
    bytes.extend_from_slice(b"data");
    bytes.extend_from_slice(&data_len.to_le_bytes());
    for frame in audio {
        for sample in frame {
            bytes.extend_from_slice(&sample.to_le_bytes());
        }
    }
    std::fs::write(path, bytes).expect("write wav");
}

/// Parse a raw MIDI event file for [`render_midi`]. One event per line, times in
/// seconds; `#` starts a comment:
///
/// ```text
/// 0.0  cc   58 3        # controller value
/// 1.0  note 69 80 2.0   # pitch velocity duration
/// ```
fn parse_midi_script(text: &str) -> (Vec<PartScheduledMidi>, f64) {
    use crate::mapper::MidiMessage::{ControlChange, NoteOff, NoteOn};
    let mut midi = Vec::new();
    let mut end: f64 = 0.0;
    let mut push = |at_seconds: f64, message| {
        midi.push(PartScheduledMidi {
            part: 0,
            midi: crate::mapper::ScheduledMidi {
                at_seconds,
                message,
            },
        });
    };
    for (index, line) in text.lines().enumerate() {
        let fields: Vec<&str> = line
            .split('#')
            .next()
            .unwrap_or("")
            .split_whitespace()
            .collect();
        if fields.is_empty() {
            continue;
        }
        let number = |i: usize| -> f64 {
            fields
                .get(i)
                .and_then(|field| field.parse().ok())
                .unwrap_or_else(|| panic!("line {}: bad field {i}: {line}", index + 1))
        };
        let at = number(0);
        match fields[1] {
            "cc" => push(
                at,
                ControlChange {
                    channel: 0,
                    controller: number(2) as u8,
                    value: number(3) as u8,
                },
            ),
            "note" => {
                let id = format!("n{index}");
                let off = at + number(4);
                push(
                    at,
                    NoteOn {
                        note_id: id.clone(),
                        channel: 0,
                        note: number(2) as u8,
                        velocity: number(3) as u8,
                    },
                );
                push(off, NoteOff { note_id: id });
                end = end.max(off);
            }
            other => panic!("line {}: unknown event {other}", index + 1),
        }
        end = end.max(at);
    }
    (midi, end)
}

/// Render a raw MIDI event file (see [`parse_midi_script`]) for experiments
/// that bypass the mapper, such as measuring a library's legato speeds.
#[test]
#[ignore = "renders through a locally installed VST3 and its sample library"]
fn render_midi() {
    let plugin_path = env_path("VIRITURA_QA_PLUGIN");
    let state = std::fs::read(env_path("VIRITURA_QA_STATE")).expect("read state");
    let wav = env_path("VIRITURA_QA_WAV_OUT");
    let text = std::fs::read_to_string(env_path("VIRITURA_QA_MIDI")).expect("read MIDI script");
    let (midi, end) = parse_midi_script(&text);
    let probe = std::env::var("VIRITURA_QA_PROBE_PITCH")
        .ok()
        .map_or(69, |pitch| pitch.parse().expect("probe pitch"));

    let mut renderer = open_renderer(&plugin_path, &state);
    wait_until_loaded(&mut renderer, probe);
    renderer.silence(3.0);
    let audio = render_schedule(&mut renderer, &midi, end);
    write_wav(&wav, &audio);
    println!("QA wrote {} ({end:.1}s)", wav.display());
}

/// Render a part's captured playback events (`VIRITURA_QA_EVENTS`, the JSON
/// array the app sends to `vst_compile_mapper`) through a mapper script, so a
/// mapper change can be heard on a real score without the app. The mapped MIDI
/// is also written to `VIRITURA_QA_MIDI_OUT` as JSON when set.
#[test]
#[ignore = "renders through a locally installed VST3 and its sample library"]
fn render_events() {
    let plugin_path = env_path("VIRITURA_QA_PLUGIN");
    let state = std::fs::read(env_path("VIRITURA_QA_STATE")).expect("read state");
    let wav = env_path("VIRITURA_QA_WAV_OUT");
    let script = std::fs::read_to_string(env_path("VIRITURA_QA_SCRIPT")).expect("read script");
    let events: Vec<PlaybackEvent> = serde_json::from_str(
        &std::fs::read_to_string(env_path("VIRITURA_QA_EVENTS")).expect("read events"),
    )
    .expect("parse playback events");
    let scheduled = compile_and_dispatch(&script, &events).expect("mapper");
    if let Ok(path) = std::env::var("VIRITURA_QA_MIDI_OUT") {
        std::fs::write(
            &path,
            serde_json::to_string(&scheduled).expect("serialize MIDI"),
        )
        .expect("write MIDI");
    }
    let end = scheduled.iter().map(|m| m.at_seconds).fold(0.0, f64::max);
    let midi: Vec<PartScheduledMidi> = scheduled
        .into_iter()
        .map(|midi| PartScheduledMidi { part: 0, midi })
        .collect();

    let mut renderer = open_renderer(&plugin_path, &state);
    wait_until_loaded(&mut renderer, 69);
    renderer.silence(3.0);
    let audio = render_schedule(&mut renderer, &midi, end);
    write_wav(&wav, &audio);
    println!("QA wrote {} ({end:.1}s)", wav.display());
}

fn open_renderer(plugin_path: &Path, state: &[u8]) -> Renderer {
    let mut host = crate::vst::build_host().expect("host");
    let mut plugin = host.load_plugin(plugin_path).expect("load plugin");
    plugin.load_state(state).expect("restore state");
    plugin
        .reconfigure(SAMPLE_RATE, BLOCK_SIZE)
        .expect("reconfigure");
    plugin.start_processing().expect("start processing");
    Renderer {
        plugin,
        buffers: AudioBuffers::new(0, OUTPUT_CHANNELS, BLOCK_SIZE, SAMPLE_RATE),
        started: Instant::now(),
        rendered_frames: 0,
    }
}

#[test]
#[ignore = "renders through a locally installed VST3 and its sample library"]
fn render() {
    let plugin_path = env_path("VIRITURA_QA_PLUGIN");
    let state = std::fs::read(env_path("VIRITURA_QA_STATE")).expect("read state");
    let script = std::fs::read_to_string(env_path("VIRITURA_QA_SCRIPT")).expect("read script");
    let offset: i16 = std::env::var("VIRITURA_QA_PITCH_OFFSET")
        .ok()
        .map(|value| value.parse().expect("integer pitch offset"))
        .unwrap_or(0);

    let notes = phrase(offset);
    let scheduled = compile_and_dispatch(&script, &playback_events(&notes)).expect("mapper");
    let events: Vec<PartScheduledMidi> = scheduled
        .into_iter()
        .map(|midi| PartScheduledMidi { part: 0, midi })
        .collect();
    for event in &events {
        println!(
            "QA midi {:+.3}s {:?}",
            event.midi.at_seconds, event.midi.message
        );
    }

    let mut renderer = open_renderer(&plugin_path, &state);
    println!(
        "QA plugin {} reports {} samples latency",
        renderer.plugin.info().name,
        renderer.plugin.latency_samples()
    );

    wait_until_loaded(&mut renderer, notes[0].note.pitch);
    let channel = MidiChannel::from_index(0).expect("channel");
    let mut out = Vec::new();
    let all_off = MidiEvent::ControlChange {
        channel,
        controller: 123,
        value: 0,
    };
    renderer.block(&[(all_off, 0)], &mut out);
    renderer.silence(3.0);

    let end = notes
        .iter()
        .map(|n| n.note.start_time + n.note.duration)
        .fold(0.0, f64::max);
    let audio = render_schedule(&mut renderer, &events, end);
    if let Ok(path) = std::env::var("VIRITURA_QA_WAV_OUT") {
        write_wav(Path::new(&path), &audio);
        println!("QA wrote {path}");
    }

    let env = envelope(&audio);
    println!("QA overall peak {:.1} dBFS", db(peak(&audio)));
    let mut silent = Vec::new();
    for PhraseNote { note, attack } in &notes {
        let (rise, level) = measure_attack(&env, note.start_time);
        // A legato arrival has no attack; its timing shows in pitch, not level.
        let rise = if *attack {
            format!("{:+.0} ms", rise * 1000.0)
        } else {
            "legato".to_owned()
        };
        println!(
            "QA {:<8} at {:.2}s  attack {rise:>8}  level {:.1} dBFS",
            note.id,
            note.start_time,
            db(level)
        );
        if level < SILENCE {
            silent.push(note.id.clone());
        }
    }
    assert!(silent.is_empty(), "silent notes: {silent:?}");
}
