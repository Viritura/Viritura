//! The score-wide lyric dependency: a fingerprint of every extender input and
//! the extender spans those inputs determine.
//!
//! Both come from one timeline pass over the score. Layout asks for the
//! extenders of every lyric staff in every system, so resolving them once per
//! dependency, rather than once per staff, keeps a staff's extender context
//! proportional to the extenders it shows. The layout cache retains the
//! dependency across edits whose measures keep their lyric inputs (see
//! `measure_inputs`), so such an edit does not rescan the score.

use super::presence::part_has_lyric_lines;
use super::{collect_score_events, crosses_later_syllable, target_for, LocatedEvent};
use crate::model::Score;
use std::collections::hash_map::DefaultHasher;
use std::collections::HashMap;
use std::hash::{Hash, Hasher};

/// Identifies an event for element IDs and for matching laid-out events.
pub(super) struct EventKey {
    pub(super) part_index: usize,
    pub(super) sequence_index: usize,
    pub(super) staff_number: u32,
    pub(super) measure_index: usize,
    pub(super) event_index: usize,
    pub(super) id: Option<String>,
}

impl EventKey {
    fn new(located: &LocatedEvent<'_>) -> Self {
        Self {
            part_index: located.part_index,
            sequence_index: located.sequence_index,
            staff_number: located.staff_number,
            measure_index: located.measure_index,
            event_index: located.event_index,
            id: located.event.id.clone(),
        }
    }
}

/// One lyric line's extender from a source syllable to its target event.
pub(super) struct ExtenderSpan {
    pub(super) line_id: String,
    pub(super) text: String,
    pub(super) target: EventKey,
    /// Beats from the start of the target's measure to the end of the target.
    pub(super) target_end_beat: f64,
    /// A target that starts before its source draws nothing, although it
    /// still keeps the line's row active.
    pub(super) backward: bool,
}

/// The extenders leaving one source event, in no particular line order.
pub(super) struct SourceExtenders {
    pub(super) source: EventKey,
    pub(super) spans: Vec<ExtenderSpan>,
}

#[derive(Default)]
pub(in crate::layout) struct LyricDependency {
    /// Zero when the score has no lyric lines.
    pub(in crate::layout) hash: u64,
    /// Extender sources in score event order, keyed by part and staff number.
    staves: HashMap<(usize, u32), Vec<SourceExtenders>>,
}

impl LyricDependency {
    pub(super) fn scan(score: &Score) -> Self {
        if !(0..score.parts.len()).any(|part_index| part_has_lyric_lines(score, part_index)) {
            return Self::default();
        }
        let events = collect_score_events(score);
        if !events.iter().any(has_lyric_lines) {
            return Self::default();
        }
        Self {
            hash: fingerprint(score, &events),
            staves: extender_sources(score, &events),
        }
    }

    pub(super) fn sources(&self, part_index: usize, staff_number: u32) -> &[SourceExtenders] {
        self.staves
            .get(&(part_index, staff_number))
            .map_or(&[], Vec::as_slice)
    }
}

fn has_lyric_lines(located: &LocatedEvent<'_>) -> bool {
    located
        .event
        .lyrics
        .as_ref()
        .and_then(|lyrics| lyrics.lines.as_ref())
        .is_some_and(|lines| !lines.is_empty())
}

fn extender_sources(
    score: &Score,
    events: &[LocatedEvent<'_>],
) -> HashMap<(usize, u32), Vec<SourceExtenders>> {
    let explicit_policy = score
        .mnx
        .support
        .as_ref()
        .and_then(|support| support.use_lyric_extenders)
        .unwrap_or(false);
    let mut staves: HashMap<(usize, u32), Vec<SourceExtenders>> = HashMap::new();
    for source in events {
        let Some(lines) = source
            .event
            .lyrics
            .as_ref()
            .and_then(|lyrics| lyrics.lines.as_ref())
        else {
            continue;
        };
        let spans: Vec<_> = lines
            .iter()
            .filter_map(|(line_id, line)| {
                let target = target_for(score, source, line_id, line, events, explicit_policy)?;
                let conflicts = target.order != source.order
                    && target
                        .event
                        .lyrics
                        .as_ref()
                        .and_then(|lyrics| lyrics.lines.as_ref())
                        .is_some_and(|target_lines| target_lines.contains_key(line_id));
                if conflicts || crosses_later_syllable(source, target, line_id, events) {
                    return None;
                }
                Some(ExtenderSpan {
                    line_id: line_id.clone(),
                    text: line.text.clone(),
                    target: EventKey::new(target),
                    target_end_beat: target.start_beat - target.measure_start_beat
                        + target.duration_beats,
                    backward: target.start_beat < source.start_beat,
                })
            })
            .collect();
        if !spans.is_empty() {
            staves
                .entry((source.part_index, source.staff_number))
                .or_default()
                .push(SourceExtenders {
                    source: EventKey::new(source),
                    spans,
                });
        }
    }
    staves
}

fn fingerprint(score: &Score, events: &[LocatedEvent<'_>]) -> u64 {
    let mut hasher = DefaultHasher::new();
    score
        .mnx
        .support
        .as_ref()
        .and_then(|support| support.use_lyric_extenders)
        .hash(&mut hasher);
    for (part_index, part) in score.parts.iter().enumerate() {
        for (measure_index, measure) in part.measures.iter().enumerate() {
            for (sequence_index, sequence) in measure.sequences.iter().enumerate() {
                if sequence.full_measure.is_some() {
                    part_index.hash(&mut hasher);
                    measure_index.hash(&mut hasher);
                    sequence_index.hash(&mut hasher);
                    sequence.staff.hash(&mut hasher);
                    sequence.voice.hash(&mut hasher);
                }
            }
        }
    }
    for located in events {
        located.part_index.hash(&mut hasher);
        located.sequence_index.hash(&mut hasher);
        located.voice.hash(&mut hasher);
        located.event_index.hash(&mut hasher);
        located.staff_number.hash(&mut hasher);
        located.measure_index.hash(&mut hasher);
        located.order.hash(&mut hasher);
        located.measure_start_beat.to_bits().hash(&mut hasher);
        located.start_beat.to_bits().hash(&mut hasher);
        located.duration_beats.to_bits().hash(&mut hasher);
        located.event.id.hash(&mut hasher);
        located.event.is_rest().hash(&mut hasher);
        located
            .event
            .lyrics
            .as_ref()
            .map(|lyrics| {
                serde_json::to_value(lyrics)
                    .expect("score lyrics are serializable")
                    .to_string()
            })
            .hash(&mut hasher);
    }
    hasher.finish()
}
