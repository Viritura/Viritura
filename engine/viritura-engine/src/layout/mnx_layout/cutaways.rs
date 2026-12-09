use super::empty_staves::{apply_staff_visibility, collect_events};
use super::explicit_system_layouts::PersistentStaffState;
use crate::layout::config::LayoutConfig;
use crate::layout::full_score::{FlatStaff, GroupRange};
use crate::layout::staff_lines::{ordered_line_changes, resolve_measure_staff_lines};
use crate::layout::types::{CutawayInk, MeasureLayout};
use crate::model::{PartMeasure, ResolvedMeasure, Score};
use crate::render::{CutawayWarning, DisplayList};
use std::ops::Range;

pub(super) fn hides(config: &LayoutConfig, staff: &FlatStaff, measure: usize) -> bool {
    staff.layout_staff_id.as_ref().is_some_and(|id| {
        config
            .staff_cutaways
            .iter()
            .any(|span| span.layout_staff_id == *id && span.measures.contains(&measure))
    })
}

pub(super) fn has_notes(part: &PartMeasure) -> bool {
    let mut events = Vec::new();
    for sequence in &part.sequences {
        collect_events(&sequence.content, &mut events);
    }
    events.iter().any(|event| !event.is_rest())
}

pub(super) fn zero_throughout(start: u32, part: &PartMeasure) -> bool {
    start == 0
        && ordered_line_changes(part.staff_configs.as_deref().unwrap_or_default())
            .iter()
            .all(|&(beat, count)| beat <= 0.0 || count == 0)
}

fn has_independent_ink(part: &PartMeasure) -> bool {
    part.measure_repeat.is_some()
        || part
            .expressions
            .as_ref()
            .is_some_and(|items| !items.is_empty())
        || part
            .dynamics
            .as_ref()
            .is_some_and(|items| !items.is_empty())
        || part.pedals.as_ref().is_some_and(|items| !items.is_empty())
        || part
            .harp_pedals
            .as_ref()
            .is_some_and(|items| !items.is_empty())
        || part.ottavas.as_ref().is_some_and(|items| !items.is_empty())
        || part
            .instrument_changes
            .as_ref()
            .is_some_and(|items| !items.is_empty())
}

pub(super) fn collapse_empty_system_rows(
    systems: &mut [(Vec<FlatStaff>, Vec<GroupRange>)],
    ranges: &[(usize, usize)],
    has_layout_changes: impl Iterator<Item = bool>,
    has_multimeasure_rests: bool,
    config: &LayoutConfig,
    score: &Score,
) -> Vec<Vec<(usize, u32)>> {
    systems
        .iter_mut()
        .zip(ranges)
        .zip(has_layout_changes)
        .map(|(((staves, groups), &(start, end)), has_changes)| {
            if !has_changes && !has_multimeasure_rests {
                collapse_empty_rows(staves, groups, start..end, config, score)
            } else {
                Vec::new()
            }
        })
        .collect()
}

fn collapse_empty_rows(
    staves: &mut Vec<FlatStaff>,
    groups: &mut Vec<GroupRange>,
    measures: Range<usize>,
    config: &LayoutConfig,
    score: &Score,
) -> Vec<(usize, u32)> {
    let state = PersistentStaffState::default();
    let keep: Vec<_> = staves
        .iter()
        .map(|staff| {
            let [source] = staff.sources.as_slice() else {
                return true;
            };
            let part = &score.parts[source.part_index];
            if measures.is_empty()
                || !staff.source_spans.is_empty()
                || staff.has_tablature(score)
                || (!measures.clone().any(|index| hides(config, staff, index))
                    && !part.measures.iter().take(measures.end).any(|measure| {
                        measure.staff_configs.as_ref().is_some_and(|configs| {
                            configs.iter().any(|change| change.config.lines == Some(0))
                        })
                    }))
            {
                return true;
            }
            let mut lines = state.staff_lines_for(staff, score, measures.start);
            let can_collapse = measures.clone().all(|index| {
                let projected = super::staff_changes::build_measure(staff, index, score, false).0;
                let start =
                    resolve_measure_staff_lines(&mut lines, projected.staff_configs.as_deref());
                // Conservatively retain all lanes of the part when there could be cross-staff ink.
                !has_notes(&projected)
                    && !part.measures.get(index).is_some_and(|measure| {
                        measure.sequences.iter().any(|sequence| {
                            let mut events = Vec::new();
                            collect_events(&sequence.content, &mut events);
                            events.iter().any(|event| {
                                !event.is_rest()
                                    && (event.staff == source.staff_number && event.staff.is_some()
                                        || event.notes().iter().any(|note| {
                                            note.staff.is_some()
                                                && note.staff == source.staff_number
                                        }))
                            })
                        })
                    })
                    && !has_independent_ink(&projected)
                    && (hides(config, staff, index) || zero_throughout(start, &projected))
            });
            !can_collapse
        })
        .collect();
    // A system must still carry the score's measures and global instructions.
    if keep.iter().all(|keep| *keep) || keep.iter().all(|keep| !*keep) {
        return Vec::new();
    }
    let removed = staves
        .iter()
        .zip(&keep)
        .filter(|(_, keep)| !**keep)
        .filter_map(|(staff, _)| staff.sources.first())
        .map(|source| (source.part_index, source.staff_number.unwrap_or(1)))
        .collect();
    apply_staff_visibility(staves, groups, &keep);
    removed
}

/// Standard engraving practice: a staff that re-enters after a cutaway restates
/// its clef and key signature. Mark part-level measures before spacing so
/// their entry signatures do not displace the shared rhythmic columns.
pub(super) fn mark_authored_reentries(resolved: &mut [ResolvedMeasure], single_staff: bool) {
    if !single_staff {
        return;
    }
    let mut clef = None;
    for index in 0..resolved.len() {
        let (before, rest) = resolved.split_at_mut(index);
        let measure = &mut rest[0];
        let reentry = before.last().is_some_and(|previous| {
            !previous.staff_has_tablature
                && zero_throughout(previous.active_staff_lines, &previous.part)
        }) && !zero_throughout(measure.active_staff_lines, &measure.part);
        if reentry {
            let carried = clef
                .clone()
                .unwrap_or_else(|| crate::layout::resolve::default_clef_for_staff(1));
            mark_entry(measure, carried);
        }
        if let Some(last) = measure.part.clefs.as_ref().and_then(|clefs| clefs.last()) {
            clef = Some(last.clone());
        }
    }
}

/// Standard engraving practice: a staff re-entering after a cutaway restates
/// its clef and key at full size on a short extension before the barline.
/// Normalize the start clef so it does not reserve a shared change-clef gap.
fn mark_entry(measure: &mut ResolvedMeasure, carried: crate::model::PositionedClef) {
    let clefs = measure.part.clefs.get_or_insert_with(Vec::new);
    let is_start = |clef: &crate::model::PositionedClef| {
        clef.position
            .as_ref()
            .is_none_or(|position| position.fraction.0 == 0)
    };
    let mut entry = clefs
        .iter()
        .rev()
        .find(|clef| is_start(clef))
        .cloned()
        .unwrap_or(carried);
    entry.position = Some(crate::model::RhythmicPosition { fraction: (0, 1) });
    clefs.retain(|clef| !is_start(clef));
    clefs.insert(0, entry);
    measure.cutaway_entry = true;
}

pub(super) fn lower(
    measures: &mut [ResolvedMeasure],
    staff: &FlatStaff,
    config: &LayoutConfig,
) -> Vec<CutawayInk> {
    let mut was_hidden = measures
        .first()
        .and_then(|measure| measure.index.checked_sub(1))
        .is_some_and(|previous| hides(config, staff, previous));
    measures
        .iter_mut()
        .map(|measure| {
            // Authored zero-line measures are cutaways: they punch the staff
            // out until a later staffConfig restores its lines.
            let hidden = !measure.staff_has_tablature
                && (hides(config, staff, measure.index)
                    || zero_throughout(measure.active_staff_lines, &measure.part));
            let closes_visible_span = hidden && !was_hidden;
            if hidden {
                measure.active_staff_lines = 0;
                measure.part.staff_configs = None;
                measure.system_end = Default::default();
            } else if was_hidden {
                let staff_number = staff
                    .sources
                    .first()
                    .and_then(|source| source.staff_number)
                    .unwrap_or(1);
                mark_entry(
                    measure,
                    crate::layout::resolve::default_clef_for_staff(staff_number),
                );
            }
            was_hidden = hidden;
            CutawayInk {
                hidden,
                closes_visible_span,
            }
        })
        .collect()
}

pub(super) fn record_warnings(
    dl: &mut DisplayList,
    staves: &[FlatStaff],
    layouts: &[Vec<MeasureLayout>],
) {
    for (staff, measures) in staves.iter().zip(layouts) {
        for layout in measures {
            let measure = &layout.resolved;
            if zero_throughout(measure.active_staff_lines, &measure.part)
                && !measure.staff_has_tablature
                && has_notes(&measure.part)
            {
                dl.cutaway_warnings.push(CutawayWarning {
                    part_index: layout.part_index,
                    measure_index: measure.index,
                    layout_staff_id: staff.layout_staff_id.clone(),
                });
            }
        }
    }
}

pub(super) fn start_barline_runs(layouts: &[Vec<MeasureLayout>]) -> Vec<Range<usize>> {
    let hidden = |index: usize| {
        layouts[index]
            .first()
            .is_some_and(|measure| measure.cutaway.hidden)
    };
    let mut index = 0;
    let mut runs = Vec::new();
    while index < layouts.len() {
        while index < layouts.len() && hidden(index) {
            index += 1;
        }
        let start = index;
        while index < layouts.len() && !hidden(index) {
            index += 1;
        }
        if start < index {
            runs.push(start..index);
        }
    }
    runs
}
