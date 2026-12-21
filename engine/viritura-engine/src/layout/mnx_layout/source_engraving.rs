use super::super::condensing::{
    condensing_label_expression, label_for_mode_styled, LabelStyle, MergeMode,
};
use super::super::full_score::{FlatSource, FlatStaff};
use super::super::instrument_changes::label_frame;
use crate::model::{
    Clef, CondensingLabelSlot, Part, PartMeasure, PositionedClef, RhythmicPosition, Score,
    TextExpression,
};
use std::ops::Range;

fn active_sources<'a>(
    sources: &'a [FlatSource],
    score: &'a Score,
    measure: usize,
    include_repeat_continuations: bool,
) -> impl Iterator<Item = (usize, &'a FlatSource)> {
    sources.iter().enumerate().filter(move |(_, source)| {
        source_is_sounding(source, score, measure, include_repeat_continuations)
    })
}

pub(super) fn source_is_sounding(
    source: &FlatSource,
    score: &Score,
    measure: usize,
    include_repeat_continuations: bool,
) -> bool {
    let part = &score.parts[source.part_index];
    let Some(pm) = part.measures.get(measure) else {
        return false;
    };
    let mut events = Vec::new();
    for sequence in &pm.sequences {
        if source
            .staff_number
            .is_none_or(|n| sequence.staff.unwrap_or(1) == n)
            && source
                .voice_filter
                .as_ref()
                .is_none_or(|v| sequence.voice.as_ref() == Some(v))
        {
            super::empty_staves::collect_events(&sequence.content, &mut events);
        }
    }
    events.iter().any(|event| !event.is_rest())
        || pm.measure_repeat.is_some()
        || (include_repeat_continuations
            && crate::layout::resolve::measure_is_covered_by_repeat(&part.measures, measure))
}

/// The instrument name without a player number ("Flute 2" is a flute).
fn source_instrument_name(part: &Part) -> &str {
    let name = part.name.trim();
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
fn mixed_instruments(staff: &FlatStaff, score: &Score, _measure: usize) -> bool {
    let Some((first, rest)) = staff.sources.split_first() else {
        return false;
    };
    let first = &score.parts[first.part_index];
    rest.iter().any(|source| {
        let part = &score.parts[source.part_index];
        match (
            first.instrument_extensions.instrument_id.as_deref(),
            part.instrument_extensions.instrument_id.as_deref(),
        ) {
            (Some(a), Some(b)) => a != b,
            _ => !source_instrument_name(first).eq_ignore_ascii_case(source_instrument_name(part)),
        }
    })
}

pub(super) fn incompatible_mode(
    staff: &FlatStaff,
    score: &Score,
    measure: usize,
    sources: &[usize],
) -> MergeMode {
    let mut active = sources
        .iter()
        .copied()
        .filter(|&index| source_is_sounding(&staff.sources[index], score, measure, true));
    let active_index = active.next();
    if active.next().is_some()
        || sources.iter().copied().any(|i| {
            let source = &staff.sources[i];
            Some(i) != active_index
                && score.parts[source.part_index]
                    .measures
                    .get(measure)
                    .is_some_and(|pm| {
                        pm.expressions
                            .as_ref()
                            .is_some_and(|items| !items.is_empty())
                            || crate::layout::enclosures::measure_has_enclosure(pm)
                    })
        })
    {
        MergeMode::SplitStems
    } else {
        active_index.map_or(MergeMode::AllRest, MergeMode::Solo)
    }
}

pub(super) fn notation_source<'a>(
    staff: &'a FlatStaff,
    score: &'a Score,
    measure: usize,
    use_written: bool,
) -> Option<&'a FlatSource> {
    let (first, rest) = staff.sources.split_first()?;
    if rest.is_empty() || !staff.source_spans.is_empty() {
        return Some(first);
    }
    if let Some(active) = super::performer_staff::active_part(staff, score, measure) {
        return staff
            .sources
            .iter()
            .find(|source| source.part_index == active);
    }
    let written =
        |source: &FlatSource| score.parts[source.part_index].display_transposition(use_written);
    if rest.iter().all(|source| written(source) == written(first)) {
        return Some(first);
    }
    // Keep the last written context across rests, not the first listed instrument's.
    for index in (0..=measure).rev() {
        if let Some((_, source)) =
            active_sources(&staff.sources, score, index, index == measure).next()
        {
            return Some(source);
        }
    }
    Some(first)
}

fn written_state(part: &Part, use_written: bool) -> ((i32, i32), Option<i32>) {
    let Some(t) = part
        .transposition
        .as_ref()
        .filter(|t| use_written || t.prefers_written_pitches.unwrap_or(false))
    else {
        return ((0, 0), None);
    };
    (
        (t.interval.staff_distance, t.interval.half_steps),
        t.key_fifths_flip_at,
    )
}

pub(super) fn different_written_states<'a>(
    mut parts: impl Iterator<Item = &'a Part>,
    use_written: bool,
) -> bool {
    let Some(first) = parts.next().map(|part| written_state(part, use_written)) else {
        return false;
    };
    parts.any(|part| written_state(part, use_written) != first)
}

pub(super) fn layout_depends_on_activity(
    content: &[crate::model::LayoutContent],
    score: &Score,
    part_ids: &std::collections::HashMap<String, usize>,
    use_written: bool,
) -> bool {
    use crate::model::LayoutContent;
    content.iter().any(|node| match node {
        LayoutContent::Group(group) => {
            layout_depends_on_activity(&group.content, score, part_ids, use_written)
        }
        LayoutContent::Staff(staff) => {
            // A doubling player's parts follow the performer timeline, so
            // only states that differ between players depend on activity.
            let parts: Vec<usize> = staff
                .sources
                .iter()
                .filter_map(|source| part_ids.get(&source.part).copied())
                .collect();
            let player = |part: usize| score.switching_performer_index(part).ok_or(part);
            parts.iter().enumerate().any(|(index, &a)| {
                parts[..index].iter().any(|&b| {
                    player(a) != player(b)
                        && written_state(&score.parts[a], use_written)
                            != written_state(&score.parts[b], use_written)
                })
            })
        }
    })
}

pub(super) fn needs_separate_staves(
    staff: &FlatStaff,
    score: &Score,
    measures: Range<usize>,
    use_written: bool,
) -> bool {
    if !different_written_states(
        staff
            .sources
            .iter()
            .map(|source| &score.parts[source.part_index]),
        use_written,
    ) {
        return false;
    }
    measures.into_iter().any(|measure| {
        different_written_states(
            active_sources(&staff.sources, score, measure, true)
                .map(|(_, source)| &score.parts[source.part_index]),
            use_written,
        )
    })
}

pub(super) fn restore_solo_clef(
    part: &mut PartMeasure,
    staff: &FlatStaff,
    score: &Score,
    measure: usize,
    mode: Option<&MergeMode>,
) {
    let Some(MergeMode::Solo(index)) = mode else {
        return;
    };
    if part.start_clef().is_some() || !mixed_instruments(staff, score, measure) {
        return;
    }
    let source = &staff.sources[*index];
    let clef = clef_before_measure(score, source.part_index, source.staff_number, measure);
    part.clefs.get_or_insert_with(Vec::new).insert(
        0,
        PositionedClef {
            clef,
            position: Some(RhythmicPosition { fraction: (0, 1) }),
            staff: source.staff_number,
        },
    );
}

pub(super) fn keeps_entry_label(
    mode: Option<&MergeMode>,
    staff: &FlatStaff,
    score: &Score,
    measure: usize,
) -> bool {
    if !matches!(mode, Some(MergeMode::AllRest | MergeMode::SplitStems))
        || !mixed_instruments(staff, score, measure)
    {
        return false;
    }
    // Text on a silent source can force divisi without changing the sounding instrument.
    matches!(mode, Some(MergeMode::AllRest))
        || active_sources(&staff.sources, score, measure, true)
            .next()
            .is_none()
}

#[derive(Clone)]
pub(super) enum EntryLabelText {
    Instrument(String),
    Player(String),
}

/// A generated entry label and the part whose measure stores its override.
#[derive(Clone)]
pub(super) struct EntryLabel {
    text: EntryLabelText,
    owner: usize,
}

impl EntryLabel {
    /// The label as decided for `measure`, after any stored override.
    pub(super) fn into_expression(
        self,
        score: &Score,
        measure: usize,
        position: RhythmicPosition,
    ) -> Option<TextExpression> {
        let expression = match self.text {
            EntryLabelText::Instrument(name) => {
                let mut expression = condensing_label_expression(name, position);
                expression.frame = Some(label_frame());
                expression
            }
            EntryLabelText::Player(text) => condensing_label_expression(text, position),
        };
        apply_label_override(
            expression,
            score,
            self.owner,
            measure,
            CondensingLabelSlot::Entry,
        )
    }
}

/// Address a generated shared-staff label to the part measure that owns it,
/// then apply that measure's override. Returns `None` for a hidden label.
pub(super) fn apply_label_override(
    mut expression: TextExpression,
    score: &Score,
    owner: usize,
    measure: usize,
    slot: CondensingLabelSlot,
) -> Option<TextExpression> {
    let stored = score
        .parts
        .get(owner)
        .and_then(|part| part.measures.get(measure))
        .and_then(|part_measure| part_measure.condensing_label(slot));
    if let Some(stored) = stored {
        if stored.hidden == Some(true) {
            return None;
        }
        if let Some(text) = stored
            .text
            .as_deref()
            .filter(|text| !text.trim().is_empty())
        {
            expression.text = text.into();
        }
    }
    expression.id = Some(super::super::element_id::condensing_label(
        owner, measure, slot,
    ));
    expression.source_part_index = Some(owner);
    Some(expression)
}

pub(super) fn entry_label(
    mode: &MergeMode,
    previous: Option<&MergeMode>,
    style: LabelStyle,
    staff: &FlatStaff,
    score: &Score,
    measure: usize,
) -> Option<EntryLabel> {
    entry_label_at(mode, previous, style, staff, score, (measure, (0, 1)), None)
}

#[derive(Clone, PartialEq)]
pub(super) struct EntryMode {
    pub(super) mode: MergeMode,
    players: Vec<crate::model::PlayerId>,
}

pub(super) fn entry_mode(
    mode: &MergeMode,
    staff: &FlatStaff,
    score: &Score,
    at: (usize, (u32, u32)),
    span: Option<&super::StaffSourceSpan>,
) -> EntryMode {
    use super::staff_players::{ordinal, player_of};
    match mode {
        MergeMode::Solo(source) => {
            let part = staff.sources[*source].part_index;
            EntryMode {
                mode: MergeMode::Solo(ordinal(staff, score, part).unwrap_or(*source)),
                players: vec![player_of(staff, score, part)],
            }
        }
        _ => EntryMode {
            mode: mode.clone(),
            players: if matches!(mode, MergeMode::Unison) {
                sounding_players(staff, score, at, span)
                    .iter()
                    .map(|source| source.player)
                    .collect()
            } else {
                Vec::new()
            },
        },
    }
}

fn sounding_players(
    staff: &FlatStaff,
    score: &Score,
    (measure, fraction): (usize, (u32, u32)),
    span: Option<&super::StaffSourceSpan>,
) -> Vec<super::staff_players::StaffSourcePlayer> {
    let active = super::staff_players::staff_players(staff, score, measure, fraction);
    let mut sounding: Vec<_> = active
        .into_iter()
        .filter(|source| {
            let flat = &staff.sources[source.source_index];
            source.active
                && span.map_or_else(
                    || source_is_sounding(flat, score, measure, true),
                    |span| {
                        score.parts[source.part]
                            .measures
                            .get(measure)
                            .is_some_and(|pm| {
                                super::shared::filter_sequences_for_source(
                                    pm,
                                    flat,
                                    source.source_index,
                                )
                                .into_iter()
                                .any(|mut sequence| {
                                    if !span.project_sequence(&mut sequence, measure) {
                                        return false;
                                    }
                                    let mut events = Vec::new();
                                    super::empty_staves::collect_events(
                                        &sequence.content,
                                        &mut events,
                                    );
                                    events.iter().any(|event| !event.is_rest())
                                })
                            })
                    },
                )
        })
        .collect();
    sounding.sort_by_key(|source| source.ordinal);
    sounding.dedup_by_key(|source| source.player);
    sounding
}

pub(super) fn entry_label_at(
    mode: &MergeMode,
    previous: Option<&MergeMode>,
    style: LabelStyle,
    staff: &FlatStaff,
    score: &Score,
    at @ (measure, _): (usize, (u32, u32)),
    span: Option<&super::StaffSourceSpan>,
) -> Option<EntryLabel> {
    use super::staff_players::ordinal;
    if let MergeMode::Solo(index) = mode {
        let part_index = staff.sources[*index].part_index;
        if staff.performer_parts.is_empty()
            && score.switching_performer(part_index).is_none()
            && mixed_instruments(staff, score, measure)
        {
            let part = &score.parts[part_index];
            let name = part.short_name.as_deref().unwrap_or(&part.name);
            if !name.trim().is_empty() {
                return Some(EntryLabel {
                    text: EntryLabelText::Instrument(name.to_string()),
                    owner: part_index,
                });
            }
        }
        if super::solo_handoff::uses_solo_stems(staff, score, measure) {
            return None;
        }
    }
    let sounding = if matches!(mode, MergeMode::Solo(_)) {
        Vec::new()
    } else {
        sounding_players(staff, score, at, span)
    };
    let (owner, player_mode) = match mode {
        MergeMode::Solo(index) => {
            let part = staff.sources.get(*index)?.part_index;
            (
                part,
                MergeMode::Solo(ordinal(staff, score, part).unwrap_or(*index)),
            )
        }
        _ => (sounding.first()?.part, mode.clone()),
    };
    let count = sounding.len() as u32;
    if matches!(mode, MergeMode::Unison | MergeMode::SharedStem) && count < 2 {
        return None;
    }
    let mut text = label_for_mode_styled(&player_mode, count, previous, style).text()?;
    if matches!(mode, MergeMode::Unison)
        && style == LabelStyle::Orchestral
        && (count as usize) < staff.condensing_players.len()
    {
        let numbers = sounding
            .iter()
            .map(|source| (source.ordinal + 1).to_string())
            .collect::<Vec<_>>();
        text = format!("{} {text}", numbers.join("."));
    }
    Some(EntryLabel {
        text: EntryLabelText::Player(text),
        owner,
    })
}

/// The clef in effect on one staff of a part at the start of `measure`: the
/// last clef authored before it, or treble when none is.
pub(super) fn clef_before_measure(
    score: &Score,
    part_index: usize,
    staff_number: Option<u32>,
    measure: usize,
) -> Clef {
    let staff_number = staff_number.unwrap_or(1);
    score.parts[part_index]
        .measures
        .iter()
        .take(measure)
        .rev()
        .flat_map(|pm| pm.clefs.iter().flatten().rev())
        .find(|clef| clef.staff.unwrap_or(1) == staff_number)
        .map_or_else(Clef::treble, |clef| clef.clef.clone())
}
