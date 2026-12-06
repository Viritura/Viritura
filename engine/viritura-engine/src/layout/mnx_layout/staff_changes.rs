use super::super::full_score::{FlatSource, FlatStaff, GroupRange};
use crate::model::{Score, StaffChangePosition, SystemDefinition};
use std::cmp::Ordering;
use std::collections::HashMap;
use std::ops::Range;

mod projection;
mod tuning;
pub(super) use projection::build_measure;
pub(super) use tuning::TuningCarry;

pub(super) fn source_transpositions(
    staff: &FlatStaff,
    score: &Score,
    measure: usize,
    use_written: bool,
    key: &crate::model::KeySignature,
) -> HashMap<usize, Option<(i32, i32)>> {
    if staff.source_spans.is_empty() {
        return HashMap::new();
    }
    staff
        .sources
        .iter()
        .map(|source| {
            let (interval, flip) = crate::model::ActiveInstrument::at(
                &score.parts[source.part_index],
                measure,
                (0, 1),
            )
            .display_transposition(use_written);
            let (_, adjust) = crate::layout::resolve::resolve_display_key(key, interval, flip);
            (
                source.part_index,
                interval.map(|(distance, steps)| (distance + adjust, steps)),
            )
        })
        .collect()
}

const BAR_START: StaffChangePosition = StaffChangePosition {
    fraction: (0, 1),
    grace_index: None,
};

#[derive(Clone, PartialEq, Eq)]
pub(in crate::layout) struct StaffSourceSpan {
    start: StaffChangePosition,
    end: Option<StaffChangePosition>,
    sources: Vec<FlatSource>,
}

pub(super) fn sources_at(staff: &FlatStaff, fraction: (u32, u32)) -> &[FlatSource] {
    staff
        .source_spans
        .iter()
        .find(|span| span.includes_position(Some(fraction)))
        .map_or(staff.sources.as_slice(), |span| span.sources.as_slice())
}

fn compare(a: StaffChangePosition, b: StaffChangePosition) -> Ordering {
    (u128::from(a.fraction.0) * u128::from(b.fraction.1))
        .cmp(&(u128::from(b.fraction.0) * u128::from(a.fraction.1)))
        .then_with(|| grace_order(a.grace_index, b.grace_index))
}

fn grace_order(a: Option<u64>, b: Option<u64>) -> Ordering {
    match (a, b) {
        (Some(a), Some(b)) => b.cmp(&a),
        _ => a.cmp(&b),
    }
}

fn replacement_sources(
    sources: &[crate::model::LayoutSource],
    part_ids: &HashMap<String, usize>,
    base: &FlatStaff,
    slots: &[&FlatStaff],
) -> Vec<FlatSource> {
    let resolved: Vec<_> = sources
        .iter()
        .map(|source| {
            let part_index = *part_ids
                .get(&source.part)
                .expect("validated staff-change source exists");
            let visible_part_staves = std::iter::once(base)
                .chain(slots.iter().copied())
                .flat_map(|staff| &staff.sources)
                .find(|existing| existing.part_index == part_index)
                .map_or_else(
                    || source.staff.into_iter().collect(),
                    |existing| existing.visible_part_staves.clone(),
                );
            FlatSource {
                part_index,
                staff_number: source.staff,
                voice_filter: source.voice.clone(),
                stem_direction: source.stem.clone(),
                visible_part_staves,
            }
        })
        .collect();
    let Some(slot) = base.layout_staff_slot else {
        return resolved;
    };
    let staff_numbers: Vec<_> = slots
        .iter()
        .filter_map(|staff| staff.sources.first()?.staff_number)
        .collect();
    if resolved.len() == 1
        && resolved[0].staff_number.is_none()
        && staff_numbers.len() == slots.len()
        && staff_numbers
            .iter()
            .copied()
            .collect::<std::collections::HashSet<_>>()
            .len()
            == slots.len()
    {
        let mut source = resolved[0].clone();
        source.staff_number = base.sources.first().and_then(|source| source.staff_number);
        return vec![source];
    }
    let mut mapped = vec![Vec::new(); slots.len()];
    let mut unmatched = Vec::new();
    for source in resolved {
        let exact = slots.iter().position(|staff| {
            staff.sources.iter().any(|original| {
                original.part_index == source.part_index
                    && original.staff_number == source.staff_number
                    && original.voice_filter == source.voice_filter
            })
        });
        let staff_matches: Vec<_> = source.staff_number.map_or_else(Vec::new, |number| {
            slots
                .iter()
                .enumerate()
                .filter_map(|(index, staff)| {
                    staff
                        .sources
                        .iter()
                        .any(|original| original.staff_number == Some(number))
                        .then_some(index)
                })
                .collect()
        });
        let target = exact.or_else(|| (staff_matches.len() == 1).then(|| staff_matches[0]));
        if let Some(target) = target {
            mapped[target].push(source);
        } else {
            unmatched.push(source);
        }
    }
    for source in unmatched {
        let target = mapped.iter().position(Vec::is_empty).unwrap_or(0);
        mapped[target].push(source);
    }
    std::mem::take(&mut mapped[slot])
}

pub(super) fn resolve_changes(
    score: &Score,
    system: &SystemDefinition,
    base: &(Vec<FlatStaff>, Vec<GroupRange>),
    part_ids: &HashMap<String, usize>,
    measure_ids: &HashMap<String, usize>,
    measures: Range<usize>,
) -> HashMap<usize, (Vec<FlatStaff>, Vec<GroupRange>)> {
    if system.staff_changes.is_empty() {
        return HashMap::new();
    }
    let mut changes: Vec<_> = system
        .staff_changes
        .iter()
        .map(|change| {
            let start = measure_ids[&change.start.measure];
            let end = change
                .end
                .as_ref()
                .map_or(measures.end, |end| measure_ids[&end.measure]);
            (change, start, end)
        })
        .collect();
    changes.sort_by(|(a, ai, _), (b, bi, _)| {
        ai.cmp(bi)
            .then_with(|| compare(a.start.position, b.start.position))
    });
    let mut meter = crate::model::TimeSignature::default();
    let bar_ends: Vec<_> = score
        .global
        .measures
        .iter()
        .enumerate()
        .map(|(index, measure)| {
            if let Some(time) = &measure.time {
                meter.clone_from(time);
            }
            let open = measure
                .extensions
                .as_ref()
                .and_then(|extensions| extensions.viritura.as_ref())
                .is_some_and(|extensions| extensions.senza_misura == Some(true))
                || matches!(
                    measure.time.as_ref().and_then(|time| time.display.as_ref()),
                    Some(crate::model::time::TimeSignatureDisplay::SenzaMisura)
                );
            (!(open || index == 0 && measure.number == Some(0))).then_some(StaffChangePosition {
                fraction: (meter.count.into(), meter.unit.into()),
                grace_index: None,
            })
        })
        .collect();
    measures
        .map(|measure| {
            let mut staves = base.0.clone();
            for staff in &mut staves {
                let Some(id) = staff.layout_staff_id.as_deref() else {
                    continue;
                };
                let slots: Vec<_> = base
                    .0
                    .iter()
                    .filter(|candidate| candidate.layout_staff_id.as_deref() == Some(id))
                    .collect();
                let mut start = BAR_START;
                let mut spans = Vec::new();
                let mut reaches_end = false;
                for (change, from, until) in &changes {
                    if change.staff != id || measure < *from || measure > *until {
                        continue;
                    }
                    let entry = if measure == *from {
                        change.start.position
                    } else {
                        BAR_START
                    };
                    let exit = change
                        .end
                        .as_ref()
                        .filter(|_| measure == *until)
                        .map(|end| end.position);
                    if exit.is_some_and(|exit| compare(entry, exit).is_ge()) {
                        continue;
                    }
                    if compare(start, entry).is_lt() {
                        spans.push(StaffSourceSpan {
                            start,
                            end: Some(entry),
                            sources: staff.sources.clone(),
                        });
                    }
                    let sources = replacement_sources(&change.sources, part_ids, staff, &slots);
                    let exit = exit.filter(|exit| {
                        !bar_ends[measure].is_some_and(|end| compare(*exit, end).is_eq())
                    });
                    spans.push(StaffSourceSpan {
                        start: entry,
                        end: exit,
                        sources,
                    });
                    let Some(exit) = exit else {
                        reaches_end = true;
                        break;
                    };
                    start = exit;
                }
                if spans.is_empty() {
                    continue;
                }
                if !reaches_end {
                    spans.push(StaffSourceSpan {
                        start,
                        end: None,
                        sources: staff.sources.clone(),
                    });
                }
                staff.sources.clear();
                for source in spans.iter().flat_map(|span| &span.sources) {
                    if !staff.sources.contains(source) {
                        staff.sources.push(source.clone());
                    }
                }
                if spans.len() > 1 {
                    staff.source_spans = spans;
                }
            }
            super::structure_flattening::resolve_chord_symbol_sources(&mut staves, score);
            (measure, (staves, base.1.clone()))
        })
        .collect()
}
