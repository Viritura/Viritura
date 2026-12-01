use serde::{Deserialize, Serialize};

/// Barline type — re-exported from the MNX raw schema.
///
/// The decoded model uses the MNX `barline-type` enum verbatim (11 variants:
/// `Regular`, `Dotted`, `Dashed`, `Heavy`, `Double`, `Final`, `HeavyLight`,
/// `HeavyHeavy`, `Tick`, `Short`, `NoBarline`). Repeat barlines are *not* part
/// of this enum — MNX represents them as separate `measure.repeatStart` and
/// `measure.repeatEnd` sibling objects, which the decoded model preserves
/// faithfully on `Measure`.
pub use crate::raw::BarlineType;

/// Effective barline resolved from a measure's style and repeat markers.
/// This is derived layout state, not part of the serialized MNX model.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub(crate) enum ResolvedBarlineKind {
    Regular,
    Dotted,
    Dashed,
    Heavy,
    Double,
    Final,
    HeavyLight,
    HeavyHeavy,
    Tick,
    Short,
    NoBarline,
    RepeatStart,
    RepeatEnd,
    RepeatBoth,
}

impl From<BarlineType> for ResolvedBarlineKind {
    fn from(bt: BarlineType) -> Self {
        match bt {
            BarlineType::Regular => Self::Regular,
            BarlineType::Dotted => Self::Dotted,
            BarlineType::Dashed => Self::Dashed,
            BarlineType::Heavy => Self::Heavy,
            BarlineType::Double => Self::Double,
            BarlineType::Final => Self::Final,
            BarlineType::HeavyLight => Self::HeavyLight,
            BarlineType::HeavyHeavy => Self::HeavyHeavy,
            BarlineType::Tick => Self::Tick,
            BarlineType::Short => Self::Short,
            BarlineType::NoBarline => Self::NoBarline,
        }
    }
}

impl From<&BarlineType> for ResolvedBarlineKind {
    fn from(bt: &BarlineType) -> Self {
        Self::from(*bt)
    }
}

impl ResolvedBarlineKind {
    /// Resolve a boundary from adjacent repeat markers, authored barline, and
    /// the default style.
    pub(crate) fn at_boundary(
        prev_has_repeat_end: bool,
        next_has_repeat_start: bool,
        prev_barline_type: Option<&BarlineType>,
        fallback: BarlineType,
    ) -> Self {
        match (prev_has_repeat_end, next_has_repeat_start) {
            (true, true) => Self::RepeatBoth,
            (true, false) => Self::RepeatEnd,
            (false, true) => Self::RepeatStart,
            (false, false) => Self::from(prev_barline_type.copied().unwrap_or(fallback)),
        }
    }
}

/// Barline definition.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Barline {
    #[serde(rename = "type")]
    pub barline_type: BarlineType,
}
