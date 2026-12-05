mod measure_extent;

use super::RawScoreValidationError;
use crate::model::{StaffChangeLocation, StaffChangePosition};
use serde::Deserialize;
use serde_json::Value;
use std::cmp::Ordering;
use std::collections::{HashMap, HashSet};

#[derive(Deserialize)]
struct Document {
    global: Global,
    parts: Vec<Part>,
    #[serde(default)]
    layouts: Vec<Layout>,
    #[serde(default)]
    scores: Vec<Score>,
}

#[derive(Deserialize)]
struct Global {
    measures: Vec<Measure>,
}

#[derive(Deserialize)]
struct Measure {
    id: Option<String>,
    number: Option<i64>,
    time: Option<Time>,
    #[serde(rename = "_x")]
    extensions: Option<MeasureExtensions>,
}

#[derive(Clone, Copy, Deserialize)]
struct Time {
    count: u64,
    unit: u64,
}

#[derive(Deserialize)]
struct MeasureExtensions {
    viritura: Option<MeasureViritura>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct MeasureViritura {
    senza_misura: Option<bool>,
}

#[derive(Deserialize)]
struct Part {
    id: Option<String>,
}

#[derive(Deserialize)]
struct Layout {
    id: Option<String>,
    content: Vec<LayoutNode>,
}

#[derive(Deserialize)]
#[serde(tag = "type")]
enum LayoutNode {
    #[serde(rename = "group")]
    Group { content: Vec<LayoutNode> },
    #[serde(rename = "staff")]
    Staff { id: Option<String> },
}

#[derive(Deserialize)]
struct Score {
    layout: Option<String>,
    #[serde(default)]
    pages: Vec<Page>,
}

#[derive(Deserialize)]
struct Page {
    layout: Option<String>,
    systems: Vec<System>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct System {
    layout: Option<String>,
    measure: String,
    #[serde(default)]
    staff_changes: Vec<Change>,
}

#[derive(Deserialize)]
struct Change {
    staff: String,
    start: StaffChangeLocation,
    end: Option<StaffChangeLocation>,
    sources: Vec<Source>,
}

#[derive(Deserialize)]
struct Source {
    part: String,
}

fn error(pointer: String, message: impl Into<String>, keyword: &str) -> RawScoreValidationError {
    RawScoreValidationError {
        pointer,
        message: message.into(),
        keyword: keyword.into(),
    }
}

fn systems(root: &Value) -> impl Iterator<Item = (usize, usize, usize, &Value)> {
    root.get("scores")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .enumerate()
        .flat_map(|(score_index, score)| {
            score
                .get("pages")
                .and_then(Value::as_array)
                .into_iter()
                .flatten()
                .enumerate()
                .flat_map(move |(page_index, page)| {
                    page.get("systems")
                        .and_then(Value::as_array)
                        .into_iter()
                        .flatten()
                        .enumerate()
                        .map(move |(system_index, system)| {
                            (score_index, page_index, system_index, system)
                        })
                })
        })
}

pub(crate) fn reject_legacy(root: &Value) -> Result<(), RawScoreValidationError> {
    for (score, page, system, value) in systems(root) {
        if value.get("layoutChanges").is_some() {
            return Err(error(
                format!("/scores/{score}/pages/{page}/systems/{system}/layoutChanges"),
                "legacy layoutChanges are unsupported; replace them with v61 staffChanges, or use a new system for structural layout changes",
                "legacy-layout-changes",
            ));
        }
    }
    Ok(())
}

fn compare_position(a: &StaffChangePosition, b: &StaffChangePosition) -> Ordering {
    let left = u128::from(a.fraction.0) * u128::from(b.fraction.1);
    let right = u128::from(b.fraction.0) * u128::from(a.fraction.1);
    left.cmp(&right)
        .then_with(|| match (a.grace_index, b.grace_index) {
            (None, None) => Ordering::Equal,
            (None, Some(_)) => Ordering::Less,
            (Some(_), None) => Ordering::Greater,
            (Some(a), Some(b)) => b.cmp(&a),
        })
}

fn staff_id_count(content: &[LayoutNode], target: &str) -> usize {
    content
        .iter()
        .map(|item| match item {
            LayoutNode::Group { content } => staff_id_count(content, target),
            LayoutNode::Staff { id } => usize::from(id.as_deref() == Some(target)),
        })
        .sum()
}

#[derive(Clone, Copy)]
struct Located {
    measure: usize,
    position: StaffChangePosition,
}

type LocatedRange = (Located, Option<Located>, String);

fn compare_location(a: Located, b: Located) -> Ordering {
    a.measure
        .cmp(&b.measure)
        .then_with(|| compare_position(&a.position, &b.position))
}

pub(crate) fn validate(root: &Value) -> Result<(), RawScoreValidationError> {
    reject_legacy(root)?;
    if !systems(root).any(|(_, _, _, system)| {
        system
            .get("staffChanges")
            .and_then(Value::as_array)
            .is_some_and(|changes| !changes.is_empty())
    }) {
        return Ok(());
    }
    let document = Document::deserialize(root).map_err(|reason| {
        error(
            String::new(),
            format!("cannot validate staffChanges: {reason}"),
            "staff-change",
        )
    })?;
    let measures = &document.global.measures;
    let measure_indices: HashMap<_, _> = measures
        .iter()
        .enumerate()
        .filter_map(|(index, measure)| measure.id.as_deref().map(|id| (id, index)))
        .collect();
    let layouts: HashMap<_, _> = document
        .layouts
        .iter()
        .filter_map(|layout| layout.id.as_deref().map(|id| (id, layout)))
        .collect();
    let part_ids: HashSet<_> = document
        .parts
        .iter()
        .filter_map(|part| part.id.as_deref())
        .collect();
    let mut time = Time { count: 4, unit: 4 };
    let meters: Vec<_> = measures
        .iter()
        .map(|measure| {
            time = measure.time.unwrap_or(time);
            time
        })
        .collect();
    let mut extents = HashMap::new();

    for (score_index, score) in document.scores.iter().enumerate() {
        let mut authored_systems = Vec::new();
        for (page_index, page) in score.pages.iter().enumerate() {
            for (system_index, system) in page.systems.iter().enumerate() {
                let layout = system
                    .layout
                    .as_deref()
                    .or(page.layout.as_deref())
                    .or(score.layout.as_deref());
                authored_systems.push((
                    system,
                    layout,
                    measure_indices.get(system.measure.as_str()).copied(),
                    format!("/scores/{score_index}/pages/{page_index}/systems/{system_index}"),
                ));
            }
        }

        for (index, (system, layout_id, start, pointer)) in authored_systems.iter().enumerate() {
            if system.staff_changes.is_empty() {
                continue;
            }
            let start = start.ok_or_else(|| {
                error(
                    format!("{pointer}/measure"),
                    "staffChanges require a system start that references a global measure",
                    "reference",
                )
            })?;
            let end = authored_systems
                .iter()
                .skip(index + 1)
                .find_map(|(_, _, start, _)| *start)
                .unwrap_or(measures.len());
            let layout = layout_id.and_then(|id| layouts.get(id));
            let mut ranges: HashMap<&str, Vec<LocatedRange>> = HashMap::new();

            let mut locate = |location: &StaffChangeLocation,
                              field: &str,
                              is_end: bool|
             -> Result<Located, RawScoreValidationError> {
                let measure = measure_indices
                    .get(location.measure.as_str())
                    .copied()
                    .filter(|&measure| measure >= start && measure < end)
                    .ok_or_else(|| {
                        error(
                            field.into(),
                            "must reference a position inside the containing system",
                            "range",
                        )
                    })?;
                let (numerator, denominator) = location.position.fraction;
                if denominator == 0 {
                    return Err(error(
                        format!("{field}/position"),
                        "position denominator must be positive",
                        "range",
                    ));
                }
                let open_meter = measures[measure]
                    .extensions
                    .as_ref()
                    .and_then(|extensions| extensions.viritura.as_ref())
                    .and_then(|viritura| viritura.senza_misura)
                    .unwrap_or(false);
                let extent = match extents.entry(measure) {
                    std::collections::hash_map::Entry::Occupied(entry) => entry.into_mut(),
                    std::collections::hash_map::Entry::Vacant(entry) => entry.insert(
                        measure_extent::measure_extent(
                            root,
                            measure,
                            meters[measure],
                            measure == 0 && measures[measure].number == Some(0),
                            open_meter,
                        )
                        .map_err(|reason| error(format!("{field}/position"), reason, "range"))?,
                    ),
                };
                let position = num_rational::BigRational::new(numerator.into(), denominator.into());
                let comparison = position.cmp(extent);
                if comparison == Ordering::Greater || (!is_end && comparison == Ordering::Equal) {
                    return Err(error(
                        format!("{field}/position"),
                        "must lie within its measure",
                        "range",
                    ));
                }
                Ok(Located {
                    measure,
                    position: location.position,
                })
            };

            for (change_index, change) in system.staff_changes.iter().enumerate() {
                let change_pointer = format!("{pointer}/staffChanges/{change_index}");
                if layout.is_none_or(|layout| staff_id_count(&layout.content, &change.staff) != 1) {
                    return Err(error(
                        format!("{change_pointer}/staff"),
                        format!(
                            "must uniquely identify a staff in this system's layout ('{}')",
                            change.staff
                        ),
                        "reference",
                    ));
                }
                if change.sources.is_empty() {
                    return Err(error(
                        format!("{change_pointer}/sources"),
                        "must contain at least one source",
                        "minItems",
                    ));
                }
                for (source_index, source) in change.sources.iter().enumerate() {
                    if !part_ids.contains(source.part.as_str()) {
                        return Err(error(
                            format!("{change_pointer}/sources/{source_index}/part"),
                            format!("must reference an existing part ('{}')", source.part),
                            "reference",
                        ));
                    }
                }
                let from = locate(&change.start, &format!("{change_pointer}/start"), false)?;
                let until = change
                    .end
                    .as_ref()
                    .map(|end| locate(end, &format!("{change_pointer}/end"), true))
                    .transpose()?;
                if until.is_some_and(|until| compare_location(from, until) != Ordering::Less) {
                    return Err(error(
                        format!("{change_pointer}/end"),
                        "must be later than start",
                        "range",
                    ));
                }
                ranges
                    .entry(&change.staff)
                    .or_default()
                    .push((from, until, change_pointer));
            }
            for changes in ranges.values_mut() {
                changes.sort_by(|a, b| compare_location(a.0, b.0));
                for pair in changes.windows(2) {
                    if pair[0]
                        .1
                        .is_none_or(|end| compare_location(end, pair[1].0) == Ordering::Greater)
                    {
                        return Err(error(
                            pair[1].2.clone(),
                            "staff-change ranges for the same staff must not overlap",
                            "overlap",
                        ));
                    }
                }
            }
        }
    }
    Ok(())
}
