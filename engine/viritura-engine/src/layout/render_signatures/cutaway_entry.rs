use super::*;
use crate::layout::measure::KEY_TO_TIME_GAP_SP;
use crate::layout::render_barlines::{
    barline_left_extent, measure_start_barline_kind, SIGNATURE_BARLINE_CLEARANCE_SP,
};
use crate::layout::time_signatures;

pub(crate) struct CutawayEntryPrefix {
    pub left: f64,
    pub key_x: f64,
    pub time_x: f64,
}

pub(crate) fn cutaway_entry_prefix(
    ml: &MeasureLayout,
    sp: f64,
    config: &LayoutConfig,
) -> Option<CutawayEntryPrefix> {
    let rm = &ml.resolved;
    if !rm.cutaway_entry || rm.index == 0 || ml.is_first_on_system {
        return None;
    }
    let clef = rm.part.start_clef();
    let clef_width = clef.map_or(0.0, |pc| clef_prefix_advance_sp(&pc.clef) * sp);
    let key_width = if staff_has_key_signature(rm) {
        key_signature_layout(
            0.0,
            0.0,
            sp,
            &rm.active_key,
            &rm.part.first_clef_or_treble(),
            None,
        )
        .advance
    } else {
        0.0
    };
    let time = rm.displayed_time_signature();
    let settings = config.time_signature_settings;
    let staff_override = time_signatures::staff_grouping_override(&rm.part);
    let time_width = time.map_or(0.0, |ts| {
        time_signatures::prefix_reserve(settings, ts, sp, staff_override)
    });
    let key_time_gap = if key_width > 0.0 && time.is_some() {
        KEY_TO_TIME_GAP_SP * sp
    } else {
        0.0
    };
    let right = ml.x
        - barline_left_extent(&measure_start_barline_kind(rm), config, sp)
        - SIGNATURE_BARLINE_CLEARANCE_SP * sp;
    let left = right - clef_width - key_width - key_time_gap - time_width;
    Some(CutawayEntryPrefix {
        left,
        key_x: left + clef_width,
        time_x: right - time_width,
    })
}

/// Entry signatures occupy the empty span before the barline, not the shared
/// rhythmic prefix. Extend only this staff beneath the full-size signatures.
pub(crate) fn render_entry_signatures(
    dl: &mut DisplayList,
    ml: &MeasureLayout,
    staff_y: f64,
    sp: f64,
    config: &LayoutConfig,
) {
    let Some(prefix) = cutaway_entry_prefix(ml, sp, config) else {
        return;
    };
    let rm = &ml.resolved;
    crate::layout::staff_lines::render_staff_line_run(
        dl,
        prefix.left,
        ml.x,
        staff_y,
        rm.active_staff_lines,
        sp,
        config.staff_line_width * sp,
    );
    if let Some(pc) = rm.part.start_clef() {
        let start = dl.commands.len();
        render_clef(dl, prefix.left + 0.5 * sp, staff_y, sp, &pc.clef);
        for index in start..dl.commands.len() {
            dl.tag_command(index, element_id::clef(ml.part_index, rm.index));
        }
    }
    if key_signature_is_rendered(ml) {
        render_tagged_key_signature(dl, prefix.key_x, staff_y, sp, ml, None);
    }
    if let Some(ts) = rm.displayed_time_signature().filter(|_| {
        config.time_signature_settings.distribution
            == crate::model::time::TimeSignatureDistribution::PerStaff
    }) {
        let settings = config.time_signature_settings;
        let staff_override = time_signatures::staff_grouping_override(&rm.part);
        let start = dl.commands.len();
        render_time_signature(
            dl,
            prefix.time_x + time_signatures::left_bearing(settings, sp),
            staff_y,
            sp,
            ts,
            settings,
            staff_override,
        );
        for index in start..dl.commands.len() {
            dl.tag_command(index, element_id::time_sig(rm.index));
        }
    }
}
