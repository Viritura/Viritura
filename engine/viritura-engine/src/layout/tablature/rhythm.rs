//! Rhythm notation for a TAB staff that replaces the notation staff.
//!
//! Standard engraving practice for standalone tablature with rhythm: stems
//! hang below the lowest string at a uniform length, clear of the fret
//! numbers, with flags, horizontal beams, and augmentation dots attached to
//! them. Rests and the time signature sit on the TAB staff itself.

use super::geometry::{system_geometry, RHYTHM_STEM_LENGTH};
use super::staff::{event_element_id, fret_column_x};
use crate::layout::config::LayoutConfig;
use crate::layout::types::{MeasureLayout, VoiceLayout};
use crate::layout::{beams, element_id, time_signatures};
use crate::model::{Beam, Duration, Score};
use crate::render::smufl::smufl;
use crate::render::{DisplayList, RenderCommand};
use std::collections::HashSet;

const BEAM_THICKNESS: f64 = 0.5;
const BEAM_GAP: f64 = 0.25;
const HOOK_LENGTH: f64 = 1.0;
const DOT_RADIUS: f64 = 0.2;
const DOT_STEP: f64 = 0.5;

/// Vertical frame of the rhythm drawn beneath one system's TAB staff.
struct RhythmFrame {
    sp: f64,
    staff_y: f64,
    strings_bottom: f64,
    stem_top: f64,
    stem_bottom: f64,
}

struct RhythmStem {
    x: f64,
    source_id: Option<String>,
    event_id: String,
    duration: Duration,
}

pub(in crate::layout) fn render_tab_only_rhythm(
    dl: &mut DisplayList,
    layouts: &[MeasureLayout],
    staff_y: f64,
    config: &LayoutConfig,
    score: &Score,
) {
    let Some(geometry) = system_geometry(layouts, staff_y, config, score) else {
        return;
    };
    let sp = config.sp;
    let stem_top = geometry.bottom - RHYTHM_STEM_LENGTH * sp;
    let frame = RhythmFrame {
        sp,
        staff_y,
        strings_bottom: stem_top - super::geometry::RHYTHM_STEM_GAP * sp,
        stem_top,
        stem_bottom: geometry.bottom,
    };
    let use_beams = crate::layout::support_flags::engraving_flags(score).0;
    let explicit_ids = beams::collect_explicit_beamed_event_ids(layouts);
    for layout in layouts {
        render_time_signature(dl, layout, &frame, config);
        if layout.multimeasure_rest_count.is_some() {
            continue;
        }
        let mut stems = Vec::new();
        for voice in &layout.voice_layouts {
            collect_voice(dl, layout, voice, &frame, &mut stems);
        }
        let measure_beams = beams::measure_beams(layout, &explicit_ids, use_beams);
        let beamed = render_beams(dl, layout, &measure_beams, &stems, &frame);
        for stem in &stems {
            render_stem(dl, stem, &frame, config, !beamed.contains(&stem.event_id));
        }
    }
}

fn render_time_signature(
    dl: &mut DisplayList,
    layout: &MeasureLayout,
    frame: &RhythmFrame,
    config: &LayoutConfig,
) {
    let rm = &layout.resolved;
    let Some(ts) = rm.displayed_time_signature() else {
        return;
    };
    let settings = config.time_signature_settings;
    if settings.distribution != crate::model::time::TimeSignatureDistribution::PerStaff {
        return;
    }
    let Some(offset) = layout.time_signature_x_offset else {
        return;
    };
    let start = dl.commands.len();
    let signature = time_signatures::time_signature_layout(
        settings,
        ts,
        layout.x + offset + time_signatures::left_bearing(settings, config.sp),
        frame.staff_y,
        frame.strings_bottom,
        config.sp,
        time_signatures::staff_grouping_override(&rm.part),
    );
    time_signatures::render_time_signature_layout(dl, &signature);
    for command in start..dl.commands.len() {
        dl.tag_command(command, element_id::time_sig(rm.index));
    }
}

/// Draw a voice's rests on the TAB staff and collect the stems of its
/// fretted events.
fn collect_voice(
    dl: &mut DisplayList,
    layout: &MeasureLayout,
    voice: &VoiceLayout,
    frame: &RhythmFrame,
    stems: &mut Vec<RhythmStem>,
) {
    let sp = frame.sp;
    let measure_beats = crate::layout::measure::layout_total_beats(&layout.resolved);
    for index in 0..voice.events.len() {
        let event = voice.events.event(index);
        let x = voice.events.x(index);
        if event.is_rest() {
            if voice.events.shared_rest(index) {
                continue;
            }
            // Center the rest glyph on the TAB staff's middle.
            let rest_staff_y = (frame.staff_y + frame.strings_bottom) * 0.5 - 2.0 * sp;
            beams::render_rest(
                dl,
                &event_element_id(layout, voice, index),
                x,
                rest_staff_y,
                sp,
                &event.duration,
                None,
                voice.events.is_centered_bar_rest(index, measure_beats),
                None,
            );
            continue;
        }
        // Every pitched event is fretted: notes without native string data
        // receive a default placement on the TAB staff.
        if event.notes().is_empty() || !event.duration.base.has_stem() {
            continue;
        }
        stems.push(RhythmStem {
            x: fret_column_x(event, x, sp, 1.0),
            source_id: voice.events.id(index).map(str::to_owned),
            event_id: event_element_id(layout, voice, index),
            duration: event.duration.clone(),
        });
    }
}

fn render_stem(
    dl: &mut DisplayList,
    stem: &RhythmStem,
    frame: &RhythmFrame,
    config: &LayoutConfig,
    flagged: bool,
) {
    let sp = frame.sp;
    let width = config.stem_width * sp;
    let start = dl.commands.len();
    dl.stem(stem.x, frame.stem_top, frame.stem_bottom, width);
    if flagged {
        if let Some(flag) = smufl::flag_glyph(stem.duration.base.flag_count(), false) {
            dl.push(RenderCommand::DrawGlyph {
                x: stem.x - width * 0.5,
                y: frame.stem_bottom,
                codepoint: flag,
                font: "Bravura".into(),
                size: 4.0 * sp,
                color: "#000000".into(),
                rotation: 0.0,
            });
        }
    }
    let dot_y = frame.stem_top + 0.5 * sp;
    for dot in 0..stem.duration.dots.unwrap_or(0) {
        dl.dot(
            stem.x + (DOT_STEP * f64::from(dot + 1)) * sp,
            dot_y,
            DOT_RADIUS * sp,
        );
    }
    for command in start..dl.commands.len() {
        dl.tag_command(command, stem.event_id.clone());
    }
}

/// Draw horizontal beams across the stem ends and return the event IDs
/// they claim, so those stems draw no flags.
fn render_beams(
    dl: &mut DisplayList,
    layout: &MeasureLayout,
    measure_beams: &[Beam],
    stems: &[RhythmStem],
    frame: &RhythmFrame,
) -> HashSet<String> {
    let mut beamed = HashSet::new();
    for (beam_index, beam) in measure_beams.iter().enumerate() {
        let mut members: Vec<&RhythmStem> = stems
            .iter()
            .filter(|stem| {
                stem.source_id
                    .as_ref()
                    .is_some_and(|id| beam.events.contains(id))
            })
            .collect();
        // Cross-barline groups and groups broken by unfretted events keep flags.
        if members.len() < 2 || members.len() != beam.events.len() {
            continue;
        }
        members.sort_by(|a, b| a.x.total_cmp(&b.x));
        let start = dl.commands.len();
        let levels = members
            .iter()
            .map(|stem| stem.duration.base.flag_count())
            .max()
            .unwrap_or(1);
        for level in 1..=levels {
            render_beam_level(dl, &members, level, frame);
        }
        let group_id = element_id::beam(layout.part_index, layout.resolved.index, beam_index);
        for command in start..dl.commands.len() {
            dl.tag_command(command, group_id.clone());
        }
        beamed.extend(members.iter().map(|stem| stem.event_id.clone()));
    }
    beamed
}

fn render_beam_level(
    dl: &mut DisplayList,
    members: &[&RhythmStem],
    level: u32,
    frame: &RhythmFrame,
) {
    let sp = frame.sp;
    let thickness = BEAM_THICKNESS * sp;
    let y = frame.stem_bottom - thickness - f64::from(level - 1) * (BEAM_GAP * sp + thickness);
    let reaches = |stem: &RhythmStem| stem.duration.base.flag_count() >= level;
    let mut index = 0;
    while index < members.len() {
        if !reaches(members[index]) {
            index += 1;
            continue;
        }
        let first = index;
        while index + 1 < members.len() && reaches(members[index + 1]) {
            index += 1;
        }
        let (x1, x2) = if first == index {
            // Standard engraving practice: an isolated shorter value takes a
            // beamlet pointing into its group, rightward only at the start.
            let x = members[first].x;
            if first == 0 {
                (x, x + HOOK_LENGTH * sp)
            } else {
                (x - HOOK_LENGTH * sp, x)
            }
        } else {
            (members[first].x, members[index].x)
        };
        dl.beam(x1, y, x2 - x1, thickness);
        index += 1;
    }
}
