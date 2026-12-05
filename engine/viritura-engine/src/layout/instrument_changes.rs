//! Instrument-change state and directions shared by every layout path.
//!
//! Intervals follow native MNX semantics: sounding + interval = written.
//! Bar-start changes affect the whole measure and all following measures.
//! The model can resolve other fractions exactly, but promotion explicitly
//! rejects nonzero change positions: engraving has one key/interval per bar.

use crate::model::*;
use std::hash::{Hash, Hasher};
use std::sync::{Arc, OnceLock};

mod reminders;

pub(super) struct InstrumentTimeline {
    pub(super) salt: u64,
    /// Displayed model parts, in staff-source order, that declare instrument
    /// changes, with the measures declaring them.
    reminder_parts: Vec<(usize, Vec<usize>)>,
}

pub(super) fn revalidate(
    cache: &mut super::cache::LayoutCache,
    score: &Score,
    staves: &[super::full_score::FlatStaff],
    dirty_region: &mut Option<super::cache::DirtyRegion>,
    reuse: bool,
) -> Arc<InstrumentTimeline> {
    if reuse {
        if let Some(timeline) = cache.instrument_timeline() {
            return timeline;
        }
    }
    let timeline = Arc::new(timeline(score, staves));
    if cache.check_instrument_timeline(Arc::clone(&timeline)) {
        // A timeline edit changes written geometry beyond the patched bar.
        // Revalidate every system by content hash instead of trusting locality.
        *dirty_region = None;
    }
    timeline
}

pub(super) fn timeline(
    score: &Score,
    staves: &[super::full_score::FlatStaff],
) -> InstrumentTimeline {
    let mut hasher = std::collections::hash_map::DefaultHasher::new();
    instrument_change_style(score).hash(&mut hasher);
    let mut reminder_parts = Vec::new();
    for source in staves.iter().flat_map(|staff| &staff.sources) {
        hash_part_timeline(
            &score.parts[source.part_index],
            source.part_index,
            &mut hasher,
            &mut reminder_parts,
        );
    }
    InstrumentTimeline {
        salt: hasher.finish(),
        reminder_parts,
    }
}

pub(super) fn timeline_from_parts(
    score: &Score,
    staves: &[super::full_score::FlatStaff],
    parts: &[OnceLock<InstrumentTimeline>],
) -> InstrumentTimeline {
    let mut hasher = std::collections::hash_map::DefaultHasher::new();
    instrument_change_style(score).hash(&mut hasher);
    let mut reminder_parts = Vec::new();
    for source in staves.iter().flat_map(|staff| &staff.sources) {
        let part = parts[source.part_index].get_or_init(|| {
            let mut hasher = std::collections::hash_map::DefaultHasher::new();
            let mut reminder_parts = Vec::new();
            hash_part_timeline(
                &score.parts[source.part_index],
                source.part_index,
                &mut hasher,
                &mut reminder_parts,
            );
            InstrumentTimeline {
                salt: hasher.finish(),
                reminder_parts,
            }
        });
        part.salt.hash(&mut hasher);
        reminder_parts.extend_from_slice(&part.reminder_parts);
    }
    InstrumentTimeline {
        salt: hasher.finish(),
        reminder_parts,
    }
}

fn instrument_change_style(score: &Score) -> Option<&InstrumentChangeStyle> {
    score
        .vendor_ext
        .as_ref()
        .and_then(|x| x.viritura.as_ref())
        .and_then(|v| v.instrument_change_style.as_ref())
}

fn hash_part_timeline(
    part: &Part,
    part_index: usize,
    hasher: &mut impl Hasher,
    reminder_parts: &mut Vec<(usize, Vec<usize>)>,
) {
    let extensions = &part.instrument_extensions;
    extensions.instrument_id.hash(hasher);
    extensions.transposition_in_name.hash(hasher);
    extensions.initial_instrument.hash(hasher);
    let mut instruments: Vec<_> = extensions.instruments.iter().collect();
    instruments.sort_unstable_by(|left, right| left.0.cmp(right.0));
    instruments.len().hash(hasher);
    for (id, instrument) in instruments {
        id.hash(hasher);
        instrument.hash(hasher);
    }
    part.transposition.hash(hasher);
    let mut measures = Vec::new();
    for (index, measure) in part.measures.iter().enumerate() {
        measure.instrument_changes.hash(hasher);
        if measure
            .instrument_changes
            .as_ref()
            .is_some_and(|changes| !changes.is_empty())
        {
            measures.push(index);
        }
    }
    if !measures.is_empty() {
        reminder_parts.push((part_index, measures));
    }
}

pub(super) fn state(score: &Score, timeline: &InstrumentTimeline) -> u64 {
    state_with(timeline, |part, measures| {
        reminder_anchor_hash(score, part, measures)
    })
}

/// Combine the timeline salt with each reminder part's anchor fingerprint.
/// `part_anchors` receives a model part index and its change measures; callers
/// may supply retained per-part fingerprints, see [`ReminderAnchors`].
fn state_with(
    timeline: &InstrumentTimeline,
    mut part_anchors: impl FnMut(usize, &[usize]) -> u64,
) -> u64 {
    let mut hasher = std::collections::hash_map::DefaultHasher::new();
    timeline.salt.hash(&mut hasher);
    for (part_index, measures) in &timeline.reminder_parts {
        (part_index, part_anchors(*part_index, measures)).hash(&mut hasher);
    }
    hasher.finish()
}

/// Retained per-part reminder-anchor fingerprints. Owners drop the entries of
/// parts an edit may have changed; [`Self::state`] recomputes only those.
#[derive(Default)]
pub(super) struct ReminderAnchors {
    parts: std::collections::HashMap<usize, u64>,
    #[cfg(test)]
    pub(super) recomputed: Vec<usize>,
}

impl ReminderAnchors {
    pub(super) fn retain_unaffected(&mut self, region: &super::cache::DirtyRegion) {
        self.parts.retain(|&part, _| !region.affects_part(part));
        #[cfg(test)]
        self.recomputed.clear();
    }

    pub(super) fn state(&mut self, score: &Score, timeline: &InstrumentTimeline) -> u64 {
        state_with(timeline, |part, measures| {
            *self.parts.entry(part).or_insert_with(|| {
                #[cfg(test)]
                self.recomputed.push(part);
                reminder_anchor_hash(score, part, measures)
            })
        })
    }
}

/// Fingerprint of one part's advance-reminder anchors.
///
/// Advance reminders are the only instrument-change ink that depends on
/// other measures: each anchors after the last sound before its change. The
/// anchors read only the global measures and this part's measures, so a note
/// edit can move them only for the part it touches.
fn reminder_anchor_hash(score: &Score, part_index: usize, measures: &[usize]) -> u64 {
    let part = &score.parts[part_index];
    let mut sounds = None;
    let mut hasher = std::collections::hash_map::DefaultHasher::new();
    for &measure_index in measures {
        for change in ordered_instrument_changes(&part.measures[measure_index]) {
            if change
                .reminder
                .as_ref()
                .is_some_and(|reminder| reminder.hidden == Some(true))
            {
                continue;
            }
            let anchor = sounds
                .get_or_insert_with(|| reminders::PartSounds::new(score, part))
                .as_ref()
                .and_then(|sounds| sounds.anchor(measure_index, change))
                .map(|(index, position, staff)| (index, position.fraction, staff));
            (measure_index, anchor).hash(&mut hasher);
        }
    }
    hasher.finish()
}

pub(super) fn combine_salt(salt: u64, state: u64) -> u64 {
    let mut hasher = std::collections::hash_map::DefaultHasher::new();
    salt.hash(&mut hasher);
    state.hash(&mut hasher);
    hasher.finish()
}

pub(super) fn append_instructions(
    measure: &mut PartMeasure,
    part: &Part,
    measure_index: usize,
    source_part_index: usize,
    score: &Score,
) {
    let style = instrument_change_style(score);
    let show_label = style.and_then(|s| s.show_change_label).unwrap_or(true);
    let show_reminder = style.and_then(|s| s.show_advance_reminder).unwrap_or(true);
    let Some(authored) = part.measures.get(measure_index) else {
        return;
    };
    for (change_index, change) in ordered_instrument_changes(authored).into_iter().enumerate() {
        if change
            .instruction
            .as_ref()
            .and_then(|instruction| instruction.hidden)
            .unwrap_or(!show_label)
        {
            continue;
        }
        let text = change
            .instruction
            .as_ref()
            .and_then(|instruction| instruction.text.clone())
            .unwrap_or_else(|| {
                derived_instruction(part, measure_index, change_index, change, false)
            });
        append_expression(
            measure,
            text,
            change
                .position
                .clone()
                .unwrap_or(RhythmicPosition { fraction: (0, 1) }),
            source_part_index,
            false,
            super::element_id::instrument_change(source_part_index, measure_index, change_index),
        );
    }
    let mut sounds = None;
    for (change_measure, authored) in part.measures.iter().enumerate() {
        for (change_index, change) in ordered_instrument_changes(authored).into_iter().enumerate() {
            if change
                .reminder
                .as_ref()
                .and_then(|r| r.hidden)
                .unwrap_or(!show_reminder)
            {
                continue;
            }
            let Some((anchor_index, position, staff)) = sounds
                .get_or_insert_with(|| reminders::PartSounds::new(score, part))
                .as_ref()
                .and_then(|sounds| sounds.anchor(change_measure, change))
            else {
                continue;
            };
            if anchor_index == measure_index {
                let text = change
                    .reminder
                    .as_ref()
                    .and_then(|reminder| reminder.text.clone())
                    .unwrap_or_else(|| {
                        derived_reminder(part, change_measure, change_index, change)
                    });
                if !text.is_empty() {
                    append_expression(
                        measure,
                        text,
                        position,
                        source_part_index,
                        true,
                        super::element_id::instrument_change_reminder(
                            source_part_index,
                            change_measure,
                            change_index,
                        ),
                    );
                    if let Some(expression) =
                        measure.expressions.as_mut().and_then(|e| e.last_mut())
                    {
                        expression.staff = Some(staff);
                    }
                }
            }
        }
    }
    if measure_index == 0 && show_label {
        if let Some(text) = super::page::initial_instrument_instruction(part) {
            append_expression(
                measure,
                text,
                RhythmicPosition { fraction: (0, 1) },
                source_part_index,
                false,
                super::element_id::initial_instrument_label(source_part_index),
            );
        }
    }
}

fn append_expression(
    measure: &mut PartMeasure,
    text: String,
    position: RhythmicPosition,
    source_part_index: usize,
    instrument_reminder: bool,
    id: String,
) {
    if !text.is_empty() {
        measure
            .expressions
            .get_or_insert_with(Vec::new)
            .push(TextExpression {
                text: text.into(),
                id: Some(id),
                text_type: crate::model::PositionedTextType::Expression,
                position,
                placement: Some(ExpressionPlacement::Above),
                staff: Some(1),
                voice: None,
                source_part_index: Some(source_part_index),
                source_expression_index: None,
                instrument_reminder,
                manual_offset: None,
                avoid_collisions: None,
                frame: None,
            });
    }
}

fn derived_reminder(
    part: &Part,
    measure_index: usize,
    change_index: usize,
    change: &InstrumentChange,
) -> String {
    format!(
        "To {}",
        derived_instruction(part, measure_index, change_index, change, true)
    )
}

fn derived_instruction(
    part: &Part,
    measure_index: usize,
    change_index: usize,
    change: &InstrumentChange,
    abbreviated: bool,
) -> String {
    let mut previous = measure_index.checked_sub(1).map_or_else(
        || ActiveInstrument::initial(part),
        |index| ActiveInstrument::at(part, index, (u32::MAX, 1)),
    );
    for earlier in ordered_instrument_changes(&part.measures[measure_index])
        .into_iter()
        .take(change_index)
    {
        previous.apply(part, earlier);
    }
    let mut active = previous;
    active.apply(part, change);
    let previous_id = previous
        .definition
        .map(|definition| definition.instrument_id.as_str())
        .or(part.instrument_extensions.instrument_id.as_deref());
    let next_id = active
        .definition
        .map(|definition| definition.instrument_id.as_str());
    let same_instrument = change.instrument.is_none()
        || previous_id
            .zip(next_id)
            .is_some_and(|(a, b)| instrument_base_id(a) == instrument_base_id(b));
    let interval = |state: ActiveInstrument<'_>| {
        state.transposition.map_or((0, 0), |transposition| {
            (
                transposition.interval.half_steps,
                transposition.interval.staff_distance,
            )
        })
    };
    super::page::instrument_change_name(
        part,
        active,
        same_instrument && interval(previous) != interval(active),
        abbreviated,
    )
}

fn instrument_base_id(id: &str) -> &str {
    let Some((base, suffix)) = id.rsplit_once('.') else {
        return id;
    };
    let mut chars = suffix.chars();
    // Keyed MusicXML sound IDs share an instrument; register names do not.
    if matches!(chars.next(), Some('a'..='g')) && matches!(chars.as_str(), "" | "flat" | "sharp") {
        base
    } else {
        id
    }
}

fn source_instrument_name<'a>(part: &'a Part, state: ActiveInstrument<'a>) -> &'a str {
    let name = state
        .definition
        .and_then(|d| d.name.as_deref())
        .unwrap_or(&part.name)
        .trim();
    name.rsplit_once(' ').map_or(name, |(base, suffix)| {
        if suffix.parse::<u32>().is_ok()
            || suffix
                .chars()
                .all(|c| matches!(c, 'I' | 'V' | 'X' | 'i' | 'v' | 'x'))
        {
            base.trim_end()
        } else {
            name
        }
    })
}

/// A common staff must have a common written signature and interval.
/// Separate incompatible sources instead of transposing all of them as source 1.
pub(super) fn sources_need_separate_staves(
    staff: &super::full_score::FlatStaff,
    score: &Score,
    measures: std::ops::Range<usize>,
) -> bool {
    let Some(first) = staff.sources.first() else {
        return false;
    };
    if staff.sources.len() < 2 {
        return false;
    }
    // Native static-transposition layouts retain their authored shared staff
    // and single harmony lane. Only provisional instrument state introduces
    // the new requirement to separate incompatible source timelines.
    let has_instrument_state = staff.sources.iter().any(|source| {
        let part = &score.parts[source.part_index];
        part.instrument_extensions.initial_instrument.is_some()
            || !part.instrument_extensions.instruments.is_empty()
            || part.measures.iter().any(|measure| {
                measure
                    .instrument_changes
                    .as_ref()
                    .is_some_and(|changes| !changes.is_empty())
            })
    });
    if !has_instrument_state {
        return false;
    }
    measures.into_iter().any(|index| {
        let first_part = &score.parts[first.part_index];
        let first = ActiveInstrument::at(first_part, index, (0, 1));
        staff.sources.iter().skip(1).any(|source| {
            let other_part = &score.parts[source.part_index];
            let other = ActiveInstrument::at(other_part, index, (0, 1));
            let identity = |part: &Part, state: ActiveInstrument<'_>| {
                state
                    .definition
                    .map(|definition| definition.instrument_id.clone())
                    .or_else(|| part.instrument_extensions.instrument_id.clone())
            };
            let same_identity = match (identity(first_part, first), identity(other_part, other)) {
                (Some(a), Some(b)) => a == b,
                _ => {
                    source_instrument_name(first_part, first)
                        == source_instrument_name(other_part, other)
                }
            };
            let interval = |state: ActiveInstrument<'_>| {
                state.transposition.map_or((0, 0), |t| {
                    (t.interval.staff_distance, t.interval.half_steps)
                })
            };
            !same_identity
                || interval(first) != interval(other)
                || first.transposition.and_then(|t| t.key_fifths_flip_at)
                    != other.transposition.and_then(|t| t.key_fifths_flip_at)
                || first
                    .transposition
                    .is_some_and(|t| t.prefers_written_pitches == Some(true))
                    != other
                        .transposition
                        .is_some_and(|t| t.prefers_written_pitches == Some(true))
        })
    })
}
