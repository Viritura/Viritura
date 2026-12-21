//! Performer instrument changes shared by every layout path.
//!
//! A switching MNX performer plays one part at a time. Each change after the
//! first is marked by a framed label naming the incoming instrument at the
//! change position and by an advance reminder ("To Picc.") after the last
//! sound of the outgoing instrument. Both labels are addressed as shared-staff
//! labels of the incoming part at the change measure, so stored
//! `condensingLabels` overrides (slots `entry` and `reminder`) edit them.

use crate::model::*;
use std::hash::{Hash, Hasher};
use std::sync::{Arc, OnceLock};

mod directions;
mod reminders;

pub(super) use directions::{append_instructions, label_frame};

/// A change position: global measure index and fraction within the measure.
type ChangePoint = (usize, (u32, u32));

pub(super) struct InstrumentTimeline {
    pub(super) salt: u64,
    /// Outgoing model parts with the (measure, fraction) of each change whose
    /// advance reminder anchors in that part.
    reminder_parts: Vec<(usize, Vec<ChangePoint>)>,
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
        // A performer edit changes written geometry beyond the patched bar.
        // Revalidate every system by content hash instead of trusting locality.
        *dirty_region = None;
    }
    timeline
}

pub(super) fn timeline(
    score: &Score,
    staves: &[super::full_score::FlatStaff],
) -> InstrumentTimeline {
    let parts: Vec<_> = score.parts.iter().map(|_| OnceLock::new()).collect();
    timeline_from_parts(score, staves, &parts)
}

/// `parts` retains per-part fingerprints of the static instrument identity
/// that generated labels read.
pub(super) fn timeline_from_parts(
    score: &Score,
    staves: &[super::full_score::FlatStaff],
    parts: &[OnceLock<InstrumentTimeline>],
) -> InstrumentTimeline {
    let mut hasher = std::collections::hash_map::DefaultHasher::new();
    instrument_change_style(score).hash(&mut hasher);
    let shown: std::collections::BTreeSet<usize> = staves
        .iter()
        .flat_map(|staff| staff.sources.iter().map(|source| source.part_index))
        .collect();
    let mut reminder_parts: Vec<(usize, Vec<ChangePoint>)> = Vec::new();
    for (index, performer) in score.performers.iter().enumerate() {
        if !performer.parts.iter().any(|part| shown.contains(part)) {
            continue;
        }
        index.hash(&mut hasher);
        if !performer.is_switching() {
            performer.parts.hash(&mut hasher);
            continue;
        }
        performer.hash(&mut hasher);
        for &part_index in &performer.parts {
            let part = parts[part_index].get_or_init(|| {
                let mut hasher = std::collections::hash_map::DefaultHasher::new();
                hash_part_identity(&score.parts[part_index], &mut hasher);
                InstrumentTimeline {
                    salt: hasher.finish(),
                    reminder_parts: Vec::new(),
                }
            });
            part.salt.hash(&mut hasher);
        }
        for (index, change) in performer.changes.iter().enumerate().skip(1) {
            // Overrides decide whether the reminder exists, which affects
            // multimeasure-rest breaks in another bar.
            for slot in [CondensingLabelSlot::Entry, CondensingLabelSlot::Reminder] {
                score.parts[change.part]
                    .measures
                    .get(change.measure)
                    .and_then(|measure| measure.condensing_label(slot))
                    .map(|label| (&label.text, label.hidden))
                    .hash(&mut hasher);
            }
            let Some(outgoing) = performer.outgoing_part(index) else {
                continue;
            };
            let entry = (change.measure, change.fraction);
            match reminder_parts
                .iter_mut()
                .find(|(part, _)| *part == outgoing)
            {
                Some((_, changes)) => changes.push(entry),
                None => reminder_parts.push((outgoing, vec![entry])),
            }
        }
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

fn hash_part_identity(part: &Part, hasher: &mut impl Hasher) {
    part.name.hash(hasher);
    part.short_name.hash(hasher);
    part.transposition.hash(hasher);
    part.instrument_extensions.instrument_id.hash(hasher);
    part.instrument_extensions
        .transposition_in_name
        .hash(hasher);
}

pub(super) fn state(score: &Score, timeline: &InstrumentTimeline) -> u64 {
    state_with(timeline, |part, changes| {
        reminder_anchor_hash(score, part, changes)
    })
}

/// Combine the timeline salt with each outgoing part's anchor fingerprint.
/// `part_anchors` receives a model part index and its changes; callers may
/// supply retained per-part fingerprints, see [`ReminderAnchors`].
fn state_with(
    timeline: &InstrumentTimeline,
    mut part_anchors: impl FnMut(usize, &[(usize, (u32, u32))]) -> u64,
) -> u64 {
    let mut hasher = std::collections::hash_map::DefaultHasher::new();
    timeline.salt.hash(&mut hasher);
    for (part_index, changes) in &timeline.reminder_parts {
        (part_index, part_anchors(*part_index, changes)).hash(&mut hasher);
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
        state_with(timeline, |part, changes| {
            *self.parts.entry(part).or_insert_with(|| {
                #[cfg(test)]
                self.recomputed.push(part);
                reminder_anchor_hash(score, part, changes)
            })
        })
    }
}

/// Fingerprint of one outgoing part's advance-reminder anchors.
///
/// Advance reminders are the only instrument-change ink that depends on
/// other measures: each anchors after the last sound before its change. The
/// anchors read only the global measures and the outgoing part's measures, so
/// a note edit can move them only for the part it touches.
fn reminder_anchor_hash(score: &Score, part_index: usize, changes: &[(usize, (u32, u32))]) -> u64 {
    let sounds = reminders::PartSounds::new(score, &score.parts[part_index]);
    let mut hasher = std::collections::hash_map::DefaultHasher::new();
    for &(measure, fraction) in changes {
        let anchor = sounds
            .as_ref()
            .and_then(|sounds| sounds.anchor(measure, fraction))
            .map(|(index, position, staff)| (index, position.fraction, staff));
        (measure, fraction, anchor).hash(&mut hasher);
    }
    hasher.finish()
}

pub(super) fn combine_salt(salt: u64, state: u64) -> u64 {
    let mut hasher = std::collections::hash_map::DefaultHasher::new();
    salt.hash(&mut hasher);
    state.hash(&mut hasher);
    hasher.finish()
}
