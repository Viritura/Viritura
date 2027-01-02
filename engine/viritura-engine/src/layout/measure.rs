//! Measure layout.

mod beam_spacing;
mod beam_stems;
mod cross_staff;
mod helpers;
mod incoming_continuations;
mod orchestrate;
mod prefix_width;
mod rest_conflicts;
mod stem_direction;
mod tremolo_pair;
mod width_floor;

/// Fixed breathing room between the final rhythmic spring and the barline.
pub(crate) const MEASURE_TRAILING_PADDING_SP: f64 = 0.5;

pub(crate) use beam_spacing::auto_beamed_event_indices_for_spacing;
pub(crate) use cross_staff::*;
pub(crate) use helpers::{
    collect_flat_events, compute_note_staff_positions, compute_notehead_offsets,
    compute_seconds_displacement,
};
pub(crate) use incoming_continuations::IncomingContinuations;
#[cfg(test)]
pub(crate) use incoming_continuations::{
    take_continuation_measure_scans, take_widest_continuation_extension,
};
pub(crate) use orchestrate::*;
pub(crate) use prefix_width::*;
pub(crate) use stem_direction::{
    beam_group_stem_up_from_pitch, contesting_voice_count, resolve_stem_up, sequence_stem_intent,
    StemContext,
};
pub(crate) use width_floor::{
    floor_system_widths, justified_system_widths, justified_width_floor, redistribute_above_floors,
};

#[cfg(test)]
pub(crate) use helpers::skyline_min_content_width;
