//! Cross-object checks for native MNX performers that JSON Schema cannot
//! express: part and measure references, the instrument-change order, and the
//! encoder guarantee that a switching performer's inactive parts are silent.

use super::{dynamic_error, RawScoreValidationError};
use serde_json::Value;
use std::collections::HashMap;

struct Located<'a> {
    measure: usize,
    position: (u64, u64),
    part: &'a str,
}

fn ids(items: Option<&Value>) -> HashMap<&str, usize> {
    items
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .enumerate()
        .filter_map(|(index, item)| Some((item.get("id")?.as_str()?, index)))
        .collect()
}

fn has_sounding_content(content: Option<&Value>) -> bool {
    content
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .any(|item| {
            ["notes", "kitNotes"].iter().any(|key| {
                item.get(key)
                    .and_then(Value::as_array)
                    .is_some_and(|notes| !notes.is_empty())
            }) || has_sounding_content(item.get("content"))
        })
}

fn is_later(previous: &Located<'_>, current: &Located<'_>) -> bool {
    current.measure > previous.measure
        || (current.measure == previous.measure
            && u128::from(current.position.0) * u128::from(previous.position.1)
                > u128::from(previous.position.0) * u128::from(current.position.1))
}

fn locate<'a>(
    performer: &'a Value,
    pointer: &str,
    measures: &HashMap<&str, usize>,
    parts: &[&str],
    errors: &mut Vec<RawScoreValidationError>,
) -> Vec<Located<'a>> {
    let mut located: Vec<Located<'a>> = Vec::new();
    for (index, change) in performer
        .get("instrumentChanges")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .enumerate()
    {
        let change_pointer = format!("{pointer}/instrumentChanges/{index}");
        let part = change.get("part").and_then(Value::as_str).unwrap_or("");
        if !parts.contains(&part) {
            errors.push(dynamic_error(
                format!("{change_pointer}/part"),
                format!("must be one of the performer's parts ('{part}' is not listed)"),
                "reference",
            ));
        }
        let location = change.get("location");
        let measure_id = location
            .and_then(|location| location.get("measure"))
            .and_then(Value::as_str)
            .unwrap_or("");
        let Some(&measure) = measures.get(measure_id) else {
            errors.push(dynamic_error(
                format!("{change_pointer}/location/measure"),
                format!("must reference a global measure ('{measure_id}' was not found)"),
                "reference",
            ));
            continue;
        };
        let fraction = location
            .and_then(|location| location.pointer("/position/fraction"))
            .and_then(Value::as_array);
        let term = |slot: usize, default: u64| {
            fraction
                .and_then(|fraction| fraction.get(slot))
                .and_then(Value::as_u64)
                .unwrap_or(default)
        };
        let current = Located {
            measure,
            position: (term(0, 0), term(1, 1)),
            part,
        };
        if index == 0 && (measure != 0 || current.position.0 != 0) {
            errors.push(dynamic_error(
                format!("{change_pointer}/location"),
                "the first instrument change must be at the beginning of the piece",
                "initialChange",
            ));
        }
        if located
            .last()
            .is_some_and(|previous| !is_later(previous, &current))
        {
            errors.push(dynamic_error(
                format!("{change_pointer}/location"),
                "must be later than the previous instrument change",
                "order",
            ));
        }
        located.push(current);
    }
    located
}

fn active_in_measure(located: &[Located<'_>], part: &str, measure: usize) -> bool {
    located.iter().enumerate().any(|(index, change)| {
        change.part == part
            && change.measure <= measure
            && located.get(index + 1).is_none_or(|next| {
                next.measure > measure || (next.measure == measure && next.position.0 > 0)
            })
    })
}

pub(super) fn errors(value: &Value) -> Vec<RawScoreValidationError> {
    let mut errors = Vec::new();
    let Some(performers) = value.get("performers").and_then(Value::as_array) else {
        return errors;
    };
    let part_index = ids(value.get("parts"));
    let measure_index = ids(value.pointer("/global/measures"));
    let mut membership: HashMap<&str, usize> = HashMap::new();
    for part in performers
        .iter()
        .flat_map(|performer| performer.get("parts").and_then(Value::as_array))
        .flatten()
        .filter_map(Value::as_str)
    {
        *membership.entry(part).or_default() += 1;
    }
    for (performer_index, performer) in performers.iter().enumerate() {
        let pointer = format!("/performers/{performer_index}");
        let parts: Vec<&str> = performer
            .get("parts")
            .and_then(Value::as_array)
            .into_iter()
            .flatten()
            .filter_map(Value::as_str)
            .collect();
        for (index, part) in parts.iter().enumerate() {
            if !part_index.contains_key(part) {
                errors.push(dynamic_error(
                    format!("{pointer}/parts/{index}"),
                    format!("must reference a part ('{part}' was not found)"),
                    "reference",
                ));
            }
        }
        if performer.get("instrumentChanges").is_none() {
            continue;
        }
        for (index, part) in parts.iter().enumerate() {
            if membership.get(part).copied().unwrap_or(0) > 1 {
                errors.push(dynamic_error(
                    format!("{pointer}/parts/{index}"),
                    format!(
                        "belongs to a performer with instrument changes and must not belong \
                         to another performer ('{part}')"
                    ),
                    "exclusivePerformer",
                ));
            }
        }
        let located = locate(performer, &pointer, &measure_index, &parts, &mut errors);
        for part in &parts {
            let Some(&index) = part_index.get(part) else {
                continue;
            };
            let measures = value
                .pointer(&format!("/parts/{index}/measures"))
                .and_then(Value::as_array);
            for (measure, part_measure) in measures.into_iter().flatten().enumerate() {
                if active_in_measure(&located, part, measure) {
                    continue;
                }
                let sounds = part_measure
                    .get("sequences")
                    .and_then(Value::as_array)
                    .into_iter()
                    .flatten()
                    .any(|sequence| has_sounding_content(sequence.get("content")));
                if sounds {
                    errors.push(dynamic_error(
                        format!("/parts/{index}/measures/{measure}"),
                        format!(
                            "must not have notes while performer {performer_index} plays another part"
                        ),
                        "inactivePart",
                    ));
                }
            }
        }
    }
    errors
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn document(changes: Value) -> Value {
        json!({
            "global": {"measures": [{"id": "m1"}, {"id": "m2"}]},
            "parts": [
                {"id": "fl", "measures": [{"sequences": []}, {"sequences": []}]},
                {"id": "picc", "measures": [
                    {"sequences": [{"content": [{"type": "event", "notes": [{}]}]}]},
                    {"sequences": []}
                ]}
            ],
            "performers": [{"parts": ["fl", "picc"], "instrumentChanges": changes}]
        })
    }

    fn change(part: &str, measure: &str, fraction: [u32; 2]) -> Value {
        json!({"part": part, "location": {"measure": measure, "position": {"fraction": fraction}}})
    }

    #[test]
    fn rejects_unknown_references_order_and_inactive_notes() {
        let errors = errors(&document(json!([
            change("fl", "m2", [0, 1]),
            change("oboe", "m1", [0, 1]),
            change("picc", "m9", [0, 1])
        ])));
        let keywords: Vec<_> = errors.iter().map(|error| error.keyword.as_str()).collect();
        assert!(keywords.contains(&"initialChange"), "{keywords:?}");
        assert!(keywords.contains(&"order"), "{keywords:?}");
        assert!(keywords.contains(&"inactivePart"), "{keywords:?}");
        assert_eq!(keywords.iter().filter(|k| **k == "reference").count(), 2);
    }

    #[test]
    fn accepts_switch_into_sounding_part() {
        let errors = errors(&document(json!([
            change("picc", "m1", [0, 1]),
            change("fl", "m2", [1, 4])
        ])));
        assert!(errors.is_empty(), "{errors:?}");
    }
}
