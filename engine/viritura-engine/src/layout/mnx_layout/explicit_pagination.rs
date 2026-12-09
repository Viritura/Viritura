//! Pagination for authored MNX pages and systems.

use super::super::config::LayoutConfig;
use super::super::full_score::{FlatStaff, GroupRange};
use super::super::page::{
    compute_page_breaks_with_extras, compute_system_y_positions_with_spacing_policy,
    title_block_height,
};
use super::explicit_system_sizing::{fit_explicit_staff_spacing, ExplicitSystemSize};
use crate::model::Score;
use crate::render::PageLayout;

pub(super) struct ExplicitPagination {
    pub(super) page_w: f64,
    pub(super) total_height: f64,
    pub(super) pages: Vec<PageLayout>,
    pub(super) system_y_positions: Vec<f64>,
    pub(super) justified_gaps: Vec<f64>,
    pub(super) intra_clearances: Vec<f64>,
}

/// Compute heights, page breaks, system Y positions, and total document height.
#[allow(clippy::too_many_arguments)] // Authored pagination consumes the complete page/system geometry input tuple.
pub(super) fn paginate_explicit_pages(
    score: &Score,
    config: &LayoutConfig,
    sp: f64,
    staff_height: f64,
    margin_top: f64,
    margin_left: f64,
    base_margin_r_sp: f64,
    inter_group_gap: f64,
    inter_staff_gap: f64,
    inter_system_gap: f64,
    system_measure_ranges: &[(usize, usize)],
    system_flat_staves: &[(Vec<FlatStaff>, Vec<GroupRange>)],
    system_sizes: &[ExplicitSystemSize],
    max_widths: &[f64],
    forced_page_starts: &[usize],
    part_score_name: Option<&str>,
) -> ExplicitPagination {
    let compute_system_height = |staves: &[FlatStaff], groups: &[GroupRange]| -> f64 {
        if staves.is_empty() {
            return staff_height;
        }
        let mut total = staves.len() as f64 * staff_height;
        for index in 1..staves.len() {
            let in_same_group = groups.iter().any(|group| {
                group.first_staff < index && group.last_staff >= index && group.symbol == "brace"
            });
            total += if in_same_group {
                inter_staff_gap
            } else {
                inter_group_gap
            };
        }
        total
    };

    let system_count = system_measure_ranges.len();
    let system_heights: Vec<f64> = system_flat_staves
        .iter()
        .enumerate()
        .map(|(index, (staves, groups))| {
            if config.page_width.is_some() {
                system_sizes[index].height(
                    config.staff_gap(),
                    config.default_intra_staff_clearance * sp,
                )
            } else {
                compute_system_height(staves, groups)
            }
        })
        .collect();
    let page_w = config.page_width.unwrap_or_else(|| {
        let max_total = system_measure_ranges
            .iter()
            .map(|&(start, end)| {
                (start..end)
                    .map(|index| max_widths.get(index).copied().unwrap_or(0.0))
                    .sum::<f64>()
            })
            .fold(0.0_f64, f64::max);
        margin_left + max_total + base_margin_r_sp * sp
    });

    let title_height_px = title_block_height(score.metadata(), config).max(
        super::super::page::part_score_name_height(part_score_name, config),
    );
    let extras: Vec<_> = system_sizes
        .iter()
        .map(|size| (size.above, size.below))
        .collect();
    let pages = compute_page_breaks_with_extras(
        &system_heights,
        config.page_width.map(|_| extras.as_slice()),
        config,
        title_height_px,
        forced_page_starts,
    );
    let staves_per_system: Vec<usize> = system_flat_staves
        .iter()
        .map(|(staves, _)| staves.len())
        .collect();
    let (system_y_positions, justified_gaps, intra_clearances) = if config.page_width.is_some() {
        let stretch_staff_gaps = !system_flat_staves.iter().all(|(staves, groups)| {
            (1..staves.len()).all(|index| {
                super::staff_sources::shares_part(&staves[index - 1], &staves[index])
                    || groups.iter().any(|group| {
                        group.symbol == "brace"
                            && group.first_staff < index
                            && group.last_staff >= index
                    })
            })
        });
        let (mut positions, mut gaps, mut clearances) =
            compute_system_y_positions_with_spacing_policy(
                &staves_per_system,
                staff_height,
                &pages,
                config,
                title_height_px,
                Some(&system_heights),
                Some(&extras),
                None,
                None,
                stretch_staff_gaps,
            );
        fit_explicit_staff_spacing(
            system_sizes,
            &pages,
            config,
            &mut positions,
            &mut gaps,
            &mut clearances,
        );
        (positions, gaps, clearances)
    } else {
        (
            system_heights
                .iter()
                .scan(margin_top, |next_y, height| {
                    let y = *next_y;
                    *next_y += height + inter_system_gap;
                    Some(y)
                })
                .collect(),
            vec![inter_group_gap; system_count],
            vec![config.default_intra_staff_clearance * sp; system_count],
        )
    };

    let total_height = if config.page_width.is_some() {
        pages.last().map_or(0.0, |page| page.y_offset + page.height)
    } else {
        // The explicit Horizon renderer applies a fixed galley translation
        // after rendering. Reserve that top band, one extra sp for glyph/stem
        // extents, and a complete lower margin in the structural canvas.
        margin_top * 4.0
            + 2.0 * sp
            + system_heights.iter().sum::<f64>()
            + system_count.saturating_sub(1) as f64 * inter_system_gap
    };

    ExplicitPagination {
        page_w,
        total_height,
        pages,
        system_y_positions,
        justified_gaps,
        intra_clearances,
    }
}
