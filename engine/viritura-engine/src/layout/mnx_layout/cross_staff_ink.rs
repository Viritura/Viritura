//! Ink that a lower staff of a part draws above a higher sibling staff.
//!
//! Cross-staff notes, beams, and tuplets render with their source staff, after
//! the higher staff's above-staff flow has placed tempo marks, chord symbols,
//! and rehearsal frames. Standard engraving practice still requires that text
//! clear every note and bracket above the staff, so each staff's flow receives
//! this ink as fixed obstacles.

use super::super::config::LayoutConfig;
use super::super::full_score::{FlatStaff, GroupRange};
use super::super::render_annotations::{collect_foreign_above_ink_boxes, FixedAboveInkBox};
use super::super::types::MeasureLayout;
use super::horizon_spanners::has_chord_symbols;
use super::system_ink::render_single_staff_ink;
use crate::model::Score;
use std::borrow::Borrow;

/// Fixed above-staff obstacles for each staff, drawn by lower staves of the
/// system. Only staves with cross-staff events are rendered, once each.
pub(super) fn foreign_above_ink<M: Borrow<MeasureLayout>>(
    layouts: &[Vec<M>],
    staves: &[FlatStaff],
    offsets: &[f64],
    score: &Score,
    config: &LayoutConfig,
    groups: &[GroupRange],
) -> Vec<Vec<FixedAboveInkBox>> {
    let mut boxes = vec![Vec::new(); layouts.len()];
    let sources: Vec<usize> = (1..layouts.len())
        .filter(|&staff| has_cross_staff_events(&layouts[staff]))
        .collect();
    if sources.is_empty() {
        return boxes;
    }
    let borrowed: Vec<Vec<&MeasureLayout>> = layouts
        .iter()
        .map(|measures| measures.iter().map(Borrow::borrow).collect())
        .collect();
    for source in sources {
        let ink = render_single_staff_ink(
            &borrowed,
            staves,
            offsets,
            score,
            config,
            source,
            groups,
            &[],
        );
        let above =
            collect_foreign_above_ink_boxes(&ink.commands, &ink.element_ids, offsets[source]);
        for (staff, staff_boxes) in boxes.iter_mut().enumerate().take(source) {
            staff_boxes.extend(above.iter().filter(|(_, _, top, _)| *top < offsets[staff]));
        }
    }
    boxes
}

/// Horizon fixed obstacles for each staff: cross-chunk ottavas under chord
/// symbols plus sibling cross-staff ink. A staff's retained render hash does
/// not cover sibling ink, so staves that receive it are rendered fresh.
#[allow(clippy::too_many_arguments)] // Scratch sibling renders need the full system context.
pub(super) fn staff_external_ink(
    layouts: &[Vec<MeasureLayout>],
    staves: &[FlatStaff],
    offsets: &[f64],
    score: &Score,
    config: &LayoutConfig,
    groups: &[GroupRange],
    ottava_obstacles: &[Vec<FixedAboveInkBox>],
    reusable: &mut [bool],
) -> Vec<Vec<FixedAboveInkBox>> {
    let mut boxes = foreign_above_ink(layouts, staves, offsets, score, config, groups);
    for (staff, staff_boxes) in boxes.iter_mut().enumerate() {
        reusable[staff] &= staff_boxes.is_empty();
        if layouts[staff].iter().any(has_chord_symbols) {
            staff_boxes.extend(ottava_obstacles.get(staff).into_iter().flatten());
        }
    }
    boxes
}

pub(super) fn has_cross_staff_events<M: Borrow<MeasureLayout>>(measures: &[M]) -> bool {
    measures.iter().any(|measure| {
        measure.borrow().voice_layouts.iter().any(|voice| {
            (0..voice.events.len()).any(|index| {
                voice
                    .events
                    .event(index)
                    .staff
                    .is_some_and(|target| target != voice.events.sequence_staff(index))
            })
        })
    })
}
