use super::{dynamic_error, RawScoreValidationError};
use serde_json::Value;
use std::collections::HashMap;

pub(super) fn errors(value: &Value) -> Vec<RawScoreValidationError> {
    let mut errors = Vec::new();
    let Some(measures) = value.pointer("/global/measures").and_then(Value::as_array) else {
        return errors;
    };
    let measure_indices: HashMap<&str, usize> = measures
        .iter()
        .enumerate()
        .filter_map(|(index, measure)| Some((measure.get("id")?.as_str()?, index)))
        .collect();
    let Some(scores) = value.get("scores").and_then(Value::as_array) else {
        return errors;
    };

    for (score_index, score) in scores.iter().enumerate() {
        let Some(rests) = score.get("multimeasureRests").and_then(Value::as_array) else {
            continue;
        };
        let mut previous_ranges: Vec<(usize, u64, u64)> = Vec::new();
        for (rest_index, rest) in rests.iter().enumerate() {
            let pointer = format!("/scores/{score_index}/multimeasureRests/{rest_index}");
            let Some(start_id) = rest.get("start").and_then(Value::as_str) else {
                continue;
            };
            let Some(&start) = measure_indices.get(start_id) else {
                errors.push(dynamic_error(
                    format!("{pointer}/start"),
                    format!("must reference a global measure ('{start_id}' was not found)"),
                    "reference",
                ));
                continue;
            };
            let Some(duration) = rest
                .get("duration")
                .and_then(Value::as_f64)
                .filter(|duration| {
                    duration.is_finite() && *duration >= 1.0 && duration.fract() == 0.0
                })
            else {
                continue;
            };
            let duration = duration.min(u64::MAX as f64) as u64;
            let start = start as u64;
            let remaining_measures = measures.len() as u64 - start;
            if duration > remaining_measures {
                errors.push(dynamic_error(
                    format!("{pointer}/duration"),
                    "must not extend past the last global measure",
                    "range",
                ));
            }

            if let Some((previous_index, _, _)) =
                previous_ranges
                    .iter()
                    .find(|(_, previous_start, previous_duration)| {
                        if *previous_start <= start {
                            *previous_duration > start - *previous_start
                        } else {
                            duration > *previous_start - start
                        }
                    })
            {
                errors.push(dynamic_error(
                    pointer,
                    format!("overlaps multimeasure rest at index {previous_index}"),
                    "overlap",
                ));
            }
            previous_ranges.push((rest_index, start, duration));
        }
    }
    errors
}
