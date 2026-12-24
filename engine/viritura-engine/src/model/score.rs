use super::kit::Sound;
use super::layout::{
    InstrumentNameDisplayDefaults, InstrumentNameDisplaySettings, LayoutContent, LayoutDefinition,
    PageSetupRole, ScoreDefinition,
};
use super::measure::GlobalMeasure;
use super::part::Part;
use super::time::TimeSignatureStyles;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;

/// MNX support flags — declares which optional features the document uses.
/// See MNX spec: objects/support
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Default)]
#[serde(rename_all = "camelCase")]
pub struct Support {
    /// When true, every note with a visible accidental has `accidentalDisplay` set.
    /// When false/absent, software should use its own accidental-display algorithm.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub use_accidental_display: Option<bool>,
    /// When true, all beaming is explicitly encoded in `beams[]`.
    /// When false/absent, software should auto-beam.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub use_beams: Option<bool>,
    /// When true, lyric extender presence or absence is explicitly encoded.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub use_lyric_extenders: Option<bool>,
}

/// MNX version info.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct MnxMeta {
    pub version: u32,
    /// Optional support flags declaring which features the document uses.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub support: Option<Support>,
}

/// Metadata for a single lyric line (MNX `lyric-line-metadata`).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct LyricLineMetadataEntry {
    /// Human-readable label (e.g., "English", "Nederlands")
    #[serde(skip_serializing_if = "Option::is_none")]
    pub label: Option<String>,
    /// BCP 47 language code (e.g., "en", "nl")
    #[serde(skip_serializing_if = "Option::is_none")]
    pub lang: Option<String>,
}

/// Global lyrics configuration (MNX `lyrics-global`).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct GlobalLyrics {
    /// Map of lyric line ID → metadata (label, lang)
    #[serde(skip_serializing_if = "Option::is_none", rename = "lineMetadata")]
    pub line_metadata: Option<HashMap<String, LyricLineMetadataEntry>>,
    /// Explicit display ordering of lyric line IDs
    #[serde(rename = "lineOrder")]
    pub line_order: Vec<String>,
}

/// Global section of the score.
#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct Global {
    pub measures: Vec<GlobalMeasure>,
    /// Global lyrics configuration (line metadata and ordering)
    #[serde(skip_serializing_if = "Option::is_none")]
    pub lyrics: Option<GlobalLyrics>,
    /// Named GM-MIDI sounds (used by drum-kit components and other instruments).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub sounds: Option<HashMap<String, Sound>>,
}

/// Score-level metadata (title, composer, etc.)
/// Stored in `_x.viritura.metadata` vendor extension.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Default)]
pub struct ScoreMetadata {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub subtitle: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub composer: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub lyricist: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub arranger: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub copyright: Option<String>,
}

/// Score-wide visibility defaults for instrument-change directions.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, Hash, Default)]
#[serde(rename_all = "camelCase")]
pub struct InstrumentChangeStyle {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub show_change_label: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub show_advance_reminder: Option<bool>,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "camelCase")]
pub enum BarNumberFrequency {
    #[default]
    SystemStarts,
    EveryBar,
    Hidden,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "camelCase")]
pub enum BarNumberPlacement {
    AboveSystem,
    #[default]
    #[serde(alias = "belowTopInstrument")]
    BelowSystem,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "camelCase")]
pub enum BarNumberEnclosure {
    #[default]
    None,
    Box,
    Circle,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "camelCase")]
pub enum BarNumberHorizontalAlignment {
    #[default]
    Barline,
    Center,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Default)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct BarNumberTextStyle {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub size: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub family: Option<crate::layout::text_styles::FontFamily>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub bold: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub italic: Option<bool>,
}

impl BarNumberTextStyle {
    fn overlay(&mut self, other: &Self) {
        if other.size.is_some() {
            self.size = other.size;
        }
        if other.family.is_some() {
            self.family = other.family;
        }
        if other.bold.is_some() {
            self.bold = other.bold;
        }
        if other.italic.is_some() {
            self.italic = other.italic;
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Default)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct BarNumberSettings {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub frequency: Option<BarNumberFrequency>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub placement: Option<BarNumberPlacement>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub placements: Option<Vec<BarNumberPlacement>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub above_groups: Option<Vec<Vec<String>>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub horizontal_alignment: Option<BarNumberHorizontalAlignment>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub distance: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub on_staff: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub show_staff_line: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub show_first: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub style: Option<BarNumberTextStyle>,
    /// Legacy flat typography fields; new data uses `style` or `textStyles.barNumber`.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub family: Option<crate::layout::text_styles::FontFamily>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub size: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub bold: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub italic: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub enclosure: Option<BarNumberEnclosure>,
}

impl BarNumberSettings {
    pub fn overlay(&mut self, other: &Self) {
        if let Some(placements) = &other.placements {
            self.placements = Some(placements.clone());
        } else if other.placement.is_some() {
            self.placements = None;
        }
        if let Some(groups) = &other.above_groups {
            self.above_groups = Some(groups.clone());
        }
        if let Some(style) = &other.style {
            self.style
                .get_or_insert_with(BarNumberTextStyle::default)
                .overlay(style);
        }
        macro_rules! overlay {
            ($($field:ident),*) => {$(
                if other.$field.is_some() { self.$field = other.$field; }
            )*};
        }
        overlay!(
            frequency,
            placement,
            horizontal_alignment,
            distance,
            on_staff,
            show_staff_line,
            show_first,
            family,
            size,
            bold,
            italic,
            enclosure
        );
    }

    pub(crate) fn parse(value: &serde_json::Value) -> Result<Self, crate::promote::PromoteError> {
        let settings: Self = serde_json::from_value(value.clone())
            .map_err(|error| crate::promote::PromoteError::InvalidBarNumbers(error.to_string()))?;
        if settings.placements.as_ref().is_some_and(|placements| {
            placements
                .iter()
                .enumerate()
                .any(|(index, placement)| placements[..index].contains(placement))
        }) || settings.above_groups.as_ref().is_some_and(|groups| {
            groups.iter().enumerate().any(|(index, group)| {
                group.is_empty()
                    || groups[..index].contains(group)
                    || group
                        .iter()
                        .enumerate()
                        .any(|(index, part)| part.is_empty() || group[..index].contains(part))
            })
        }) {
            return Err(crate::promote::PromoteError::InvalidBarNumbers(
                "placements must be unique; bracket groups need unique, non-empty part IDs".into(),
            ));
        }
        if settings
            .distance
            .is_some_and(|distance| !distance.is_finite() || distance < 0.0)
        {
            return Err(crate::promote::PromoteError::InvalidBarNumbers(
                "distance must be a finite non-negative number of staff spaces".into(),
            ));
        }
        if settings
            .size
            .is_some_and(|size| !size.is_finite() || !(0.5..=8.0).contains(&size))
        {
            return Err(crate::promote::PromoteError::InvalidBarNumbers(
                "size must be between 0.5 and 8 staff spaces".into(),
            ));
        }
        if settings
            .style
            .as_ref()
            .and_then(|style| style.size)
            .is_some_and(|size| !size.is_finite() || !(0.5..=8.0).contains(&size))
        {
            return Err(crate::promote::PromoteError::InvalidBarNumbers(
                "style.size must be between 0.5 and 8 staff spaces".into(),
            ));
        }
        Ok(settings)
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Default)]
/// Wrapper for `_x.viritura` vendor extension at root level.
pub struct RootVirituraExtension {
    #[serde(
        rename = "instrumentNameDisplayDefaults",
        skip_serializing_if = "Option::is_none"
    )]
    pub instrument_name_display_defaults: Option<InstrumentNameDisplayDefaults>,
    #[serde(rename = "barNumbers", skip_serializing_if = "Option::is_none")]
    pub bar_numbers: Option<BarNumberSettings>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub metadata: Option<ScoreMetadata>,
    /// Per-document text style overrides: a partial map of role name → partial
    /// style (see `layout::text_styles`). Stored as raw JSON and merged over the
    /// engine's built-in defaults at layout time, so adding style properties
    /// never requires a model migration.
    #[serde(rename = "textStyles", skip_serializing_if = "Option::is_none")]
    pub text_styles: Option<serde_json::Value>,
    /// Per-document placement overrides: a partial map of dependent kind name →
    /// partial metrics (see `layout::placement_metrics`). Stored as raw JSON and
    /// merged over the engine's built-in defaults at layout time, mirroring
    /// `text_styles`.
    #[serde(rename = "placement", skip_serializing_if = "Option::is_none")]
    pub placement: Option<serde_json::Value>,
    /// Per-document time signature engraving styles for scores and parts.
    /// Unlike `text_styles` and `placement` this is a small closed enum pair,
    /// so it is promoted to typed values rather than carried as raw JSON.
    #[serde(rename = "timeSignatures", skip_serializing_if = "Option::is_none")]
    pub time_signatures: Option<TimeSignatureStyles>,
    /// Per-document chord-symbol engraving style.
    #[serde(rename = "chordSymbolStyle", skip_serializing_if = "Option::is_none")]
    pub chord_symbol_style: Option<crate::model::ChordSymbolStyle>,
    #[serde(
        rename = "instrumentChangeStyle",
        skip_serializing_if = "Option::is_none"
    )]
    pub instrument_change_style: Option<InstrumentChangeStyle>,
}

/// Wrapper for the `_x` vendor extension container at root level.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Default)]
pub struct RootVendorExtension {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub viritura: Option<RootVirituraExtension>,
}

/// Root score document (MNX-aligned).
///
/// Model-internal type — construction goes through
/// `promote::root::promote_root` (driven by [`crate::parse::parse_mnx`]).
/// See `docs/spec/data-model-pipeline.md`.
#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct Score {
    pub mnx: MnxMeta,
    pub global: Global,
    pub parts: Vec<Part>,
    /// MNX performers: players of several parts, with their instrument changes.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub performers: Vec<super::performer::Performer>,
    /// MNX layout definitions (staff groupings, brackets, braces).
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub layouts: Vec<LayoutDefinition>,
    /// MNX score definitions (page/system structure with layout references).
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub scores: Vec<ScoreDefinition>,
    /// Vendor extension: `_x.viritura` at root level.
    #[serde(default, skip_serializing_if = "Option::is_none", rename = "_x")]
    pub vendor_ext: Option<RootVendorExtension>,
}

impl Score {
    pub fn instrument_name_display_for_score(
        &self,
        score_index: usize,
    ) -> Option<InstrumentNameDisplaySettings> {
        let score = self.scores.get(score_index)?;
        score.instrument_name_display.or_else(|| {
            let defaults = self
                .vendor_ext
                .as_ref()?
                .viritura
                .as_ref()?
                .instrument_name_display_defaults?;
            match self.score_page_setup_role(score_index) {
                PageSetupRole::Score => defaults.score,
                PageSetupRole::Part => defaults.part,
            }
        })
    }

    fn score_page_setup_role(&self, score_index: usize) -> PageSetupRole {
        let Some(score) = self.scores.get(score_index) else {
            return PageSetupRole::Score;
        };
        if let Some(role) = score.page_setup_role {
            return role;
        }
        let Some(layout) = score
            .layout
            .as_deref()
            .and_then(|id| self.layouts.iter().find(|layout| layout.id == id))
        else {
            return PageSetupRole::Score;
        };
        let mut parts = std::collections::HashSet::new();
        Self::collect_layout_part_ids(&layout.content, &mut parts);
        if parts.len() < self.parts.len() {
            PageSetupRole::Part
        } else {
            PageSetupRole::Score
        }
    }

    pub(crate) fn measure_indices_by_id(&self) -> HashMap<&str, usize> {
        self.global
            .measures
            .iter()
            .enumerate()
            .filter_map(|(index, measure)| measure.id.as_deref().map(|id| (id, index)))
            .collect()
    }

    fn collect_layout_part_ids<'a>(
        content: &'a [LayoutContent],
        out: &mut std::collections::HashSet<&'a str>,
    ) {
        for node in content {
            match node {
                LayoutContent::Group(group) => Self::collect_layout_part_ids(&group.content, out),
                LayoutContent::Staff(staff) => {
                    out.extend(staff.sources.iter().map(|source| source.part.as_str()));
                }
            }
        }
    }

    /// Stable identity of the source part at its position in `parts`.
    pub fn stable_part_id(&self, index: usize) -> String {
        self.parts[index]
            .id
            .as_deref()
            .filter(|id| !id.is_empty())
            .map_or_else(|| format!("#{index}"), str::to_owned)
    }

    /// Get the score metadata (title, composer, etc.) if present.
    pub fn metadata(&self) -> Option<&ScoreMetadata> {
        self.vendor_ext
            .as_ref()?
            .viritura
            .as_ref()?
            .metadata
            .as_ref()
    }

    /// Get the per-document text style overrides (`_x.viritura.textStyles`) if
    /// present. The value is a partial role → partial-style map merged over the
    /// engine defaults by `TextStylesheet::merge_json`.
    pub fn text_styles_json(&self) -> Option<&serde_json::Value> {
        self.vendor_ext
            .as_ref()?
            .viritura
            .as_ref()?
            .text_styles
            .as_ref()
    }

    /// Get the per-document placement overrides (`_x.viritura.placement`) if
    /// present. The value is a partial dependent-kind → partial-metrics map
    /// merged over the engine defaults by `PlacementTable::merge_json`.
    pub fn placement_json(&self) -> Option<&serde_json::Value> {
        self.vendor_ext
            .as_ref()?
            .viritura
            .as_ref()?
            .placement
            .as_ref()
    }

    /// The document's time signature styles (`_x.viritura.timeSignatures`),
    /// falling back to the engine default (`normal` for both score and parts).
    pub fn time_signature_styles(&self) -> TimeSignatureStyles {
        self.vendor_ext
            .as_ref()
            .and_then(|x| x.viritura.as_ref())
            .and_then(|v| v.time_signatures)
            .unwrap_or_default()
    }

    pub fn chord_symbol_style(&self) -> crate::model::ChordSymbolStyle {
        self.vendor_ext
            .as_ref()
            .and_then(|x| x.viritura.as_ref())
            .and_then(|v| v.chord_symbol_style)
            .unwrap_or_default()
    }

    pub fn set_time_signature_styles(&mut self, styles: Option<TimeSignatureStyles>) {
        let vendor_ext = self
            .vendor_ext
            .get_or_insert_with(RootVendorExtension::default);
        let viritura = vendor_ext
            .viritura
            .get_or_insert_with(RootVirituraExtension::default);
        viritura.time_signatures = styles;
    }
}
