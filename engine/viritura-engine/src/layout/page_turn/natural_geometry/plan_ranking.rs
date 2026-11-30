use super::*;

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub(super) struct PlanRank {
    pub(super) turn: (usize, usize),
    pub(super) weak_title: bool,
    pub(super) sparse_pages: usize,
    pub(super) physical_pages: usize,
}

pub(super) fn pagination_turn_rank(
    plan: &NaturalPartPlan,
    visible_indices: &[usize],
    total_measures: usize,
    windows: &[TurnWindow],
) -> (usize, usize) {
    let mut bad_turns = 0;
    let mut non_comfortable_turns = 0;
    for boundary in plan.page_boundaries() {
        if boundary.blank_before
            || is_physical_turn(boundary.physical_page % 2, plan.first_page_recto)
        {
            let visible_end = plan.visible_end(boundary.next_start);
            let window =
                boundary_after_visible_position(visible_indices, total_measures, visible_end)
                    .and_then(|boundary| window_at_boundary(windows, Some(boundary)));
            let (bad, non_comfortable) = turn_grade(window, visible_indices, visible_end);
            bad_turns += bad;
            non_comfortable_turns += non_comfortable;
        }
    }
    (bad_turns, non_comfortable_turns)
}

/// Grade one physical turn after visible position `visible_end` as
/// `(bad, non_comfortable)` counts. A printed multimeasure rest of four or
/// more bars makes a turn playable regardless of the tempo estimate, but only
/// the timing itself can make it comfortable.
pub(super) fn turn_grade(
    window: Option<&TurnWindow>,
    visible_indices: &[usize],
    visible_end: usize,
) -> (usize, usize) {
    let engraving_rest_turn =
        collapsed_measure_range_len(visible_indices, visible_end).is_some_and(|length| length >= 4);
    let blocked = |window: &TurnWindow| window.structural || window.fermata_blocked;
    let bad = window.is_none_or(|window| {
        blocked(window)
            || (!engraving_rest_turn
                && matches!(window.quality, TurnQuality::Tight | TurnQuality::Impossible))
    });
    let non_comfortable = window.is_none_or(|window| {
        blocked(window) || !matches!(window.quality, TurnQuality::Comfortable)
    });
    (usize::from(bad), usize::from(non_comfortable))
}

pub(super) fn title_page_lacks_strong_turn(
    plan: &NaturalPartPlan,
    visible_indices: &[usize],
) -> bool {
    if !plan.title_page {
        return false;
    }

    for boundary in plan.page_boundaries() {
        let next_start = boundary.next_start;
        if is_physical_turn(boundary.physical_page % 2, plan.first_page_recto) {
            let visible_end = plan.visible_end(next_start);
            let system_start = visible_end.saturating_sub(plan.systems[next_start - 1].len());
            let outgoing_system_has_strong_rest = visible_end < visible_indices.len()
                && visible_indices[system_start..=visible_end]
                    .windows(2)
                    .any(|pair| pair[1] >= pair[0] + 6);
            if outgoing_system_has_strong_rest {
                return false;
            }
        }
    }
    true
}

pub(super) fn pagination_sparse_page_count(
    plan: &NaturalPartPlan,
    system_heights: &[f64],
    system_gaps: &[f64],
    geometry: &PageGeometry,
    config: &PageTurnConfig,
) -> usize {
    plan.page_starts
        .iter()
        .enumerate()
        .take(plan.page_starts.len().saturating_sub(1))
        .filter(|(page, &start)| {
            let end = plan
                .page_starts
                .get(page + 1)
                .copied()
                .unwrap_or(system_heights.len());
            let capacity = page_capacity(start, plan.title_page, geometry);
            page_content_height(
                system_heights,
                system_gaps,
                start,
                end,
                geometry.inter_system_spacing,
            ) / capacity
                < config.vertical_justify_threshold
        })
        .count()
}
