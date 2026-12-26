//! Runtime MNX-schema validator for the Rust engine.
//!
//! Rust mirror of `packages/format/src/mnx/validator.ts`. Compiles the MNX
//! JSON Schema once (lazily) and exposes guard / validate / assert helpers
//! that narrow `serde_json::Value` to a schema- and semantically conformant
//! `RawScore`.
//!
//! The schema source is `src/mnx-schema.json`, copied next to `raw.rs` by
//! `viritura-codegen` so the engine is self-contained at compile time
//! (no runtime file IO, no need to ship the schema separately).
//!
//! Once `promote(raw: RawScore) -> Score` exists, the full type-safe
//! pipeline becomes:
//!
//! ```text
//! Value ──assert_raw_score──▶ RawScore ──promote──▶ Score
//! ```
//!
//! …matching the TS `assertRawScore → promote` sandwich.

mod extensions;
mod labels;
mod lyrics;
mod multimeasure_rests;
mod performers;
pub(crate) mod staff_changes;
pub(crate) use extensions::{
    validate_staff_text_frame, validate_swing, validate_system_text, validate_tempo_extensions,
    validate_tempo_instruction,
};

use std::collections::HashSet;
use std::fmt;
use std::sync::OnceLock;

use jsonschema::Validator;
use serde_json::Value;

use crate::raw;

/// Raw MNX schema JSON, embedded at compile time. Updated by
/// `pnpm gen:raw:rust` alongside `raw.rs`.
const MNX_SCHEMA_JSON: &str = include_str!("mnx-schema.json");

/// Type alias for clarity: the typify-generated root schema type.
///
/// typify names the MNX document `Root` (the top-level schema has no
/// `title`). We re-export it as `RawScore` so the Rust API matches the TS
/// shape (`RawScore` in `@viritura/format`) and consumers don't have to
/// reach into `raw::` for the most common type.
pub type RawScore = raw::Root;

/// A single schema-validation error, normalised for downstream display.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RawScoreValidationError {
    /// JSON pointer into the input value, e.g. "/parts/0/measures/2/clefs".
    /// Empty string when the error applies at the root.
    pub pointer: String,
    /// Human-readable description of what went wrong.
    pub message: String,
    /// The schema or semantic keyword that triggered the error.
    pub keyword: String,
}

impl fmt::Display for RawScoreValidationError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        let pointer = if self.pointer.is_empty() {
            "(root)"
        } else {
            &self.pointer
        };
        write!(f, "{pointer}: {} [{}]", self.message, self.keyword)
    }
}

/// Result of a non-throwing validation check.
#[derive(Debug, Clone)]
pub enum RawScoreValidationResult {
    /// The value matches the MNX schema and semantic constraints.
    Ok,
    /// The value failed validation; one error per offending field.
    Err(Vec<RawScoreValidationError>),
}

/// Thrown by `assert_raw_score` when validation fails. Carries every error
/// validation reported (not just the first), so callers can render a full
/// problem report.
#[derive(Debug, Clone)]
pub struct RawScoreValidationFailure {
    pub errors: Vec<RawScoreValidationError>,
}

impl fmt::Display for RawScoreValidationFailure {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        // Match the TS formatter: show the count plus the first 8 errors.
        writeln!(
            f,
            "MNX validation failed ({} error{}):",
            self.errors.len(),
            if self.errors.len() == 1 { "" } else { "s" }
        )?;
        for err in self.errors.iter().take(8) {
            writeln!(f, "  {err}")?;
        }
        if self.errors.len() > 8 {
            writeln!(f, "  … and {} more", self.errors.len() - 8)?;
        }
        Ok(())
    }
}

impl std::error::Error for RawScoreValidationFailure {}

/// Lazily-compiled MNX schema validator. Compilation walks the entire MNX
/// schema graph and is non-trivial (~a few ms), so we do it once.
fn schema() -> &'static Validator {
    static COMPILED: OnceLock<Validator> = OnceLock::new();
    COMPILED.get_or_init(|| {
        let value: Value = serde_json::from_str(MNX_SCHEMA_JSON)
            .expect("embedded MNX schema is valid JSON (checked at codegen time)");
        Validator::options()
            .with_draft(jsonschema::Draft::Draft202012)
            .build(&value)
            .expect("embedded MNX schema compiles as a valid JSON Schema (draft 2020-12)")
    })
}

/// Map a `jsonschema::ValidationError` into our normalised shape.
fn normalise_error(err: jsonschema::ValidationError<'_>) -> RawScoreValidationError {
    let pointer = err.instance_path.to_string();
    let keyword = format!("{:?}", err.kind);
    RawScoreValidationError {
        pointer,
        message: err.to_string(),
        // `kind` is an enum; its Debug representation is sufficient for
        // discriminating errors downstream. Renderable display goes through
        // `message`.
        keyword,
    }
}

fn dynamic_error(
    pointer: String,
    message: impl Into<String>,
    keyword: &str,
) -> RawScoreValidationError {
    RawScoreValidationError {
        pointer,
        message: message.into(),
        keyword: keyword.into(),
    }
}

fn semantic_dynamic_errors(value: &Value) -> Vec<RawScoreValidationError> {
    let measure_ids: HashSet<&str> = value
        .pointer("/global/measures")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(|measure| measure.get("id").and_then(Value::as_str))
        .collect();
    let mut ids = HashSet::new();
    let mut errors = Vec::new();
    let Some(parts) = value.get("parts").and_then(Value::as_array) else {
        return errors;
    };
    for (part_index, part) in parts.iter().enumerate() {
        let staves = part.get("staves").and_then(Value::as_u64).unwrap_or(1);
        let Some(measures) = part.get("measures").and_then(Value::as_array) else {
            continue;
        };
        for (measure_index, measure) in measures.iter().enumerate() {
            let Some(groups) = measure.get("dynamics").and_then(Value::as_array) else {
                continue;
            };
            for (group_index, group) in groups.iter().enumerate() {
                let pointer =
                    format!("/parts/{part_index}/measures/{measure_index}/dynamics/{group_index}");
                let group_type = group.get("type").and_then(Value::as_str);
                let required = match group_type {
                    Some("immediate" | "accent") => &["value"][..],
                    Some("gradual") => &["end", "wedgeType"][..],
                    Some("relative") => &["relativeValue"][..],
                    _ => &[][..],
                };
                for field in required {
                    if group.get(*field).is_none() {
                        errors.push(dynamic_error(
                            format!("{pointer}/{field}"),
                            format!(
                                "dynamic group type {} requires {field}",
                                group_type.unwrap_or("unknown")
                            ),
                            "semantic-required",
                        ));
                    }
                }
                if let Some(id) = group.get("id").and_then(Value::as_str) {
                    if !ids.insert(id) {
                        errors.push(dynamic_error(
                            format!("{pointer}/id"),
                            format!("duplicate dynamic-group id {id}"),
                            "unique-id",
                        ));
                    }
                }
                if let Some(end_measure) = group.pointer("/end/measure").and_then(Value::as_str) {
                    if !measure_ids.contains(end_measure) {
                        errors.push(dynamic_error(
                            format!("{pointer}/end/measure"),
                            format!("unknown gradual end measure {end_measure}"),
                            "reference",
                        ));
                    }
                }
                let staff = group.get("staff").and_then(Value::as_u64);
                if staff.is_some_and(|number| number == 0 || number > staves) {
                    errors.push(dynamic_error(
                        format!("{pointer}/staff"),
                        format!("staff must address one of the part's {staves} staves"),
                        "range",
                    ));
                }
                if let Some(glyphs) = group.get("glyphs").and_then(Value::as_array) {
                    for (glyph_index, glyph) in glyphs.iter().enumerate() {
                        if glyph.as_str().is_none_or(|name| {
                            crate::render::smufl::smufl::smufl_name_to_codepoint(name).is_none()
                        }) {
                            errors.push(dynamic_error(
                                format!("{pointer}/glyphs/{glyph_index}"),
                                "unknown SMuFL dynamic glyph name",
                                "glyph",
                            ));
                        }
                    }
                }
            }
        }
    }
    errors
}

fn collect_kit_note_errors(
    content: &[Value],
    component_ids: &HashSet<&str>,
    pointer: &str,
    errors: &mut Vec<RawScoreValidationError>,
) {
    for (item_index, item) in content.iter().enumerate() {
        let item_pointer = format!("{pointer}/{item_index}");
        if let Some(notes) = item.get("kitNotes").and_then(Value::as_array) {
            for (note_index, note) in notes.iter().enumerate() {
                let Some(component) = note.get("kitComponent").and_then(Value::as_str) else {
                    continue;
                };
                if !component_ids.contains(component) {
                    errors.push(dynamic_error(
                        format!("{item_pointer}/kitNotes/{note_index}/kitComponent"),
                        format!("unknown kit component {component}"),
                        "reference",
                    ));
                }
            }
        }
        if let Some(inner) = item.get("content").and_then(Value::as_array) {
            collect_kit_note_errors(
                inner,
                component_ids,
                &format!("{item_pointer}/content"),
                errors,
            );
        }
    }
}

fn semantic_kit_errors(value: &Value) -> Vec<RawScoreValidationError> {
    let sound_ids: HashSet<&str> = value
        .pointer("/global/sounds")
        .and_then(Value::as_object)
        .into_iter()
        .flat_map(|sounds| sounds.keys().map(String::as_str))
        .collect();
    let mut errors = Vec::new();
    let Some(parts) = value.get("parts").and_then(Value::as_array) else {
        return errors;
    };
    for (part_index, part) in parts.iter().enumerate() {
        let kit = part.get("kit").and_then(Value::as_object);
        let component_ids: HashSet<&str> = kit
            .into_iter()
            .flat_map(|components| components.keys().map(String::as_str))
            .collect();
        if let Some(components) = kit {
            for (component_id, component) in components {
                if let Some(sound) = component.get("sound").and_then(Value::as_str) {
                    if !sound_ids.contains(sound) {
                        errors.push(dynamic_error(
                            format!("/parts/{part_index}/kit/{component_id}/sound"),
                            format!("unknown global sound {sound}"),
                            "reference",
                        ));
                    }
                }
            }
        }
        let Some(measures) = part.get("measures").and_then(Value::as_array) else {
            continue;
        };
        for (measure_index, measure) in measures.iter().enumerate() {
            let Some(sequences) = measure.get("sequences").and_then(Value::as_array) else {
                continue;
            };
            for (sequence_index, sequence) in sequences.iter().enumerate() {
                let Some(content) = sequence.get("content").and_then(Value::as_array) else {
                    continue;
                };
                collect_kit_note_errors(
                    content,
                    &component_ids,
                    &format!(
                        "/parts/{part_index}/measures/{measure_index}/sequences/{sequence_index}/content"
                    ),
                    &mut errors,
                );
            }
        }
    }
    errors
}

fn semantic_beat_structure_errors(value: &Value) -> Vec<RawScoreValidationError> {
    let mut errors = Vec::new();
    let Some(measures) = value.pointer("/global/measures").and_then(Value::as_array) else {
        return errors;
    };
    for (measure_index, measure) in measures.iter().enumerate() {
        let Some(time) = measure.get("time") else {
            continue;
        };
        let Some(groups) = time
            .pointer("/_x/viritura/beatStructure")
            .and_then(Value::as_array)
        else {
            continue;
        };
        let count = time.get("count").and_then(Value::as_f64).unwrap_or(0.0);
        let total = groups.iter().filter_map(Value::as_f64).sum::<f64>();
        if (total - count).abs() > f64::EPSILON {
            errors.push(dynamic_error(
                format!("/global/measures/{measure_index}/time/_x/viritura/beatStructure"),
                format!("beatStructure values must sum to time.count ({count})"),
                "sum",
            ));
        }
    }
    errors
}

/// Effective global (count, unit) at every measure index, computed in a
/// single forward pass over `/global/measures` (each measure inherits the
/// prior explicit `time` until a new one is authored). Defaults to 4/4.
fn global_effective_time_signatures(value: &Value) -> Vec<(f64, f64)> {
    let Some(measures) = value.pointer("/global/measures").and_then(Value::as_array) else {
        return Vec::new();
    };
    let mut current = (4.0, 4.0);
    measures
        .iter()
        .map(|measure| {
            if let Some(time) = measure.get("time") {
                let count = time.get("count").and_then(Value::as_f64);
                let unit = time.get("unit").and_then(Value::as_f64);
                if let (Some(count), Some(unit)) = (count, unit) {
                    current = (count, unit);
                }
            }
            current
        })
        .collect()
}

/// Semantic checks for `_x.viritura.staffMeters` on part measures:
/// a staff-local meter's own `beatStructure` must sum to its `count` (same
/// rule as a global time signature's), and a `sharedDuration` declaration's
/// measure duration must equal the global measure's duration at that point
/// — `fitMeasure` has no duration constraint since it derives its own ratio.
fn semantic_staff_meter_errors(value: &Value) -> Vec<RawScoreValidationError> {
    let mut errors = Vec::new();
    let global_time_at = global_effective_time_signatures(value);
    let Some(parts) = value.get("parts").and_then(Value::as_array) else {
        return errors;
    };
    for (part_index, part) in parts.iter().enumerate() {
        let Some(measures) = part.get("measures").and_then(Value::as_array) else {
            continue;
        };
        let mut inherited_shared_durations: std::collections::HashMap<u64, (f64, String)> =
            std::collections::HashMap::new();
        for (measure_index, measure) in measures.iter().enumerate() {
            let staff_meters = measure
                .pointer("/_x/viritura/staffMeters")
                .and_then(Value::as_array);
            let (global_count, global_unit) = global_time_at
                .get(measure_index)
                .copied()
                .unwrap_or((4.0, 4.0));
            let global_beats = global_count * 4.0 / global_unit;
            let mut changed_staves = std::collections::HashSet::new();
            if let Some(staff_meters) = staff_meters {
                for (entry_index, entry) in staff_meters.iter().enumerate() {
                    let pointer_base = format!(
                        "/parts/{part_index}/measures/{measure_index}/_x/viritura/staffMeters/{entry_index}"
                    );
                    let staff = entry.get("staff").and_then(Value::as_u64).unwrap_or(1);
                    changed_staves.insert(staff);
                    let Some(meter) = entry.get("meter") else {
                        // A reset entry (`useGlobal: true`) ends inheritance.
                        inherited_shared_durations.remove(&staff);
                        continue;
                    };
                    let count = meter.get("count").and_then(Value::as_f64).unwrap_or(0.0);
                    let unit = meter.get("unit").and_then(Value::as_f64).unwrap_or(4.0);
                    if let Some(groups) = meter.get("beatStructure").and_then(Value::as_array) {
                        let total = groups.iter().filter_map(Value::as_f64).sum::<f64>();
                        if (total - count).abs() > f64::EPSILON {
                            errors.push(dynamic_error(
                                format!("{pointer_base}/meter/beatStructure"),
                                format!("beatStructure values must sum to meter.count ({count})"),
                                "sum",
                            ));
                        }
                    }
                    if entry.get("synchronization").and_then(Value::as_str)
                        == Some("sharedDuration")
                    {
                        let local_beats = count * 4.0 / unit;
                        if (local_beats - global_beats).abs() > f64::EPSILON {
                            errors.push(dynamic_error(
                                format!("{pointer_base}/synchronization"),
                                format!(
                                    "sharedDuration requires equal measure durations at measure {measure_index}: staff-local meter is {local_beats} quarter-note beats, global measure is {global_beats}"
                                ),
                                "duration",
                            ));
                        } else {
                            inherited_shared_durations.insert(
                                staff,
                                (local_beats, format!("{pointer_base}/synchronization")),
                            );
                        }
                    } else {
                        inherited_shared_durations.remove(&staff);
                    }
                }
            }
            for (staff, (local_beats, declaration_pointer)) in &inherited_shared_durations {
                if changed_staves.contains(staff) {
                    continue;
                }
                if (local_beats - global_beats).abs() > f64::EPSILON {
                    errors.push(dynamic_error(
                        declaration_pointer.clone(),
                        format!(
                            "sharedDuration requires equal measure durations at measure {measure_index}: staff-local meter is {local_beats} quarter-note beats, global measure is {global_beats}"
                        ),
                        "duration",
                    ));
                }
            }
        }
    }
    errors
}

/// Validate a JSON value against the MNX schema and semantic constraints,
/// returning a structured result. Does not throw.
#[must_use]
pub fn validate_raw_score(value: &Value) -> RawScoreValidationResult {
    if let Err(error) = staff_changes::reject_legacy(value) {
        return RawScoreValidationResult::Err(vec![error]);
    }
    let mut errors = schema()
        .validate(value)
        .err()
        .map(|reported| reported.map(normalise_error).collect::<Vec<_>>())
        .unwrap_or_default();
    if errors.is_empty() {
        if let Err(error) = staff_changes::validate(value) {
            errors.push(error);
        }
    }
    errors.extend(semantic_dynamic_errors(value));
    errors.extend(semantic_kit_errors(value));
    errors.extend(semantic_beat_structure_errors(value));
    errors.extend(multimeasure_rests::errors(value));
    errors.extend(semantic_staff_meter_errors(value));
    errors.extend(labels::errors(value));
    errors.extend(performers::errors(value));
    errors.extend(lyrics::errors(value));
    errors.extend(extensions::extension_errors(value));
    if errors.is_empty() {
        RawScoreValidationResult::Ok
    } else {
        RawScoreValidationResult::Err(errors)
    }
}

/// Cheap boolean check: does `value` conform to the MNX schema and semantic constraints?
///
/// Use this when you only care about pass/fail and don't need error details.
#[must_use]
pub fn is_raw_score(value: &Value) -> bool {
    schema().is_valid(value)
        && staff_changes::validate(value).is_ok()
        && semantic_dynamic_errors(value).is_empty()
        && semantic_kit_errors(value).is_empty()
        && semantic_beat_structure_errors(value).is_empty()
        && multimeasure_rests::errors(value).is_empty()
        && semantic_staff_meter_errors(value).is_empty()
        && labels::errors(value).is_empty()
        && performers::errors(value).is_empty()
        && lyrics::errors(value).is_empty()
        && extensions::extension_errors(value).is_empty()
}

/// Validate score-level multimeasure-rest references, bounds, and overlaps.
///
/// This focused check can be used by consumers that accept MNX extensions
/// outside the schema but still need safe multimeasure-rest ranges.
pub fn validate_multimeasure_rest_ranges(value: &Value) -> Result<(), RawScoreValidationFailure> {
    let errors = multimeasure_rests::errors(value);
    if errors.is_empty() {
        Ok(())
    } else {
        Err(RawScoreValidationFailure { errors })
    }
}

/// Validate `value` against the MNX schema and semantic constraints, returning
/// the parsed `RawScore` on success or a `RawScoreValidationFailure` carrying
/// every validation error on failure.
///
/// This is the strict entry point — equivalent to TS `assertRawScore` +
/// the implicit narrowing that follows it. Once `promote(raw)` exists, it
/// will form the first half of the validate→promote sandwich.
///
/// # Errors
///
/// Returns `RawScoreValidationFailure` when the value fails schema or semantic
/// validation. The failure carries every error reported (not just the first).
pub fn assert_raw_score(value: &Value) -> Result<RawScore, RawScoreValidationFailure> {
    if let RawScoreValidationResult::Err(errors) = validate_raw_score(value) {
        return Err(RawScoreValidationFailure { errors });
    }
    // Schema-validated value deserialises into RawScore by construction; a
    // failure here would indicate a bug in the codegen (typify-generated
    // structs not matching the schema they were generated from).
    serde_json::from_value::<RawScore>(value.clone()).map_err(|e| RawScoreValidationFailure {
        errors: vec![RawScoreValidationError {
            pointer: String::new(),
            message: format!("internal: schema-valid MNX failed to decode into RawScore: {e}"),
            keyword: "deserialize".to_string(),
        }],
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn minimal_valid_mnx() -> Value {
        serde_json::json!({
            "mnx": { "version": 1 },
            "global": { "measures": [] },
            "parts": []
        })
    }

    #[test]
    fn schema_compiles() {
        // Compiling the schema is the most fragile part of this module —
        // if the embedded schema drifts into something jsonschema can't
        // handle, this test catches it before any consumer does.
        let _ = schema();
    }

    #[test]
    fn minimal_mnx_validates() {
        assert!(is_raw_score(&minimal_valid_mnx()));
    }

    #[test]
    fn empty_object_does_not_validate() {
        assert!(!is_raw_score(&serde_json::json!({})));
    }

    #[test]
    fn assert_returns_raw_score_for_valid_input() {
        let raw = assert_raw_score(&minimal_valid_mnx()).expect("minimal MNX is valid");
        // VersionNumber is a typify newtype around i64; deref for comparison.
        assert_eq!(*raw.mnx.version, 1);
    }

    #[test]
    fn assert_returns_errors_for_invalid_input() {
        let err = assert_raw_score(&serde_json::json!({}))
            .expect_err("empty object should fail validation");
        assert!(
            !err.errors.is_empty(),
            "expected at least one validation error"
        );
    }

    #[test]
    fn accepts_in_bounds_adjacent_multimeasure_rests_in_separate_scores() {
        let value = serde_json::json!({
            "mnx": { "version": 1 },
            "global": { "measures": [{"id": "m1"}, {"id": "m2"}, {"id": "m3"}] },
            "parts": [],
            "scores": [
                {
                    "name": "Full score",
                    "multimeasureRests": [
                        {"start": "m1", "duration": 2.0},
                        {"start": "m3", "duration": 1}
                    ]
                },
                {
                    "name": "Part",
                    "multimeasureRests": [{"start": "m1", "duration": 2}]
                }
            ]
        });
        assert!(is_raw_score(&value));
    }

    #[test]
    fn rejects_multimeasure_rest_start_that_is_not_a_global_measure() {
        let value = serde_json::json!({
            "mnx": { "version": 1 },
            "global": { "measures": [{"id": "m1"}] },
            "parts": [],
            "scores": [{
                "name": "Full score",
                "multimeasureRests": [{"start": "missing", "duration": 1}]
            }]
        });
        let RawScoreValidationResult::Err(errors) = validate_raw_score(&value) else {
            panic!("unknown MMR start must fail validation");
        };
        assert!(errors.iter().any(|error| {
            error.pointer == "/scores/0/multimeasureRests/0/start" && error.keyword == "reference"
        }));
    }

    #[test]
    fn rejects_multimeasure_rest_that_extends_past_global_measures() {
        let value = serde_json::json!({
            "mnx": { "version": 1 },
            "global": { "measures": [{"id": "m1"}, {"id": "m2"}] },
            "parts": [],
            "scores": [{
                "name": "Full score",
                "multimeasureRests": [{"start": "m2", "duration": 2}]
            }]
        });
        let RawScoreValidationResult::Err(errors) = validate_raw_score(&value) else {
            panic!("overlong MMR must fail validation");
        };
        assert!(errors.iter().any(|error| {
            error.pointer == "/scores/0/multimeasureRests/0/duration" && error.keyword == "range"
        }));
    }

    #[test]
    fn rejects_overlapping_multimeasure_rests_in_one_score() {
        let value = serde_json::json!({
            "mnx": { "version": 1 },
            "global": { "measures": [{"id": "m1"}, {"id": "m2"}, {"id": "m3"}] },
            "parts": [],
            "scores": [{
                "name": "Full score",
                "multimeasureRests": [
                    {"start": "m1", "duration": 2},
                    {"start": "m2", "duration": 2}
                ]
            }]
        });
        let RawScoreValidationResult::Err(errors) = validate_raw_score(&value) else {
            panic!("overlapping MMRs must fail validation");
        };
        assert!(errors.iter().any(|error| {
            error.pointer == "/scores/0/multimeasureRests/1"
                && error.keyword == "overlap"
                && error.message.contains("index 0")
        }));
        assert!(crate::parse::parse_mnx_strict_value(&value).is_err());
    }

    #[test]
    fn rejects_unknown_nested_viritura_extension_property() {
        let value = serde_json::json!({
            "mnx": { "version": 1 },
            "global": { "measures": [{}] },
            "parts": [{ "measures": [{ "sequences": [{ "content": [{
                "duration": { "base": "quarter" },
                "notes": [{ "pitch": { "step": "C", "octave": 4 } }],
                "_x": { "viritura": { "inventedProperty": true } }
            }] }] }] }]
        });
        let RawScoreValidationResult::Err(errors) = validate_raw_score(&value) else {
            panic!("unknown nested extension property should fail validation");
        };
        assert!(errors.iter().any(|error| {
            error.pointer == "/parts/0/measures/0/sequences/0/content/0/_x/viritura"
        }));
    }

    #[test]
    fn validates_slash_notation_mode_on_noteheads() {
        let mut value = serde_json::json!({
            "mnx": { "version": 1 },
            "global": { "measures": [{}] },
            "parts": [{ "measures": [{ "sequences": [{ "content": [{
                "duration": { "base": "whole" },
                "notes": [{ "pitch": { "step": "C", "octave": 4 },
                    "notehead": { "shape": "slash", "_x": { "viritura": { "slashNotation": "free" } } }
                }]
            }] }] }] }]
        });
        assert!(is_raw_score(&value));
        let pointer =
            "/parts/0/measures/0/sequences/0/content/0/notes/0/notehead/_x/viritura/slashNotation";
        *value.pointer_mut(pointer).unwrap() = serde_json::json!("random");
        let RawScoreValidationResult::Err(errors) = validate_raw_score(&value) else {
            panic!("unknown slash notation mode should fail validation");
        };
        assert!(errors.iter().any(|error| error.pointer == pointer));
    }

    #[test]
    fn accepts_valid_time_signature_beat_structure() {
        let value = serde_json::json!({
            "mnx": { "version": 1 },
            "global": { "measures": [{
                "time": {
                    "count": 9,
                    "unit": 8,
                    "_x": { "viritura": { "beatStructure": [2, 3, 2, 2] } }
                }
            }] },
            "parts": [{ "measures": [{ "sequences": [] }] }]
        });
        assert!(is_raw_score(&value));
    }

    #[test]
    fn accepts_integer_valued_decimal_beat_structure() {
        let value = serde_json::json!({
            "mnx": { "version": 1 },
            "global": { "measures": [{
                "time": {
                    "count": 9.0,
                    "unit": 8,
                    "_x": { "viritura": { "beatStructure": [2.0, 3, 2, 2] } }
                }
            }] },
            "parts": [{ "measures": [{ "sequences": [] }] }]
        });
        assert!(is_raw_score(&value));
    }

    #[test]
    fn rejects_time_signature_beat_structure_with_wrong_sum() {
        let value = serde_json::json!({
            "mnx": { "version": 1 },
            "global": { "measures": [{
                "time": {
                    "count": 9,
                    "unit": 8,
                    "_x": { "viritura": { "beatStructure": [2, 3, 2] } }
                }
            }] },
            "parts": [{ "measures": [{ "sequences": [] }] }]
        });
        let RawScoreValidationResult::Err(errors) = validate_raw_score(&value) else {
            panic!("invalid beatStructure should fail validation");
        };
        assert!(errors.iter().any(|error| {
            error.pointer == "/global/measures/0/time/_x/viritura/beatStructure"
                && error.keyword == "sum"
        }));
    }

    #[test]
    fn accepts_shared_duration_staff_meter_with_equal_measure_duration() {
        // Global 3/4 (3 beats) vs staff-local 6/8 (6*4/8 = 3 beats): equal.
        let value = serde_json::json!({
            "mnx": { "version": 1 },
            "global": { "measures": [{ "time": { "count": 3, "unit": 4 } }] },
            "parts": [{ "measures": [{
                "sequences": [],
                "_x": { "viritura": { "staffMeters": [
                    { "staff": 1, "meter": { "count": 6, "unit": 8 }, "synchronization": "sharedDuration" }
                ] } }
            }] }]
        });
        assert!(is_raw_score(&value));
    }

    #[test]
    fn rejects_shared_duration_staff_meter_with_unequal_measure_duration() {
        // Global 4/4 (4 beats) vs staff-local 6/8 (3 beats): not equal.
        let value = serde_json::json!({
            "mnx": { "version": 1 },
            "global": { "measures": [{ "time": { "count": 4, "unit": 4 } }] },
            "parts": [{ "measures": [{
                "sequences": [],
                "_x": { "viritura": { "staffMeters": [
                    { "staff": 1, "meter": { "count": 6, "unit": 8 }, "synchronization": "sharedDuration" }
                ] } }
            }] }]
        });
        let RawScoreValidationResult::Err(errors) = validate_raw_score(&value) else {
            panic!("sharedDuration with unequal durations should fail validation");
        };
        assert!(errors.iter().any(|error| {
            error.pointer == "/parts/0/measures/0/_x/viritura/staffMeters/0/synchronization"
                && error.keyword == "duration"
        }));
    }

    #[test]
    fn rejects_inherited_shared_duration_broken_by_a_later_global_meter_change() {
        let value = serde_json::json!({
            "mnx": { "version": 1 },
            "global": { "measures": [
                { "time": { "count": 3, "unit": 4 } },
                { "time": { "count": 4, "unit": 4 } }
            ] },
            "parts": [{ "measures": [
                {
                    "sequences": [],
                    "_x": { "viritura": { "staffMeters": [
                        {
                            "staff": 1,
                            "meter": { "count": 6, "unit": 8 },
                            "synchronization": "sharedDuration"
                        }
                    ] } }
                },
                { "sequences": [] }
            ] }]
        });
        let RawScoreValidationResult::Err(errors) = validate_raw_score(&value) else {
            panic!("later global meter change must invalidate inherited sharedDuration");
        };
        assert!(errors.iter().any(|error| {
            error.pointer == "/parts/0/measures/0/_x/viritura/staffMeters/0/synchronization"
                && error.keyword == "duration"
                && error.message.contains("measure 1")
        }));
    }

    #[test]
    fn accepts_fit_measure_staff_meter_with_any_ratio() {
        // Global 2/4 (2 beats) vs staff-local 6/8 (3 beats): unequal, but
        // fitMeasure derives a ratio instead of requiring equal durations.
        let value = serde_json::json!({
            "mnx": { "version": 1 },
            "global": { "measures": [{ "time": { "count": 2, "unit": 4 } }] },
            "parts": [{ "measures": [{
                "sequences": [],
                "_x": { "viritura": { "staffMeters": [
                    { "staff": 1, "meter": { "count": 6, "unit": 8 }, "synchronization": "fitMeasure" }
                ] } }
            }] }]
        });
        assert!(is_raw_score(&value));
    }

    #[test]
    fn rejects_staff_meter_beat_structure_with_wrong_sum() {
        let value = serde_json::json!({
            "mnx": { "version": 1 },
            "global": { "measures": [{ "time": { "count": 4, "unit": 4 } }] },
            "parts": [{ "measures": [{
                "sequences": [],
                "_x": { "viritura": { "staffMeters": [
                    {
                        "staff": 1,
                        "meter": { "count": 9, "unit": 8, "beatStructure": [2, 3, 2] },
                        "synchronization": "fitMeasure"
                    }
                ] } }
            }] }]
        });
        let RawScoreValidationResult::Err(errors) = validate_raw_score(&value) else {
            panic!("invalid staff-meter beatStructure should fail validation");
        };
        assert!(errors.iter().any(|error| {
            error.pointer == "/parts/0/measures/0/_x/viritura/staffMeters/0/meter/beatStructure"
                && error.keyword == "sum"
        }));
    }

    #[test]
    fn accepts_staff_meter_reset_without_a_meter() {
        let value = serde_json::json!({
            "mnx": { "version": 1 },
            "global": { "measures": [{ "time": { "count": 4, "unit": 4 } }] },
            "parts": [{ "measures": [{
                "sequences": [],
                "_x": { "viritura": { "staffMeters": [
                    { "staff": 1, "useGlobal": true }
                ] } }
            }] }]
        });
        assert!(is_raw_score(&value));
    }

    #[test]
    fn rejects_viritura_extension_at_unsupported_location() {
        let value = serde_json::json!({
            "mnx": { "version": 1 },
            "global": { "measures": [{}] },
            "parts": [{ "measures": [{ "sequences": [{
                "content": [],
                "_x": { "viritura": { "inventedProperty": true } }
            }] }] }]
        });
        let RawScoreValidationResult::Err(errors) = validate_raw_score(&value) else {
            panic!("extension at unsupported location should fail validation");
        };
        assert!(errors.iter().any(|error| {
            error.pointer == "/parts/0/measures/0/sequences/0/_x/viritura"
                && error.keyword == "extensionLocation"
        }));
    }

    #[test]
    fn rejects_semantically_incomplete_dynamic_group() {
        let value = serde_json::json!({
            "mnx": { "version": 1 },
            "global": { "measures": [{ "id": "m1" }] },
            "parts": [{ "measures": [{
                "sequences": [],
                "dynamics": [{
                    "id": "gradual-1",
                    "type": "gradual",
                    "position": { "fraction": [0, 1] }
                }]
            }] }]
        });
        let RawScoreValidationResult::Err(errors) = validate_raw_score(&value) else {
            panic!("incomplete gradual group should fail semantic validation");
        };
        assert!(errors.iter().any(|error| error.pointer.ends_with("/end")));
        assert!(errors
            .iter()
            .any(|error| error.pointer.ends_with("/wedgeType")));
    }

    #[test]
    fn rejects_invalid_dynamic_scope_reference_and_glyph() {
        let value = serde_json::json!({
            "mnx": { "version": 1 },
            "global": { "measures": [{ "id": "m1" }] },
            "parts": [{ "staves": 2, "measures": [{
                "sequences": [],
                "dynamics": [{
                    "id": "gradual-1",
                    "type": "gradual",
                    "position": { "fraction": [0, 1] },
                    "end": { "measure": "missing", "position": { "fraction": [1, 1] } },
                    "wedgeType": "increasing",
                    "staff": 2,
                    "placement": "between",
                    "glyphs": ["notARealSmuflGlyph"]
                }]
            }] }]
        });
        let RawScoreValidationResult::Err(errors) = validate_raw_score(&value) else {
            panic!("invalid dynamic semantics should fail validation");
        };
        assert!(errors.iter().any(|error| error.keyword == "reference"));
        assert!(errors.iter().any(|error| error.keyword == "glyph"));
    }

    #[test]
    fn accepts_between_dynamic_associated_with_last_staff() {
        let value = serde_json::json!({
            "mnx": { "version": 1 },
            "global": { "measures": [{ "id": "m1" }] },
            "parts": [{ "staves": 2, "measures": [{
                "sequences": [],
                "dynamics": [{
                    "id": "lower-staff-dynamic",
                    "type": "immediate",
                    "position": { "fraction": [0, 1] },
                    "value": "p",
                    "staff": 2,
                    "placement": "between"
                }]
            }] }]
        });
        assert!(matches!(
            validate_raw_score(&value),
            RawScoreValidationResult::Ok
        ));
    }

    #[test]
    fn rejects_invalid_percussion_references() {
        let value = serde_json::json!({
            "mnx": { "version": 1 },
            "global": {
                "measures": [{ "id": "m1" }],
                "sounds": { "snare-sound": { "midiNumber": 38 } }
            },
            "parts": [{
                "kit": { "snare": { "staffPosition": 0, "sound": "missing-sound" } },
                "measures": [{ "sequences": [{ "content": [{
                    "duration": { "base": "quarter" },
                    "kitNotes": [{ "kitComponent": "missing-component" }]
                }] }] }]
            }]
        });
        let RawScoreValidationResult::Err(errors) = validate_raw_score(&value) else {
            panic!("invalid percussion references should fail validation");
        };
        assert!(errors.iter().any(|error| error.pointer.ends_with("/sound")));
        assert!(errors
            .iter()
            .any(|error| error.pointer.ends_with("/kitComponent")));
    }

    #[test]
    fn fixture_files_all_validate() {
        // Curated notation fixtures and larger scores must all pass the
        // embedded schema, or the Rust schema copy has drifted from TS.
        let workspace = std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .parent()
            .and_then(|p| p.parent())
            .expect("workspace root resolvable")
            .to_path_buf();
        let scores_dirs = [
            workspace.join("mnx/fixtures/notation"),
            workspace.join("mnx/scores"),
        ];
        let mut checked = 0usize;
        let mut failures: Vec<(String, RawScoreValidationFailure)> = Vec::new();
        for scores_dir in scores_dirs {
            let entries = std::fs::read_dir(&scores_dir).expect("scores dir exists");
            for entry in entries {
                let entry = entry.expect("dir entry readable");
                let path = entry.path();
                if path.extension().and_then(|e| e.to_str()) != Some("mnx") {
                    continue;
                }
                let text = std::fs::read_to_string(&path).expect("fixture readable");
                let value: Value = serde_json::from_str(&text).expect("fixture is JSON");
                if let Err(failure) = assert_raw_score(&value) {
                    failures.push((
                        path.file_name().unwrap().to_string_lossy().into_owned(),
                        failure,
                    ));
                }
                checked += 1;
            }
        }
        assert!(
            checked >= 50,
            "expected at least 50 fixtures, found {checked}"
        );
        assert!(
            failures.is_empty(),
            "{} fixture(s) failed validation:\n{}",
            failures.len(),
            failures
                .iter()
                .map(|(name, f)| format!("  - {name}: {f}"))
                .collect::<Vec<_>>()
                .join("\n")
        );
    }
}
