#![allow(unused_imports)]

use super::super::config::LayoutConfig;
use super::super::element_id;
use super::super::types::*;
use super::cross_barline::*;
use super::render::*;
use crate::model::*;
use crate::render::smufl::smufl;
use crate::render::*;
use std::collections::{HashMap, HashSet};

// ═══════════════════════════════════════════
// Beam layout
// ═══════════════════════════════════════════

fn uniform_boundaries(count: u32, duration: f64) -> Vec<f64> {
    (0..=count).map(|index| index as f64 * duration).collect()
}

fn automatic_beam_boundaries(meter: &ResolvedMeter, flag_count: u32) -> Vec<f64> {
    if meter.source == MeterStructureSource::Authored {
        return meter.beat_boundaries.clone();
    }
    match (meter.count, meter.unit, flag_count) {
        (4, 4, 1) => vec![0.0, 2.0, 4.0],
        (6, 4, 1) => vec![0.0, 3.0, 6.0],
        (4 | 6, 4, 2..) => uniform_boundaries(meter.count, 1.0),
        _ => meter.beat_boundaries.clone(),
    }
}

fn sensitivity_boundaries(meter: &ResolvedMeter) -> Vec<f64> {
    if meter.source == MeterStructureSource::Authored {
        return meter.beat_boundaries.clone();
    }
    let measure_duration = meter.count as f64 * 4.0 / meter.unit as f64;
    if meter.count.is_multiple_of(2) {
        vec![0.0, measure_duration / 2.0, measure_duration]
    } else {
        vec![0.0, measure_duration]
    }
}

fn boundary_index(beat_position: f64, boundaries: &[f64]) -> usize {
    for (index, boundary) in boundaries.iter().enumerate().skip(1) {
        if beat_position < *boundary - 0.01 {
            return index - 1;
        }
    }
    boundaries.len().saturating_sub(2)
}

/// Whether an event carries a caesura marking. A caesura forces a beam break
/// after the event (a beam never spans a grand pause).
fn event_has_caesura(event: &crate::model::Event) -> bool {
    event.markings.as_ref().is_some_and(|m| m.caesura.is_some())
}

/// Generate synthetic beam groups for auto-beaming when no explicit beams[] are present.
/// Groups consecutive 8th/16th/32nd notes using duration-aware break positions
/// based on standard grouping tables.
/// Events whose IDs are in `exclude_ids` are skipped (they belong to cross-barline beams).
/// Editor materialization parity is enforced by test-fixtures/auto-beaming.json.
pub(crate) fn auto_beam_groups(
    voice_layouts: &[VoiceLayout],
    time_sig: &TimeSignature,
    exclude_ids: &HashSet<String>,
) -> Vec<Beam> {
    let mut beams = Vec::new();
    let meter = time_sig
        .resolve_meter()
        .expect("layout requires a valid time-signature beat structure");
    let sensitivity_boundaries = sensitivity_boundaries(&meter);

    for vl in voice_layouts {
        let event_count = vl.events.len();
        let mut current_group: Vec<String> = Vec::new();
        let mut event_tuplet = vec![false; event_count];
        for tg in &vl.tuplet_groups {
            for e in tg.first_event_idx..=tg.last_event_idx {
                if e < event_tuplet.len() {
                    event_tuplet[e] = true;
                }
            }
        }
        let mut current_tuplet = false;
        // Duration sensitivity follows authored beat groups. Without an
        // authored structure, even meters use independent half-measure regions
        // so short values in one half do not affect the other half.
        let mut region_max_flags: HashMap<usize, u32> = HashMap::new();
        for i in 0..event_count {
            let event = vl.events.event(i);
            let flag_count = event.duration.base.flag_count();
            if flag_count > 0
                && !event.is_rest()
                && vl.events.id(i).is_some_and(|id| !exclude_ids.contains(id))
            {
                let region = boundary_index(vl.events.beat_position(i), &sensitivity_boundaries);
                region_max_flags
                    .entry(region)
                    .and_modify(|value| *value = (*value).max(flag_count))
                    .or_insert(flag_count);
            }
        }

        let region_max_flags_for_event = |event_index: usize| {
            let region = boundary_index(
                vl.events.beat_position(event_index),
                &sensitivity_boundaries,
            );
            region_max_flags.get(&region).copied().unwrap_or(0)
        };
        let mut group_max_flags: u32 = 0;
        let mut last_note_beat = 0.0;
        // Track whether a rest was skipped since the last beamed note.
        // When true, the next note enforces beat-level boundary checking to
        // ensure beam-over-rest only applies within the same beat.
        let mut has_pending_rest = false;

        // `event_idx` drives several SoA accessors (`event`, `beat_position`,
        // `id`) alongside `event_tuplet[event_idx]`; a plain iterator can't
        // span them.
        #[allow(clippy::needless_range_loop)]
        for event_idx in 0..event_count {
            let event = vl.events.event(event_idx);
            let flag_count = event.duration.base.flag_count();
            let has_flags = flag_count > 0;
            let is_rest = event.is_rest();
            let beat_cursor = vl.events.beat_position(event_idx);

            if has_flags && !is_rest {
                if let Some(id) = vl.events.id(event_idx) {
                    // Skip events that belong to cross-barline beams
                    if exclude_ids.contains(id) {
                        if current_group.len() >= 2 {
                            beams.push(Beam {
                                events: current_group.clone(),
                                beams: Vec::new(),
                                direction: None,
                            });
                        }
                        current_group.clear();
                        group_max_flags = 0;
                        has_pending_rest = false;
                    } else {
                        // Check if this note falls on a beam group boundary.
                        // Use the finest granularity: the max of the voice-level
                        // flags, the current group flags, and this note's flags.
                        let effective_flags = region_max_flags_for_event(event_idx)
                            .max(group_max_flags)
                            .max(flag_count);
                        let beam_boundaries = automatic_beam_boundaries(&meter, effective_flags);
                        // If a rest was skipped, also check beat-level boundary.
                        // Beam-over-rest only applies within the same beat.
                        let at_group_boundary = boundary_index(last_note_beat, &beam_boundaries)
                            != boundary_index(beat_cursor, &beam_boundaries);
                        let at_beat_after_rest = has_pending_rest
                            && boundary_index(last_note_beat, &meter.beat_boundaries)
                                != boundary_index(beat_cursor, &meter.beat_boundaries);
                        // Tuplets share primary beams within a beat, while
                        // eighth-note triplets still separate at beat boundaries.
                        let at_tuplet_beat = (current_tuplet || event_tuplet[event_idx])
                            && boundary_index(last_note_beat, &meter.beat_boundaries)
                                != boundary_index(beat_cursor, &meter.beat_boundaries);
                        if !current_group.is_empty()
                            && (at_group_boundary || at_beat_after_rest || at_tuplet_beat)
                        {
                            if current_group.len() >= 2 {
                                beams.push(Beam {
                                    events: current_group.clone(),
                                    beams: Vec::new(),
                                    direction: None,
                                });
                            }
                            current_group.clear();
                            group_max_flags = 0;
                        }
                        current_group.push(id.to_string());
                        group_max_flags = group_max_flags.max(flag_count);
                        current_tuplet = event_tuplet[event_idx];
                        last_note_beat = beat_cursor;
                        has_pending_rest = false;
                        // A caesura marks a complete break in the music (grand
                        // pause). Standard engraving practice: a beam never
                        // continues across a caesura, so close the group after
                        // the event that carries it.
                        if event_has_caesura(vl.events.event(event_idx)) {
                            if current_group.len() >= 2 {
                                beams.push(Beam {
                                    events: current_group.clone(),
                                    beams: Vec::new(),
                                    direction: None,
                                });
                            }
                            current_group.clear();
                            group_max_flags = 0;
                        }
                    }
                }
            } else if has_flags && is_rest {
                // Short rest (8th/16th/32nd): beam over it ONLY within the same beat.
                // Rests always break at beat boundaries — unlike notes which may use
                // wider grouping (e.g. half-measure for 8ths in 4/4).
                // Ref: standard engraving practice — beam over rest applies within a single beat.
                if !current_group.is_empty()
                    && boundary_index(last_note_beat, &meter.beat_boundaries)
                        != boundary_index(beat_cursor, &meter.beat_boundaries)
                {
                    if current_group.len() >= 2 {
                        beams.push(Beam {
                            events: current_group.clone(),
                            beams: Vec::new(),
                            direction: None,
                        });
                    }
                    current_group.clear();
                    group_max_flags = 0;
                }
                // Update max flags even for rests so subsequent boundary checks are accurate
                group_max_flags = group_max_flags.max(flag_count);
                has_pending_rest = true;
                // Otherwise: skip the rest, keeping the current group open
            } else {
                // Non-beamable note (quarter, half, whole) or long rest: break the group
                if current_group.len() >= 2 {
                    beams.push(Beam {
                        events: current_group.clone(),
                        beams: Vec::new(),
                        direction: None,
                    });
                }
                current_group.clear();
                group_max_flags = 0;
                has_pending_rest = false;
            }
        }

        // Flush final group
        if current_group.len() >= 2 {
            beams.push(Beam {
                events: current_group,
                beams: Vec::new(),
                direction: None,
            });
        }
    }

    beams
}

/// Synthesize beam groups for grace notes that are not covered by an explicit
/// beam. Consecutive beamable (eighth-value or shorter) grace notes within a
/// single event's grace group are beamed together as a run of two or more.
/// Standard engraving practice: a group of two or more grace notes of eighth
/// value or shorter is beamed, mirroring the beaming of regular notes.
pub(crate) fn auto_grace_beam_groups(
    ml: &MeasureLayout,
    explicit_ids: &HashSet<String>,
) -> Vec<Beam> {
    fn flush(group: &mut Vec<String>, out: &mut Vec<Beam>) {
        if group.len() >= 2 {
            out.push(Beam {
                events: std::mem::take(group),
                beams: Vec::new(),
                direction: None,
            });
        } else {
            group.clear();
        }
    }

    let mut beams = Vec::new();
    for vl in &ml.voice_layouts {
        for ei in 0..vl.events.len() {
            let mut current: Vec<String> = Vec::new();
            for gn in vl.events.grace_notes(ei) {
                let beamable = gn.event.duration.base.flag_count() > 0 && !gn.event.is_rest();
                let id_excluded = gn.id.as_ref().is_some_and(|id| explicit_ids.contains(id));
                match (&gn.id, beamable && !id_excluded) {
                    (Some(id), true) => current.push(id.clone()),
                    _ => flush(&mut current, &mut beams),
                }
            }
            flush(&mut current, &mut beams);
        }
    }
    beams
}

/// Collect all event IDs that belong to any beam group (explicit or auto-generated).
pub(crate) fn collect_beamed_event_ids(part_measure: &PartMeasure) -> HashSet<String> {
    let mut ids = HashSet::new();
    if let Some(beams) = &part_measure.beams {
        for beam in beams {
            for id in &beam.events {
                ids.insert(id.clone());
            }
        }
    }
    ids
}

/// Collect event IDs that belong to an authored beam in a resolved measure,
/// including members of barline-crossing beams declared in a neighbour.
pub(crate) fn collect_resolved_beamed_event_ids(measure: &ResolvedMeasure) -> HashSet<String> {
    let mut ids = collect_beamed_event_ids(&measure.part);
    for spanning in &measure.spanning_beams {
        ids.extend(spanning.beam.events.iter().cloned());
    }
    ids
}

/// Collect event IDs from explicit beam declarations across all measures.
/// Does NOT include auto-beamed events. Used to prevent auto-beaming of events
/// that belong to cross-barline beams declared in other measures.
pub(crate) fn collect_explicit_beamed_event_ids(
    measure_layouts: &[MeasureLayout],
) -> HashSet<String> {
    let available_ids: HashSet<&str> = measure_layouts
        .iter()
        .flat_map(|ml| {
            ml.voice_layouts.iter().flat_map(|voice| {
                (0..voice.events.len()).flat_map(|index| {
                    voice.events.id(index).into_iter().chain(
                        voice
                            .events
                            .grace_notes(index)
                            .iter()
                            .filter_map(|grace| grace.id.as_deref()),
                    )
                })
            })
        })
        .collect();
    let mut ids = HashSet::new();
    for ml in measure_layouts {
        for beam in ml.resolved.part.beams.as_deref().unwrap_or_default() {
            // A malformed beam must not suppress an event's ordinary stem and
            // flag. Cross-barline beams remain valid because every declared ID
            // resolves somewhere in the complete laid-out score.
            if beam.events.len() >= 2
                && beam
                    .events
                    .iter()
                    .all(|event_id| available_ids.contains(event_id.as_str()))
            {
                ids.extend(beam.events.iter().cloned());
            }
        }
        // Members of a beam broken by a system break remain beamed even
        // though the partner system's events are not laid out here.
        for spanning in &ml.resolved.spanning_beams {
            ids.extend(spanning.beam.events.iter().cloned());
        }
    }
    ids
}

/// Collect beamed event IDs across ALL measures (including cross-barline beams and auto-beams).
/// When `use_beams` is true, only explicit beams are used (no auto-beaming).
pub(crate) fn collect_all_beamed_event_ids(
    measure_layouts: &[MeasureLayout],
    use_beams: bool,
) -> HashSet<String> {
    let explicit_ids = collect_explicit_beamed_event_ids(measure_layouts);
    let mut ids = explicit_ids.clone();
    if !use_beams {
        for ml in measure_layouts {
            // Explicit groups claim only their own events. Auto-beam every
            // remaining eligible run so newly entered notes still receive
            // default beaming in a measure that already has manual beams.
            let auto_beams = auto_beam_groups(
                &ml.voice_layouts,
                ml.resolved.effective_beat_meter(),
                &explicit_ids,
            );
            for beam in &auto_beams {
                for id in &beam.events {
                    ids.insert(id.clone());
                }
            }
            // Grace notes auto-beam independently of main-note beams: a measure
            // may carry explicit beams for its main notes while its grace groups
            // have none. Suppress individual grace flags for any auto-beamed run.
            for beam in &auto_grace_beam_groups(ml, &explicit_ids) {
                for id in &beam.events {
                    ids.insert(id.clone());
                }
            }
        }
    }
    ids
}

pub(crate) fn measure_beams(
    ml: &MeasureLayout,
    explicit_beamed_ids: &HashSet<String>,
    use_beams: bool,
) -> Vec<Beam> {
    let mut beams = ml.resolved.part.beams.clone().unwrap_or_default();
    if !use_beams {
        beams.extend(auto_beam_groups(
            &ml.voice_layouts,
            ml.resolved.effective_beat_meter(),
            explicit_beamed_ids,
        ));
    }
    beams
}
