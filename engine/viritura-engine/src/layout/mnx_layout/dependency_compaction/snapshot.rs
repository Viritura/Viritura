//! Test snapshot of the compacted cross-system dependency lists.

use super::super::super::slurs::{GlobalSlurEvent, SystemSlurBounds};
use super::super::super::ties::GlobalTieNote;
use super::StaffKey;
use std::collections::HashMap;

#[derive(Default, Debug, PartialEq)]
pub(in crate::layout) struct SpannerSnapshot {
    pub(super) events: Vec<GlobalSlurEvent>,
    pub(super) notes: Vec<GlobalTieNote>,
    pub(super) bounds: HashMap<StaffKey, SystemSlurBounds>,
}

impl SpannerSnapshot {
    pub(in crate::layout) fn assert_matches(&self, expected: &Self) {
        assert_eq!(self.events.len(), expected.events.len(), "slur event count");
        for (index, (actual, expected)) in self.events.iter().zip(&expected.events).enumerate() {
            let mut actual = actual.clone();
            Self::align_position(&mut actual.x, expected.x);
            Self::align_position(&mut actual.eff_staff_y, expected.eff_staff_y);
            Self::align_position(&mut actual.part_top_staff_y, expected.part_top_staff_y);
            Self::align_optional_position(
                &mut actual.accidental_right_x,
                expected.accidental_right_x,
            );
            Self::align_optional_position(&mut actual.dot_right_x, expected.dot_right_x);
            for (actual, expected) in actual
                .note_positions
                .iter_mut()
                .zip(&expected.note_positions)
            {
                Self::align_position(&mut actual.2, expected.2);
            }
            assert_eq!(&actual, expected, "slur event {index}");
        }
        assert_eq!(self.notes.len(), expected.notes.len(), "tie note count");
        for (index, (actual, expected)) in self.notes.iter().zip(&expected.notes).enumerate() {
            let mut actual = actual.clone();
            Self::align_position(&mut actual.x, expected.x);
            Self::align_position(&mut actual.stem_x, expected.stem_x);
            Self::align_position(&mut actual.measure_left_x, expected.measure_left_x);
            Self::align_position(&mut actual.measure_right_x, expected.measure_right_x);
            Self::align_position(&mut actual.eff_staff_y, expected.eff_staff_y);
            assert_eq!(&actual, expected, "tie note {index}");
        }
        assert_eq!(
            self.bounds.len(),
            expected.bounds.len(),
            "staff bound count"
        );
        for (key, expected) in &expected.bounds {
            let mut actual = *self.bounds.get(key).expect("expected staff bounds");
            Self::align_position(&mut actual.left_x, expected.left_x);
            Self::align_position(&mut actual.right_x, expected.right_x);
            assert_eq!(&actual, expected, "staff bounds {key:?}");
        }
    }

    fn align_position(actual: &mut f64, expected: f64) {
        // Retained translation can differ only at floating-point round-off.
        assert!((*actual - expected).abs() <= 1e-9, "{actual} != {expected}");
        *actual = expected;
    }

    fn align_optional_position(actual: &mut Option<f64>, expected: Option<f64>) {
        if let (Some(actual), Some(expected)) = (actual.as_mut(), expected) {
            Self::align_position(actual, expected);
        }
    }
}
