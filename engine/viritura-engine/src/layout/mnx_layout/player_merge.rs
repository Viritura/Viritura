use super::super::condensing::{
    analyze_merge_mode, preserve_enclosed_and_positioned_content, MergeMode,
};
use super::super::full_score::{FlatSource, FlatStaff};
use super::staff_players::{staff_players, StaffSourcePlayer};
use super::StaffSourceSpan;
use crate::model::{PartMeasure, Score, Sequence};
use std::borrow::Cow;

fn presents_content(pm: &PartMeasure) -> bool {
    pm.measure_repeat.is_some()
        || pm.expressions.as_ref().is_some_and(|text| !text.is_empty())
        || crate::layout::enclosures::measure_has_enclosure(pm)
        || has_notes(pm)
}

fn has_notes(pm: &PartMeasure) -> bool {
    pm.sequences.iter().any(|sequence| {
        let mut events = Vec::new();
        super::empty_staves::collect_events(&sequence.content, &mut events);
        events.iter().any(|event| !event.is_rest())
    })
}

type PlayerMeasure<'a> = (&'a StaffSourcePlayer, Cow<'a, PartMeasure>);

fn select_player_measures<'a>(
    available: &'a [PlayerMeasure<'a>],
) -> (Vec<&'a PlayerMeasure<'a>>, bool) {
    let mut selected = Vec::new();
    let mut simultaneous = false;
    for group in available.chunk_by(|a, b| a.0.player == b.0.player) {
        if let [only] = group {
            selected.push(only);
            continue;
        }
        let visible: Vec<_> = group
            .iter()
            .filter(|(_, pm)| presents_content(pm))
            .collect();
        if visible.is_empty() {
            selected.push(&group[0]);
        } else {
            simultaneous |= visible.len() > 1;
            selected.extend(visible);
        }
    }
    (selected, simultaneous)
}

fn override_mode(
    available: &[PlayerMeasure<'_>],
    selected: &[&PlayerMeasure<'_>],
) -> Option<MergeMode> {
    available
        .iter()
        .find_map(|(_, pm)| match pm.condensing_override.as_deref()? {
            "unison" => Some(MergeMode::Unison),
            "amalgamate" => Some(MergeMode::SharedStem),
            "divisi" => Some(MergeMode::SplitStems),
            value @ ("solo1" | "solo2") => {
                let ordinal = usize::from(value == "solo2");
                selected
                    .iter()
                    .position(|(source, _)| source.ordinal == ordinal)
                    .map(MergeMode::Solo)
            }
            _ => None,
        })
}

pub(super) fn analyze(
    staff: &FlatStaff,
    score: &Score,
    measure: usize,
    force_divisi: bool,
    span: Option<&StaffSourceSpan>,
    sequences_for: impl Fn(&PartMeasure, &FlatSource, usize) -> Vec<Sequence>,
) -> (Option<MergeMode>, Vec<usize>) {
    if staff.authored_player_count <= 1 && staff.sources.len() <= 1 {
        return (None, (0..staff.sources.len()).collect());
    }
    let position = span
        .and_then(StaffSourceSpan::start_fraction)
        .unwrap_or((0, 1));
    let mut players = staff_players(staff, score, measure, position);
    players.retain(|source| source.active);
    players.sort_by_key(|source| source.ordinal);
    let mut sources: Vec<_> = players.iter().map(|source| source.source_index).collect();
    let distinct = players
        .windows(2)
        .any(|pair| pair[0].player != pair[1].player);
    if !(staff.authored_player_count > 1 || distinct)
        || staff
            .sources
            .iter()
            .any(|source| source.stem_direction.is_some())
    {
        return (None, sources);
    }
    if force_divisi {
        return (Some(MergeMode::SplitStems), sources);
    }

    let available: Vec<_> = players
        .iter()
        .filter_map(|source| {
            let pm = score.parts[source.part].measures.get(measure)?;
            let pm = if span.is_some()
                || staff.sources[source.source_index].voice_filter.is_some()
                || (source.staff_number.is_some() && score.parts[source.part].staves > 1)
            {
                let mut projected = pm.clone();
                projected.sequences =
                    sequences_for(pm, &staff.sources[source.source_index], source.source_index);
                if let Some(span) = span {
                    span.project_directions(&mut projected);
                }
                Cow::Owned(projected)
            } else {
                Cow::Borrowed(pm)
            };
            Some((source, pm))
        })
        .collect();
    let (selected, simultaneous_parts) = select_player_measures(&available);
    sources = selected
        .iter()
        .map(|(source, _)| source.source_index)
        .collect();
    let measures: Vec<_> = selected.iter().map(|(_, pm)| pm.as_ref()).collect();
    let mut mode = analyze_merge_mode(&measures);
    if let [(source, pm)] = selected.as_slice() {
        if !(presents_content(pm)
            || span.is_none()
                && super::source_engraving::source_is_sounding(
                    &staff.sources[source.source_index],
                    score,
                    measure,
                    true,
                ))
        {
            mode = MergeMode::AllRest;
        }
    }

    // Independent lines played simultaneously by one performer must not
    // turn into a unison or a solo merely because their player is the same.
    if simultaneous_parts {
        return (Some(MergeMode::SplitStems), sources);
    }

    let incompatible = super::source_engraving::different_written_states(
        selected.iter().map(|(source, _)| &score.parts[source.part]),
        true,
    );
    if incompatible {
        let mode = if span.is_none() {
            super::source_engraving::incompatible_mode(staff, score, measure, &sources)
        } else {
            MergeMode::SplitStems
        };
        if let MergeMode::Solo(index) = mode {
            sources.retain(|&source| source == index);
        }
        return (Some(mode), sources);
    }

    let user_override = override_mode(&available, &selected);
    let mode = preserve_enclosed_and_positioned_content(
        &measures,
        user_override.unwrap_or_else(|| mode.clone()),
        &mode,
    );
    let clef = |pm: &PartMeasure| pm.clefs.as_ref()?.first().map(|clef| clef.clef.clone());
    let mode = match mode {
        MergeMode::Solo(index) => {
            let source = selected[index].0.source_index;
            sources.retain(|&index| index == source);
            MergeMode::Solo(source)
        }
        MergeMode::Unison | MergeMode::SharedStem
            if measures
                .windows(2)
                .any(|pair| clef(pair[0]) != clef(pair[1])) =>
        {
            MergeMode::SplitStems
        }
        MergeMode::Unison | MergeMode::SharedStem => {
            let sounding: Vec<_> = selected
                .iter()
                .filter(|(_, pm)| has_notes(pm))
                .map(|(source, _)| source.source_index)
                .collect();
            if !sounding.is_empty() {
                sources = sounding;
            }
            mode
        }
        other => other,
    };
    (Some(mode), sources)
}
