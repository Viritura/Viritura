use super::super::types::MeasureLayout;
use crate::model::{ClefSign, ResolvedMeasure};
use crate::render::StaffClefChange;
use std::collections::HashSet;

/// Horizontal footprint (in spaces) of the 2/3-size change clef engraved in the
/// leading gap before a mid-system start-of-measure barline.
pub(crate) const CLEF_CHANGE_LEADING_GAP_SP: f64 = 3.2;

/// Padding (in spaces) between a mid-system change clef's right edge and the
/// left ink edge of the barline it precedes.
pub(crate) const CLEF_TO_BARLINE_PAD_SP: f64 = 0.7;

pub(crate) fn measure_leading_clef_gap(
    ml: &MeasureLayout,
    sp: f64,
    clef_change_measures: &HashSet<usize>,
) -> f64 {
    if ml.resolved.index != 0
        && !ml.is_first_on_system
        && !ml.resolved.prev_has_repeat_end
        && clef_change_measures.contains(&ml.resolved.index)
    {
        CLEF_CHANGE_LEADING_GAP_SP * sp
    } else {
        0.0
    }
}

/// Exported measure geometry starts at the visible left barline, excluding a
/// change clef engraved before that barline.
pub(crate) fn measure_bounds_geometry(
    ml: &MeasureLayout,
    leading_clef_gap: f64,
) -> (f64, f64, f64) {
    (
        ml.x + leading_clef_gap,
        (ml.width - leading_clef_gap).max(0.0),
        (ml.prefix_width - leading_clef_gap).max(0.0),
    )
}

pub(crate) fn measure_clef_context(
    ml: &MeasureLayout,
    sp: f64,
) -> (ClefSign, i32, Vec<StaffClefChange>) {
    let clef = ml.resolved.part.first_clef_or_treble();
    let changes = ml
        .mid_clef_changes
        .iter()
        .map(|change| StaffClefChange {
            x: change.x + super::super::measure::MID_CLEF_LEFT_PAD_SP * sp,
            sign: change.clef.sign,
            staff_position: Some(change.clef.staff_position),
        })
        .collect();
    (clef.sign, clef.staff_position, changes)
}

/// Measures carrying a start-of-measure clef change in any resolved shown staff.
/// A restated clef with `hide: true` reserves no leading gap, consistent with
/// its glyph being suppressed.
pub(crate) fn clef_change_measure_set_resolved<R: AsRef<[ResolvedMeasure]>>(
    all_resolved: &[R],
) -> HashSet<usize> {
    let _split = crate::timing::split_scope("clef_change_set");
    let mut set = HashSet::new();
    for staff in all_resolved {
        set.extend(
            staff
                .as_ref()
                .iter()
                .filter(|measure| starts_with_clef_change(measure))
                .map(|measure| measure.index),
        );
    }
    set
}

/// Whether a shown, start-of-measure clef change after the first measure
/// reserves a leading gap at this measure's barline.
pub(crate) fn starts_with_clef_change(measure: &ResolvedMeasure) -> bool {
    measure.index != 0
        && measure.part.clefs.as_ref().is_some_and(|clefs| {
            clefs
                .iter()
                .any(|clef| clef.position.is_none() && !clef.clef.is_hidden())
        })
}

/// Measures carrying a start-of-measure clef change in laid-out shown staves.
/// A restated clef with `hide: true` reserves no leading gap, consistent with
/// its glyph being suppressed.
pub(crate) fn clef_change_measure_set_from_layouts<L: std::borrow::Borrow<MeasureLayout>>(
    all_staff_layouts: &[Vec<L>],
) -> HashSet<usize> {
    let mut set = HashSet::new();
    for layouts in all_staff_layouts {
        for measure in layouts {
            let measure = measure.borrow();
            if measure.resolved.index == 0 {
                continue;
            }
            if measure.resolved.part.clefs.as_ref().is_some_and(|clefs| {
                clefs
                    .iter()
                    .any(|clef| clef.position.is_none() && !clef.clef.is_hidden())
            }) {
                set.insert(measure.resolved.index);
            }
        }
    }
    set
}
