//! System-scoped alignment of connected dynamics and hairpins.
//!
//! Standard engraving practice: a continuous run of dynamics and hairpins
//! (`p < f > p`) reads as one line, so every member shares the vertical
//! position of its outermost member. Members connect when a hairpin starts or
//! ends at the same rhythmic point as a dynamic or another hairpin; a hairpin
//! that stops on a barline connects to a marking on the next bar's downbeat.
//! Chains never cross a system break because each staff pass only sees the
//! measures of one system.

use super::super::beat_anchors::named_voice_index;
use super::super::element_id;
use super::super::render_annotations::{
    dynamic_places_above_on_staff, grand_staff_between_y, inline_dynamic_expressions,
    marking_curve_shift, marking_extent, placed_dynamic_midline,
};
use super::super::types::MeasureLayout;
use crate::model::direction::positional_voice_index;
use crate::model::DynamicGroup;
use crate::render::{BoundingBox, DisplayList, RenderCommand, ShapeGeom};
use std::collections::HashMap;

const TIME_EPSILON: f64 = 1e-9;

/// Rhythmic point within the current system: measure slot and beat offset.
#[derive(Clone, Copy)]
struct TimePoint {
    measure: usize,
    beats: f64,
}

impl TimePoint {
    fn same(self, other: Self) -> bool {
        self.measure == other.measure && (self.beats - other.beats).abs() < TIME_EPSILON
    }
}

enum MemberKind {
    Dynamic,
    Hairpin,
}

struct Member {
    eid: String,
    kind: MemberKind,
    above: bool,
    voice: Option<String>,
    start: TimePoint,
    end: Option<TimePoint>,
    /// Glyph optical midline for dynamics, spine for hairpins.
    y: f64,
}

/// Align every connected dynamic/hairpin chain on this staff to its outermost
/// member. Pinned markings (manual offset, disabled collision avoidance,
/// grand-staff `between`, or cross-staff wedges) do not participate.
pub(super) fn align_dynamic_chains(
    dl: &mut DisplayList,
    layouts: &[MeasureLayout],
    part_index: usize,
    command_start: usize,
    staff_y: f64,
    sp: f64,
    offsets: Option<&[f64]>,
    source_offsets: Option<&HashMap<usize, Vec<f64>>>,
) {
    let members = collect_members(
        dl,
        layouts,
        part_index,
        command_start,
        staff_y,
        sp,
        offsets,
        source_offsets,
    );
    if members.is_empty() {
        return;
    }
    let mut parent: Vec<usize> = (0..members.len()).collect();
    for a in 0..members.len() {
        for b in a + 1..members.len() {
            if connected(layouts, &members, a, b) {
                union(&mut parent, a, b);
            }
        }
    }
    let mut chains: HashMap<usize, Vec<usize>> = HashMap::new();
    for index in 0..members.len() {
        let root = find(&mut parent, index);
        chains.entry(root).or_default().push(index);
    }
    for chain in chains.values() {
        let above = members[chain[0]].above;
        let mut target = chain
            .iter()
            .map(|&index| members[index].y)
            .reduce(if above { f64::min } else { f64::max })
            .expect("non-empty chain");
        let riders: HashMap<usize, Vec<String>> = chain
            .iter()
            .map(|&index| {
                let member = &members[index];
                let riders = match member.kind {
                    MemberKind::Dynamic => inline_dynamic_expressions(
                        dl,
                        layouts,
                        command_start,
                        &member.eid,
                        member.y + 0.5 * sp,
                    ),
                    MemberKind::Hairpin => Vec::new(),
                };
                (index, riders)
            })
            .collect();
        let mut boxes = Vec::new();
        for &index in chain {
            let member = &members[index];
            for eid in std::iter::once(&member.eid).chain(riders[&index].iter()) {
                if let Some((left, right, top, bottom)) = marking_extent(dl, command_start, eid) {
                    boxes.push(BoundingBox::new(
                        left,
                        top + target - member.y,
                        right - left,
                        bottom - top,
                    ));
                }
            }
        }
        if riders.values().any(|ids| !ids.is_empty()) {
            target += marking_curve_shift(dl, command_start, &boxes, 0.5 * sp, !above);
            dl.dynamic_ink_groups.push(crate::render::DynamicInkGroup {
                ids: chain
                    .iter()
                    .flat_map(|&index| {
                        std::iter::once(members[index].eid.clone())
                            .chain(riders[&index].iter().cloned())
                    })
                    .collect(),
                below: !above,
            });
        }
        for &index in chain {
            let member = &members[index];
            let dy = target - member.y;
            if dy.abs() < 1e-6 {
                continue;
            }
            match member.kind {
                MemberKind::Dynamic => {
                    for eid in std::iter::once(&member.eid).chain(riders[&index].iter()) {
                        super::super::render_annotations::shift_marking(
                            dl,
                            command_start,
                            eid,
                            -dy,
                        );
                    }
                }
                MemberKind::Hairpin => shift_hairpin(dl, command_start, &member.eid, dy),
            }
        }
        for ids in riders.values() {
            for id in ids {
                super::super::render_annotations::sync_marking_geometry(dl, command_start, id);
            }
        }
    }
}

fn connected(layouts: &[MeasureLayout], members: &[Member], a: usize, b: usize) -> bool {
    let (first, second) = (&members[a], &members[b]);
    if first.above != second.above {
        return false;
    }
    // `at_end` says which hairpin endpoint `point` is, so partners are the
    // markings that start there, or hairpins that end where this one starts.
    let partner_at = |hairpin: &Member, other: &Member, point: TimePoint, at_end: bool| {
        other.above == hairpin.above
            && match other.kind {
                MemberKind::Dynamic => other.start.same(point),
                MemberKind::Hairpin if at_end => other.start.same(point),
                MemberKind::Hairpin => other.end.is_some_and(|end| end.same(point)),
            }
    };
    let matches = |hairpin: &Member, partner: &Member, point: TimePoint, at_end: bool| {
        partner_at(hairpin, partner, point, at_end)
            && voices_compatible(
                layouts,
                hairpin.start.measure,
                point.measure,
                hairpin.voice.as_deref(),
                partner.voice.as_deref(),
                members
                    .iter()
                    .filter(|other| !std::ptr::eq(*other, hairpin))
                    .filter(|other| partner_at(hairpin, other, point, at_end))
                    .map(|other| other.voice.as_deref()),
            )
    };
    let touches = |hairpin: &Member, other: &Member| {
        hairpin.end.is_some_and(|end| {
            matches(hairpin, other, hairpin.start, false) || matches(hairpin, other, end, true)
        })
    };
    match (&first.kind, &second.kind) {
        (MemberKind::Dynamic, MemberKind::Dynamic) => false,
        (MemberKind::Hairpin, _) => touches(first, second),
        (MemberKind::Dynamic, MemberKind::Hairpin) => touches(second, first),
    }
}

/// Whether a hairpin and a marking meeting it on the same side belong to the
/// same voice.
///
/// Sources often voice letter dynamics but leave hairpins unvoiced (a Finale
/// hairpin belongs to its staff, not a layer). The missing voice is inferred
/// only when unambiguous: the named voice plays in both the hairpin's start
/// measure and the meeting measure, and every marking meeting the hairpin
/// there names that same voice.
pub(super) fn voices_compatible<'a>(
    layouts: &[MeasureLayout],
    hairpin_slot: usize,
    meet_slot: usize,
    hairpin_voice: Option<&str>,
    partner_voice: Option<&str>,
    meeting_voices: impl IntoIterator<Item = Option<&'a str>>,
) -> bool {
    if hairpin_voice == partner_voice {
        return true;
    }
    let Some(voice) = hairpin_voice.xor(partner_voice) else {
        return false;
    };
    [hairpin_slot, meet_slot]
        .iter()
        .all(|&slot| voice_present(&layouts[slot], voice))
        && meeting_voices
            .into_iter()
            .all(|other| other == partner_voice)
}

/// The marking meeting a hairpin at one endpoint that belongs to its voice.
/// `candidates` are the printed markings on the hairpin's side at that point.
pub(super) fn voice_partner<'a>(
    layouts: &[MeasureLayout],
    hairpin_slot: usize,
    meet_slot: usize,
    hairpin: &DynamicGroup,
    candidates: &[&'a DynamicGroup],
) -> Option<&'a DynamicGroup> {
    candidates.iter().copied().find(|candidate| {
        voices_compatible(
            layouts,
            hairpin_slot,
            meet_slot,
            hairpin.voice.as_deref(),
            candidate.voice.as_deref(),
            candidates.iter().map(|other| other.voice.as_deref()),
        )
    })
}

fn voice_present(layout: &MeasureLayout, voice: &str) -> bool {
    named_voice_index(layout, Some(voice)).is_some()
        || positional_voice_index(voice).is_some_and(|index| index < layout.voice_layouts.len())
}

fn collect_members(
    dl: &DisplayList,
    layouts: &[MeasureLayout],
    part_index: usize,
    command_start: usize,
    staff_y: f64,
    sp: f64,
    offsets: Option<&[f64]>,
    source_offsets: Option<&HashMap<usize, Vec<f64>>>,
) -> Vec<Member> {
    let measure_slots: HashMap<&str, usize> = layouts
        .iter()
        .enumerate()
        .filter_map(|(slot, layout)| layout.resolved.global.id.as_deref().map(|id| (id, slot)))
        .collect();
    let mut members = Vec::new();
    for (slot, layout) in layouts.iter().enumerate() {
        let Some(dynamics) = layout.resolved.part.dynamics.as_ref() else {
            continue;
        };
        for dynamic in dynamics
            .iter()
            .filter(|dynamic| is_movable(dynamic, staff_y, sp, offsets, source_offsets))
        {
            let start = normalize(layouts, slot, dynamic.position.beats());
            let voice = dynamic.voice.clone();
            let above = dynamic_places_above_on_staff(
                layout,
                dynamic,
                staff_y,
                sp,
                offsets,
                source_offsets,
            );
            let source_part = dynamic.source_part_index.unwrap_or(layout.part_index);
            if dynamic.is_gradual() {
                if dynamic.staff_end.is_some() || dynamic.wedge_type.is_none() {
                    continue;
                }
                let eid = element_id::hairpin(
                    dynamic.source_part_index.unwrap_or(part_index),
                    layout.resolved.index,
                    &dynamic.id,
                );
                let Some(y) = hairpin_spine(dl, command_start, &eid) else {
                    continue;
                };
                let end = dynamic.end.as_ref().and_then(|end| {
                    let end_slot = *measure_slots.get(end.measure.as_str())?;
                    Some(normalize(layouts, end_slot, end.position.beats()))
                });
                members.push(Member {
                    eid,
                    kind: MemberKind::Hairpin,
                    above,
                    voice,
                    start,
                    end,
                    y,
                });
            } else if dynamic.has_printed_marking() {
                let eid = element_id::dynamic(source_part, layout.resolved.index, &dynamic.id);
                let Some(y) = placed_dynamic_midline(dl, command_start, &eid, sp) else {
                    continue;
                };
                members.push(Member {
                    eid,
                    kind: MemberKind::Dynamic,
                    above,
                    voice,
                    start,
                    end: None,
                    y,
                });
            }
        }
    }
    members
}

fn is_movable(
    dynamic: &DynamicGroup,
    staff_y: f64,
    sp: f64,
    offsets: Option<&[f64]>,
    source_offsets: Option<&HashMap<usize, Vec<f64>>>,
) -> bool {
    dynamic.avoid_collisions != Some(false)
        && dynamic
            .manual_offset
            .is_none_or(|offset| offset == [0.0, 0.0])
        && dynamic.placement != Some(crate::model::MultiStaffPlacement::Between)
        && grand_staff_between_y(staff_y, sp, offsets, source_offsets, dynamic).is_none()
}

/// A point at the end of a bar is the same point as the next bar's downbeat.
fn normalize(layouts: &[MeasureLayout], slot: usize, beats: f64) -> TimePoint {
    let measure_beats = layouts[slot].resolved.active_time.measure_beats();
    if slot + 1 < layouts.len() && beats >= measure_beats - TIME_EPSILON {
        TimePoint {
            measure: slot + 1,
            beats: 0.0,
        }
    } else {
        TimePoint {
            measure: slot,
            beats,
        }
    }
}

/// A connected downbeat marking anchors the wedge beyond signature spacing.
/// Without a matching marking, keep the authored barline endpoint.
pub(super) fn connected_end_position(
    layouts: &[MeasureLayout],
    hairpin_slot: usize,
    slot: usize,
    beats: f64,
    hairpin: &DynamicGroup,
    above: bool,
    staff_y: f64,
    sp: f64,
    offsets: Option<&[f64]>,
    source_offsets: Option<&HashMap<usize, Vec<f64>>>,
) -> (usize, f64) {
    let point = normalize(layouts, slot, beats);
    if point.measure == slot {
        return (slot, beats);
    }
    let layout = &layouts[point.measure];
    let candidates: Vec<&DynamicGroup> = layout
        .resolved
        .part
        .dynamics
        .iter()
        .flatten()
        .filter(|dynamic| {
            dynamic.has_printed_marking()
                && dynamic_places_above_on_staff(
                    layout,
                    dynamic,
                    staff_y,
                    sp,
                    offsets,
                    source_offsets,
                ) == above
                && (dynamic.position.beats() - point.beats).abs() < TIME_EPSILON
        })
        .collect();
    if voice_partner(layouts, hairpin_slot, point.measure, hairpin, &candidates).is_some() {
        (point.measure, point.beats)
    } else {
        (slot, beats)
    }
}

/// Mean of the wedge lines' start points: the closed tip of a crescendo, or
/// the centre of a decrescendo's open end. Both equal the spine for level
/// wedges.
fn hairpin_spine(dl: &DisplayList, command_start: usize, eid: &str) -> Option<f64> {
    let starts: Vec<f64> = (command_start..dl.commands.len())
        .filter(|&index| dl.element_ids.get(index).and_then(Option::as_deref) == Some(eid))
        .filter_map(|index| match dl.commands[index] {
            RenderCommand::DrawLine { y1, .. } => Some(y1),
            _ => None,
        })
        .collect();
    (starts.len() == 2).then(|| (starts[0] + starts[1]) * 0.5)
}

/// Translate a hairpin's ink, selection box, and wedge-band shape by `dy`
/// (canvas units, positive = down), keeping its band collision geometry.
fn shift_hairpin(dl: &mut DisplayList, command_start: usize, eid: &str, dy: f64) {
    for index in command_start..dl.commands.len() {
        if dl.element_ids.get(index).and_then(Option::as_deref) != Some(eid) {
            continue;
        }
        if let RenderCommand::DrawLine { y1, y2, .. } = &mut dl.commands[index] {
            *y1 += dy;
            *y2 += dy;
        }
    }
    for bbox in dl
        .element_bboxes
        .iter_mut()
        .filter(|bbox| bbox.element_id == eid)
    {
        bbox.bbox.y += dy;
    }
    for shape in dl
        .element_shapes
        .iter_mut()
        .filter(|shape| shape.element_id == eid)
    {
        match &mut shape.geom {
            ShapeGeom::Band { samples } => {
                for sample in samples {
                    sample.1 += dy;
                    sample.2 += dy;
                }
            }
            ShapeGeom::Rect { bbox } => bbox.y += dy,
            ShapeGeom::Cmd { .. } => {}
        }
    }
}

fn find(parent: &mut [usize], index: usize) -> usize {
    let mut root = index;
    while parent[root] != root {
        root = parent[root];
    }
    let mut cursor = index;
    while parent[cursor] != root {
        let next = parent[cursor];
        parent[cursor] = root;
        cursor = next;
    }
    root
}

fn union(parent: &mut [usize], a: usize, b: usize) {
    let (ra, rb) = (find(parent, a), find(parent, b));
    if ra != rb {
        parent[rb] = ra;
    }
}
