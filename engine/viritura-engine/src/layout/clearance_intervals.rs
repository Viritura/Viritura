pub(super) fn minimum_outward_clearance_shift(blocked: &mut [(f64, f64)]) -> f64 {
    blocked.sort_unstable_by(|a, b| a.0.total_cmp(&b.0));
    let mut shift: f64 = 0.0;
    for &(start, end) in blocked.iter() {
        if start >= shift {
            break;
        }
        shift = shift.max(end);
    }
    shift
}
