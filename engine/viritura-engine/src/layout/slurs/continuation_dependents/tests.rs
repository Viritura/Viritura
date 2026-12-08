use super::*;

fn slur(y: f64, curve_dir: f64) -> SlurGeometry {
    SlurGeometry {
        element_id: format!("slur/{y}"),
        p0_x: 0.0,
        p0_y: y,
        p1_x: 25.0,
        p1_y: y,
        p2_x: 75.0,
        p2_y: y,
        p3_x: 100.0,
        p3_y: y,
        thickness: 2.0,
        curve_dir,
        sp: 10.0,
    }
}

fn marking(x: f64, y: f64) -> DisplayList {
    let mut segment = DisplayList::new(1_000.0, 1_000.0);
    segment.push_shape_rect(
        BoundingBox::new(x, y, 4.0, 4.0),
        "duplicate".to_owned(),
        ElementKind::Articulation,
        None,
        None,
    );
    segment
}

#[test]
fn dependent_scope_preserves_duplicate_order_and_bounds_shape_visits() {
    let segments = [marking(50.0, 17.0), marking(50.0, 39.0)];
    let geometries = [slur(20.0, -1.0), slur(40.0, 1.0)];
    let mut reference = DependentShiftSolver::new(&geometries, 10.0);
    for segment in segments.iter().rev() {
        reference.visit_prefix(segment, segment.element_shapes.len());
    }
    let expected = reference.finish();
    assert!(
        expected["duplicate"] < 0.0,
        "last contributor wins direction"
    );

    for stitched in [false, true] {
        let scope = DependentScope::new(&geometries, 10.0, stitched);
        let unrelated_segments: Vec<_> = (0..100)
            .map(|i| {
                let offset = 120.0 + f64::from(i) * 120.0;
                let (segment, dx, dy) = if stitched {
                    (marking(offset, 17.0), 5.0, 0.0)
                } else {
                    (marking(50.0, offset), 0.0, 5.0)
                };
                let index = PostpassShapeIndex::new(&segment);
                (segment, index, dx, dy)
            })
            .collect();
        for unrelated in [10, 100] {
            let mut scoped = DependentShiftSolver::new(&geometries, 10.0);
            let mut visited = 0;
            for segment in segments.iter().rev() {
                visited += scoped.visit_segment(
                    segment,
                    &PostpassShapeIndex::new(segment),
                    0.0,
                    0.0,
                    &scope,
                );
            }
            for (segment, index, dx, dy) in &unrelated_segments[..unrelated] {
                visited += scoped.visit_segment(segment, index, *dx, *dy, &scope);
            }
            assert_eq!(visited, 2);
            assert_eq!(scoped.finish(), expected);
        }
    }
}

#[test]
fn dependent_scope_uses_midspan_samples_and_placed_bounds() {
    let mut geometry = slur(20.0, -1.0);
    geometry.p1_y = -100.0;
    geometry.p2_y = -100.0;
    let geometries = [geometry];
    let scope = DependentScope::new(&geometries, 10.0, true);
    let placed = marking(50.0, -73.0);
    let mut reference = DependentShiftSolver::new(&geometries, 10.0);
    reference.visit_prefix(&placed, placed.element_shapes.len());
    let expected = reference.finish();
    assert!(expected["duplicate"] < 0.0);
    for dx in [0.0, -100.0] {
        let segment = marking(50.0 - dx, -73.0);
        let index = PostpassShapeIndex::new(&segment);
        let mut scoped = DependentShiftSolver::new(&geometries, 10.0);
        assert_eq!(scoped.visit_segment(&segment, &index, dx, 0.0, &scope), 1);
        assert_eq!(scoped.finish(), expected);
    }
}

/// The in-order loop over every geometry that the indexed visit replaces.
fn brute_force_shifts(
    geometries: &[SlurGeometry],
    sp: f64,
    boxes: &[(String, BoundingBox)],
) -> HashMap<String, f64> {
    let solver = DependentShiftSolver::new(geometries, sp);
    let mut shifts: HashMap<String, f64> = HashMap::new();
    for (id, bbox) in boxes {
        let center_x = bbox.x + bbox.width * 0.5;
        let mut shift = 0.0;
        for geometry in geometries {
            solver.step(geometry, bbox, center_x, &mut shift);
        }
        if f64::abs(shift) > 0.001 {
            let entry = shifts.entry(id.clone()).or_insert(shift);
            *entry = if shift < 0.0 {
                entry.min(shift)
            } else {
                entry.max(shift)
            };
        }
    }
    shifts
}

#[test]
fn indexed_visit_matches_in_order_geometry_loop() {
    let mut seed = 0x9e37_79b9_7f4a_7c15_u64;
    let mut next = move |range: f64| {
        seed = seed
            .wrapping_mul(6_364_136_223_846_793_005)
            .wrapping_add(1_442_695_040_888_963_407);
        (seed >> 11) as f64 / (1_u64 << 53) as f64 * range
    };
    let geometries: Vec<_> = (0..60)
        .map(|index| {
            let x = next(600.0);
            let width = 20.0 + next(200.0);
            let y = next(120.0);
            let lift = next(40.0) - 20.0;
            SlurGeometry {
                element_id: format!("slur/{index}"),
                p0_x: x,
                p0_y: y,
                p1_x: x + width * 0.25,
                p1_y: y + lift,
                p2_x: x + width * 0.75,
                p2_y: y + lift + next(10.0) - 5.0,
                p3_x: x + width,
                p3_y: y + next(20.0) - 10.0,
                thickness: 1.0 + next(2.0),
                curve_dir: if next(1.0) < 0.5 { -1.0 } else { 1.0 },
                sp: 10.0,
            }
        })
        .collect();
    let mut segment = DisplayList::new(1_000.0, 1_000.0);
    let mut boxes = Vec::new();
    for index in 0..400 {
        // Shared ids exercise the per-id merge across contributors.
        let id = format!("marking/{}", index % 300);
        let bbox = BoundingBox::new(
            next(800.0),
            next(160.0) - 20.0,
            2.0 + next(8.0),
            2.0 + next(8.0),
        );
        segment.push_shape_rect(
            bbox.clone(),
            id.clone(),
            ElementKind::Articulation,
            None,
            None,
        );
        boxes.push((id, bbox));
    }
    let expected = brute_force_shifts(&geometries, 10.0, &boxes);
    let mixed = expected.values().filter(|shift| **shift < 0.0).count();
    assert!(
        mixed > 10 && expected.len() - mixed > 10,
        "fixture must shift markings in both directions"
    );
    for stitched in [false, true] {
        let mut indexed = DependentShiftSolver::with_axis(&geometries, 10.0, stitched);
        indexed.visit_prefix(&segment, segment.element_shapes.len());
        assert_eq!(indexed.finish(), expected, "stitched={stitched}");
    }
}
