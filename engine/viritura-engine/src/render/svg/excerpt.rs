use super::{render_cmd, text_fonts, PageLayout, RenderCommand, SvgExportConfig};
use crate::layout::{layout_svg_excerpt, LayoutConfig};
use crate::model::Score;
use crate::render::display_list::STAFF_LINE_ID;
use crate::render::{classify_element_kind, BoundingBox, DisplayList, ElementKind, TextBaseline};
use serde::{Deserialize, Serialize};
use std::fmt::Write;
use ttf_parser::Face;

const SP: f64 = 10.0;

#[derive(Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
enum Item {
    Music,
    StaffLines,
    Clef,
    KeySignature,
    TimeSignature,
    Barlines,
}

#[derive(Deserialize)]
#[serde(default)]
pub struct SvgExcerptOptions {
    include: Vec<Item>,
    padding: f64,
}

impl Default for SvgExcerptOptions {
    fn default() -> Self {
        Self {
            include: vec![Item::Music],
            padding: 0.25,
        }
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SvgExcerpt {
    pub svg: String,
    pub view_box: BoundingBox,
}

/// Render a reconciled, single-staff score as transparent, cropped notation.
/// The SVG and view box use staff spaces, with the top staff line at y=0.
pub fn display_score_as_svg_excerpt(
    score: &Score,
    bravura_data: &[u8],
    text_data: &[u8],
    options: &SvgExcerptOptions,
) -> Result<SvgExcerpt, String> {
    if score.parts.len() != 1 || score.parts[0].staves != 1 {
        return Err("SVG excerpts require exactly one part with one staff".into());
    }
    let padding = options.padding * SP;
    if !padding.is_finite() || padding < 0.0 {
        return Err("SVG excerpt padding must be finite and non-negative".into());
    }
    let layout = layout_svg_excerpt(
        score,
        &LayoutConfig {
            sp: SP,
            page_width: None,
            ..LayoutConfig::default()
        },
    );
    let first = layout
        .measure_bounds
        .first()
        .ok_or("SVG excerpt has no measures")?;
    if layout
        .measure_bounds
        .iter()
        .any(|m| m.system_index != first.system_index || m.staff_index != first.staff_index)
    {
        return Err("SVG excerpts require a single system and staff".into());
    }
    let bravura =
        Face::parse(bravura_data, 0).map_err(|e| format!("Invalid Bravura font: {e:?}"))?;
    let text = Face::parse(text_data, 0).map_err(|e| format!("Invalid text font: {e:?}"))?;
    let bundled_text = text_fonts::is_bundled_regular(text_data);
    let SelectedInk { bounds, commands } = collect_ink(&layout, &bravura, &options.include)?;
    let left = bounds.x - padding;
    // Outward rounding also covers the SVG writer's sub-spatium coordinate rounding.
    let edge = |value: f64| (value / SP * 1000.0).ceil() / 1000.0 + 0.001;
    let top = -edge(first.y - bounds.y + padding);
    let bottom = edge(bounds.y + bounds.height - first.y + padding);
    let width = edge(bounds.width + 2.0 * padding) + 0.001;
    let height = bottom - top;
    if ![left, top, width, height].iter().all(|v| v.is_finite()) {
        return Err("SVG excerpt dimensions are not finite".into());
    }
    let view_box = BoundingBox::new(0.0, top, width, height);
    let page = PageLayout {
        page_number: 0,
        system_indices: vec![],
        y_offset: first.y,
        height: layout.height,
    };
    let cfg = SvgExportConfig {
        spatium_mm: 1.0,
        sp_pixels: SP,
        page_width_mm: width,
        page_height_mm: height,
    };
    let mut svg = format!(
        "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 {top:.3} {width:.3} {height:.3}\">\n"
    );
    for (cmd, opacity) in commands {
        let mut cmd = cmd.clone();
        cmd.translate_in_place(-left + 0.001 * SP, 0.0);
        cmd.recolor("currentColor");
        if let Some(ink) = render_cmd(
            &cmd,
            &page,
            &cfg,
            &bravura,
            Some(&text),
            bundled_text,
            opacity,
        ) {
            let _ = writeln!(svg, "{ink}");
        }
    }
    svg.push_str("</svg>");
    Ok(SvgExcerpt { svg, view_box })
}

struct SelectedInk<'a> {
    bounds: BoundingBox,
    commands: Vec<(&'a RenderCommand, f64)>,
}

fn collect_ink<'a>(
    layout: &'a DisplayList,
    bravura: &Face<'_>,
    include: &[Item],
) -> Result<SelectedInk<'a>, String> {
    let mut bounds: Option<BoundingBox> = None;
    let mut commands = Vec::new();
    let mut opacity = 1.0;
    for (index, cmd) in layout.commands.iter().enumerate() {
        if let RenderCommand::SetOpacity { opacity: value } = cmd {
            opacity = *value;
            continue;
        }
        let id = layout.element_ids.get(index).and_then(Option::as_deref);
        if opacity <= 0.0
            || matches!(cmd, RenderCommand::EraseRect { .. })
            || !item(id).is_some_and(|item| include.contains(&item))
        {
            continue;
        }
        let Some(ink) = ink_bounds(cmd, bravura)? else {
            continue;
        };
        bounds = Some(match bounds {
            Some(previous) => previous.union(&ink),
            None => ink,
        });
        commands.push((cmd, opacity));
    }
    let bounds = bounds.ok_or("SVG excerpt has no visible ink for the selected categories")?;
    Ok(SelectedInk { bounds, commands })
}

fn item(id: Option<&str>) -> Option<Item> {
    match id {
        Some(STAFF_LINE_ID) => Some(Item::StaffLines),
        Some(id) if id.starts_with("page/") || id.starts_with("text-frame/") => None,
        Some(id) => match classify_element_kind(id) {
            ElementKind::Clef => Some(Item::Clef),
            ElementKind::KeySig => Some(Item::KeySignature),
            ElementKind::TimeSig => Some(Item::TimeSignature),
            ElementKind::Barline => Some(Item::Barlines),
            ElementKind::MeasureNumber => None,
            _ => Some(Item::Music),
        },
        None => Some(Item::Music),
    }
}

fn ink_bounds(cmd: &RenderCommand, bravura: &Face<'_>) -> Result<Option<BoundingBox>, String> {
    use RenderCommand::*;
    match cmd {
        DrawGlyph {
            x,
            y,
            codepoint,
            size,
            rotation,
            ..
        } => Ok(Some(transformed_bounds(
            glyph_bounds(bravura, *codepoint, *size, 1.0)?,
            *rotation,
            *x,
            *y,
        ))),
        DrawStretchedGlyph {
            x,
            y,
            codepoint,
            size,
            scale_x,
            ..
        } => Ok(Some(transformed_bounds(
            glyph_bounds(bravura, *codepoint, *size, *scale_x)?,
            0.0,
            *x,
            *y,
        ))),
        DrawEllipse {
            cx,
            cy,
            rx,
            ry,
            angle,
            filled,
            ..
        } => {
            let (sin, cos) = angle.sin_cos();
            let stroke = if *filled { 0.0 } else { SP / 2.0 };
            let dx = (rx * cos).hypot(ry * sin) + stroke;
            let dy = (rx * sin).hypot(ry * cos) + stroke;
            Ok(Some(BoundingBox::new(cx - dx, cy - dy, dx * 2.0, dy * 2.0)))
        }
        DrawText {
            x,
            y,
            text,
            font,
            size,
            align,
            baseline,
            ..
        }
        | DrawRotatedText {
            x,
            y,
            text,
            font,
            size,
            align,
            baseline,
            ..
        } => {
            if text.trim().is_empty() {
                return Ok(None);
            }
            let face = text_fonts::face(font)
                .ok_or_else(|| format!("Cannot crop SVG text in font {font}"))?;
            let mut ink = text_fonts::ink_bounds(text, font, *size, align)
                .ok_or_else(|| format!("Cannot measure SVG text in font {font}"))?;
            let ascent = size * f64::from(face.ascender()) / f64::from(face.units_per_em());
            ink.y += match baseline {
                TextBaseline::Top => ascent,
                TextBaseline::Middle => ascent / 2.0,
                _ => 0.0,
            };
            let angle = match cmd {
                DrawRotatedText { rotation, .. } => *rotation,
                _ => 0.0,
            };
            Ok(Some(transformed_bounds(ink, angle, *x, *y)))
        }
        DrawFilledBezier { .. } => Ok(filled_curve_bounds(cmd)),
        _ => Ok(cmd.bbox()),
    }
}

fn filled_curve_bounds(cmd: &RenderCommand) -> Option<BoundingBox> {
    let RenderCommand::DrawFilledBezier {
        x1,
        y1,
        x2,
        y2,
        ix1,
        iy1,
        ix2,
        iy2,
        ocy1,
        icy1,
        line_style,
        ..
    } = cmd
    else {
        return None;
    };
    // The curve hull is conservative except for the SVG tip caps or stroke.
    let extra = if matches!(line_style, 1 | 2) {
        ((ocy1 - icy1).abs() * 0.3).max(1.0) / 2.0
    } else {
        (x1 - ix1).hypot(y1 - iy1).max((x2 - ix2).hypot(y2 - iy2)) * 0.55
    };
    let b = cmd.bbox()?;
    Some(BoundingBox::new(
        b.x - extra,
        b.y - extra,
        b.width + 2.0 * extra,
        b.height + 2.0 * extra,
    ))
}

fn glyph_bounds(
    face: &Face<'_>,
    codepoint: u32,
    size: f64,
    scale_x: f64,
) -> Result<BoundingBox, String> {
    let rect = char::from_u32(codepoint)
        .and_then(|c| face.glyph_index(c))
        .and_then(|id| face.glyph_bounding_box(id))
        .ok_or_else(|| format!("Cannot measure Bravura glyph U+{codepoint:04X}"))?;
    let scale = size / f64::from(face.units_per_em());
    let x1 = f64::from(rect.x_min) * scale * scale_x;
    let x2 = f64::from(rect.x_max) * scale * scale_x;
    let y1 = -f64::from(rect.y_max) * scale;
    let y2 = -f64::from(rect.y_min) * scale;
    Ok(BoundingBox::new(x1.min(x2), y1, (x2 - x1).abs(), y2 - y1))
}

fn transformed_bounds(bounds: BoundingBox, angle: f64, x: f64, y: f64) -> BoundingBox {
    let (sin, cos) = angle.sin_cos();
    let w = bounds.width / 2.0;
    let h = bounds.height / 2.0;
    let cx = bounds.x + w;
    let cy = bounds.y + h;
    let dx = w * cos.abs() + h * sin.abs();
    let dy = w * sin.abs() + h * cos.abs();
    BoundingBox::new(
        x + cx * cos - cy * sin - dx,
        y + cx * sin + cy * cos - dy,
        2.0 * dx,
        2.0 * dy,
    )
}
