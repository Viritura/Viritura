//! Required-instrument headers and their framed first-page geometry.

use super::first_page_header::fit_text_size;
use super::{
    augment_part_score_name, build_display_name, resolve_part_display_names,
    resolve_required_part_display_names,
};
use crate::layout::config::LayoutConfig;
use crate::layout::text_styles::{text_width, TextRole};
use crate::model::{
    layout::{PageSetupRole, ScoreDefinition},
    Score,
};
use crate::render::{DisplayList, RenderCommand, TextAlign, TextBaseline};

/// Stored automatic score names may name only a player's first instrument.
/// Recognize it, but keep explicitly renamed scores verbatim. A part score
/// showing exactly one performer's parts belongs to one player.
pub(crate) fn resolve_part_score_name(
    score: &ScoreDefinition,
    model: &Score,
    shown: &[usize],
) -> Option<String> {
    let parts = &model.parts;
    if shown.is_empty()
        || match score.page_setup_role {
            Some(PageSetupRole::Score) => true,
            Some(PageSetupRole::Part) => false,
            None => shown.len() >= parts.len(),
        }
    {
        return None;
    }
    let name = score.name.as_deref();
    let required = resolve_required_part_display_names(model);
    let player = shown.first().and_then(|&first| {
        let performer = model.switching_performer(first)?;
        let mut members = performer.parts.clone();
        let mut shown_parts = shown.to_vec();
        members.sort_unstable();
        shown_parts.sort_unstable();
        (members == shown_parts).then(|| performer.parts_in_first_use_order()[0])
    });
    let shown = player.as_ref().map_or(shown, std::slice::from_ref);
    let [index] = shown else {
        return name.map(str::to_string);
    };
    let part = &parts[*index];
    let initial = resolve_part_display_names(parts);
    let initial = &initial[*index];
    let number = if let Some(name) = name {
        let (base, authored_number) = name.rsplit_once(' ').map_or((name, None), |(base, last)| {
            last.parse::<usize>()
                .ok()
                .filter(|number| *number > 0)
                .map_or((name, None), |number| (base, Some(number)))
        });
        let automatic = name == part.name
            || name == initial.display_name
            || name == required[*index].display_name
            || name == augment_part_score_name(&part.name, parts, shown)
            || base == part.name
            || base == initial.base_name;
        if !automatic {
            return Some(name.to_string());
        }
        if !required[*index].display_name.contains('\n') {
            return Some(augment_part_score_name(name, parts, shown));
        }
        authored_number
            .or(initial.number)
            .or(required[*index].number)
    } else {
        initial.number.or(required[*index].number)
    };
    Some(
        required[*index]
            .base_name
            .split('\n')
            .map(|line| build_display_name(line, None, number))
            .collect::<Vec<_>>()
            .join("\n"),
    )
}

pub(super) struct PartNameFrame<'a> {
    title: &'a str,
    config: &'a LayoutConfig,
    size: f64,
    width: f64,
    pad_x: f64,
}

impl<'a> PartNameFrame<'a> {
    pub(super) fn new(title: &'a str, config: &'a LayoutConfig, page_width: f64) -> Self {
        let sp = config.sp;
        let style = config.text_styles.resolve(TextRole::StaffLabel);
        let available = page_width - (config.page_margin_left + config.page_margin_right) * sp;
        let padding = (1.2 * sp).min(available.max(0.0) / 2.0);
        let size = fit_text_size(
            title,
            style,
            &style.font_string(),
            &TextAlign::Left,
            sp,
            available - padding,
        );
        let width = title
            .split('\n')
            .map(|line| text_width(line, size, style.family, style.bold))
            .fold(0.0_f64, f64::max)
            + padding;
        Self {
            title,
            config,
            size,
            width,
            pad_x: padding / 2.0,
        }
    }

    pub(super) fn width(&self) -> f64 {
        self.width
    }

    pub(super) fn height(&self) -> f64 {
        self.size
            + self.title.split('\n').count().saturating_sub(1) as f64 * self.size * 1.2
            + 0.8 * self.config.sp
    }

    pub(super) fn commands(&self) -> impl Iterator<Item = RenderCommand> + '_ {
        let sp = self.config.sp;
        let style = self.config.text_styles.resolve(TextRole::StaffLabel);
        let size = self.size;
        let pad_x = self.pad_x;
        let pad_y = 0.4 * sp;
        let left = self.config.page_margin_left * sp;
        let top = self.config.page_margin_top * sp;
        let text = self
            .title
            .split('\n')
            .enumerate()
            .map(move |(index, line)| RenderCommand::DrawText {
                x: left + pad_x,
                y: top + pad_y + size * 0.78 + index as f64 * size * 1.2,
                text: line.to_string(),
                font: style.font_string(),
                size,
                color: style.color.clone(),
                align: TextAlign::Left,
                baseline: TextBaseline::Alphabetic,
            });
        let right = left + self.width;
        let bottom = top + self.height();
        let frame = [
            (left, top, right, top),
            (left, bottom, right, bottom),
            (left, top, left, bottom),
            (right, top, right, bottom),
        ]
        .into_iter()
        .map(move |(x1, y1, x2, y2)| RenderCommand::DrawLine {
            x1,
            y1,
            x2,
            y2,
            width: 0.1 * sp,
            color: style.color.clone(),
        });
        text.chain(frame)
    }
}

/// Identify the extracted part on a dedicated cover.
pub fn render_part_score_name(
    dl: &mut DisplayList,
    title: &str,
    config: &LayoutConfig,
    width: f64,
) {
    dl.extend_page_furniture(PartNameFrame::new(title, config, width).commands());
}
