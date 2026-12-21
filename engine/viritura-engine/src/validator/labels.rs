use super::{dynamic_error, RawScoreValidationError};
use serde_json::Value;
use std::collections::HashSet;

fn check(
    value: &Value,
    pointer: &str,
    part_ids: &HashSet<&str>,
    errors: &mut Vec<RawScoreValidationError>,
) {
    if let Some(target) = value
        .get("labelRef")
        .and_then(|reference| reference.get("target"))
        .and_then(Value::as_str)
    {
        if !part_ids.contains(target) {
            errors.push(dynamic_error(
                format!("{pointer}/labelRef/target"),
                format!("must reference a part or performer ('{target}' was not found)"),
                "reference",
            ));
        }
    }
}

fn visit(
    content: &[Value],
    pointer: &str,
    part_ids: &HashSet<&str>,
    errors: &mut Vec<RawScoreValidationError>,
) {
    for (index, item) in content.iter().enumerate() {
        let item_pointer = format!("{pointer}/{index}");
        check(item, &item_pointer, part_ids, errors);
        if let Some(children) = item.get("content").and_then(Value::as_array) {
            visit(
                children,
                &format!("{item_pointer}/content"),
                part_ids,
                errors,
            );
        }
        if let Some(sources) = item.get("sources").and_then(Value::as_array) {
            for (source_index, source) in sources.iter().enumerate() {
                check(
                    source,
                    &format!("{item_pointer}/sources/{source_index}"),
                    part_ids,
                    errors,
                );
            }
        }
    }
}

pub(super) fn errors(value: &Value) -> Vec<RawScoreValidationError> {
    let part_ids: HashSet<_> = value
        .get("parts")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .chain(
            value
                .get("performers")
                .and_then(Value::as_array)
                .into_iter()
                .flatten(),
        )
        .filter_map(|target| target.get("id").and_then(Value::as_str))
        .collect();
    let mut errors = Vec::new();
    for (index, layout) in value
        .get("layouts")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .enumerate()
    {
        if let Some(content) = layout.get("content").and_then(Value::as_array) {
            visit(
                content,
                &format!("/layouts/{index}/content"),
                &part_ids,
                &mut errors,
            );
        }
    }
    for (score_index, score) in value
        .get("scores")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .enumerate()
    {
        for (page_index, page) in score
            .get("pages")
            .and_then(Value::as_array)
            .into_iter()
            .flatten()
            .enumerate()
        {
            for (system_index, system) in page
                .get("systems")
                .and_then(Value::as_array)
                .into_iter()
                .flatten()
                .enumerate()
            {
                for (change_index, change) in system
                    .get("staffChanges")
                    .and_then(Value::as_array)
                    .into_iter()
                    .flatten()
                    .enumerate()
                {
                    if let Some(sources) = change.get("sources").and_then(Value::as_array) {
                        for (source_index, source) in sources.iter().enumerate() {
                            check(
                                source,
                                &format!("/scores/{score_index}/pages/{page_index}/systems/{system_index}/staffChanges/{change_index}/sources/{source_index}"),
                                &part_ids,
                                &mut errors,
                            );
                        }
                    }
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

    #[test]
    fn rejects_missing_label_targets_on_groups_staves_and_sources() {
        let document = json!({
            "parts": [{"id": "p1"}],
            "layouts": [{"content": [{
                "type": "group", "labelRef": {"target": "missing"},
                "content": [{
                    "type": "staff", "labelRef": {"target": "missing"},
                    "sources": [{"part": "p1", "labelRef": {"target": "missing"}}]
                }]
            }]}],
            "scores": [{"pages": [{"systems": [{"staffChanges": [
                {"sources": [{"part": "p1", "labelRef": {"target": "missing"}}]}
            ]}]}]}]
        });
        let errors = errors(&document);
        assert_eq!(errors.len(), 4);
        assert!(errors
            .iter()
            .all(|error| error.pointer.ends_with("/labelRef/target")));
    }

    #[test]
    fn accepts_performer_label_targets() {
        let document = json!({
            "parts": [{"id": "fl"}, {"id": "picc"}],
            "performers": [{"id": "player", "parts": ["fl", "picc"]}],
            "layouts": [{"content": [{
                "type": "staff", "labelRef": {"target": "player"},
                "sources": [{"part": "fl", "labelRef": {"target": "player"}}]
            }]}]
        });
        assert!(errors(&document).is_empty());
    }
}
