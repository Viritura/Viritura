use super::part_score_name::PartNameFrame;
use crate::layout::config::LayoutConfig;
use crate::layout::text_styles::{text_width, TextRole, TextStyle};
use crate::model::score::ScoreMetadata;
use crate::render::{text_fonts, DisplayList, RenderCommand, TextAlign, TextBaseline};

const GAP_SP: f64 = 0.5;

#[derive(Clone, Copy)]
struct HeaderBounds {
    left: f64,
    right: f64,
    top: f64,
    bottom: f64,
}

#[derive(Default)]
pub(crate) struct FirstPageHeader {
    commands: Vec<RenderCommand>,
    height: f64,
}

impl FirstPageHeader {
    pub(crate) fn new(
        metadata: Option<&ScoreMetadata>,
        part_name: Option<&str>,
        config: &LayoutConfig,
    ) -> Self {
        let Some(width) = config.page_width else {
            return Self::default();
        };
        let sp = config.sp;
        let left = config.page_margin_left * sp;
        let right = width - config.page_margin_right * sp;
        let top = config.page_margin_top * sp;
        let gap = GAP_SP * sp;
        let mut header = Self::default();
        let mut placed = Vec::new();

        if let Some(name) = part_name {
            let frame = PartNameFrame::new(name, config, width);
            placed.push(HeaderBounds {
                left,
                right: left + frame.width(),
                top,
                bottom: top + frame.height(),
            });
            header.commands.extend(frame.commands());
        }

        if let Some(meta) = metadata {
            let mut add_column = |entries: &[(Option<&str>, TextRole)], x: f64| {
                let mut next_top = top;
                for &(text, role) in entries {
                    let Some(text) = text else { continue };
                    let style = config.text_styles.resolve(role);
                    let align = match role {
                        TextRole::Lyricist => TextAlign::Left,
                        TextRole::Composer | TextRole::Arranger => TextAlign::Right,
                        _ => style.align.into(),
                    };
                    let available = match align {
                        TextAlign::Left => right - x,
                        TextAlign::Center => 2.0 * (x - left).min(right - x),
                        TextAlign::Right => x - left,
                    };
                    let font = style.font_string();
                    let size = fit_text_size(text, style, &font, &align, sp, available);
                    for line in text.split('\n') {
                        let width = measured_width(line, size, style, &font, &align);
                        let start = match align {
                            TextAlign::Left => x,
                            TextAlign::Center => x - width / 2.0,
                            TextAlign::Right => x - width,
                        };
                        let mut row = HeaderBounds {
                            left: start,
                            right: start + width,
                            top: next_top,
                            bottom: next_top + size * 1.25,
                        };
                        // Keep the part label at the top. Move conflicting title or
                        // credit lines below earlier material without shrinking them
                        // to squeeze into side-by-side columns.
                        while let Some(obstacle) = placed.iter().find(|other| {
                            row.left < other.right + gap
                                && other.left < row.right + gap
                                && row.top < other.bottom + gap
                                && other.top < row.bottom + gap
                        }) {
                            row.top = obstacle.bottom + gap;
                            row.bottom = row.top + size * 1.25;
                        }
                        header.commands.push(RenderCommand::DrawText {
                            x,
                            y: row.top + size,
                            text: line.to_string(),
                            font: font.clone(),
                            size,
                            color: style.color.clone(),
                            align: align.clone(),
                            baseline: TextBaseline::Alphabetic,
                        });
                        next_top = row.bottom + gap;
                        placed.push(row);
                    }
                }
            };
            add_column(
                &[
                    (meta.title.as_deref(), TextRole::Title),
                    (meta.subtitle.as_deref(), TextRole::Subtitle),
                ],
                width / 2.0,
            );
            add_column(&[(meta.lyricist.as_deref(), TextRole::Lyricist)], left);
            add_column(
                &[
                    (meta.composer.as_deref(), TextRole::Composer),
                    (meta.arranger.as_deref(), TextRole::Arranger),
                ],
                right,
            );
        }
        if let Some(bottom) = placed.iter().map(|row| row.bottom).reduce(f64::max) {
            header.height = bottom - top + 2.0 * sp;
        }
        header
    }

    pub(crate) fn height(&self) -> f64 {
        self.height
    }

    pub(crate) fn render(self, dl: &mut DisplayList) {
        dl.extend_page_furniture(self.commands);
    }
}

fn measured_width(text: &str, size: f64, style: &TextStyle, font: &str, align: &TextAlign) -> f64 {
    let advance = text_width(text, size, style.family, style.bold);
    if let Some(ink) = text_fonts::ink_bounds(text, font, size, align) {
        let reach = match align {
            TextAlign::Left => ink.x + ink.width,
            TextAlign::Center => 2.0 * (-ink.x).max(ink.x + ink.width),
            TextAlign::Right => -ink.x,
        };
        advance.max(reach)
    } else {
        // Generic renderer fonts can differ from the engine's advance tables.
        1.05 * advance
    }
}

pub(super) fn fit_text_size(
    text: &str,
    style: &TextStyle,
    font: &str,
    align: &TextAlign,
    sp: f64,
    available: f64,
) -> f64 {
    let size = style.size_px(sp);
    let widest = text
        .split('\n')
        .map(|line| measured_width(line, size, style, font, align))
        .fold(0.0, f64::max);
    if widest > available.max(0.0) {
        size * (available.max(0.0) / widest)
    } else {
        size
    }
}
