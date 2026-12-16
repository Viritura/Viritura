use std::cell::OnceCell;
use std::collections::HashMap;
use std::sync::Arc;

use super::super::types::AccidentalObstacle;
use crate::render::{DisplayList, PageLayout, PageTurnWarning};

/// A fully-rendered system segment retained across layout passes.
pub(crate) struct RetainedSegment {
    pub rendered_x0: f64,
    pub rendered_y0: f64,
    pub current_x0: f64,
    pub current_y0: f64,
    /// Reuse offsets are relative to the most recently published Fresh segment.
    pub published_x0: f64,
    pub published_y0: f64,
    pub published_dependent_shifts: HashMap<String, f64>,
    pub segment: Arc<DisplayList>,
    pub postpass_shapes: OnceCell<super::slurs::PostpassShapeIndex>,
    pub slur_data: Option<RetainedSlurData>,
    /// Dependency snapshots can be refreshed at a different segment origin.
    pub slur_data_x0: f64,
    pub slur_data_y0: f64,
    /// Compact ranges into `segment` for each staff's content pass.
    pub staff_content_layers: Option<Vec<RetainedStaffContentLayer>>,
}

impl RetainedSegment {
    pub(crate) fn postpass_shapes(&self) -> &super::slurs::PostpassShapeIndex {
        self.postpass_shapes
            .get_or_init(|| super::slurs::PostpassShapeIndex::new(&self.segment))
    }
}

#[derive(Clone, Copy, Default)]
pub(crate) struct DisplayListStoreMarker {
    pub commands: usize,
    pub element_bboxes: usize,
    pub element_shapes: usize,
    pub selection_groups: usize,
    pub dynamic_ink_groups: usize,
    pub slur_geometries: usize,
    pub measure_bounds: usize,
}

pub(crate) struct RetainedStaffContentLayer {
    pub render_hash: u64,
    pub rendered_x0: f64,
    pub rendered_y: f64,
    pub start: DisplayListStoreMarker,
    pub end: DisplayListStoreMarker,
    /// Accidental obstacles appended while this staff rendered.
    pub accidental_obstacles: Vec<AccidentalObstacle>,
    /// No earlier staff's accidental overlapped this staff's accidental band
    /// when this ink was rendered or last admitted for reuse.
    pub accidental_isolated: bool,
}

/// Per-system slur/tie collection output captured at the rendered origin.
pub(crate) struct RetainedSlurData {
    pub system_idx: usize,
    pub bounds: Vec<((usize, usize, usize), super::slurs::SystemSlurBounds)>,
    pub events: Vec<super::slurs::GlobalSlurEvent>,
    pub notes: Vec<super::ties::GlobalTieNote>,
    /// Dependency summary of `events` / `notes` after cross-system compaction;
    /// `None` while the data is still the raw collection output.
    pub compaction: Option<SlurDataSummary>,
    /// What the cross-system tie pass last read from `notes`.
    pub tie_summary: std::cell::RefCell<Option<std::rc::Rc<super::ties::TieBlockSummary>>>,
}

/// What cross-system compaction learned about one system's dependency data.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) struct SlurDataSummary {
    /// Identity of the compaction predicate last applied to the data.
    pub predicate: u64,
    /// Order-independent hash of the slur, glissando and tie sources, which
    /// compaction always keeps.
    pub sources: u64,
    /// Order-independent hash of events located at a predicate target.
    pub targets: u64,
    /// Ordered hash of everything slur planning reads from the events.
    pub plan: u64,
}

/// One system's contiguous contribution to the global slur and tie lists.
pub(crate) struct SlurDataBlock {
    pub system_idx: usize,
    pub fresh_bounds: usize,
    /// Render identity of the retained segment carrying this block's data.
    pub retained_key: Option<u64>,
    pub events: std::ops::Range<usize>,
    pub notes: std::ops::Range<usize>,
}

/// One system's placement in a [`PatchFrame`].
pub(crate) enum SystemPlacement {
    Reuse { prev_index: usize, dx: f64, dy: f64 },
    Fresh { segment: Arc<DisplayList> },
}

/// A delta frame describing how to transform the client's previously-held
/// per-system segments into the current layout.
pub(crate) struct PatchFrame {
    pub width: f64,
    pub height: f64,
    pub galley_offset_y: f64,
    pub prefix: DisplayList,
    pub placements: Vec<SystemPlacement>,
    pub pages: Vec<PageLayout>,
    pub overlay: DisplayList,
    #[allow(dead_code)]
    pub page_turn_warnings: Option<Vec<PageTurnWarning>>,
}

const PATCH_FORMAT_VERSION: f32 = 3.0;
const PLACEMENT_REUSE: f32 = 0.0;
const PLACEMENT_FRESH: f32 = 1.0;

impl PatchFrame {
    /// Serialize to the flat float-packed patch-frame wire format.
    pub(crate) fn to_binary(&self) -> Vec<f32> {
        let mut buf = vec![
            PATCH_FORMAT_VERSION,
            self.width as f32,
            self.height as f32,
            self.galley_offset_y as f32,
        ];

        buf.push(self.pages.len() as f32);
        crate::render::binary::encode_pages(&mut buf, &self.pages);

        let prefix = self.prefix.to_binary();
        buf.push(prefix.len() as f32);
        buf.extend_from_slice(&prefix);

        let overlay = self.overlay.to_binary();
        buf.push(overlay.len() as f32);
        buf.extend_from_slice(&overlay);

        buf.push(self.placements.len() as f32);
        for placement in &self.placements {
            match placement {
                SystemPlacement::Reuse { prev_index, dx, dy } => {
                    buf.push(PLACEMENT_REUSE);
                    buf.push(*prev_index as f32);
                    buf.push(*dx as f32);
                    buf.push(*dy as f32);
                }
                SystemPlacement::Fresh { segment } => {
                    buf.push(PLACEMENT_FRESH);
                    let segment = segment.to_binary();
                    buf.push(segment.len() as f32);
                    buf.extend_from_slice(&segment);
                }
            }
        }
        buf
    }
}
