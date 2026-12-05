use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct TablatureAttrs {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none", rename = "_c")]
    pub comment: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none", rename = "_x")]
    pub extensions: Option<serde_json::Value>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct NoteTablature {
    pub string: i64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub fret: Option<i64>,
    #[serde(flatten)]
    pub attrs: TablatureAttrs,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct StringPitch {
    pub step: String,
    pub octave: i64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub alter: Option<i64>,
    #[serde(flatten)]
    pub attrs: TablatureAttrs,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct StringInfo {
    pub pitch: StringPitch,
    #[serde(flatten)]
    pub attrs: TablatureAttrs,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct StringConfig {
    /// MNX strings are ordered from the top line to the bottom line.
    pub strings: Vec<StringInfo>,
    #[serde(flatten)]
    pub attrs: TablatureAttrs,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct StringConfigPosition {
    pub fraction: (i64, i64),
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        rename = "graceIndex"
    )]
    pub grace_index: Option<i64>,
    #[serde(flatten)]
    pub attrs: TablatureAttrs,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct PositionedStringConfig {
    pub config: StringConfig,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub position: Option<StringConfigPosition>,
    #[serde(flatten)]
    pub attrs: TablatureAttrs,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub(crate) struct ProjectedStringConfig {
    pub position: super::StaffChangePosition,
    /// `None` clears the outgoing tuning for an untuned replacement source.
    pub config: Option<StringConfig>,
}

impl From<crate::raw::NoteTablature> for NoteTablature {
    fn from(raw: crate::raw::NoteTablature) -> Self {
        serde_json::from_value(serde_json::to_value(raw).expect("serializable MNX tablature"))
            .expect("model tablature has the same wire shape as raw MNX")
    }
}

impl From<crate::raw::PositionedStringConfig> for PositionedStringConfig {
    fn from(raw: crate::raw::PositionedStringConfig) -> Self {
        serde_json::from_value(serde_json::to_value(raw).expect("serializable MNX string config"))
            .expect("model string config has the same wire shape as raw MNX")
    }
}
