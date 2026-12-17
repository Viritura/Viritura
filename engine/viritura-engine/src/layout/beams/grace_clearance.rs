//! Beam clearance for grace notes that sit inside a beam's horizontal span.
//!
//! Standard engraving practice: a grace note placed between two beamed notes
//! must not touch the beam. The beam moves away from the noteheads (lengthening
//! every stem in the group) rather than the grace note moving, so the grace
//! keeps its rhythmic position against the main note it precedes.

use crate::render::BoundingBox;

/// Vertical extent of a beam stack anchored at its stem tips.
pub(super) struct BeamBand {
    pub(super) first: (f64, f64),
    pub(super) last_x: f64,
    pub(super) slope: f64,
    pub(super) stem_up: bool,
    /// Distance from the stem-tip edge to the far edge of the innermost level.
    pub(super) depth: f64,
}

impl BeamBand {
    fn y_at(&self, x: f64) -> f64 {
        self.first.1 + self.slope * (x - self.first.0)
    }

    /// Top and bottom of the beam ink across `[x1, x2]`.
    fn extent(&self, x1: f64, x2: f64) -> (f64, f64) {
        let (a, b) = (self.y_at(x1), self.y_at(x2));
        let (high, low) = (a.min(b), a.max(b));
        if self.stem_up {
            (high, low + self.depth)
        } else {
            (high - self.depth, low)
        }
    }
}

/// Smallest outward shift (negative moves up) that keeps the beam stack at
/// least a quarter space away from all grace ink inside its span. The result is
/// rounded up to whole quarter spaces so the beam stays on the quantized grid.
pub(super) fn grace_clearance_shift(band: &BeamBand, grace_ink: &[BoundingBox], sp: f64) -> f64 {
    let clearance = 0.25 * sp;
    let mut blocked = Vec::new();
    for ink in grace_ink {
        let x1 = ink.x.max(band.first.0);
        let x2 = (ink.x + ink.width).min(band.last_x);
        if x1 >= x2 {
            continue;
        }
        let (top, bottom) = band.extent(x1, x2);
        let (ink_top, ink_bottom) = (ink.y, ink.y + ink.height);
        let range = if band.stem_up {
            (top - ink_bottom - clearance, bottom - ink_top + clearance)
        } else {
            (ink_top - bottom - clearance, ink_bottom - top + clearance)
        };
        if range.1 > 0.0 {
            blocked.push(range);
        }
    }
    blocked.sort_unstable_by(|a, b| a.0.total_cmp(&b.0));
    let mut shift: f64 = 0.0;
    for (start, end) in blocked {
        if start >= shift {
            break;
        }
        shift = shift.max(end);
    }
    if shift <= 0.0 {
        return 0.0;
    }
    let qs = 0.25 * sp;
    let shift = (shift / qs - 1e-6).ceil() * qs;
    if band.stem_up {
        -shift
    } else {
        shift
    }
}
