use serde::{Deserialize, Serialize};

/// MNX layout definition — describes how parts are arranged into staves and groups.
#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct LayoutDefinition {
    pub id: String,
    pub content: Vec<LayoutContent>,
}

/// A node in the layout content tree: either a group or a staff.
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(tag = "type")]
pub enum LayoutContent {
    /// A group of staves or nested groups, optionally with a bracket/brace.
    #[serde(rename = "group")]
    Group(LayoutGroup),
    /// A single staff, possibly with multiple part sources.
    #[serde(rename = "staff")]
    Staff(LayoutStaff),
}

/// A group node in the layout tree.
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct LayoutGroup {
    pub content: Vec<LayoutContent>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub symbol: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub label: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub label_ref: Option<LayoutLabelRef>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub barline_style: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub show_group_name: Option<bool>,
}

/// A staff node in the layout tree.
///
/// Model-internal type — construction goes through
/// `promote::layout::promote_layout_staff`.
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct LayoutStaff {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub id: Option<String>,
    #[serde(default)]
    pub sources: Vec<LayoutSource>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub label: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub label_ref: Option<LayoutLabelRef>,
    /// Staff symbol type (MNX `symbol`): "brace", "bracket", "square", "noSymbol".
    /// Nested brackets render as full brackets; `square` is the thin sub-bracket.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub symbol: Option<String>,
    /// Whether this is an expansion staff (source staves shown below a condensed staff).
    /// Set by the editor UI via `_expansion: true` on the layout staff node.
    #[serde(
        default,
        rename = "_expansion",
        skip_serializing_if = "std::ops::Not::not"
    )]
    pub expansion: bool,
    /// Override for the per-source numbers shown stacked in the staff label
    /// (e.g. `[2, 1]` displays "2./1." instead of the auto-derived "1./2.").
    /// Used to indicate voice crossings when the parts render chord-merged
    /// in a single voice (rather than split into separate divisi voices).
    #[serde(skip_serializing_if = "Option::is_none", rename = "_condensedNumbers")]
    pub condensed_numbers_override: Option<Vec<u32>>,
    /// Override for grouped stacked rows in the staff label (e.g. `[[3], [1, 2]]`
    /// renders "3" on top and "1·2" below). Used when one source plays a
    /// distinct upper voice over a unison group below (partial-unison voicing).
    /// When set, takes precedence over `condensed_numbers_override` for row
    /// composition. Each inner array becomes one stacked row; numbers within
    /// a row are joined with a middle dot.
    #[serde(
        skip_serializing_if = "Option::is_none",
        rename = "_condensedNumberRows"
    )]
    pub condensed_number_rows_override: Option<Vec<Vec<u32>>>,
    /// Provisional TAB presentation (`_x.viritura.tablature`); unset is automatic.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tablature: Option<TablatureDisplay>,
}

/// Provisional layout-staff TAB presentation until MNX layouts select it.
pub use crate::raw_viritura::LayoutStaffExtensionsTablature as TablatureDisplay;

/// A source mapping one staff of a part (staff 1 if omitted) to a layout staff, optionally filtered by voice.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct LayoutSource {
    pub part: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub staff: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub stem: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub voice: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub label: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub label_ref: Option<LayoutLabelRef>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct LayoutLabelRef {
    #[serde(rename = "ref", skip_serializing_if = "Option::is_none")]
    pub reference: Option<crate::raw::LabelRefType>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub target: Option<String>,
    #[serde(rename = "_c", skip_serializing_if = "Option::is_none")]
    pub comment: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub id: Option<String>,
    #[serde(rename = "_x", skip_serializing_if = "Option::is_none")]
    pub extensions: Option<serde_json::Value>,
}

impl LayoutStaff {
    /// A staff is in condensing mode when it has multiple source parts.
    pub fn is_condensing(&self) -> bool {
        self.sources
            .iter()
            .enumerate()
            .skip(1)
            .any(|(index, source)| {
                self.sources[..index]
                    .iter()
                    .any(|previous| previous.part != source.part)
            })
    }
}

/// A multimeasure rest range within a score definition.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct MultimeasureRestRange {
    /// Starting measure ID.
    pub start: String,
    /// Number of measures to collapse.
    pub duration: u32,
    /// Display label override (e.g. "10" instead of computed count).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub label: Option<String>,
}

/// MNX score definition — describes page/system structure for one score view.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ScoreDefinition {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub bar_numbers: Option<super::score::BarNumberSettings>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    /// Top-level layout reference for automatic system layout.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub layout: Option<String>,
    /// Explicit multimeasure rest ranges (measure ID + duration).
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub multimeasure_rests: Vec<MultimeasureRestRange>,
    /// Whether this score displays transposed (written) pitches.
    /// When true, notes and key signatures are transposed per each part's transposition.
    /// Ref: MNX spec objects/score `useWritten`
    #[serde(skip_serializing_if = "Option::is_none")]
    pub use_written: Option<bool>,
    #[serde(default)]
    pub pages: Vec<PageDefinition>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub page_setup_role: Option<PageSetupRole>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub instrument_name_display: Option<InstrumentNameDisplaySettings>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub auto_hide_empty_parts: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub auto_hide_empty_staves: Option<AutoHideEmptyStaves>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub layout_breaks: Vec<LayoutBreak>,
    /// Free rectangular text frames shown on this score view's pages
    /// (`_x.viritura.textFrames`).
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub text_frames: Vec<super::text_frame::TextFrame>,
}

/// Options for `auto_hide_empty_parts` (`_x.viritura.autoHideEmptyStaves`).
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct AutoHideEmptyStaves {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub first_system: Option<AutoHideFirstSystem>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub keep_visible: Vec<AutoHideKeepVisible>,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum AutoHideFirstSystem {
    Hide,
    Show,
}

/// Parts kept visible on the system that contains `measure`.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct AutoHideKeepVisible {
    pub measure: String,
    pub parts: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, Hash)]
#[serde(rename_all = "camelCase")]
pub struct LayoutBreak {
    pub measure: String,
    pub kind: LayoutBreakKind,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Hash)]
#[serde(rename_all = "camelCase")]
pub enum LayoutBreakKind {
    System,
    Page,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Hash)]
#[serde(rename_all = "camelCase")]
pub enum PageSetupRole {
    Score,
    Part,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Hash)]
#[serde(rename_all = "camelCase")]
pub enum InstrumentNameDisplayPolicy {
    Full,
    Short,
    Hidden,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Hash)]
#[serde(rename_all = "camelCase")]
pub struct InstrumentNameDisplaySettings {
    pub first_system: InstrumentNameDisplayPolicy,
    pub subsequent_systems: InstrumentNameDisplayPolicy,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Default)]
#[serde(rename_all = "camelCase")]
pub struct InstrumentNameDisplayDefaults {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub score: Option<InstrumentNameDisplaySettings>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub part: Option<InstrumentNameDisplaySettings>,
}

/// A page within a score definition.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct PageDefinition {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub layout: Option<String>,
    #[serde(default)]
    pub systems: Vec<SystemDefinition>,
}

/// A system within a page definition — references a layout and starting measure.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SystemDefinition {
    /// Layout ID to use for this system (optional for simple scores).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub layout: Option<String>,
    /// Starting measure ID for this system.
    pub measure: String,
    /// Source replacements within this system.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub staff_changes: Vec<StaffChange>,
}

/// Replacement sources for one layout staff over a half-open system range.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct StaffChange {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub id: Option<String>,
    pub staff: String,
    pub start: StaffChangeLocation,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub end: Option<StaffChangeLocation>,
    pub sources: Vec<LayoutSource>,
}

/// Measure-qualified position of a staff change.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct StaffChangeLocation {
    pub measure: String,
    pub position: StaffChangePosition,
}

/// A staff-change position preserves the MNX grace-note index.
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct StaffChangePosition {
    pub fraction: (u64, u64),
    #[serde(skip_serializing_if = "Option::is_none")]
    pub grace_index: Option<u64>,
}
