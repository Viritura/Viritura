//! System-level connectors for the explicit-pages path.
//!
//! Both things drawn here — the barline connectors between staves and, under
//! the spanning style, one time signature per bracket group — need the
//! staves' settled vertical positions, which is why neither can be drawn by
//! the per-staff content pass.

use super::explicit_system_layouts::PersistentStaffState;
use super::inter_staff_barlines::render_inter_staff_barlines;
use crate::layout::config::LayoutConfig;
use crate::layout::full_score::{FlatStaff, GroupRange};
use crate::layout::time_signatures::spanning;
use crate::layout::types::MeasureLayout;
use crate::model::{Clef, GlobalMeasure, Score};
use crate::render::{DisplayList, RenderCommand};
use std::collections::HashSet;

#[allow(clippy::too_many_arguments)] // Explicit empty-system geometry and persistent state.
pub(super) fn render_empty_system_staff_lines(
    state: &PersistentStaffState,
    dl: &mut DisplayList,
    flat_staves: &[FlatStaff],
    staff_y_offsets: &[f64],
    x: std::ops::Range<f64>,
    config: &LayoutConfig,
    score: &Score,
    before_measure: usize,
) {
    for (staff, &staff_y) in flat_staves.iter().zip(staff_y_offsets) {
        let recolor_start = dl.commands.len();
        super::super::staff_lines::render_staff_line_run(
            dl,
            x.start,
            x.end,
            staff_y,
            state.staff_lines_for(staff, score, before_measure),
            config.sp,
            config.staff_line_width * config.sp,
        );
        if staff.expansion {
            dl.recolor_range(recolor_start, super::instrument_labels::EXPANSION_COLOR);
        }
    }
}

pub(super) fn next_system_clefs<'a>(
    staves: &[FlatStaff],
    score: &'a Score,
    next: usize,
) -> Vec<Option<&'a Clef>> {
    if next >= score.global.measures.len() {
        return vec![None; staves.len()];
    }
    staves
        .iter()
        .map(|staff| {
            let source = staff.sources.first()?;
            score
                .parts
                .get(source.part_index)?
                .measures
                .get(next)?
                .clefs
                .as_ref()?
                .iter()
                .find(|clef| {
                    clef.position.is_none()
                        && clef.staff.unwrap_or(1) == source.staff_number.unwrap_or(1)
                })
                .map(|positioned| &positioned.clef)
        })
        .collect()
}

/// Draw the vertical line that joins a system's staves at its left edge.
/// Standard engraving practice: a single-staff system has no systemic barline.
pub(super) fn render_system_start_barline(
    dl: &mut DisplayList,
    runs: Vec<std::ops::Range<usize>>,
    staff_y_offsets: &[f64],
    staff_extents: &[crate::layout::tablature::StaffExtent],
    staff_height: f64,
    margin_left: f64,
    barline_w: f64,
) {
    if staff_y_offsets.len() < 2 {
        return;
    }
    for run in runs {
        render_start_barline_run(
            dl,
            &staff_y_offsets[run.clone()],
            staff_extents.get(run).unwrap_or_default(),
            staff_height,
            margin_left,
            barline_w,
        );
    }
}

fn render_start_barline_run(
    dl: &mut DisplayList,
    staff_y_offsets: &[f64],
    staff_extents: &[crate::layout::tablature::StaffExtent],
    staff_height: f64,
    margin_left: f64,
    barline_w: f64,
) {
    let Some(&system_top) = staff_y_offsets.first() else {
        return;
    };
    let system_bottom = staff_extents.last().map_or(
        staff_y_offsets.last().copied().unwrap_or(system_top) + staff_height,
        |extent| extent.last_line,
    );
    dl.push(RenderCommand::DrawLine {
        x1: margin_left,
        y1: system_top,
        x2: margin_left,
        y2: system_bottom,
        width: barline_w * 1.5,
        color: "#000000".into(),
    });
}

/// Where a system sits within its score, plus the geometry its connectors are
/// measured against.
pub(super) struct SystemConnectorPlacement<'a> {
    pub sys_idx: usize,
    pub system_count: usize,
    pub staff_height: f64,
    pub sp: f64,
    pub globals: &'a [GlobalMeasure],
}

/// Draw one system's connectors: inter-staff barlines, then group meters.
pub(super) fn render_system_connectors(
    dl: &mut DisplayList,
    config: &LayoutConfig,
    all_staff_layouts: &[Vec<MeasureLayout>],
    group_ranges: &[GroupRange],
    staff_y_offsets: &[f64],
    clef_change_measures: &HashSet<usize>,
    placement: SystemConnectorPlacement<'_>,
) {
    if !all_staff_layouts.is_empty() {
        render_inter_staff_barlines(
            dl,
            all_staff_layouts,
            staff_y_offsets,
            group_ranges,
            placement.staff_height,
            placement.sp,
            config,
            placement.globals,
            placement.sys_idx == placement.system_count - 1,
            clef_change_measures,
            false,
        );
    }

    spanning::render_system_group_meters(
        dl,
        all_staff_layouts,
        group_ranges,
        staff_y_offsets,
        config,
    );
}
