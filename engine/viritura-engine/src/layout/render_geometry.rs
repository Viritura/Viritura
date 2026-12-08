// Extracted from render_measure.rs — render_geometry

mod bbox_annotations;
mod bbox_articulations;
mod bbox_notes;
mod helpers;

pub(crate) use bbox_annotations::chord_symbol_bboxes;
pub(crate) use bbox_articulations::{above_marking_top_in_range, measure_articulation_extent};
pub(crate) use helpers::*;
