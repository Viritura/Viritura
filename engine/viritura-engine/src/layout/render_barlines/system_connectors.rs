//! Barlines shared by every staff of one system: deferred repeat starts and
//! measure boundaries joined through each inter-staff gap, the system-end
//! barline with its courtesy signatures, and repeat counts on the top staff.

use super::*;
use crate::layout::{courtesy_signatures, element_id, render_measure};

/// Draw the connected barlines of one system laid out from `all_sys_layouts`
/// (one measure row per staff, top staff first). `end_kind` selects the
/// system-end barline from the top staff's last measure.
pub(crate) fn render_system_barline_connectors(
    dl: &mut DisplayList,
    all_sys_layouts: &[Vec<MeasureLayout>],
    staff_y_offsets: &[f64],
    staff_height: f64,
    sp: f64,
    config: &LayoutConfig,
    end_kind: impl FnOnce(&MeasureLayout) -> BarlineKind,
) {
    let Some(top_layouts) = all_sys_layouts.first() else {
        return;
    };
    let connect_gaps = |dl: &mut DisplayList, x: f64, kind: &BarlineKind, tag: &str| {
        for pair in staff_y_offsets.windows(2) {
            render_tagged_barline_connector(
                dl,
                BarlineGap {
                    x,
                    y_top: pair[0] + staff_height,
                    y_bottom: pair[1],
                },
                sp,
                config,
                kind,
                tag,
            );
        }
    };
    for (mi, ml) in top_layouts.iter().enumerate() {
        if defers_repeat_start(&ml.resolved, ml.is_first_on_system)
            && ml.multimeasure_rest_count.is_none()
        {
            connect_gaps(
                dl,
                render_measure::deferred_repeat_start_x(ml, sp),
                &BarlineKind::RepeatStart,
                &element_id::barline(ml.resolved.index),
            );
        }
        if mi > 0 {
            connect_gaps(
                dl,
                ml.x,
                &measure_start_barline_kind(&ml.resolved),
                &element_id::barline(ml.resolved.index),
            );
        }
    }

    if let Some(last_ml) = top_layouts.last() {
        let end_x = last_ml.x + last_ml.width;
        let barline_kind = end_kind(last_ml);
        for (layouts, &staff_y) in all_sys_layouts.iter().zip(staff_y_offsets) {
            if let Some(last) = layouts.last() {
                courtesy_signatures::render_system_end_courtesy(
                    dl,
                    &last.resolved,
                    end_x,
                    staff_y,
                    sp,
                    config,
                );
            }
        }

        let barline_tag = element_id::barline(trailing_barline_index(last_ml));
        let cmd_idx = dl.commands.len();
        for &staff_y in staff_y_offsets {
            render_barline(dl, end_x, staff_y, staff_height, sp, config, &barline_kind);
        }
        for ci in cmd_idx..dl.commands.len() {
            dl.tag_command(ci, barline_tag.clone());
        }
        connect_gaps(dl, end_x, &barline_kind, &barline_tag);

        let barline_w = config.barline_width * sp;
        dl.push_element_bbox_with_shape(ElementBBox {
            element_id: barline_tag,
            bbox: BoundingBox::new(
                end_x - barline_w * 0.5,
                staff_y_offsets[0],
                barline_w.max(1.0 * sp),
                staff_height,
            ),
        });
    }

    render_repeat_counts(dl, top_layouts, staff_y_offsets[0], sp);
}
