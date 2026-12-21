use super::super::{source_engraving::EntryMode, staff_changes};
use super::{FlatStaff, StaffKey};
use crate::layout::staff_lines::{resolve_measure_staff_lines, DEFAULT_STAFF_LINES};
use crate::model::{KeySignature, PositionedClef, Score, TimeSignature};
use std::collections::{HashMap, HashSet};

/// Per-physical-staff state carried across explicit system boundaries.
#[derive(Clone, Default)]
pub(in super::super) struct PersistentStaffState {
    pub(super) last_clef: HashMap<StaffKey, PositionedClef>,
    pub(super) active_time: HashMap<StaffKey, TimeSignature>,
    pub(super) active_key: HashMap<StaffKey, KeySignature>,
    pub(super) prev_condensing: HashMap<StaffKey, EntryMode>,
    /// Staves whose previous measure ended under an "a N" label.
    pub(super) trailing_unison: HashSet<StaffKey>,
    pub(super) active_staff_lines: HashMap<StaffKey, u32>,
}

impl PersistentStaffState {
    pub(in super::super) fn forget(&mut self, key: StaffKey) {
        self.active_staff_lines.remove(&key);
        self.last_clef.remove(&key);
        self.active_time.remove(&key);
        self.active_key.remove(&key);
        self.prev_condensing.remove(&key);
        self.trailing_unison.remove(&key);
    }

    pub(in super::super) fn staff_lines_for(
        &self,
        staff: &FlatStaff,
        score: &Score,
        before_measure: usize,
    ) -> u32 {
        let key = (
            staff.sources.first().map_or(0, |source| source.part_index),
            staff
                .sources
                .first()
                .and_then(|source| source.staff_number)
                .unwrap_or(1),
        );
        if let Some(&lines) = self.active_staff_lines.get(&key) {
            return lines;
        }
        let mut lines = DEFAULT_STAFF_LINES;
        for measure_index in 0..before_measure {
            let prior_measure =
                staff_changes::build_measure(staff, measure_index, score, false, None).0;
            resolve_measure_staff_lines(&mut lines, prior_measure.staff_configs.as_deref());
        }
        lines
    }
}
