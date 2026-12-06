use super::super::config::LayoutConfig;
use super::super::full_score::{FlatStaff, GroupRange};
use crate::layout::staff_brace::brace_geometry;
use crate::layout::system_bracket::{render_bracket, NESTED_BRACKET_STEP_SP};
use crate::layout::tablature::StaffExtent;
use crate::layout::text_styles::{TextRole, TextStyle};
use crate::model::InstrumentNameDisplayPolicy;
use crate::render::smufl::smufl;
use crate::render::{DisplayList, RenderCommand, TextAlign, TextBaseline};

pub(super) fn staves_share_group(gap_index: usize, groups: &[GroupRange]) -> bool {
    groups.is_empty()
        || groups
            .iter()
            .any(|group| group.first_staff <= gap_index && group.last_staff > gap_index)
}

/// Render staff-group symbols and labels in the system margin.
#[allow(clippy::too_many_arguments)] // rendering boundary: geometry and label policy are independent inputs
pub(super) fn render_group_brackets_and_braces(
    dl: &mut DisplayList,
    staves: &[FlatStaff],
    groups: &[GroupRange],
    staff_y_offsets: &[f64],
    staff_extents: &[StaffExtent],
    margin_left: f64,
    label_x: f64,
    staff_height: f64,
    sp: f64,
    config: &LayoutConfig,
    is_first_system: bool,
    policy: Option<InstrumentNameDisplayPolicy>,
) {
    let last_line = |staff: usize| {
        staff_extents
            .get(staff)
            .map_or(staff_y_offsets[staff] + staff_height, |extent| {
                extent.last_line
            })
    };
    let paired_tab = |staff: usize| staff_extents.get(staff).is_some_and(|e| e.paired_tab);
    crate::layout::tablature::render_pair_brackets(
        dl,
        staff_y_offsets,
        staff_extents,
        margin_left,
        config,
    );
    let style = config.text_styles.resolve(TextRole::StaffLabel);
    let (_, label_offsets) = super::instrument_labels::label_column_layout(
        staves,
        groups,
        is_first_system,
        policy,
        sp,
        style,
    );
    for (index, group) in groups.iter().enumerate() {
        if group.first_staff >= staff_y_offsets.len() || group.last_staff >= staff_y_offsets.len() {
            continue;
        }
        let top_y = staff_y_offsets[group.first_staff];
        let bottom_y = last_line(group.last_staff);

        if is_rendered_group(group, staff_y_offsets.len()) {
            match group.symbol.as_str() {
                "square" => {
                    // Standard engraving practice: a sub-bracket sits outside the
                    // enclosing bracket, and its hooks reach the system line.
                    let base_x = if group.depth == 0 {
                        margin_left - 0.7 * sp
                    } else {
                        margin_left - (0.85 + 0.25 * group.depth as f64) * sp
                    };
                    let contains_tab =
                        usize::from((group.first_staff..=group.last_staff).any(&paired_tab));
                    let bracket_x = base_x - contains_tab as f64 * NESTED_BRACKET_STEP_SP * sp;
                    let hook_thickness = config.staff_line_width * sp;
                    dl.push(RenderCommand::DrawRect {
                        x: bracket_x,
                        y: top_y,
                        w: smufl::SUB_BRACKET_THICKNESS * sp,
                        h: bottom_y - top_y,
                        color: "#000000".into(),
                    });
                    for y in [top_y, bottom_y] {
                        dl.push(RenderCommand::DrawRect {
                            x: bracket_x,
                            y: y - hook_thickness * 0.5,
                            w: margin_left - bracket_x,
                            h: hook_thickness,
                            color: "#000000".into(),
                        });
                    }
                }
                "bracket" => {
                    // Standard engraving practice: nested brackets keep the
                    // innermost bracket beside the staff and step enclosing
                    // brackets outward.
                    let tab_level =
                        usize::from((group.first_staff..=group.last_staff).any(&paired_tab));
                    let levels =
                        nested_bracket_levels(group, groups, staff_y_offsets.len()) + tab_level;
                    let bracket_x =
                        margin_left - (0.7 + levels as f64 * NESTED_BRACKET_STEP_SP) * sp;
                    render_bracket(dl, bracket_x, top_y, bottom_y, sp);
                }
                "brace" => {
                    let staff_count = group.last_staff - group.first_staff + 1;
                    let brace = brace_geometry(bottom_y - top_y, staff_count, sp);
                    dl.push(RenderCommand::DrawStretchedGlyph {
                        x: margin_left - brace.width - 0.3 * sp,
                        y: bottom_y,
                        codepoint: brace.codepoint,
                        size: brace.size,
                        scale_x: brace.scale_x,
                        color: "#000000".into(),
                        font: "Bravura".into(),
                    });
                }
                _ => {}
            }
        }

        if let Some(label) =
            super::instrument_labels::group_label_text(group, staves, is_first_system, policy)
        {
            render_group_label(
                dl,
                label,
                (top_y, bottom_y),
                label_x - label_offsets[index],
                sp,
                style,
                group.source_parts.len() > 1,
            );
        }
    }
}

/// A secondary bracket spanning one staff carries no grouping information, so
/// standard engraving practice omits it.
fn is_rendered_group(group: &GroupRange, staff_count: usize) -> bool {
    group.first_staff < staff_count
        && group.last_staff < staff_count
        && !(group.depth > 0
            && group.first_staff == group.last_staff
            && matches!(group.symbol.as_str(), "bracket" | "square"))
}

/// Count the distinct nesting levels of full brackets drawn inside `outer`.
fn nested_bracket_levels(outer: &GroupRange, groups: &[GroupRange], staff_count: usize) -> usize {
    let mut depths: Vec<usize> = groups
        .iter()
        .filter(|inner| {
            inner.symbol == "bracket"
                && inner.depth > outer.depth
                && inner.first_staff >= outer.first_staff
                && inner.last_staff <= outer.last_staff
                && is_rendered_group(inner, staff_count)
        })
        .map(|inner| inner.depth)
        .collect();
    depths.sort_unstable();
    depths.dedup();
    depths.len()
}

fn render_group_label(
    dl: &mut DisplayList,
    label: &str,
    (top_y, bottom_y): (f64, f64),
    label_x: f64,
    sp: f64,
    style: &TextStyle,
    vertical: bool,
) {
    let font_size = style.size_px(sp);
    let baseline_y = (top_y + bottom_y) * 0.5
        + crate::layout::text_styles::cap_center_offset_from_baseline(style.family, font_size);
    let lines = super::instrument_labels::build_label_lines(label);
    let line_height = font_size * 1.15;
    for (index, line) in lines.iter().enumerate() {
        if vertical {
            dl.push(RenderCommand::DrawRotatedText {
                x: label_x
                    - (lines.len() - 1 - index) as f64 * line_height
                    - crate::layout::text_styles::cap_center_offset_from_baseline(
                        style.family,
                        font_size,
                    ),
                y: (top_y + bottom_y) * 0.5,
                text: line.clone(),
                font: style.font_string(),
                size: font_size,
                color: style.color.clone(),
                align: TextAlign::Center,
                baseline: TextBaseline::Alphabetic,
                rotation: -std::f64::consts::FRAC_PI_2,
            });
        } else {
            dl.push(RenderCommand::DrawText {
                x: label_x,
                y: baseline_y + (index as f64 - (lines.len() as f64 - 1.0) * 0.5) * line_height,
                text: line.clone(),
                font: style.font_string(),
                size: font_size,
                color: style.color.clone(),
                align: TextAlign::Right,
                baseline: TextBaseline::Alphabetic,
            });
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn group(first_staff: usize, last_staff: usize, symbol: &str, depth: usize) -> GroupRange {
        GroupRange {
            first_staff,
            last_staff,
            symbol: symbol.into(),
            label: None,
            short_label: None,
            resolved_full_label: None,
            resolved_short_label: None,
            label_components: Vec::new(),
            depth,
            source_parts: Vec::new(),
            show_group_name: false,
        }
    }

    fn render(groups: &[GroupRange], staff_y_offsets: &[f64]) -> DisplayList {
        render_with_extents(groups, staff_y_offsets, &[])
    }

    fn render_with_extents(
        groups: &[GroupRange],
        staff_y_offsets: &[f64],
        staff_extents: &[StaffExtent],
    ) -> DisplayList {
        let mut dl = DisplayList::new(100.0, 100.0);
        render_group_brackets_and_braces(
            &mut dl,
            &[],
            groups,
            staff_y_offsets,
            staff_extents,
            20.0,
            20.0 - 2.8,
            4.0,
            1.0,
            &LayoutConfig::default(),
            true,
            None,
        );
        dl
    }

    #[test]
    fn square_bracket_draws_thin_vertical_with_hooks_to_system_line() {
        let config = LayoutConfig::default();
        let dl = render(&[group(0, 1, "square", 0)], &[10.0, 50.0]);
        assert_eq!(dl.commands.len(), 3);
        assert!(matches!(
            &dl.commands[0],
            RenderCommand::DrawRect { x, w, h, .. }
                if (*x - 19.3).abs() < 0.001
                    && (*w - smufl::SUB_BRACKET_THICKNESS).abs() < 0.001
                    && (*h - 44.0).abs() < 0.001
        ));
        assert!(dl.commands[1..].iter().all(|command| matches!(
            command,
            RenderCommand::DrawRect { w, h, .. }
                if (*w - 0.7).abs() < 0.001 && (*h - config.staff_line_width).abs() < 0.001
        )));
    }

    #[test]
    fn nested_bracket_draws_full_bracket_and_steps_enclosing_bracket_outward() {
        let dl = render(
            &[group(0, 1, "bracket", 1), group(0, 2, "bracket", 0)],
            &[10.0, 30.0, 50.0],
        );
        let bracket_tops: Vec<f64> = dl
            .commands
            .iter()
            .filter_map(|command| match command {
                RenderCommand::DrawGlyph { x, codepoint, .. }
                    if *codepoint == smufl::BRACKET_TOP =>
                {
                    Some(*x)
                }
                _ => None,
            })
            .collect();
        assert_eq!(bracket_tops.len(), 2);
        assert!((bracket_tops[0] - 19.3).abs() < 0.001);
        assert!((bracket_tops[1] - (19.3 - NESTED_BRACKET_STEP_SP)).abs() < 0.001);
    }

    #[test]
    fn square_group_outside_a_paired_tab_bracket_shifts_outward() {
        let extents = [
            StaffExtent {
                last_line: 20.0,
                paired_tab: true,
            },
            StaffExtent {
                last_line: 60.0,
                paired_tab: false,
            },
        ];
        let dl = render_with_extents(&[group(0, 1, "square", 0)], &[10.0, 50.0], &extents);
        assert!(dl.commands.iter().any(|command| matches!(
            command,
            RenderCommand::DrawRect { x, w, .. }
                if (*x - (19.3 - NESTED_BRACKET_STEP_SP)).abs() < 0.001
                    && (*w - smufl::SUB_BRACKET_THICKNESS).abs() < 0.001
        )));
    }

    #[test]
    fn nested_square_keeps_the_enclosing_bracket_next_to_the_staff() {
        let dl = render(
            &[group(0, 1, "square", 1), group(0, 2, "bracket", 0)],
            &[10.0, 30.0, 50.0],
        );
        assert!(matches!(
            &dl.commands[0],
            RenderCommand::DrawRect { x, w, .. }
                if (*x - 18.9).abs() < 0.001
                    && (*w - smufl::SUB_BRACKET_THICKNESS).abs() < 0.001
        ));
        let bracket_tops: Vec<f64> = dl
            .commands
            .iter()
            .filter_map(|command| match command {
                RenderCommand::DrawGlyph { x, codepoint, .. }
                    if *codepoint == smufl::BRACKET_TOP =>
                {
                    Some(*x)
                }
                _ => None,
            })
            .collect();
        assert_eq!(bracket_tops.len(), 1);
        assert!((bracket_tops[0] - 19.3).abs() < 0.001);
    }

    #[test]
    fn single_staff_secondary_brackets_are_omitted() {
        let dl = render(
            &[group(0, 0, "square", 1), group(1, 1, "bracket", 1)],
            &[10.0, 30.0],
        );
        assert!(dl.commands.is_empty());
    }
}
