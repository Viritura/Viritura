//! `promote` — convert schema-conformant [`crate::raw`] types into the
//! engine's in-memory [`crate::model`] types.
//!
//! This is the explicit, type-checked bridge between MNX-wire shapes and
//! the engine's runtime shapes. It is the Rust mirror of TypeScript's
//! `promoteUnknown` / `RawScore → Score` walker.
//!
//! See [`docs/spec/data-model-pipeline.md`](../../../docs/spec/data-model-pipeline.md)
//! ("Promote walker — module inventory") for the architectural overview.
//!
//! ## Why this exists
//!
//! `raw::*` is generated from `mnx-schema.json` by typify. It is faithful
//! to the spec but awkward to consume:
//!
//! - Scalars are wrapped in newtypes (`Octave(i64)`, `Bpm(i64)`, …).
//! - Optional unions appear with mechanical names.
//! - Vendor extensions live under `_x` everywhere.
//! - `id`, `_c` comments, etc. are pervasive but unused by the engine.
//!
//! `model::*` is the engine's runtime shape: lean, with engine-only fields
//! and music-theory methods. `promote::*` is where the translation lives
//! — one function per type, each named so that drift surfaces as a
//! localised compile error rather than silent wrong behaviour.
//!
//! ## Pattern
//!
//! For each `raw::Xxx` consumed by the engine:
//!
//! ```ignore
//! pub(crate) fn promote_xxx(raw: raw::Xxx) -> model::Xxx { ... }
//! ```
//!
//! The functions are `pub(crate)` — only [`crate::parse::parse_mnx_strict`]
//! and tests call them. They take ownership of their input so vector
//! contents can be reused without cloning.
//!
//! Promote functions return [`PromoteError`] when raw values exist that the
//! engine doesn't yet model (e.g. note-value bases the engine hasn't taught
//! itself). Pure structural copies are infallible.

pub(crate) mod articulation;
pub(crate) mod barline;
pub(crate) mod beam;
pub(crate) mod clef;
pub(crate) mod direction;
pub(crate) mod duration;
pub(crate) mod event;
mod global_fermatas;
pub(crate) mod key;
pub(crate) mod kit;
pub(crate) mod layout;
pub(crate) mod measure;
pub(crate) mod note;
pub(crate) mod part;
mod performer;
pub(crate) mod pitch;
pub(crate) mod repeat;
pub(crate) mod root;
pub(crate) mod score;
pub(crate) mod slur;
mod staff_text_frame;
mod system_text;
pub(crate) mod text_frame;
pub(crate) mod time;
pub(crate) mod vendor_directions;
pub(crate) mod vendor_ext;

#[cfg(test)]
mod fixture_sweep;

/// Errors surfaced while translating raw MNX into the engine model.
///
/// All variants represent "the input is schema-valid but the engine
/// doesn't currently represent this value". Add new variants as the
/// engine grows coverage.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum PromoteError {
    /// Raw note-value base outside the engine's supported set
    /// (duplexMaxima, 512th, 1024th, 2048th, 4096th).
    UnsupportedNoteValueBase(String),
    /// Text content is schema-valid but could not be represented by the engine.
    UnsupportedTextContent(String),
    /// A dynamic-group wire object is not one recognized variant.
    UnsupportedDynamicGroup(String),
    /// Retired Viritura navigation data must be written with native MNX fields.
    UnsupportedNavigationExtension(String),
    UnsupportedEventArpeggio,
    /// Instrument-change house style is malformed, or a document uses the retired
    /// single-part doubling extension instead of native performers.
    UnsupportedInstrumentChange(String),
    /// A root `performers` entry references unknown parts or measures.
    InvalidPerformer(String),
    InvalidHarpPedals(String),
    /// A `condensingLabels` entry is malformed or repeats a slot.
    InvalidCondensingLabels(String),
    /// Staff-change references or positions cannot be represented safely.
    InvalidStaffChange(String),
    /// Authored marker text has no owning marker on the same measure.
    MarkerTextWithoutOwner(&'static str),
    /// A `textFrames` entry is malformed or reuses another frame's ID.
    InvalidTextFrame(String),
    /// A globally owned `systemText` entry is malformed or reuses an ID.
    InvalidSystemText(String),
    InvalidGlobalMeasureExtensions(String),
    InvalidGlobalFermata(String),
    InvalidFullMeasureRest(String),
    InvalidTempoInstruction(String),
    InvalidAutoHideEmptyParts(String),
    InvalidBarNumbers(String),
    InvalidPageSetupRole(String),
    InvalidInstrumentNameDisplayDefaults(String),
}

impl std::fmt::Display for PromoteError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::UnsupportedNoteValueBase(s) => {
                write!(
                    f,
                    "MNX note-value base '{s}' is not supported by the engine"
                )
            }
            Self::UnsupportedTextContent(s) => write!(f, "MNX text content is not supported: {s}"),
            Self::UnsupportedDynamicGroup(s) => {
                write!(f, "MNX dynamic group is not supported: {s}")
            }
            Self::UnsupportedNavigationExtension(s) => {
                write!(f, "Retired Viritura navigation extension: {s}")
            }
            Self::UnsupportedEventArpeggio => {
                write!(
                    f,
                    "Legacy event arpeggio is unsupported; use native part-measure arpeggios."
                )
            }
            Self::UnsupportedInstrumentChange(s) => {
                write!(f, "MNX instrument change is not supported: {s}")
            }
            Self::InvalidPerformer(s) => write!(f, "MNX performers: {s}"),
            Self::InvalidHarpPedals(s) => write!(f, "Viritura harpPedals: {s}"),
            Self::InvalidCondensingLabels(s) => write!(f, "Viritura condensingLabels: {s}"),
            Self::InvalidStaffChange(s) => write!(f, "MNX staffChanges: {s}"),
            Self::InvalidTextFrame(reason) => write!(f, "Viritura textFrames: {reason}"),
            Self::InvalidSystemText(reason) => write!(f, "Viritura systemText: {reason}"),
            Self::InvalidGlobalMeasureExtensions(reason) => {
                write!(f, "Viritura global measure extensions: {reason}")
            }
            Self::InvalidGlobalFermata(reason) => write!(f, "Viritura fermatas: {reason}"),
            Self::InvalidFullMeasureRest(reason) => {
                write!(f, "Viritura full-measure rest: {reason}")
            }
            Self::InvalidAutoHideEmptyParts(reason) => {
                write!(f, "Viritura autoHideEmptyParts: {reason}")
            }
            Self::InvalidBarNumbers(reason) => write!(f, "Viritura barNumbers: {reason}"),
            Self::InvalidPageSetupRole(reason) => write!(f, "Viritura pageSetupRole: {reason}"),
            Self::InvalidInstrumentNameDisplayDefaults(reason) => {
                write!(f, "Viritura instrumentNameDisplayDefaults: {reason}")
            }
            Self::InvalidTempoInstruction(reason) => {
                write!(f, "Viritura tempo instruction: {reason}")
            }
            Self::MarkerTextWithoutOwner(owner) => {
                write!(
                    f,
                    "Viritura markerText.{owner} requires a {owner} on the same measure"
                )
            }
        }
    }
}

impl std::error::Error for PromoteError {}

/// Promote a single global-measure JSON value into a [`model::GlobalMeasure`].
///
/// Used by external callers (e.g. WASM patch flow) that need to materialise
/// a measure from JSON without going through the full `parse_mnx` pipeline.
pub fn promote_global_measure_json(
    json: &serde_json::Value,
) -> Result<crate::model::GlobalMeasure, PromoteError> {
    let raw_gm: crate::raw::MeasureGlobal = serde_json::from_value(json.clone())
        .map_err(|e| PromoteError::UnsupportedNoteValueBase(format!("global measure: {e}")))?;
    measure::promote_global_measure_with_json(raw_gm, Some(json))
}

/// Promote a single part-measure JSON value into a [`model::PartMeasure`].
///
/// Used by external callers (e.g. WASM patch flow) that need to materialise
/// a measure from JSON without going through the full `parse_mnx` pipeline.
pub fn promote_part_measure_json(
    json: &serde_json::Value,
) -> Result<crate::model::PartMeasure, PromoteError> {
    // Stub `sequences[].content` so raw::PartMeasure parses past typify's
    // broken flatten union on SequenceContentItem.
    let mut stubbed = json.clone();
    if let Some(seqs) = stubbed.get_mut("sequences").and_then(|s| s.as_array_mut()) {
        for seq in seqs.iter_mut() {
            if let Some(obj) = seq.as_object_mut() {
                obj.insert("content".into(), serde_json::Value::Array(Vec::new()));
            }
        }
    }
    let raw_pm: crate::raw::PartMeasure = serde_json::from_value(stubbed)
        .map_err(|e| PromoteError::UnsupportedNoteValueBase(format!("part measure: {e}")))?;
    measure::promote_part_measure(raw_pm, json)
}
