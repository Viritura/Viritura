//! Instrument identity of a part (`_x.viritura` on a part).
//!
//! A part's instrument and transposition are static. A player who changes
//! instrument is a native MNX performer of several parts; see
//! [`super::performer`].

use serde::{Deserialize, Serialize};

/// Whether a part's automatic instrument name states its key.
pub use crate::raw_viritura::PartExtensionsTranspositionInName as TranspositionInName;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Default)]
#[serde(rename_all = "camelCase")]
pub struct PartInstrumentExtensions {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub instrument_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub transposition_in_name: Option<TranspositionInName>,
    /// Replaces the generated label at each performer change to this part.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub change_label_text: Option<String>,
    /// Replaces the generated advance reminder before each change to this part.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub change_reminder_text: Option<String>,
}
