//! Shared plumbing for spanners that cross system / page breaks (and
//! stitched-horizon chunk seams).
//!
//! Several spanner kinds (ties, slurs, glissandos, and in future hairpins,
//! pedals, ottavas) face the same post-pass problem: a per-system render pass only sees
//! one system's note/event map, so a spanner whose endpoints land on different
//! systems is dropped and must be re-emitted by a cross-system post-pass. Those
//! post-passes resolve a source endpoint to its target the same way, so that
//! resolution lives here once instead of being copy-pasted per kind.
//!
//! Only the genuinely identical resolution logic is shared. The per-kind
//! collectors (what an endpoint *is*) and emit geometry (curve vs. wedge vs.
//! dashed line) stay in each kind's own module — they are irreducibly
//! different, and forcing them into one generic would be ceremony.

use super::config::LayoutConfig;
use super::element_id;
use super::slurs::{GlobalSlurEvent, SystemSlurBounds};
use super::ties::GlobalTieNote;
use crate::model::Score;
use crate::render::smufl::smufl;
use crate::render::{DisplayList, RenderCommand};
use std::collections::HashMap;

/// Emit every endpoint-linked spanner (ties, slurs, glissandos) whose ends lie
/// in different systems or stitched-horizon chunks. Ties render first so broken
/// slur pieces can clear tie bands.
pub(crate) fn render_cross_system_curves(
    dl: &mut DisplayList,
    tie_notes: &[GlobalTieNote],
    slur_events: &[GlobalSlurEvent],
    bounds: &HashMap<(usize, usize, usize), SystemSlurBounds>,
    sp: f64,
    config: &LayoutConfig,
    stitched_horizon: bool,
) -> HashMap<String, f64> {
    let slur_plan = super::slurs::CrossSystemSlurPlan::new(slur_events, None);
    render_cross_system_curves_cached(
        dl,
        CrossSystemTies::Render(tie_notes),
        slur_events,
        &slur_plan,
        bounds,
        sp,
        config,
        stitched_horizon,
        super::slurs::CurveReuse::None,
        super::slurs::resolve_cross_system_slur_dependents,
    )
}

/// Cross-system ties for one curve pass: rendered in place, or already
/// rendered into their own layer so slur keys could read them.
pub(super) enum CrossSystemTies<'t> {
    Render(&'t [GlobalTieNote]),
    Rendered(Box<DisplayList>),
}

/// Render cross-system ties into a layer that appends exactly as if they had
/// been rendered in place: they only push commands and shapes.
pub(super) fn render_cross_system_tie_layer(
    dl: &DisplayList,
    tie_notes: &[GlobalTieNote],
    bounds: &HashMap<(usize, usize, usize), SystemSlurBounds>,
    sp: f64,
    config: &LayoutConfig,
    stitched_horizon: bool,
) -> DisplayList {
    let start = crate::timing::is_enabled().then(crate::timing::now_ms);
    let mut layer = DisplayList::new(dl.width, dl.height);
    super::ties::render_cross_system_ties(
        &mut layer,
        tie_notes,
        bounds,
        sp,
        config,
        stitched_horizon,
    );
    if let Some(start) = start {
        crate::timing::record_split("curves.ties", start);
    }
    layer
}

#[allow(clippy::too_many_arguments)] // shared connector inputs plus their caller-specific dependent solve
pub(super) fn render_cross_system_curves_cached(
    dl: &mut DisplayList,
    ties: CrossSystemTies<'_>,
    slur_events: &[GlobalSlurEvent],
    slur_plan: &super::slurs::CrossSystemSlurPlan<'_>,
    bounds: &HashMap<(usize, usize, usize), SystemSlurBounds>,
    sp: f64,
    config: &LayoutConfig,
    stitched_horizon: bool,
    curves: super::slurs::CurveReuse<'_>,
    resolve_dependents: impl FnOnce(&mut DisplayList, usize, usize, f64) -> HashMap<String, f64>,
) -> HashMap<String, f64> {
    let timing = crate::timing::is_enabled();
    match ties {
        CrossSystemTies::Render(tie_notes) => {
            let start = timing.then(crate::timing::now_ms);
            super::ties::render_cross_system_ties(
                dl,
                tie_notes,
                bounds,
                sp,
                config,
                stitched_horizon,
            );
            if let Some(start) = start {
                crate::timing::record_split("curves.ties", start);
            }
        }
        CrossSystemTies::Rendered(layer) => {
            let split = crate::timing::split_start();
            dl.append(*layer);
            crate::timing::accumulate_since("curves.tie_append", split);
        }
    }
    let start = timing.then(crate::timing::now_ms);
    let dependent_shape_end = dl.element_shapes.len();
    let slur_geometry_start = dl.slur_geometries.len();
    super::slurs::emit_cross_system_slurs_cached(
        dl,
        slur_plan,
        bounds,
        sp,
        config,
        stitched_horizon,
        curves,
    );
    let shifts = resolve_dependents(dl, dependent_shape_end, slur_geometry_start, sp);
    if let Some(start) = start {
        crate::timing::record_split("curves.slurs_including_dependents", start);
    }
    let start = timing.then(crate::timing::now_ms);
    super::render_cross_system_glissandos(dl, slur_events, bounds, sp, config, stitched_horizon);
    if let Some(start) = start {
        crate::timing::record_split("curves.glissandos", start);
    }
    shifts
}

mod spanner_endpoints;
pub(super) use spanner_endpoints::collect_staff_spanner_endpoints;

/// Resolve a cross-system target among `candidates` (indices into the kind's
/// global event list), preferring — in order — the candidate on the **same
/// part AND staff**, then the **same part**, then **any** candidate. Returns
/// `None` only when `candidates` is empty.
///
/// This mirrors the in-system preference: a tie/slur target normally lives on
/// the source's own staff, but condensed-staff expansion duplicates an id
/// across the condensed staff and its ghost source staves, so the same-staff
/// candidate must win before falling back to a duplicate on another staff.
///
/// `part_of` / `staff_of` read the part / staff index of a candidate by its
/// index, so this stays generic over the kind's event type without borrowing
/// the whole slice.
pub(crate) fn prefer_target(
    candidates: &[usize],
    src_part: usize,
    src_staff: usize,
    part_of: impl Fn(usize) -> usize,
    staff_of: impl Fn(usize) -> usize,
) -> Option<usize> {
    candidates
        .iter()
        .copied()
        .find(|&i| part_of(i) == src_part && staff_of(i) == src_staff)
        .or_else(|| candidates.iter().copied().find(|&i| part_of(i) == src_part))
        .or_else(|| candidates.first().copied())
}

/// Emit pedal fragments after every system has registered its measure bounds.
/// Ottavas use the collision-aware per-staff renderer on each system.
/// Unlike ties and slurs these spanners are authored as
/// measure-qualified ranges rather than endpoint ids, so their continuation
/// geometry is resolved from those bounds directly.
#[derive(Clone, Copy)]
pub(crate) struct LayoutStaffRoute {
    pub(crate) system_index: usize,
    pub(crate) part_index: usize,
    pub(crate) staff_number: u32,
    pub(crate) bounds_staff_index: usize,
}

enum StaffRouting<'a> {
    Fixed(usize),
    PerSystem(&'a [LayoutStaffRoute]),
}

impl StaffRouting<'_> {
    fn matches(
        &self,
        system_index: usize,
        part_index: usize,
        staff_number: u32,
        bounds_staff_index: usize,
    ) -> bool {
        match self {
            Self::Fixed(index) => bounds_staff_index == *index,
            Self::PerSystem(routes) => routes.iter().any(|route| {
                route.system_index == system_index
                    && route.part_index == part_index
                    && route.staff_number == staff_number
                    && route.bounds_staff_index == bounds_staff_index
            }),
        }
    }
}

/// Lookups shared by every pedal continuation of one pass. Each table is built
/// on first use because most staves carry no pedal that crosses a barline.
/// Pedal rendering only appends commands, so measure bounds stay valid.
#[derive(Default)]
struct ContinuationIndex<'s> {
    measures: Option<HashMap<&'s str, usize>>,
    bounds: Option<BoundsIndex>,
}

/// Measure-bound indices in display-list order, by `(part, measure)` and by part.
struct BoundsIndex {
    by_measure: HashMap<(usize, usize), Vec<usize>>,
    by_part: HashMap<usize, Vec<usize>>,
}

impl<'s> ContinuationIndex<'s> {
    fn measure(&mut self, score: &'s Score, id: &str) -> Option<usize> {
        self.measures
            .get_or_insert_with(|| {
                let mut ids = HashMap::new();
                for (index, measure) in score.global.measures.iter().enumerate() {
                    if let Some(id) = measure.id.as_deref() {
                        ids.entry(id).or_insert(index);
                    }
                }
                ids
            })
            .get(id)
            .copied()
    }

    fn bounds(&mut self, dl: &DisplayList) -> &BoundsIndex {
        self.bounds.get_or_insert_with(|| {
            let mut index = BoundsIndex {
                by_measure: HashMap::new(),
                by_part: HashMap::new(),
            };
            for (position, bound) in dl.measure_bounds.iter().enumerate() {
                index
                    .by_measure
                    .entry((bound.part_index, bound.index))
                    .or_default()
                    .push(position);
                index
                    .by_part
                    .entry(bound.part_index)
                    .or_default()
                    .push(position);
            }
            index
        })
    }
}

/// One authored pedal on a staff whose end lies in a later measure.
#[derive(Clone, Copy)]
pub(crate) struct PedalContinuation<'s> {
    pub(crate) part_index: usize,
    pub(crate) staff_number: u32,
    pub(crate) start_measure: usize,
    pub(crate) end_measure: usize,
    /// Index among the start measure's pedals, which the element id uses.
    pub(crate) pedal_index: usize,
    pub(crate) pedal: &'s crate::model::Pedal,
}

/// Visit the staff's pedals that end in a later measure, in render order.
fn visit_staff_pedal_continuations<'s>(
    score: &'s Score,
    part_index: usize,
    staff_number: u32,
    index: &mut ContinuationIndex<'s>,
    mut visit: impl FnMut(PedalContinuation<'s>, &mut ContinuationIndex<'s>),
) {
    let Some(part) = score.parts.get(part_index) else {
        return;
    };
    for (start_measure, measure) in part.measures.iter().enumerate() {
        for (pedal_index, pedal) in measure.pedals.iter().flatten().enumerate() {
            if pedal.staff.unwrap_or(1) != staff_number {
                continue;
            }
            let Some(end_measure) = index.measure(score, &pedal.end.measure) else {
                continue;
            };
            if end_measure <= start_measure {
                continue;
            }
            let continuation = PedalContinuation {
                part_index,
                staff_number,
                start_measure,
                end_measure,
                pedal_index,
                pedal,
            };
            visit(continuation, index);
        }
    }
}

/// Visit every flat staff's pedal continuations in the order
/// [`render_layout_staff_spanner_continuations`] renders them, with the flat
/// staff index their measure bounds carry.
pub(crate) fn visit_layout_pedal_continuations<'s>(
    score: &'s Score,
    flat_staves: &[super::full_score::FlatStaff],
    mut visit: impl FnMut(usize, PedalContinuation<'s>),
) {
    let mut index = ContinuationIndex::default();
    for (bounds_staff_index, staff) in flat_staves.iter().enumerate() {
        for source in &staff.sources {
            visit_staff_pedal_continuations(
                score,
                source.part_index,
                source.staff_number.unwrap_or(1),
                &mut index,
                |continuation, _| visit(bounds_staff_index, continuation),
            );
        }
    }
}

/// Render one pedal continuation from the measure bounds already in `dl`.
pub(crate) fn render_layout_pedal_continuation(
    dl: &mut DisplayList,
    bounds_staff_index: usize,
    continuation: &PedalContinuation<'_>,
    sp: f64,
    config: &LayoutConfig,
) {
    let mut index = ContinuationIndex::default();
    let bounds = index.bounds(dl);
    render_pedal(
        dl,
        bounds,
        &StaffRouting::Fixed(bounds_staff_index),
        continuation,
        sp,
        config,
    );
}

fn render_pedal(
    dl: &mut DisplayList,
    bounds: &BoundsIndex,
    routing: &StaffRouting<'_>,
    continuation: &PedalContinuation<'_>,
    sp: f64,
    config: &LayoutConfig,
) {
    let pedal = continuation.pedal;
    render_pedal_fragments(
        dl,
        bounds,
        &PedalRoute {
            part_index: continuation.part_index,
            staff_number: continuation.staff_number,
            routing,
        },
        continuation.start_measure,
        continuation.end_measure,
        pedal.position.beats(),
        pedal.end.position.beats(),
        &pedal.pedal_type,
        pedal.style.as_ref(),
        continuation.pedal_index,
        sp,
        config,
    );
}

#[allow(clippy::too_many_arguments)] // one staff's routing plus the pass-wide lookup tables
fn render_staff_spanner_continuations_with_routing<'s>(
    dl: &mut DisplayList,
    score: &'s Score,
    part_index: usize,
    staff_number: u32,
    routing: &StaffRouting<'_>,
    sp: f64,
    config: &LayoutConfig,
    index: &mut ContinuationIndex<'s>,
) {
    visit_staff_pedal_continuations(
        score,
        part_index,
        staff_number,
        index,
        |continuation, index| {
            let bounds = index.bounds(dl);
            render_pedal(dl, bounds, routing, &continuation, sp, config);
        },
    );
}

struct PedalRoute<'r, 'a> {
    part_index: usize,
    staff_number: u32,
    routing: &'r StaffRouting<'a>,
}

pub(crate) fn render_staff_spanner_continuations(
    dl: &mut DisplayList,
    score: &Score,
    part_index: usize,
    staff_number: u32,
    bounds_staff_index: usize,
    sp: f64,
    config: &LayoutConfig,
) {
    render_staff_spanner_continuations_with_routing(
        dl,
        score,
        part_index,
        staff_number,
        &StaffRouting::Fixed(bounds_staff_index),
        sp,
        config,
        &mut ContinuationIndex::default(),
    );
}

pub(crate) fn render_routed_staff_spanner_continuations(
    dl: &mut DisplayList,
    score: &Score,
    routes: &[LayoutStaffRoute],
    sp: f64,
    config: &LayoutConfig,
) {
    let mut sources = std::collections::HashSet::new();
    let mut index = ContinuationIndex::default();
    for route in routes {
        if sources.insert((route.part_index, route.staff_number)) {
            render_staff_spanner_continuations_with_routing(
                dl,
                score,
                route.part_index,
                route.staff_number,
                &StaffRouting::PerSystem(routes),
                sp,
                config,
                &mut index,
            );
        }
    }
}

pub(crate) fn render_layout_staff_spanner_continuations(
    dl: &mut DisplayList,
    score: &Score,
    flat_staves: &[super::full_score::FlatStaff],
    sp: f64,
    config: &LayoutConfig,
) {
    let mut index = ContinuationIndex::default();
    for (bounds_staff_index, staff) in flat_staves.iter().enumerate() {
        for source in &staff.sources {
            render_staff_spanner_continuations_with_routing(
                dl,
                score,
                source.part_index,
                source.staff_number.unwrap_or(1),
                &StaffRouting::Fixed(bounds_staff_index),
                sp,
                config,
                &mut index,
            );
        }
    }
}

/// First bound of `route`'s staff in `measure_index`, in display-list order.
fn first_staff_bound<'d>(
    dl: &'d DisplayList,
    bounds: &BoundsIndex,
    route: &PedalRoute<'_, '_>,
    measure_index: usize,
) -> Option<&'d crate::render::MeasureBounds> {
    bounds
        .by_measure
        .get(&(route.part_index, measure_index))?
        .iter()
        .map(|&position| &dl.measure_bounds[position])
        .find(|bound| {
            route.routing.matches(
                bound.system_index,
                route.part_index,
                route.staff_number,
                bound.staff_index,
            )
        })
}

fn beat_x(bound: &crate::render::MeasureBounds, beat: f64) -> f64 {
    let content_start = bound.x + bound.prefix_width;
    let content_end = bound.x + bound.width;
    let mut before = (0.0, content_start);
    for &(at, x) in &bound.beat_anchors {
        if at >= beat {
            let span = (at - before.0).max(f64::EPSILON);
            return before.1 + (beat - before.0).max(0.0) / span * (x - before.1);
        }
        before = (at, x);
    }
    let span = (bound.total_beats - before.0).max(f64::EPSILON);
    before.1 + (beat - before.0).max(0.0) / span * (content_end - before.1)
}

fn system_staff_bounds(
    dl: &DisplayList,
    bounds: &BoundsIndex,
    route: &PedalRoute<'_, '_>,
    first_system: usize,
    last_system: usize,
) -> Vec<(usize, f64, f64, f64)> {
    let mut systems: Vec<(usize, f64, f64, f64)> = Vec::new();
    let part_bounds = bounds
        .by_part
        .get(&route.part_index)
        .map_or(&[][..], Vec::as_slice);
    for bound in part_bounds
        .iter()
        .map(|&position| &dl.measure_bounds[position])
        .filter(|bound| {
            bound.system_index >= first_system
                && bound.system_index <= last_system
                && route.routing.matches(
                    bound.system_index,
                    route.part_index,
                    route.staff_number,
                    bound.staff_index,
                )
        })
    {
        if let Some((_, left, right, _)) = systems
            .iter_mut()
            .find(|(system, _, _, _)| *system == bound.system_index)
        {
            *left = left.min(bound.x + bound.prefix_width);
            *right = right.max(bound.x + bound.width);
        } else {
            systems.push((
                bound.system_index,
                bound.x + bound.prefix_width,
                bound.x + bound.width,
                bound.y,
            ));
        }
    }
    systems
}

#[allow(clippy::too_many_arguments)]
fn render_pedal_fragments(
    dl: &mut DisplayList,
    bounds: &BoundsIndex,
    route: &PedalRoute<'_, '_>,
    start_measure: usize,
    end_measure: usize,
    start_beat: f64,
    end_beat: f64,
    pedal_type: &crate::model::PedalType,
    style: Option<&crate::model::PedalLineStyle>,
    source_index: usize,
    sp: f64,
    config: &LayoutConfig,
) {
    let (Some(start), Some(end)) = (
        first_staff_bound(dl, bounds, route, start_measure),
        first_staff_bound(dl, bounds, route, end_measure),
    ) else {
        return;
    };
    if start.system_index == end.system_index {
        return;
    }
    let (start, end) = (start.clone(), end.clone());
    let (start, end) = (&start, &end);
    let part_index = route.part_index;
    let id = element_id::pedal(part_index, start_measure, source_index);
    let cmd_start = dl.commands.len();
    let start_x = beat_x(start, start_beat);
    let end_x = beat_x(end, end_beat);
    if !matches!(style, Some(crate::model::PedalLineStyle::Bracket)) {
        let start_y = start.y + 4.0 * sp + config.pedal_min_distance * sp;
        let end_y = end.y + 4.0 * sp + config.pedal_min_distance * sp;
        if matches!(pedal_type, crate::model::PedalType::UnaCorda) {
            for (x, y, text) in [(start_x, start_y, "una corda"), (end_x, end_y, "tre corde")] {
                dl.push(RenderCommand::DrawText {
                    x,
                    y,
                    text: text.into(),
                    font: "italic serif".into(),
                    size: 1.5 * sp,
                    color: "#000000".into(),
                    align: crate::render::TextAlign::Left,
                    baseline: crate::render::TextBaseline::Alphabetic,
                });
            }
            for command in cmd_start..dl.commands.len() {
                dl.tag_command(command, id.clone());
            }
            return;
        }
        let (start_glyph, _) = smufl::pedal_start_glyph(pedal_type);
        dl.push(RenderCommand::DrawGlyph {
            x: start_x,
            y: start_y,
            codepoint: start_glyph,
            size: 4.0 * sp,
            color: "#000000".into(),
            font: "Bravura".into(),
            rotation: 0.0,
        });
        dl.push(RenderCommand::DrawGlyph {
            x: end_x,
            y: end_y,
            codepoint: smufl::KEYBOARD_PEDAL_UP,
            size: 4.0 * sp,
            color: "#000000".into(),
            font: "Bravura".into(),
            rotation: 0.0,
        });
        for command in cmd_start..dl.commands.len() {
            dl.tag_command(command, id.clone());
        }
        return;
    }
    let fragments: Vec<_> =
        system_staff_bounds(dl, bounds, route, start.system_index, end.system_index)
            .into_iter()
            .map(|(system, system_left, system_right, staff_y)| {
                let left = if system == start.system_index {
                    start_x
                } else {
                    system_left
                };
                let right = if system == end.system_index {
                    end_x
                } else {
                    system_right
                };
                (
                    left,
                    right,
                    staff_y + 4.0 * sp + config.pedal_min_distance * sp,
                )
            })
            .collect();
    for (left, right, y) in fragments {
        if right > left {
            dl.push(RenderCommand::DrawLine {
                x1: left,
                y1: y,
                x2: right,
                y2: y,
                width: config.pedal_line_width * sp,
                color: "#000000".into(),
            });
        }
    }
    let start_y = start.y + 4.0 * sp + config.pedal_min_distance * sp;
    let end_y = end.y + 4.0 * sp + config.pedal_min_distance * sp;
    dl.push(RenderCommand::DrawLine {
        x1: start_x,
        y1: start_y - config.pedal_hook_height * sp,
        x2: start_x,
        y2: start_y,
        width: config.pedal_line_width * sp,
        color: "#000000".into(),
    });
    dl.push(RenderCommand::DrawLine {
        x1: end_x,
        y1: end_y,
        x2: end_x,
        y2: end_y - config.pedal_hook_height * sp,
        width: config.pedal_line_width * sp,
        color: "#000000".into(),
    });
    for command in cmd_start..dl.commands.len() {
        dl.tag_command(command, id.clone());
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    // (part, staff) for each candidate index.
    fn fixture() -> Vec<(usize, usize)> {
        vec![
            (0, 0), // 0: other part
            (1, 1), // 1: same part, other staff
            (1, 0), // 2: same part, same staff
            (1, 1), // 3: same part, other staff (duplicate of 1)
        ]
    }

    #[test]
    fn prefers_same_part_and_staff() {
        let locs = fixture();
        let got = prefer_target(&[0, 1, 2, 3], 1, 0, |i| locs[i].0, |i| locs[i].1);
        assert_eq!(got, Some(2), "same (part,staff) candidate must win");
    }

    #[test]
    fn falls_back_to_same_part() {
        let locs = fixture();
        // No same-staff candidate present (drop index 2).
        let got = prefer_target(&[0, 1, 3], 1, 0, |i| locs[i].0, |i| locs[i].1);
        assert_eq!(got, Some(1), "first same-part candidate when no same-staff");
    }

    #[test]
    fn falls_back_to_any() {
        let locs = fixture();
        // No same-part candidate at all (only the other-part index 0).
        let got = prefer_target(&[0], 1, 0, |i| locs[i].0, |i| locs[i].1);
        assert_eq!(got, Some(0), "any candidate when no part match");
    }

    #[test]
    fn none_when_empty() {
        let locs = fixture();
        let got = prefer_target(&[], 1, 0, |i| locs[i].0, |i| locs[i].1);
        assert_eq!(got, None);
    }
}
