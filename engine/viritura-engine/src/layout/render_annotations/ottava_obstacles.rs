use super::super::types::MeasureLayout;
use super::super::volta;
use super::substrate_obstacles::{collect_fixed_above_ink_boxes, FixedAboveInkBox};
use crate::render::DisplayList;
use std::borrow::Borrow;

pub(crate) fn collect_ottava_obstacles<M: Borrow<MeasureLayout>>(
    layouts: &[M],
    staff_y: f64,
    sp: f64,
) -> Vec<FixedAboveInkBox> {
    let Some(first) = layouts.first() else {
        return Vec::new();
    };
    let mut display = DisplayList::new(0.0, 0.0);
    volta::render_ottavas(
        &mut display,
        layouts,
        staff_y,
        sp,
        first.borrow().part_index,
    );
    collect_fixed_above_ink_boxes(
        &display.commands,
        &display.element_ids,
        staff_y,
        &Default::default(),
    )
}
