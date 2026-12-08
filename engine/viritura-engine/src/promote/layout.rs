//! Promote MNX `system-layout` (the `layout` definition) — staves, staff
//! groups, page/system definitions, staff changes.
//!
//! Dispatch for `SystemLayoutContent` (staff vs staff-group) goes via the
//! raw JSON because typify's flatten-union for `SystemLayoutContentItem`
//! silently drops all variants (same bug as `SequenceContentItem`).
//!
//! `_expansion`, `_condensedNumbers`, `_condensedNumberRows` on
//! `LayoutStaff` are TOP-LEVEL `_`-prefixed fields (NOT under `_x.viritura`).

use crate::model::layout::{
    LayoutContent as ModelLayoutContent, LayoutDefinition as ModelLayoutDefinition,
    LayoutGroup as ModelLayoutGroup, LayoutLabelRef as ModelLayoutLabelRef,
    LayoutSource as ModelLayoutSource, LayoutStaff as ModelLayoutStaff,
    PageDefinition as ModelPageDefinition, StaffChange as ModelStaffChange,
    StaffChangeLocation as ModelStaffChangeLocation,
    StaffChangePosition as ModelStaffChangePosition, SystemDefinition as ModelSystemDefinition,
};
use crate::promote::PromoteError;
use crate::raw;

// ─── Leaves ──────────────────────────────────────────────────────────

pub(crate) fn promote_staff_source(r: raw::StaffSource) -> ModelLayoutSource {
    ModelLayoutSource {
        part: String::from(r.part),
        staff: r.staff.map(|s| u32::try_from(s.0).unwrap_or(1)),
        stem: r.stem.map(|s| match s {
            raw::StemDirection::Up => "up".to_string(),
            raw::StemDirection::Down => "down".to_string(),
        }),
        voice: r.voice.map(|v| v.0),
        label: r.label.map(|l| l.0),
        label_ref: r.label_ref.map(promote_label_ref),
    }
}

fn promote_label_ref(r: raw::LabelRef) -> ModelLayoutLabelRef {
    ModelLayoutLabelRef {
        reference: r.ref_,
        target: r.target.map(String::from),
        comment: r.c.map(|comment| comment.0),
        id: r.id.map(String::from),
        extensions: r.x.map(|extensions| {
            serde_json::Value::Object(
                extensions
                    .0
                    .into_iter()
                    .map(|(key, dict)| (String::from(key), serde_json::Value::Object(dict.0)))
                    .collect(),
            )
        }),
    }
}

fn staff_symbol_to_string(s: raw::StaffSymbol) -> String {
    match s {
        raw::StaffSymbol::Bracket => "bracket".into(),
        raw::StaffSymbol::Brace => "brace".into(),
        raw::StaffSymbol::Square => "square".into(),
        raw::StaffSymbol::NoSymbol => "noSymbol".into(),
    }
}

fn barline_style_to_string(s: raw::StaffGroupBarlineStyle) -> String {
    match s {
        raw::StaffGroupBarlineStyle::Individual => "individual".into(),
        raw::StaffGroupBarlineStyle::Instrument => "instrument".into(),
        raw::StaffGroupBarlineStyle::Unified => "unified".into(),
        raw::StaffGroupBarlineStyle::Mensurstrich => "mensurstrich".into(),
    }
}

// ─── Staff (incorporates _expansion / _condensedNumbers extras) ──────

pub(crate) fn promote_staff(r: raw::Staff, original_json: &serde_json::Value) -> ModelLayoutStaff {
    let expansion = original_json
        .get("_expansion")
        .and_then(|v| v.as_bool())
        .unwrap_or(false);
    let condensed_numbers_override = original_json
        .get("_condensedNumbers")
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|x| x.as_u64().and_then(|n| u32::try_from(n).ok()))
                .collect::<Vec<_>>()
        });
    let condensed_number_rows_override = original_json
        .get("_condensedNumberRows")
        .and_then(|v| v.as_array())
        .map(|outer| {
            outer
                .iter()
                .filter_map(|row| row.as_array())
                .map(|row| {
                    row.iter()
                        .filter_map(|x| x.as_u64().and_then(|n| u32::try_from(n).ok()))
                        .collect::<Vec<u32>>()
                })
                .collect::<Vec<_>>()
        });
    ModelLayoutStaff {
        id: r.id.map(String::from),
        sources: r.sources.into_iter().map(promote_staff_source).collect(),
        label: r.label.map(|l| l.0),
        label_ref: r.label_ref.map(promote_label_ref),
        symbol: r.symbol.map(staff_symbol_to_string),
        expansion,
        condensed_numbers_override,
        condensed_number_rows_override,
        tablature: original_json
            .pointer("/_x/viritura/tablature")
            .and_then(|value| serde_json::from_value(value.clone()).ok()),
    }
}

pub(crate) fn promote_staff_group(
    r: raw::StaffGroup,
    original_json: &serde_json::Value,
) -> ModelLayoutGroup {
    let content_json = original_json
        .get("content")
        .cloned()
        .unwrap_or_else(|| serde_json::Value::Array(Vec::new()));
    let content = promote_layout_content_array(content_json);
    ModelLayoutGroup {
        content,
        symbol: r.symbol.map(staff_symbol_to_string),
        label: r.label.map(|l| l.0),
        label_ref: r.label_ref.map(promote_label_ref),
        barline_style: r.barline_style.map(barline_style_to_string),
        show_group_name: original_json
            .pointer("/_x/viritura/showGroupName")
            .and_then(serde_json::Value::as_bool)
            .unwrap_or(false),
    }
}

/// Dispatch a single layout content item from raw JSON (typify flatten-union
/// is broken; see [`super::event::promote_sequence_content_item`]).
pub(crate) fn promote_layout_content_item(v: serde_json::Value) -> Option<ModelLayoutContent> {
    let type_str = v.get("type").and_then(|t| t.as_str()).map(str::to_owned);
    match type_str.as_deref() {
        Some("group") => {
            // Replace `content` with empty so raw::StaffGroup parses (its
            // SystemLayoutContent typify alias is broken).
            let mut obj = v.as_object().cloned()?;
            obj.insert("content".into(), serde_json::Value::Array(Vec::new()));
            let g: raw::StaffGroup = serde_json::from_value(serde_json::Value::Object(obj)).ok()?;
            Some(ModelLayoutContent::Group(promote_staff_group(g, &v)))
        }
        Some("staff") => {
            let s: raw::Staff = serde_json::from_value(v.clone()).ok()?;
            Some(ModelLayoutContent::Staff(promote_staff(s, &v)))
        }
        _ => None,
    }
}

pub(crate) fn promote_layout_content_array(
    content_json: serde_json::Value,
) -> Vec<ModelLayoutContent> {
    match content_json {
        serde_json::Value::Array(arr) => arr
            .into_iter()
            .filter_map(promote_layout_content_item)
            .collect(),
        _ => Vec::new(),
    }
}

pub(crate) fn promote_system_layout(
    r: raw::SystemLayout,
    original_json: &serde_json::Value,
) -> ModelLayoutDefinition {
    let id = r.id.map(String::from).unwrap_or_default();
    let content_json = original_json
        .get("content")
        .cloned()
        .unwrap_or_else(|| serde_json::Value::Array(Vec::new()));
    ModelLayoutDefinition {
        id,
        content: promote_layout_content_array(content_json),
    }
}

// ─── StaffChange / Page / System ─────────────────────────────────────

fn promote_change_location(
    r: raw::MeasureRhythmicPosition,
) -> Result<ModelStaffChangeLocation, PromoteError> {
    let [numerator, denominator] = r.position.fraction.0;
    let invalid = || {
        PromoteError::InvalidStaffChange("positions need a nonnegative fraction with a positive denominator and a nonnegative graceIndex".into())
    };
    let numerator = u64::try_from(numerator.0).map_err(|_| invalid())?;
    let denominator = u64::try_from(denominator.0).map_err(|_| invalid())?;
    if denominator == 0 {
        return Err(invalid());
    }
    let grace_index = r
        .position
        .grace_index
        .map(|index| u64::try_from(index.0).map_err(|_| invalid()))
        .transpose()?;
    Ok(ModelStaffChangeLocation {
        measure: String::from(r.measure),
        position: ModelStaffChangePosition {
            fraction: (numerator, denominator),
            grace_index,
        },
    })
}

fn promote_staff_change(r: raw::StaffChange) -> Result<ModelStaffChange, PromoteError> {
    Ok(ModelStaffChange {
        id: r.id.map(String::from),
        staff: String::from(r.staff),
        start: promote_change_location(r.start)?,
        end: r.end.map(promote_change_location).transpose()?,
        sources: r.sources.into_iter().map(promote_staff_source).collect(),
    })
}

pub(crate) fn promote_system(r: raw::System) -> Result<ModelSystemDefinition, PromoteError> {
    Ok(ModelSystemDefinition {
        layout: r.layout.map(String::from),
        measure: String::from(r.measure),
        staff_changes: r
            .staff_changes
            .into_iter()
            .map(promote_staff_change)
            .collect::<Result<_, _>>()?,
    })
}

pub(crate) fn promote_page(r: raw::Page) -> Result<ModelPageDefinition, PromoteError> {
    Ok(ModelPageDefinition {
        layout: r.layout.map(String::from),
        systems: r
            .systems
            .into_iter()
            .map(promote_system)
            .collect::<Result<_, _>>()?,
    })
}

#[allow(dead_code)] // wired up in chunk 8
pub(crate) fn _layout_promote_error_marker(_: PromoteError) {}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn promotes_simple_staff() {
        let json = r#"{
            "type": "staff",
            "sources": [{"part": "p1"}],
            "label": "Violin I"
        }"#;
        let v: serde_json::Value = serde_json::from_str(json).unwrap();
        let item = promote_layout_content_item(v).unwrap();
        match item {
            ModelLayoutContent::Staff(s) => {
                assert_eq!(s.sources.len(), 1);
                assert_eq!(s.sources[0].part, "p1");
                assert_eq!(s.label.as_deref(), Some("Violin I"));
            }
            _ => panic!("expected Staff"),
        }
    }

    #[test]
    fn promotes_staff_with_expansion_flag() {
        let json = r#"{
            "type": "staff",
            "sources": [{"part": "p1"}],
            "_expansion": true,
            "_condensedNumbers": [2, 1]
        }"#;
        let v: serde_json::Value = serde_json::from_str(json).unwrap();
        let item = promote_layout_content_item(v).unwrap();
        match item {
            ModelLayoutContent::Staff(s) => {
                assert!(s.expansion);
                assert_eq!(
                    s.condensed_numbers_override.as_deref(),
                    Some(&[2u32, 1][..])
                );
            }
            _ => panic!("expected Staff"),
        }
    }

    #[test]
    fn promotes_group_with_nested_staff() {
        let json = r#"{
            "type": "group",
            "symbol": "bracket",
            "content": [
                {"type": "staff", "sources": [{"part": "p1"}]},
                {"type": "staff", "sources": [{"part": "p2"}]}
            ]
        }"#;
        let v: serde_json::Value = serde_json::from_str(json).unwrap();
        let item = promote_layout_content_item(v).unwrap();
        match item {
            ModelLayoutContent::Group(g) => {
                assert_eq!(g.symbol.as_deref(), Some("bracket"));
                assert_eq!(g.content.len(), 2);
            }
            _ => panic!("expected Group"),
        }
    }
}
