use super::cross_system::SlurContextScope;
use super::obstacle_shapes::{is_slur_obstacle_kind, marking_owner};
use crate::render::{
    BoundingBox, DisplayList, ElementKind, ElementShape, FieldRole, ShapeGeom, SlurGeometry,
};
use std::collections::{HashMap, HashSet};

#[cfg(test)]
use super::{GlobalSlurEvent, StitchedCurveCache, SystemSlurBounds};
#[cfg(test)]
use crate::layout::config::LayoutConfig;

#[cfg(test)]
pub(crate) fn render_cross_system_slurs(
    dl: &mut DisplayList,
    events: &[GlobalSlurEvent],
    bounds: &HashMap<(usize, usize, usize), SystemSlurBounds>,
    sp: f64,
    config: &LayoutConfig,
    stitched_horizon: bool,
) -> HashMap<String, f64> {
    render_cross_system_slurs_cached(dl, events, bounds, sp, config, stitched_horizon, None)
}

#[cfg(test)]
pub(crate) fn render_cross_system_slurs_cached(
    dl: &mut DisplayList,
    events: &[GlobalSlurEvent],
    bounds: &HashMap<(usize, usize, usize), SystemSlurBounds>,
    sp: f64,
    config: &LayoutConfig,
    stitched_horizon: bool,
    curves: Option<&mut StitchedCurveCache>,
) -> HashMap<String, f64> {
    let dependent_shape_end = dl.element_shapes.len();
    let slur_geometry_start = dl.slur_geometries.len();
    let plan = super::cross_system::CrossSystemSlurPlan::new(events, None);
    super::cross_system::emit_cross_system_slurs_cached(
        dl,
        &plan,
        bounds,
        sp,
        config,
        stitched_horizon,
        curves.map_or(super::CurveReuse::None, super::CurveReuse::Stitched),
    );
    resolve_cross_system_slur_dependents(dl, dependent_shape_end, slur_geometry_start, sp)
}

#[derive(Clone, Copy)]
pub(crate) enum PostpassShapes {
    Stitched,
    Paged,
}

pub(crate) struct PostpassShapeIndex {
    dependent_ids: HashSet<String>,
    dependents: Vec<usize>,
    dependent_bounds: Option<Bounds>,
    rect_extents: Option<RectExtents>,
    all_dependents_rects: bool,
    unbounded_dependents: bool,
    stitched: Vec<usize>,
    paged: Vec<usize>,
    /// Range of the paged shapes' centre Y as a slur obstacle query sees it:
    /// bbox centres, plus band-sample centres for ties.
    paged_center_y: Option<(f64, f64)>,
    /// Events owning paged articulations and fermatas. Those merge into
    /// their owner wherever they sit, so they bypass the band test.
    marking_owners: HashSet<String>,
    dynamic_group_shapes: Vec<usize>,
}

impl PostpassShapeIndex {
    pub(crate) fn new(segment: &DisplayList) -> Self {
        let mut index = Self {
            dependent_ids: HashSet::new(),
            dependents: Vec::new(),
            dependent_bounds: None,
            rect_extents: None,
            all_dependents_rects: true,
            unbounded_dependents: false,
            stitched: Vec::new(),
            paged: Vec::new(),
            paged_center_y: None,
            marking_owners: HashSet::new(),
            dynamic_group_shapes: Vec::new(),
        };
        let grouped_ids: HashSet<_> = segment
            .dynamic_ink_groups
            .iter()
            .flat_map(|group| group.ids.iter().map(String::as_str))
            .collect();
        for (i, shape) in segment.element_shapes.iter().enumerate() {
            if grouped_ids.contains(shape.element_id.as_str())
                || matches!(shape.kind, ElementKind::Tie | ElementKind::Slur)
            {
                index.dynamic_group_shapes.push(i);
            }
            let dependent = shape.kind.field_role() == Some(FieldRole::Dependent);
            if dependent && !shape.element_id.is_empty() {
                index.dependents.push(i);
                index.dependent_ids.insert(shape.element_id.clone());
                let rect = matches!(&shape.geom, ShapeGeom::Rect { .. });
                index.all_dependents_rects &= rect;
                if let Some(bbox) = shape.bbox(&segment.commands) {
                    if let Some(bounds) = Bounds::from_bbox(&bbox) {
                        index.dependent_bounds = Some(
                            index
                                .dependent_bounds
                                .map_or(bounds, |old| old.union(bounds)),
                        );
                        if rect {
                            index.rect_extents = Some(index.rect_extents.map_or_else(
                                || RectExtents::new(&bbox),
                                |extent| extent.include(&bbox),
                            ));
                        }
                    } else {
                        index.unbounded_dependents = true;
                    }
                }
            }
            if shape.kind == ElementKind::Tie {
                index.stitched.push(i);
            }
            if is_slur_obstacle_kind(shape.kind) {
                index.paged.push(i);
                index.record_paged_shape(segment, shape);
            }
        }
        index
    }

    fn record_paged_shape(&mut self, segment: &DisplayList, shape: &ElementShape) {
        let mut include = |y: f64| {
            if y.is_finite() {
                self.paged_center_y = Some(
                    self.paged_center_y
                        .map_or((y, y), |(lo, hi)| (lo.min(y), hi.max(y))),
                );
            }
        };
        if let Some(bbox) = shape.bbox(&segment.commands) {
            include(bbox.y + bbox.height * 0.5);
        }
        if let ShapeGeom::Band { samples } = &shape.geom {
            if let (Some(first), Some(last)) = (samples.first(), samples.last()) {
                include((first.1 + first.2 + last.1 + last.2) * 0.25);
            }
        }
        let is_articulation = shape.kind == ElementKind::Articulation;
        if is_articulation || shape.kind == ElementKind::Fermata {
            if let Some((_, owner)) = marking_owner(&shape.element_id, is_articulation) {
                self.marking_owners.insert(owner.to_owned());
            }
        }
    }

    /// Whether this segment's paged shapes, translated by `dy`, can reach any
    /// obstacle query of the planned cross-system slurs.
    pub(crate) fn may_feed_slur_context(&self, dy: f64, scope: &SlurContextScope<'_>) -> bool {
        // Translation rounding may move a centre by a few ulps.
        const SLACK: f64 = 1e-3;
        scope.is_unbounded()
            || self
                .marking_owners
                .iter()
                .any(|owner| scope.has_event(owner))
            || self
                .paged_center_y
                .is_some_and(|(lo, hi)| scope.intersects(lo + dy - SLACK, hi + dy + SLACK))
    }

    pub(crate) fn dependent_ids(&self) -> impl Iterator<Item = &str> {
        self.dependent_ids.iter().map(String::as_str)
    }

    /// Centre-Y range of the paged shapes before translation.
    pub(crate) fn paged_center_y(&self) -> Option<(f64, f64)> {
        self.paged_center_y
    }

    /// Paged obstacle shapes this segment contributes to a slur context.
    pub(crate) fn paged_len(&self) -> usize {
        self.paged.len()
    }

    pub(crate) fn intersects_scope(&self, dx: f64, dy: f64, scope: &DependentScope) -> bool {
        if self.unbounded_dependents {
            return true;
        }
        if dx == 0.0 && dy == 0.0 {
            return self
                .dependent_bounds
                .is_some_and(|bounds| scope.intersects(bounds));
        }
        if !self.all_dependents_rects {
            return true;
        }
        self.rect_extents.is_some_and(|extents| {
            extents
                .placed_bounds(dx, dy)
                .is_none_or(|bounds| scope.intersects(bounds))
        })
    }
}

pub(crate) fn append_cross_system_dependencies(
    display_list: &mut DisplayList,
    segment: &DisplayList,
    index: &PostpassShapeIndex,
    dx: f64,
    dy: f64,
    shapes: PostpassShapes,
) {
    let indices = match shapes {
        PostpassShapes::Stitched => &index.stitched,
        PostpassShapes::Paged => &index.paged,
    };
    append_dependency_shapes(display_list, segment, indices, dx, dy, false);
}

pub(crate) fn append_dynamic_group_dependencies(
    display_list: &mut DisplayList,
    segment: &DisplayList,
    index: &PostpassShapeIndex,
    dx: f64,
    dy: f64,
) {
    append_dependency_shapes(
        display_list,
        segment,
        &index.dynamic_group_shapes,
        dx,
        dy,
        true,
    );
}

fn append_dependency_shapes(
    display_list: &mut DisplayList,
    segment: &DisplayList,
    indices: &[usize],
    dx: f64,
    dy: f64,
    dynamic_groups: bool,
) {
    let mut context = DisplayList::new(display_list.width, display_list.height);
    if dynamic_groups {
        context
            .dynamic_ink_groups
            .clone_from(&segment.dynamic_ink_groups);
    }
    for &idx in indices {
        let mut shape = segment.element_shapes[idx].clone();
        if let ShapeGeom::Cmd { cmd_idx } = &mut shape.geom {
            let command = segment
                .commands
                .get(*cmd_idx as usize)
                .expect("retained shape references a valid command")
                .clone();
            *cmd_idx = context.commands.len() as u32;
            context.commands.push(command);
        }
        context.element_shapes.push(shape);
    }
    context.translate(dx, dy);
    display_list.append(context);
}

/// Append a retained continuation overlay and re-run the outward-only
/// dependent solve against the newly appended connector geometries.
pub(crate) fn append_cross_system_overlay(
    display_list: &mut DisplayList,
    overlay: DisplayList,
    sp: f64,
    resolve_dependents: impl FnOnce(&mut DisplayList, usize, usize, f64) -> HashMap<String, f64>,
) -> HashMap<String, f64> {
    let dependent_shape_end = display_list.element_shapes.len();
    let slur_geometry_start = display_list.slur_geometries.len();
    display_list.append(overlay);
    resolve_dependents(display_list, dependent_shape_end, slur_geometry_start, sp)
}

#[derive(Clone, Copy)]
struct Bounds {
    x: (f64, f64),
    y: (f64, f64),
}

impl Bounds {
    fn from_bbox(bbox: &BoundingBox) -> Option<Self> {
        if bbox.width < 0.0 || bbox.height < 0.0 {
            return None;
        }
        let x = (bbox.x, bbox.x + bbox.width);
        let y = (bbox.y, bbox.y + bbox.height);
        Self::new(x, y)
    }

    fn new(x: (f64, f64), y: (f64, f64)) -> Option<Self> {
        (x.0.is_finite()
            && x.1.is_finite()
            && y.0.is_finite()
            && y.1.is_finite()
            && x.0 <= x.1
            && y.0 <= y.1)
            .then_some(Self { x, y })
    }

    fn union(self, other: Self) -> Self {
        Self {
            x: (self.x.0.min(other.x.0), self.x.1.max(other.x.1)),
            y: (self.y.0.min(other.y.0), self.y.1.max(other.y.1)),
        }
    }
}

#[derive(Clone, Copy)]
struct RectExtents {
    origins: Bounds,
    max_width: f64,
    max_height: f64,
}

impl RectExtents {
    fn new(bbox: &BoundingBox) -> Self {
        Self {
            origins: Bounds {
                x: (bbox.x, bbox.x),
                y: (bbox.y, bbox.y),
            },
            max_width: bbox.width,
            max_height: bbox.height,
        }
    }

    fn include(self, bbox: &BoundingBox) -> Self {
        let other = Self::new(bbox);
        Self {
            origins: self.origins.union(other.origins),
            max_width: self.max_width.max(other.max_width),
            max_height: self.max_height.max(other.max_height),
        }
    }

    fn placed_bounds(self, dx: f64, dy: f64) -> Option<Bounds> {
        // Bound each translated origin plus size in the same arithmetic order
        // as a translated rectangle. Translating a precomputed far edge can
        // round in the opposite direction at an exact clearance boundary.
        Bounds::new(
            (
                self.origins.x.0 + dx,
                (self.origins.x.1 + dx) + self.max_width,
            ),
            (
                self.origins.y.0 + dy,
                (self.origins.y.1 + dy) + self.max_height,
            ),
        )
    }
}

fn cubic_coordinate(values: [f64; 4], t: f64) -> f64 {
    let mt = 1.0 - t;
    mt * mt * mt * values[0]
        + 3.0 * mt * mt * t * values[1]
        + 3.0 * mt * t * t * values[2]
        + t * t * t * values[3]
}

fn slur_y_near_x(geometry: &SlurGeometry, x: f64) -> f64 {
    let mut best_y = geometry.p0_y;
    let mut best_distance = (geometry.p0_x - x).abs();
    for index in 1..=24 {
        let t = index as f64 / 24.0;
        let sample_x = cubic_coordinate(
            [geometry.p0_x, geometry.p1_x, geometry.p2_x, geometry.p3_x],
            t,
        );
        let distance = (sample_x - x).abs();
        if distance < best_distance {
            best_distance = distance;
            best_y = cubic_coordinate(
                [geometry.p0_y, geometry.p1_y, geometry.p2_y, geometry.p3_y],
                t,
            );
        }
    }
    best_y
}

/// Finalize dependent placement after the global connector pass. The bounded
/// pass moves only intersecting dependents and only outward.
pub(crate) fn resolve_cross_system_slur_dependents(
    display_list: &mut DisplayList,
    dependent_shape_end: usize,
    slur_geometry_start: usize,
    sp: f64,
) -> HashMap<String, f64> {
    let start = crate::timing::is_enabled().then(crate::timing::now_ms);
    let geometries = &display_list.slur_geometries[slur_geometry_start..];
    if geometries.is_empty() && display_list.dynamic_ink_groups.is_empty() {
        return HashMap::new();
    }

    let mut solver = DependentShiftSolver::new(geometries, sp);
    solver.visit_prefix(display_list, dependent_shape_end);
    let mut shifts = solver.finish();
    crate::layout::render_annotations::resolve_dynamic_group_shifts(display_list, &mut shifts, sp);
    let apply = start.map(|start| {
        crate::timing::record_split("curves.dependents.solve", start);
        crate::timing::now_ms()
    });
    translate_dependents(display_list, dependent_shape_end, &shifts);
    if let Some(apply) = apply {
        crate::timing::record_split("curves.dependents.apply", apply);
    }
    shifts
}

pub(crate) struct DependentShiftSolver<'a> {
    geometries: &'a [SlurGeometry],
    sp: f64,
    shifts: HashMap<String, f64>,
    /// Candidate lookup: each visit only tests geometries its shifted box
    /// can still reach, in the original geometry order.
    candidates: DependentScope,
}

impl<'a> DependentShiftSolver<'a> {
    pub(crate) fn new(geometries: &'a [SlurGeometry], sp: f64) -> Self {
        Self::with_axis(geometries, sp, false)
    }

    /// `stitched` sorts the candidate lookup along X, as for a horizon strip.
    pub(crate) fn with_axis(geometries: &'a [SlurGeometry], sp: f64, stitched: bool) -> Self {
        Self {
            geometries,
            sp,
            shifts: HashMap::new(),
            candidates: DependentScope::new(geometries, sp, stitched),
        }
    }

    pub(crate) fn visit_prefix(&mut self, display_list: &DisplayList, end: usize) {
        for shape in display_list.element_shapes.iter().take(end) {
            if shape.kind.field_role() == Some(FieldRole::Dependent) && !shape.element_id.is_empty()
            {
                if let Some(bbox) = shape.bbox(&display_list.commands) {
                    self.visit(&shape.element_id, &bbox);
                }
            }
        }
    }

    pub(crate) fn visit_segment(
        &mut self,
        segment: &DisplayList,
        index: &PostpassShapeIndex,
        dx: f64,
        dy: f64,
        scope: &DependentScope,
    ) -> usize {
        if !index.intersects_scope(dx, dy, scope) {
            return 0;
        }
        for &idx in &index.dependents {
            let shape = &segment.element_shapes[idx];
            if let Some(bbox) = placed_bbox(segment, shape, dx, dy) {
                self.visit(&shape.element_id, &bbox);
            }
        }
        index.dependents.len()
    }

    /// Visit only the dependents whose id is in `ids`, keeping shape order.
    /// Returns how many dependents were visited.
    pub(crate) fn visit_segment_ids(
        &mut self,
        segment: &DisplayList,
        index: &PostpassShapeIndex,
        dx: f64,
        dy: f64,
        ids: &HashSet<&str>,
    ) -> usize {
        let mut visited = 0;
        for &idx in &index.dependents {
            let shape = &segment.element_shapes[idx];
            if !ids.contains(shape.element_id.as_str()) {
                continue;
            }
            visited += 1;
            if let Some(bbox) = placed_bbox(segment, shape, dx, dy) {
                self.visit(&shape.element_id, &bbox);
            }
        }
        visited
    }

    fn visit(&mut self, id: &str, bbox: &BoundingBox) {
        let center_x = bbox.x + bbox.width * 0.5;
        let mut shift: f64 = 0.0;
        let mut after = None;
        // A geometry whose bounds miss the currently shifted box cannot move
        // it, so skipping it keeps the full in-order result.
        while let Some(index) = self.next_candidate(bbox, shift, after) {
            self.step(&self.geometries[index], bbox, center_x, &mut shift);
            after = Some(index);
        }
        if shift.abs() > 0.001 {
            self.shifts
                .entry(id.to_owned())
                .and_modify(|existing: &mut f64| {
                    *existing = if shift < 0.0 {
                        existing.min(shift)
                    } else {
                        existing.max(shift)
                    };
                })
                .or_insert(shift);
        }
    }

    fn next_candidate(
        &self,
        bbox: &BoundingBox,
        shift: f64,
        after: Option<usize>,
    ) -> Option<usize> {
        // Floating-point slack: loosening the query only adds candidates.
        const SLACK: f64 = 1e-6;
        let first = after.map_or(0, |index| index + 1);
        let bounds = Bounds::new(
            (bbox.x - SLACK, bbox.x + bbox.width + SLACK),
            (bbox.y + shift - SLACK, bbox.y + bbox.height + shift + SLACK),
        );
        match bounds {
            Some(bounds) if !self.candidates.unbounded => {
                self.candidates.first_intersecting(bounds, first)
            }
            _ => (first < self.geometries.len()).then_some(first),
        }
    }

    fn step(&self, slur: &SlurGeometry, bbox: &BoundingBox, center_x: f64, shift: &mut f64) {
        let x_lo = slur.p0_x.min(slur.p3_x);
        let x_hi = slur.p0_x.max(slur.p3_x);
        if bbox.x + bbox.width <= x_lo || bbox.x >= x_hi {
            return;
        }
        let curve_y = slur_y_near_x(slur, center_x.clamp(x_lo, x_hi));
        let clearance = slur.thickness * 0.5 + 0.35 * self.sp;
        if slur.curve_dir < 0.0 {
            let desired_bottom = curve_y - clearance;
            if bbox.y + *shift < curve_y && bbox.y + bbox.height + *shift > desired_bottom {
                *shift = shift.min(desired_bottom - bbox.y - bbox.height);
            }
        } else {
            let desired_top = curve_y + clearance;
            if bbox.y + bbox.height + *shift > curve_y && bbox.y + *shift < desired_top {
                *shift = shift.max(desired_top - bbox.y);
            }
        }
    }

    pub(crate) fn finish(self) -> HashMap<String, f64> {
        self.shifts
    }
}

fn placed_bbox(
    segment: &DisplayList,
    shape: &ElementShape,
    dx: f64,
    dy: f64,
) -> Option<BoundingBox> {
    if dx == 0.0 && dy == 0.0 {
        return shape.bbox(&segment.commands);
    }
    shape.placed(&segment.commands, dx, dy)?.bbox(&[])
}

pub(crate) struct DependentScope {
    /// (bounds, running maximum of the sort-axis end, geometry index).
    entries: Vec<(Bounds, f64, usize)>,
    stitched: bool,
    unbounded: bool,
}

impl DependentScope {
    pub(crate) fn new(geometries: &[SlurGeometry], sp: f64, stitched: bool) -> Self {
        let mut entries = Vec::with_capacity(geometries.len());
        let mut unbounded = false;
        for (geometry_index, slur) in geometries.iter().enumerate() {
            let xs = [slur.p0_x, slur.p1_x, slur.p2_x, slur.p3_x];
            let ys = [slur.p0_y, slur.p1_y, slur.p2_y, slur.p3_y];
            let clearance = slur.thickness * 0.5 + 0.35 * sp;
            if !xs.into_iter().chain(ys).all(f64::is_finite) || !clearance.is_finite() {
                unbounded = true;
                break;
            }
            let mut y = (slur.p0_y, slur.p0_y);
            // Before the first nonzero shift the shape must overlap one of
            // the exact Y samples used by the solver, including clearance.
            for index in 1..=24 {
                let sample = cubic_coordinate(ys, index as f64 / 24.0);
                if !sample.is_finite() {
                    unbounded = true;
                    break;
                }
                y.0 = y.0.min(sample);
                y.1 = y.1.max(sample);
            }
            if slur.curve_dir < 0.0 {
                y.0 -= clearance.max(0.0);
            } else {
                y.1 += clearance.max(0.0);
            }
            let x = (slur.p0_x.min(slur.p3_x), slur.p0_x.max(slur.p3_x));
            if !y.0.is_finite() || !y.1.is_finite() {
                unbounded = true;
                break;
            }
            entries.push((Bounds { x, y }, 0.0, geometry_index));
        }
        let mut scope = Self {
            entries,
            stitched,
            unbounded,
        };
        scope.entries.sort_by(|(left, _, _), (right, _, _)| {
            Self::axis(*left, stitched)
                .0
                .total_cmp(&Self::axis(*right, stitched).0)
        });
        let mut largest_end = f64::NEG_INFINITY;
        for (bounds, prefix_end, _) in &mut scope.entries {
            largest_end = largest_end.max(Self::axis(*bounds, stitched).1);
            *prefix_end = largest_end;
        }
        scope
    }

    fn axis(bounds: Bounds, stitched: bool) -> (f64, f64) {
        if stitched {
            bounds.x
        } else {
            bounds.y
        }
    }

    fn candidates(&self, bounds: Bounds) -> impl Iterator<Item = &(Bounds, f64, usize)> {
        let (lo, hi) = Self::axis(bounds, self.stitched);
        let start = self.entries.partition_point(|entry| entry.1 < lo);
        self.entries[start..]
            .iter()
            .take_while(move |(slur, _, _)| Self::axis(*slur, self.stitched).0 <= hi)
            .filter(move |(slur, _, _)| {
                slur.x.0 <= bounds.x.1
                    && slur.x.1 >= bounds.x.0
                    && slur.y.0 <= bounds.y.1
                    && slur.y.1 >= bounds.y.0
            })
    }

    fn intersects(&self, bounds: Bounds) -> bool {
        self.unbounded || self.candidates(bounds).next().is_some()
    }

    /// Lowest geometry index at or after `first` whose bounds meet `bounds`.
    fn first_intersecting(&self, bounds: Bounds, first: usize) -> Option<usize> {
        self.candidates(bounds)
            .map(|&(_, _, index)| index)
            .filter(|&index| index >= first)
            .min()
    }
}

pub(crate) fn apply_cross_system_dependent_shifts(
    display_list: &mut DisplayList,
    shifts: &HashMap<String, f64>,
) {
    let shape_end = display_list.element_shapes.len();
    translate_dependents(display_list, shape_end, shifts);
}

pub(crate) fn translate_dependents(
    display_list: &mut DisplayList,
    dependent_shape_end: usize,
    shifts: &HashMap<String, f64>,
) {
    if shifts.is_empty() {
        return;
    }
    for (command, id) in display_list
        .commands
        .iter_mut()
        .zip(&display_list.element_ids)
    {
        if let Some(&dy) = id.as_ref().and_then(|id| shifts.get(id)) {
            command.translate_in_place(0.0, dy);
        }
    }

    for bbox in &mut display_list.element_bboxes {
        if let Some(&dy) = shifts.get(&bbox.element_id) {
            bbox.bbox.y += dy;
        }
    }
    let shape_end = dependent_shape_end.min(display_list.element_shapes.len());
    for shape in &mut display_list.element_shapes[..shape_end] {
        let Some(&dy) = shifts.get(&shape.element_id) else {
            continue;
        };
        shape.geom.translate_y(dy);
    }
}

#[cfg(test)]
mod tests;
