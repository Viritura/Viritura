use super::{
    build_label_lines, group_label_text, label_gutter_extent, label_text, staff_uses_group_label,
};
use crate::layout::full_score::{FlatStaff, GroupRange};
use crate::layout::text_styles::TextStyle;
use crate::model::InstrumentNameDisplayPolicy;

pub(in crate::layout::mnx_layout) struct GroupLabel<'a> {
    pub text: &'a str,
    pub offset: f64,
    pub vertical: bool,
    extent: f64,
}

/// Standard engraving practice: a shared name occupies the staff-name column;
/// a name above visible descendant names occupies an enclosing column.
pub(in crate::layout::mnx_layout) fn label_column_layout<'a>(
    staves: &'a [FlatStaff],
    groups: &'a [GroupRange],
    is_first_system: bool,
    policy: Option<InstrumentNameDisplayPolicy>,
    sp: f64,
    style: &TextStyle,
) -> (f64, Vec<Option<GroupLabel<'a>>>) {
    let staff_extents: Vec<_> = staves
        .iter()
        .enumerate()
        .map(|(index, staff)| {
            if staff_uses_group_label(index, staves, groups, is_first_system, policy) {
                return None;
            }
            label_text(staff, is_first_system, policy)
                .filter(|label| !label.trim().is_empty())
                .map(|label| label_gutter_extent(label, &staff.condensed_numbers, sp, style))
        })
        .collect();
    let staff_width = staff_extents.iter().flatten().copied().fold(0.0, f64::max);
    let gap = 0.5 * sp;
    let mut labels: Vec<Option<GroupLabel<'a>>> = Vec::with_capacity(groups.len());
    let mut extent = staff_width;
    // Flattening visits children before parents, including groups with identical staff ranges.
    for (index, group) in groups.iter().enumerate() {
        let has_staff_labels = staff_extents
            .get(group.first_staff..=group.last_staff)
            .is_some_and(|members| members.iter().any(Option::is_some));
        let child_extent = groups[..index]
            .iter()
            .zip(&labels)
            .filter(|(inner, _)| {
                inner.first_staff >= group.first_staff && inner.last_staff <= group.last_staff
            })
            .filter_map(|(_, label)| label.as_ref().map(|label| label.extent))
            .reduce(f64::max);
        let has_descendant_labels = has_staff_labels || child_extent.is_some();
        let section = group.source_parts.len() > 1;
        let hidden = section
            && (group.show_group_name == Some(false)
                || (group.show_group_name.is_none()
                    && (has_descendant_labels
                        || policy == Some(InstrumentNameDisplayPolicy::Hidden))));
        let label = group_label_text(group, staves, is_first_system, policy)
            .filter(|text| !hidden && !text.trim().is_empty())
            .map(|text| {
                let offset = if has_staff_labels {
                    staff_width + gap
                } else {
                    0.0
                };
                let offset = child_extent.map_or(offset, |end| offset.max(end + gap));
                let vertical = section && has_descendant_labels;
                let width = if vertical {
                    build_label_lines(text).len() as f64 * style.size_px(sp) * 1.15
                } else {
                    label_gutter_extent(text, &[], sp, style)
                };
                GroupLabel {
                    text,
                    offset,
                    vertical,
                    extent: offset + width,
                }
            });
        if let Some(label) = &label {
            extent = extent.max(label.extent);
        }
        labels.push(label);
    }
    (extent, labels)
}
