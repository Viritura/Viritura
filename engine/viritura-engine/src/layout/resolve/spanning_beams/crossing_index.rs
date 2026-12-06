//! Retained index of barline-crossing beams for scoped re-resolves.
//!
//! A full attach visits every measure of a staff to find the few beams that
//! cross a barline. A scoped re-resolve rewrites only a handful of measures,
//! so the index keeps which measures hold each event id and which beams cross
//! a barline, and refreshes only the rewritten measures. The crossing groups
//! are then re-evaluated from the measures their members sit in, which gives
//! the same records as the full attach.

use super::{index_content, spanning_beam};
use crate::model::measure::SpanningBeam;
use crate::model::{Beam, ResolvedMeasure, SequenceContent};
use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};

#[derive(Clone, Default)]
pub(crate) struct SpanningBeamIndex {
    /// Distinct event ids per measure position, used to retract a rewritten
    /// measure's entries from `positions`.
    measure_ids: Vec<Box<[Box<str>]>>,
    /// Ascending positions of the measures that hold each event id.
    positions: HashMap<Box<str>, Vec<usize>>,
    /// `(position, beam index)` of beams naming an event outside their measure.
    crossing: BTreeSet<(usize, usize)>,
    /// Positions whose `spanning_beams` were non-empty after the last attach.
    attached: BTreeSet<usize>,
}

impl SpanningBeamIndex {
    /// Attach spanning groups after the measures at `rewritten` were replaced.
    /// Builds the index on first use or when the staff length changed.
    /// Returns the first and last positions whose records changed, and the
    /// number of measures whose ids were (re)indexed.
    pub(crate) fn attach(
        index: &mut Option<Self>,
        measures: &mut [ResolvedMeasure],
        rewritten: impl IntoIterator<Item = usize>,
    ) -> (Option<(usize, usize)>, usize) {
        #[cfg(all(test, debug_assertions))]
        let expected = {
            let mut expected = measures.to_vec();
            let changed = super::attach_spanning_beams(&mut expected);
            (expected, changed)
        };
        let rewritten: BTreeSet<usize> = rewritten.into_iter().collect();
        let reusable = index
            .as_ref()
            .is_some_and(|index| index.measure_ids.len() == measures.len());
        let walked = if reusable {
            let index = index.as_mut().expect("reusable index exists");
            for &position in &rewritten {
                index.remove_measure(position);
                index.insert_measure(measures, position);
            }
            rewritten.len()
        } else {
            *index = Some(Self::build(measures));
            measures.len()
        };
        let changed = index
            .as_mut()
            .expect("index is built")
            .reattach(measures, rewritten);
        #[cfg(all(test, debug_assertions))]
        {
            let (expected, expected_changed) = expected;
            assert_eq!(changed, expected_changed, "scoped attach changed range");
            for (measure, expected) in measures.iter().zip(&expected) {
                assert_eq!(
                    measure.spanning_beams, expected.spanning_beams,
                    "scoped attach must match the full attach at measure {}",
                    measure.index
                );
            }
        }
        (changed, walked)
    }

    fn build(measures: &[ResolvedMeasure]) -> Self {
        let mut index = Self {
            measure_ids: vec![Box::default(); measures.len()],
            ..Self::default()
        };
        for position in 0..measures.len() {
            index.insert_measure(measures, position);
        }
        index.attached = (0..measures.len())
            .filter(|&position| !measures[position].spanning_beams.is_empty())
            .collect();
        index
    }

    fn insert_measure(&mut self, measures: &[ResolvedMeasure], position: usize) {
        let measure = &measures[position];
        let mut local = HashSet::new();
        let mut ids = Vec::new();
        for sequence in &measure.part.sequences {
            ordered_ids(&sequence.content, &mut local, &mut ids);
        }
        for (beam_index, beam) in measure.part.beams.iter().flatten().enumerate() {
            if beam.events.len() >= 2 && !beam.events.iter().all(|id| local.contains(id.as_str())) {
                self.crossing.insert((position, beam_index));
            }
        }
        for id in &ids {
            let held = self.positions.entry(id.clone()).or_default();
            let at = held.partition_point(|&held| held < position);
            held.insert(at, position);
        }
        self.measure_ids[position] = ids.into_boxed_slice();
    }

    fn remove_measure(&mut self, position: usize) {
        let ids = std::mem::take(&mut self.measure_ids[position]);
        for id in ids.iter() {
            if let Some(held) = self.positions.get_mut(&**id) {
                held.retain(|&held| held != position);
                if held.is_empty() {
                    self.positions.remove(&**id);
                }
            }
        }
        self.crossing.retain(|&(held, _)| held != position);
    }

    fn reattach(
        &mut self,
        measures: &mut [ResolvedMeasure],
        rewritten: BTreeSet<usize>,
    ) -> Option<(usize, usize)> {
        let mut found = self.crossing_groups(measures);
        let mut compare = std::mem::take(&mut self.attached);
        compare.extend(rewritten);
        compare.extend(found.keys().copied());
        let mut changed: Option<(usize, usize)> = None;
        for position in compare {
            let spanning = found.remove(&position).unwrap_or_default();
            let measure = &mut measures[position];
            if measure.spanning_beams != spanning {
                measure.spanning_beams = spanning;
                changed =
                    Some(changed.map_or((position, position), |(start, _)| (start, position)));
            }
            if !measure.spanning_beams.is_empty() {
                self.attached.insert(position);
            }
        }
        changed
    }

    /// Spanning records per position, in the full attach's group order.
    fn crossing_groups(&self, measures: &[ResolvedMeasure]) -> BTreeMap<usize, Vec<SpanningBeam>> {
        // Indexing the first measure holding each member id, in ascending
        // order, reproduces the whole-staff index's first-occurrence lookup.
        let mut needed = BTreeSet::new();
        for &(position, beam_index) in &self.crossing {
            for id in &crossing_beam(measures, position, beam_index).events {
                if let Some(&first) = self
                    .positions
                    .get(id.as_str())
                    .and_then(|held| held.first())
                {
                    needed.insert(first);
                }
            }
        }
        let mut members = HashMap::new();
        for &position in &needed {
            for (voice_index, sequence) in measures[position].part.sequences.iter().enumerate() {
                index_content(
                    &sequence.content,
                    position,
                    voice_index,
                    sequence.staff.unwrap_or(1),
                    &mut members,
                );
            }
        }
        let mut found: BTreeMap<usize, Vec<SpanningBeam>> = BTreeMap::new();
        for &(position, beam_index) in &self.crossing {
            let beam = crossing_beam(measures, position, beam_index);
            let declaring = measures[position].index;
            if let Some((positions, spanning)) =
                spanning_beam(measures, &members, declaring, beam_index, beam)
            {
                for position in positions {
                    found.entry(position).or_default().push(spanning.clone());
                }
            }
        }
        found
    }
}

fn crossing_beam(measures: &[ResolvedMeasure], position: usize, beam_index: usize) -> &Beam {
    &measures[position]
        .part
        .beams
        .as_deref()
        .expect("indexed crossing beams exist")[beam_index]
}

/// Distinct event ids in traversal order, matching `collect_ids`.
fn ordered_ids<'a>(
    content: &'a [SequenceContent],
    seen: &mut HashSet<&'a str>,
    ids: &mut Vec<Box<str>>,
) {
    for item in content {
        match item {
            SequenceContent::Event(event) => {
                if let Some(id) = event.id.as_deref() {
                    if seen.insert(id) {
                        ids.push(id.into());
                    }
                }
            }
            SequenceContent::Tuplet(tuplet) => ordered_ids(&tuplet.content, seen, ids),
            _ => {}
        }
    }
}
