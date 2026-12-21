use super::clef::RhythmicPosition;
use super::duration::NoteValueBase;
use super::text::TextContent;
use serde::{Deserialize, Serialize};

// ═══════════════════════════════════════
// Jump / Marker types (MNX global measures)
// ═══════════════════════════════════════

/// A segno marker on a global measure (MNX `segno`).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Segno {
    pub location: RhythmicPosition,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub glyph: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub color: Option<String>,
}

/// A fine marker on a global measure (MNX `fine`).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Fine {
    pub location: RhythmicPosition,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub color: Option<String>,
}

/// A jump direction on a global measure (MNX `jump`).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Jump {
    #[serde(rename = "type")]
    pub jump_type: JumpType,
    pub location: RhythmicPosition,
}

/// Authored display text owned by one navigation marker.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct MarkerText {
    pub content: TextContent,
    pub placement: MarkerTextPlacement,
}

/// Where authored marker text sits relative to the marker's generated glyph or label.
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum MarkerTextPlacement {
    Before,
    After,
    Replace,
}

/// Authored text for the navigation markers on one global measure.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Default)]
pub struct MarkerTexts {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub segno: Option<MarkerText>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub coda: Option<MarkerText>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub fine: Option<MarkerText>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub jump: Option<MarkerText>,
}

/// A coda marker on a global measure (MNX coda).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Coda {
    pub location: RhythmicPosition,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub glyph: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub color: Option<String>,
}

/// MNX global-measure jump type.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub enum JumpType {
    /// D.C. (da capo) — return to the beginning.
    #[serde(rename = "dc")]
    Dc,
    /// D.C. al Coda.
    #[serde(rename = "dcAlCoda")]
    DcAlCoda,
    /// D.C. al Fine.
    #[serde(rename = "dcAlFine")]
    DcAlFine,
    /// D.S. al Coda.
    #[serde(rename = "dsAlCoda")]
    DsAlCoda,
    /// D.S. al Fine.
    #[serde(rename = "dsAlFine")]
    DsAlFine,
    /// D.S. (dal segno) — go back to segno.
    #[serde(rename = "segno")]
    Segno,
    /// To Coda.
    #[serde(rename = "toCoda")]
    ToCoda,
}

/// A tempo marking at a rhythmic position (MNX `tempos[]` in global measures).
/// Viritura extension fields (`text`, `showMetronomeMark`, `showText`) live
/// under `_x.viritura` in MNX JSON but are flattened into this struct.
#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct Tempo {
    /// Beats per minute
    #[serde(skip_serializing_if = "Option::is_none")]
    pub bpm: Option<f64>,
    /// Note value that gets one beat (e.g. quarter, half)
    #[serde(skip_serializing_if = "Option::is_none")]
    pub value: Option<TempoNoteValue>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub swing: Option<Swing>,
    #[serde(skip_serializing_if = "Option::is_none", rename = "clickSubdivision")]
    pub click_subdivision: Option<u8>,
    #[serde(skip_serializing_if = "Option::is_none", rename = "clickGrouping")]
    pub click_grouping: Option<Vec<u64>>,
    /// Optional rhythmic position within the measure (defaults to start)
    #[serde(skip_serializing_if = "Option::is_none")]
    pub location: Option<RhythmicPosition>,
    /// Optional text label (e.g. "Allegro"). Viritura extension.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub text: Option<TextContent>,
    /// Whether to show the metronome mark (♩ = 120). Defaults to true. Viritura extension.
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        rename = "showMetronomeMark"
    )]
    pub show_metronome_mark: Option<bool>,
    /// Whether to show the text label. Defaults to true. Viritura extension.
    #[serde(default, skip_serializing_if = "Option::is_none", rename = "showText")]
    pub show_text: Option<bool>,
    /// Manual [dx, dy] offset in spatia (sp); +x right, +y up. Viritura extension.
    #[serde(skip_serializing_if = "Option::is_none", rename = "manualOffset")]
    pub manual_offset: Option<[f64; 2]>,
    /// Whether collision avoidance may re-flow this marking (unset/true = on).
    #[serde(skip_serializing_if = "Option::is_none", rename = "avoidCollisions")]
    pub avoid_collisions: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(tag = "mode", rename_all = "lowercase", deny_unknown_fields)]
pub enum Swing {
    Straight,
    Swing {
        subdivision: SwingSubdivision,
        ratio: [u64; 2],
    },
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub enum SwingSubdivision {
    #[serde(rename = "eighth")]
    Eighth,
    #[serde(rename = "16th")]
    Sixteenth,
}

impl Tempo {
    pub fn display_text(&self) -> Option<std::borrow::Cow<'_, TextContent>> {
        if let Some(text) = self.text.as_ref().filter(|text| !text.is_empty()) {
            return Some(std::borrow::Cow::Borrowed(text));
        }
        if self.bpm.is_some() {
            return None;
        }
        self.swing.as_ref().map(|swing| {
            let label = match swing {
                Swing::Straight => "Straight",
                Swing::Swing { .. } => "Swing",
            };
            std::borrow::Cow::Owned(label.to_owned().into())
        })
    }
}

// Tempo: model-internal type. Construction goes through
// `promote::direction::promote_tempo`. See `docs/spec/data-model-pipeline.md`.

/// Note value for tempo markings (MNX `note-value` with `base` and optional `dots`).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct TempoNoteValue {
    pub base: NoteValueBase,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub dots: Option<u32>,
}

/// Standard MNX dynamic-group discriminator.
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum DynamicGroupType {
    Immediate,
    Gradual,
    Relative,
    Accent,
}
/// Structural prefix letter of an accent dynamic (`s`, `r`, or none).
pub use crate::raw::DynamicPrefix;
/// Structural suffix letter of an accent dynamic (`z` or none).
pub use crate::raw::DynamicSuffix;
/// Standard absolute dynamic values.
pub use crate::raw::DynamicValue;
/// Multi-staff dynamic placement.
pub use crate::raw::MultiStaffPlacement;
/// Standard relative dynamic direction.
pub use crate::raw::RelativeDynamicValue;
/// Standard gradual wedge direction.
pub use crate::raw::WedgeType;

/// Zero-based sequence index for a positional `vN` voice reference.
pub(crate) fn positional_voice_index(voice: &str) -> Option<usize> {
    voice
        .strip_prefix('v')
        .and_then(|number| number.parse::<usize>().ok())
        .and_then(|number| number.checked_sub(1))
}

/// A standard dynamic group in a part measure.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct DynamicGroup {
    /// Stable UUID-v7 identity.
    pub id: String,
    /// Immediate, gradual, relative, or accent.
    #[serde(rename = "type")]
    pub group_type: DynamicGroupType,
    pub position: RhythmicPosition,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub value: Option<DynamicValue>,
    /// Accent-only: the level that persists after the initial attack, as in `fp`
    /// ("attack at f, immediately drop to p").
    #[serde(skip_serializing_if = "Option::is_none", rename = "residualValue")]
    pub residual_value: Option<DynamicValue>,
    /// Accent-only structural prefix letter. Absent means the `s` of `sfz`.
    #[serde(skip_serializing_if = "Option::is_none", rename = "accentPrefix")]
    pub accent_prefix: Option<DynamicPrefix>,
    /// Accent-only structural suffix letter. Absent means the `z` of `sfz`.
    #[serde(skip_serializing_if = "Option::is_none", rename = "accentSuffix")]
    pub accent_suffix: Option<DynamicSuffix>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub end: Option<MeasureRhythmicPosition>,
    /// Ordered SMuFL glyph-name overrides.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub glyphs: Option<Vec<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub placement: Option<MultiStaffPlacement>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub prefix: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none", rename = "relativeValue")]
    pub relative_value: Option<RelativeDynamicValue>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub staff: Option<u32>,
    /// Gradual-only: staff on which a diagonal cross-staff hairpin ends.
    #[serde(skip_serializing_if = "Option::is_none", rename = "staffEnd")]
    pub staff_end: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub suffix: Option<String>,
    /// Id of the immediately preceding group this one continues visually, so the
    /// pair engraves at a single shared vertical position.
    #[serde(skip_serializing_if = "Option::is_none", rename = "visuallyContinues")]
    pub visually_continues: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub voice: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none", rename = "wedgeType")]
    pub wedge_type: Option<WedgeType>,
    /// Internal placement hint set by the condensing layer when a dynamic belongs
    /// to a stem-up source (Some(true) → above staff) or stem-down source
    /// (Some(false) → below staff). Not part of the MNX spec — `#[serde(skip)]`
    /// so it never round-trips through serialization.
    #[serde(skip)]
    pub placement_above: Option<bool>,
    /// Source part index for selectable condensed directions (internal only).
    #[serde(skip)]
    pub source_part_index: Option<usize>,
    /// Set by the staff split when another staff's between-staff dynamic shares
    /// this group's gap at the same position (internal only).
    #[serde(skip)]
    pub shares_between_gap: bool,
    /// Manual [dx, dy] offset in spatia (sp); +x right, +y up. Viritura extension.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub manual_offset: Option<[f64; 2]>,
    /// Whether collision avoidance may re-flow this group (unset/true = on).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub avoid_collisions: Option<bool>,
}

impl DynamicGroup {
    /// Zero-based sequence index for a positional `vN` voice reference, used
    /// when the voice does not name a sequence.
    pub(crate) fn positional_voice_index(&self) -> Option<usize> {
        positional_voice_index(self.voice.as_deref()?)
    }

    /// Written spelling of an accent dynamic, assembled from its structural
    /// parts. MNX encodes `sfz` as `{type: accent, value: f}` with the prefix
    /// and suffix defaulting to `s` and `z`; `fp` adds `residualValue: p` and
    /// clears both affixes.
    fn accent_spelling(&self) -> String {
        let prefix = self.accent_prefix.unwrap_or(DynamicPrefix::S);
        let suffix = self.accent_suffix.unwrap_or(DynamicSuffix::Z);
        let mut out = prefix.to_string();
        if let Some(value) = self.value {
            out.push_str(&value.to_string());
        }
        if let Some(residual) = self.residual_value {
            out.push_str(&residual.to_string());
        }
        out.push_str(&suffix.to_string());
        out
    }

    /// Value used by the default glyph renderer when no explicit glyph list exists.
    pub fn display_value(&self) -> String {
        if self.group_type == DynamicGroupType::Accent {
            return self.accent_spelling();
        }
        if let Some(value) = self.value {
            return value.to_string();
        }
        String::new()
    }

    pub fn is_gradual(&self) -> bool {
        self.group_type == DynamicGroupType::Gradual
    }

    pub fn has_printed_marking(&self) -> bool {
        self.glyphs
            .as_ref()
            .map_or(self.value.is_some(), |glyphs| !glyphs.is_empty())
            || self.prefix.as_ref().is_some_and(|text| !text.is_empty())
            || self.suffix.as_ref().is_some_and(|text| !text.is_empty())
    }

    /// Whether this group requests the shared lane when its part has a staff gap.
    pub(crate) fn requests_between_lane(&self) -> bool {
        match self.placement {
            Some(MultiStaffPlacement::Between) => true,
            None | Some(MultiStaffPlacement::Auto) => {
                self.voice.is_none() && self.staff_end.is_none() && self.placement_above.is_none()
            }
            Some(MultiStaffPlacement::Above | MultiStaffPlacement::Below) => false,
        }
    }

    /// Resolve an authored placement to the side of its associated staff.
    pub fn resolved_placement_above(&self, staff_count: u32, staff: u32) -> Option<bool> {
        match self.placement {
            Some(MultiStaffPlacement::Above) => Some(true),
            Some(MultiStaffPlacement::Below) => Some(false),
            Some(MultiStaffPlacement::Between) => Some(staff_count > 1 && staff == staff_count),
            Some(MultiStaffPlacement::Auto) | None => self.placement_above,
        }
    }

    /// Resolve the requested vertical side. Inter-staff layout refines `between`
    /// against the available staff gaps; this is its single-staff fallback.
    pub fn places_above(&self) -> bool {
        match self.placement {
            Some(MultiStaffPlacement::Above) => true,
            Some(MultiStaffPlacement::Between) => self.placement_above == Some(true),
            Some(MultiStaffPlacement::Below) => false,
            Some(MultiStaffPlacement::Auto) | None => self.placement_above == Some(true),
        }
    }

    /// Compare authored semantics while ignoring stable identity and derived placement hints.
    pub fn same_semantics(&self, other: &Self) -> bool {
        self.group_type == other.group_type
            && self.position == other.position
            && self.value == other.value
            && self.residual_value == other.residual_value
            && self.accent_prefix == other.accent_prefix
            && self.accent_suffix == other.accent_suffix
            && self.end == other.end
            && self.glyphs == other.glyphs
            && self.placement == other.placement
            && self.prefix == other.prefix
            && self.relative_value == other.relative_value
            && self.staff == other.staff
            && self.staff_end == other.staff_end
            && self.suffix == other.suffix
            // Link targets are source-local group IDs. Condensing compares
            // equivalent chain topology, not UUID identity across parts.
            && self.visually_continues.is_some() == other.visually_continues.is_some()
            && self.voice == other.voice
            && self.wedge_type == other.wedge_type
            && self.manual_offset == other.manual_offset
            && self.avoid_collisions == other.avoid_collisions
    }
}

/// A rhythmic position referencing a specific measure (MNX `measure-rhythmic-position`).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct MeasureRhythmicPosition {
    /// Measure ID reference
    pub measure: String,
    /// Rhythmic position within that measure
    pub position: RhythmicPosition,
}

/// An ottava marking (8va, 15ma, etc.) spanning from a position to an end position
/// possibly in a different measure (MNX `ottavas[]` in part measures).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Ottava {
    /// Start rhythmic position within the measure
    pub position: RhythmicPosition,
    /// End position (may reference a different measure)
    pub end: MeasureRhythmicPosition,
    /// Ottava amount: 1 = 8va, 2 = 15ma, -1 = 8vb, etc.
    pub value: i32,
    /// Optional staff number
    #[serde(skip_serializing_if = "Option::is_none")]
    pub staff: Option<u32>,
    /// Optional voice name
    #[serde(skip_serializing_if = "Option::is_none")]
    pub voice: Option<String>,
    /// Vertical placement override (MNX `placement`, above/below/auto).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub placement: Option<crate::model::Placement>,
}

/// Caesura style variants (MNX `caesura-shape` — native since schema v36).
pub use crate::raw::CaesuraShape as CaesuraStyle;

/// A caesura (break) marking on an event (native MNX since schema v36).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Caesura {
    /// Style variant (default: Normal).
    #[serde(skip_serializing_if = "Option::is_none", rename = "shape")]
    pub style: Option<CaesuraStyle>,
    /// Number of strokes (1 or 2; default: 2). SMuFL defines a single-stroke
    /// glyph (`caesuraSingleStroke`) but no shape-specific single-stroke
    /// variants, so `marks: 1` only renders distinctly for "normal"/"short"
    /// shapes.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub marks: Option<u8>,
}

/// Piano pedal type — aliased to the Viritura vendor `pedal-type` schema.
pub use crate::raw_viritura::PedalType;

/// Piano pedal line style — aliased to the Viritura vendor `pedal-line-style` schema.
pub use crate::raw_viritura::PedalLineStyle;

/// A piano pedal marking spanning from a rhythmic position to an end position
/// possibly in a different measure (Viritura extension `pedals[]` in part measures).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Pedal {
    /// Pedal type (sustain, sostenuto, una corda)
    #[serde(rename = "type")]
    pub pedal_type: PedalType,
    /// Start rhythmic position within the measure
    pub position: RhythmicPosition,
    /// End position (may reference a different measure)
    pub end: MeasureRhythmicPosition,
    /// Line style (text or bracket); defaults to text if absent
    #[serde(skip_serializing_if = "Option::is_none")]
    pub style: Option<PedalLineStyle>,
    /// Optional staff number
    #[serde(skip_serializing_if = "Option::is_none")]
    pub staff: Option<u32>,
    /// Optional voice name
    #[serde(skip_serializing_if = "Option::is_none")]
    pub voice: Option<String>,
}

/// Placement of a text expression (above or below the staff) — aliased to
/// the Viritura vendor `expression-placement` schema.
pub use crate::raw_viritura::ExpressionPlacement;

/// Semantic role of positioned MNX text; only expression text participates in
/// expression-specific placement and dynamic inline pairing.
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "lowercase")]
pub enum PositionedTextType {
    #[default]
    Expression,
    General,
}

/// A text expression or direction at a rhythmic position (e.g. "dolce", "rit.", "a tempo").
/// These are Italian or other language performance directions typically rendered in italic.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct TextExpression {
    /// The expression text (e.g. "dolce", "espressivo", "rit.", "a tempo")
    pub text: TextContent,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub id: Option<String>,
    #[serde(default, rename = "type")]
    pub text_type: PositionedTextType,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub frame: Option<super::text_frame::StaffTextFramePresentation>,
    /// Rhythmic position within the measure
    pub position: RhythmicPosition,
    /// Placement relative to the owning part's staff or inter-staff gap.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub placement: Option<MultiStaffPlacement>,
    /// Optional staff number
    #[serde(skip_serializing_if = "Option::is_none")]
    pub staff: Option<u32>,
    /// Optional voice name
    #[serde(skip_serializing_if = "Option::is_none")]
    pub voice: Option<String>,
    /// Source identity for selectable condensed expressions (internal only).
    #[serde(skip)]
    pub source_part_index: Option<usize>,
    #[serde(skip)]
    pub source_expression_index: Option<usize>,
    /// Derived advance instrument reminder: isolate its anchor from collapsed
    /// rests without changing the boundary policy for authored expressions.
    #[serde(skip)]
    pub instrument_reminder: bool,
    /// Derived performer change label: its measure starts a new collapsed
    /// rest so the change stays visible.
    #[serde(skip)]
    pub instrument_change: bool,
    /// Manual [dx, dy] offset in spatia (sp), applied after automatic placement.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub manual_offset: Option<[f64; 2]>,
    /// Whether automatic collision avoidance may re-flow this expression
    /// outward. Unset/true = re-flow (default); false = pinned (stays where
    /// placed, others flow around it).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub avoid_collisions: Option<bool>,
}

/// Rehearsal mark display style — aliased to the Viritura vendor
/// `rehearsal-mark-style` schema.
pub use crate::raw_viritura::RehearsalMarkStyle;

/// A rehearsal mark on a global measure (Viritura extension).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct RehearsalMark {
    /// The text label (e.g. "A", "B", "1")
    pub text: TextContent,
    /// Style: boxed (default), circled, or plain
    #[serde(skip_serializing_if = "Option::is_none")]
    pub style: Option<RehearsalMarkStyle>,
    /// Manual [dx, dy] offset in spatia (sp); +x right, +y up. Viritura extension.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub manual_offset: Option<[f64; 2]>,
    /// Whether collision avoidance may re-flow this mark (unset/true = on).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub avoid_collisions: Option<bool>,
}
