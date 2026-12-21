//! The players a layout staff shows.
//!
//! Queries read a staff after staff-change projection, so a source moved
//! onto or off a staff by `system.staffChanges` counts where it is engraved,
//! not where the layout authored it.

use super::super::full_score::{FlatSource, FlatStaff};
use super::staff_changes::sources_at;
use crate::model::{LayoutContent, PlayerId, Score};
use std::collections::HashMap;
use std::ops::Range;

/// One source of a staff, with the player who plays it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(in crate::layout) struct StaffSourcePlayer {
    /// Index into the projected `FlatStaff::sources`.
    pub source_index: usize,
    pub part: usize,
    pub staff_number: Option<u32>,
    pub player: PlayerId,
    /// 0-based position in the staff's player order, before sources are filtered.
    pub ordinal: usize,
    /// Whether the player plays one part at a time.
    pub exclusive: bool,
    /// Whether the part may have content at the queried point.
    pub active: bool,
}

pub(super) fn player_of(staff: &FlatStaff, score: &Score, part: usize) -> PlayerId {
    staff
        .legacy_players
        .iter()
        .find_map(|&(member, player)| (member == part).then_some(PlayerId::Part(player)))
        .unwrap_or_else(|| score.player_of(part))
}

pub(super) fn extend_player_order(staff: &mut FlatStaff, score: &Score) {
    for source in &staff.sources {
        let player = player_of(staff, score, source.part_index);
        if !staff.condensing_players.contains(&player) {
            staff.condensing_players.push(player);
        }
    }
}

pub(super) fn legacy_players(
    content: &[LayoutContent],
    parts: &HashMap<String, usize>,
    score: &Score,
) -> Vec<(usize, usize)> {
    if !score.performers.is_empty() {
        return Vec::new();
    }
    let Some(full) = score.scores.first() else {
        return Vec::new();
    };
    let layout = full
        .layout
        .as_ref()
        .or_else(|| full.pages.first()?.systems.first()?.layout.as_ref());
    let Some(layout) = layout.and_then(|id| score.layouts.iter().find(|layout| layout.id == *id))
    else {
        return Vec::new();
    };
    // A standalone layout does not distinguish an authored doubling from
    // two independent players already sharing its staff.
    if std::ptr::eq(content, layout.content.as_slice()) {
        return Vec::new();
    }
    fn groups(
        layout: &[LayoutContent],
        parts: &HashMap<String, usize>,
        result: &mut Vec<(usize, usize)>,
    ) {
        for item in layout {
            match item {
                LayoutContent::Group(group) => groups(&group.content, parts, result),
                LayoutContent::Staff(staff) => {
                    let mut members = staff
                        .sources
                        .iter()
                        .filter_map(|source| parts.get(&source.part));
                    if let Some(&first) = members.next() {
                        result.extend(
                            members
                                .filter(|&&part| part != first)
                                .map(|&part| (part, first)),
                        );
                    }
                }
            }
        }
    }
    let mut result = Vec::new();
    groups(&layout.content, parts, &mut result);
    result
}

pub(super) fn ordinal(staff: &FlatStaff, score: &Score, part: usize) -> Option<usize> {
    let player = player_of(staff, score, part);
    staff.condensing_players.iter().position(|&id| id == player)
}

/// The sources engraved on `staff` at `fraction` of `measure`, with their
/// players. `staff` is the staff projected for `measure`.
pub(in crate::layout) fn staff_players(
    staff: &FlatStaff,
    score: &Score,
    measure: usize,
    fraction: (u32, u32),
) -> Vec<StaffSourcePlayer> {
    let mut players = staff.condensing_players.clone();
    sources_at(staff, fraction)
        .iter()
        .map(|source| {
            let player = player_of(staff, score, source.part_index);
            let ordinal = players
                .iter()
                .position(|known| *known == player)
                .unwrap_or_else(|| {
                    players.push(player);
                    players.len() - 1
                });
            StaffSourcePlayer {
                source_index: source_index(staff, source),
                part: source.part_index,
                staff_number: source.staff_number,
                player,
                ordinal,
                exclusive: score.player_is_exclusive(player),
                active: score.part_is_active_at(source.part_index, measure, fraction),
            }
        })
        .collect()
}

fn source_index(staff: &FlatStaff, source: &FlatSource) -> usize {
    staff
        .sources
        .iter()
        .position(|candidate| candidate == source)
        .unwrap_or(0)
}

fn before(a: (usize, (u32, u32)), b: (usize, (u32, u32))) -> bool {
    a.0 < b.0
        || (a.0 == b.0
            && u64::from(a.1 .0) * u64::from(b.1 .1) < u64::from(b.1 .0) * u64::from(a.1 .1))
}

/// Every point in `measures`, after its start, where the staff's player
/// membership or a player's active part changes: performer instrument
/// changes and staff-change span boundaries. The staff's source spans apply
/// within each measure, as staff-change projection builds one staff per
/// measure; query a projected staff with its own measure range.
pub(in crate::layout) fn player_changes_in(
    staff: &FlatStaff,
    score: &Score,
    measures: Range<usize>,
) -> Vec<(usize, (u32, u32))> {
    let mut candidates: Vec<(usize, (u32, u32))> = Vec::new();
    for measure in measures.clone() {
        candidates.extend(
            staff
                .source_spans
                .iter()
                .filter_map(|span| span.start_fraction())
                .map(|fraction| (measure, fraction)),
        );
        if !staff.source_spans.is_empty() {
            candidates.push((measure, (0, 1)));
        }
    }
    for performer in &score.performers {
        if performer.parts.iter().any(|part| {
            staff
                .sources
                .iter()
                .any(|source| source.part_index == *part)
        }) {
            candidates.extend(
                performer
                    .changes
                    .iter()
                    .filter(|change| measures.contains(&change.measure))
                    .map(|change| (change.measure, change.fraction)),
            );
        }
    }
    candidates.sort_by(|a, b| {
        if before(*a, *b) {
            std::cmp::Ordering::Less
        } else if before(*b, *a) {
            std::cmp::Ordering::Greater
        } else {
            std::cmp::Ordering::Equal
        }
    });
    candidates.dedup_by(|a, b| !before(*a, *b) && !before(*b, *a));
    let state = |(measure, fraction): (usize, (u32, u32))| {
        staff_players(staff, score, measure, fraction)
            .into_iter()
            .map(|player| {
                (
                    player.part,
                    player.staff_number,
                    player.player,
                    player.active,
                )
            })
            .collect::<Vec<_>>()
    };
    let mut previous = state((measures.start, (0, 1)));
    let mut changes = Vec::new();
    for point in candidates {
        if point == (measures.start, (0, 1)) {
            continue;
        }
        let current = state(point);
        if current != previous {
            changes.push(point);
            previous = current;
        }
    }
    changes
}

#[cfg(test)]
mod tests {
    use super::super::authored_systems::collect_authored_systems;
    use super::super::staff_changes::resolve_changes;
    use super::super::structure_flattening::{
        build_measure_id_map, build_part_id_map, flatten_layout,
    };
    use super::*;
    use crate::parse::parse_mnx;
    use serde_json::{json, Value};

    fn measure() -> Value {
        json!({"sequences":[{"content":[{"duration":{"base":"whole"},"rest":{}}]}]})
    }

    fn part(id: &str) -> Value {
        json!({"id": id, "name": id, "measures": [measure(), measure(), measure()]})
    }

    fn at(fraction: [u32; 2], bar: usize) -> Value {
        json!({"measure": format!("m{bar}"), "position": {"fraction": fraction}})
    }

    fn document(parts: &[&str], performers: Value, layout: Value) -> Value {
        json!({
            "mnx": {"version": 1},
            "global": {"measures": [
                {"id": "m1", "time": {"count": 4, "unit": 4}}, {"id": "m2"}, {"id": "m3"}
            ]},
            "parts": parts.iter().map(|id| part(id)).collect::<Vec<_>>(),
            "performers": performers,
            "layouts": [{"id": "L", "content": layout}],
            "scores": [{"name": "Score", "layout": "L"}]
        })
    }

    /// The projected staves of every measure, keyed by measure.
    fn staves(value: &Value) -> (Score, Vec<Vec<FlatStaff>>) {
        let score = parse_mnx(&value.to_string()).unwrap();
        let part_ids = build_part_id_map(&score);
        let measure_ids = build_measure_id_map(&score);
        let base = flatten_layout(&score.layouts[0].content, &part_ids, &score, false);
        let systems = collect_authored_systems(&score.scores[0], &measure_ids, true).0;
        let count = score.global.measures.len();
        let mut projected = systems.first().map_or_else(Default::default, |system| {
            resolve_changes(&score, system, &base, &part_ids, &measure_ids, 0..count)
        });
        let staves = (0..count)
            .map(|measure| projected.remove(&measure).unwrap_or_else(|| base.clone()).0)
            .collect();
        (score, staves)
    }

    fn by_id<'a>(staves: &'a [FlatStaff], id: &str) -> &'a FlatStaff {
        staves
            .iter()
            .find(|staff| staff.layout_staff_id.as_deref() == Some(id))
            .unwrap()
    }

    fn summary(players: &[StaffSourcePlayer]) -> Vec<(usize, usize, bool, bool)> {
        players
            .iter()
            .map(|player| (player.part, player.ordinal, player.exclusive, player.active))
            .collect()
    }

    #[test]
    fn doubling_performer_is_one_exclusive_player_with_one_active_part() {
        let value = document(
            &["fl", "picc"],
            json!([{"id": "player", "parts": ["fl", "picc"], "instrumentChanges": [
                {"location": at([0, 1], 1), "part": "fl"},
                {"location": at([1, 2], 2), "part": "picc"}
            ]}]),
            json!([{"type": "staff", "id": "s", "sources": [{"part": "fl"}, {"part": "picc"}]}]),
        );
        let (score, staves) = staves(&value);
        let staff = by_id(&staves[1], "s");
        let players = staff_players(staff, &score, 1, (0, 1));
        assert!(players
            .iter()
            .all(|player| player.player == PlayerId::Performer(0)));
        assert_eq!(
            summary(&players),
            vec![(0, 0, true, true), (1, 0, true, false)]
        );
        assert_eq!(
            summary(&staff_players(staff, &score, 1, (1, 2))),
            vec![(0, 0, true, false), (1, 0, true, true)]
        );
        assert_eq!(player_changes_in(staff, &score, 0..3), vec![(1, (1, 2))]);
    }

    #[test]
    fn multi_percussion_performer_plays_every_part_at_once() {
        let value = document(
            &["snare", "bass"],
            json!([{"id": "perc", "parts": ["snare", "bass"]}]),
            json!([{"type": "staff", "id": "s", "sources": [{"part": "snare"}, {"part": "bass"}]}]),
        );
        let (score, staves) = staves(&value);
        let staff = by_id(&staves[0], "s");
        assert_eq!(
            summary(&staff_players(staff, &score, 0, (0, 1))),
            vec![(0, 0, false, true), (1, 0, false, true)]
        );
        assert!(!score.player_is_exclusive(PlayerId::Performer(0)));
        assert!(player_changes_in(staff, &score, 0..3).is_empty());
    }

    #[test]
    fn staff_change_moves_a_player_between_staves_mid_system() {
        let mut value = document(
            &["a", "b"],
            json!([]),
            json!([
                {"type": "staff", "id": "upper", "sources": [{"part": "a"}]},
                {"type": "staff", "id": "lower", "sources": [{"part": "b"}]}
            ]),
        );
        value["scores"][0]["pages"] = json!([{"systems": [{"measure": "m1", "staffChanges": [
            {"staff": "upper", "start": at([1, 2], 2), "sources": [{"part": "a"}, {"part": "b"}]}
        ]}]}]);
        let (score, staves) = staves(&value);
        let upper = by_id(&staves[1], "upper");
        assert_eq!(
            summary(&staff_players(upper, &score, 1, (0, 1))),
            vec![(0, 0, false, true)]
        );
        let moved = staff_players(upper, &score, 1, (1, 2));
        assert_eq!(
            summary(&moved),
            vec![(0, 0, false, true), (1, 1, false, true)]
        );
        assert_eq!(moved[1].player, PlayerId::Part(1));
        assert_eq!(player_changes_in(upper, &score, 1..2), vec![(1, (1, 2))]);
        assert!(player_changes_in(by_id(&staves[0], "upper"), &score, 0..1).is_empty());
    }

    #[test]
    fn ordinals_count_the_staffs_own_players_in_source_order() {
        let value = document(
            &["p1", "p2", "p3", "p4", "p5", "p6"],
            json!([{"id": "player", "parts": ["p5", "p6"], "instrumentChanges": [
                {"location": at([0, 1], 1), "part": "p5"},
                {"location": at([0, 1], 3), "part": "p6"}
            ]}]),
            json!([
                {"type": "staff", "id": "a", "sources": [{"part": "p1"}, {"part": "p2"}, {"part": "p3"}]},
                {"type": "staff", "id": "b", "sources": [{"part": "p4"}, {"part": "p5"}, {"part": "p6"}]}
            ]),
        );
        let (score, staves) = staves(&value);
        assert_eq!(score.players().len(), 5);
        assert_eq!(score.players()[4], PlayerId::Performer(0));
        for (measure, measure_staves) in staves.iter().enumerate().take(3) {
            let staff = by_id(measure_staves, "b");
            let ordinals: Vec<_> = staff_players(staff, &score, measure, (0, 1))
                .iter()
                .map(|player| player.ordinal)
                .collect();
            assert_eq!(ordinals, vec![0, 1, 1], "measure {measure}");
        }
    }
}
