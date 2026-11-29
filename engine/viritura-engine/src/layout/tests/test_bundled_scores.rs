use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::thread;
use std::{env, fs};

use serde_json::Value;
use uuid::Uuid;

use crate::layout::config::LayoutConfig;
use crate::layout::layout_score;
use crate::layout::mnx_layout::layout_with_mnx_scores;
use crate::parse::parse_mnx;
use crate::render::DisplayList;

fn bundled_scores() -> Vec<PathBuf> {
    let root = Path::new(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .unwrap()
        .parent()
        .unwrap();
    let mut paths: Vec<_> = ["mnx", "mnx-v46"]
        .into_iter()
        .flat_map(|directory| {
            fs::read_dir(root.join("packages/format/fixtures").join(directory))
                .expect("read bundled fixture directory")
                .map(|entry| entry.expect("read bundled fixture entry").path())
                .filter(|path| path.extension().is_some_and(|extension| extension == "mnx"))
        })
        .collect();
    paths.push(root.join("examples/score-viewer-react-minimal/public/sample.mnx"));
    paths.sort();
    paths
}

fn assert_rendered(display: &DisplayList, path: &Path, view: &str, index: usize) {
    assert!(
        display.width.is_finite() && display.width > 0.0,
        "{}: {view} {index} has invalid width",
        path.display()
    );
    assert!(
        display.height.is_finite() && display.height > 0.0,
        "{}: {view} {index} has invalid height",
        path.display()
    );
    assert!(
        !display.commands.is_empty(),
        "{}: {view} {index} has no render commands",
        path.display()
    );
}

#[test]
fn all_bundled_mnx_scores_parse_and_render_in_every_view() {
    let paths = bundled_scores();
    assert!(!paths.is_empty(), "no bundled MNX scores found");
    let config = LayoutConfig::default();
    for path in paths {
        let json =
            fs::read_to_string(&path).unwrap_or_else(|error| panic!("{}: {error}", path.display()));
        let score =
            parse_mnx(&json).unwrap_or_else(|error| panic!("{}: {error:?}", path.display()));
        for part in 0..score.parts.len() {
            assert_rendered(&layout_score(&score, part, &config), &path, "part", part);
        }
        for view in 0..score.scores.len() {
            assert_rendered(
                &layout_with_mnx_scores(&score, &config, view),
                &path,
                "score",
                view,
            );
        }
    }
}

#[test]
fn all_bundled_mnx_scores_lay_out_the_same_every_time() {
    let paths = bundled_scores();
    thread::scope(|scope| {
        for path in &paths {
            scope.spawn(move || assert_same_layout_every_time(path));
        }
    });
}

fn assert_same_layout_every_time(path: &Path) {
    let json =
        fs::read_to_string(path).unwrap_or_else(|error| panic!("{}: {error}", path.display()));
    let layouts: Vec<_> = thread::scope(|scope| {
        let layouts: Vec<_> = (0..layouts_per_score())
            .map(|_| scope.spawn(|| every_view(path, &json)))
            .collect();
        layouts
            .into_iter()
            .map(|layout| layout.join().expect("lay out every view"))
            .collect()
    });
    let (first, others) = layouts.split_first().expect("at least one layout");
    for ((view, expected), (_, actual)) in others.iter().flat_map(|other| first.iter().zip(other)) {
        if let Some(difference) = first_difference(expected, actual, "") {
            panic!(
                "{}: {view} lays out differently from one parse to the next at {difference}",
                path.display()
            );
        }
    }
}

/// Each layout parses the score afresh on its own thread, so that every `HashMap` in the model gets new random keys.
fn layouts_per_score() -> usize {
    env::var("VIRITURA_LAYOUTS_PER_SCORE").map_or(5, |count| {
        count
            .parse()
            .expect("VIRITURA_LAYOUTS_PER_SCORE is a whole number")
    })
}

fn every_view(path: &Path, json: &str) -> Vec<(String, Value)> {
    let score = parse_mnx(json).unwrap_or_else(|error| panic!("{}: {error:?}", path.display()));
    let config = LayoutConfig::default();
    let parts = (0..score.parts.len())
        .map(|part| (format!("part {part}"), layout_score(&score, part, &config)));
    let scores = (0..score.scores.len()).map(|view| {
        (
            format!("score {view}"),
            layout_with_mnx_scores(&score, &config, view),
        )
    });
    parts
        .chain(scores)
        .map(|(view, display)| (view, without_generated_ids(&display)))
        .collect()
}

/// Numbers each UUID by its order of appearance, since parsing generates one for every element without an ID.
fn without_generated_ids(display: &DisplayList) -> Value {
    fn replace(value: &mut Value, numbers: &mut HashMap<String, usize>) {
        match value {
            Value::String(text) => *text = numbered(text, numbers),
            Value::Array(items) => items.iter_mut().for_each(|item| replace(item, numbers)),
            Value::Object(fields) => fields
                .values_mut()
                .for_each(|field| replace(field, numbers)),
            _ => {}
        }
    }
    let mut value = serde_json::to_value(display).expect("serialize display list");
    replace(&mut value, &mut HashMap::new());
    value
}

fn numbered(text: &str, numbers: &mut HashMap<String, usize>) -> String {
    const UUID_LENGTH: usize = 36;
    let mut result = String::new();
    let mut rest = text;
    while !rest.is_empty() {
        match rest
            .get(..UUID_LENGTH)
            .filter(|start| Uuid::try_parse(start).is_ok())
        {
            Some(uuid) => {
                let count = numbers.len();
                result.push_str(&format!(
                    "uuid{}",
                    numbers.entry(uuid.to_owned()).or_insert(count)
                ));
                rest = &rest[UUID_LENGTH..];
            }
            None => {
                let next = rest.chars().next().expect("rest isn't empty");
                result.push(next);
                rest = &rest[next.len_utf8()..];
            }
        }
    }
    result
}

fn first_difference(expected: &Value, actual: &Value, path: &str) -> Option<String> {
    match (expected, actual) {
        _ if expected == actual => None,
        (Value::Array(expected), Value::Array(actual)) if expected.len() != actual.len() => Some(
            format!("{path}: {} items then {}", expected.len(), actual.len()),
        ),
        (Value::Array(expected), Value::Array(actual)) => expected
            .iter()
            .zip(actual)
            .enumerate()
            .find_map(|(i, (expected, actual))| {
                first_difference(expected, actual, &format!("{path}/{i}"))
            }),
        (Value::Object(expected), Value::Object(actual)) => expected
            .keys()
            .chain(actual.keys())
            .find_map(|key| match (expected.get(key), actual.get(key)) {
                (Some(expected), Some(actual)) => {
                    first_difference(expected, actual, &format!("{path}/{key}"))
                }
                _ => Some(format!("{path}/{key}: in only one layout")),
            }),
        _ => Some(format!("{path}: {expected} then {actual}")),
    }
}
