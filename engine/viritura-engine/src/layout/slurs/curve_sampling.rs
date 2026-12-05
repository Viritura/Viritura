pub(super) fn cubic_point(spine: &[(f64, f64); 4], t: f64) -> (f64, f64) {
    let mt = 1.0 - t;
    let b0 = mt * mt * mt;
    let b1 = 3.0 * mt * mt * t;
    let b2 = 3.0 * mt * t * t;
    let b3 = t * t * t;
    (
        b0 * spine[0].0 + b1 * spine[1].0 + b2 * spine[2].0 + b3 * spine[3].0,
        b0 * spine[0].1 + b1 * spine[1].1 + b2 * spine[2].1 + b3 * spine[3].1,
    )
}

pub(super) fn y_at_x(spine: &[(f64, f64); 4], x: f64, sample_count: usize) -> f64 {
    let mut best = spine[0];
    let mut best_dx = (best.0 - x).abs();
    for index in 1..=sample_count {
        let point = cubic_point(spine, index as f64 / sample_count as f64);
        let distance = (point.0 - x).abs();
        if distance < best_dx {
            best = point;
            best_dx = distance;
        }
    }
    best.1
}
