use super::global_endpoints::GlobalSlurEvent;
use std::collections::{hash_map::DefaultHasher, HashMap};
use std::hash::{Hash, Hasher};

pub(super) struct StitchedSpanIndex<'a> {
    events: &'a [GlobalSlurEvent],
    by_staff: HashMap<(usize, usize), Vec<usize>>,
    fingerprints: HashMap<(usize, usize), Vec<u64>>,
}

impl<'a> StitchedSpanIndex<'a> {
    pub(super) fn new(events: &'a [GlobalSlurEvent], fingerprint: bool) -> Self {
        let mut by_staff = HashMap::<_, Vec<usize>>::new();
        for (index, event) in events.iter().enumerate() {
            if event.x.is_finite() {
                by_staff
                    .entry((event.part_index, event.staff_idx))
                    .or_default()
                    .push(index);
            }
        }
        for indices in by_staff.values_mut() {
            indices.sort_unstable_by(|&left, &right| events[left].x.total_cmp(&events[right].x));
        }
        let fingerprints = if fingerprint {
            by_staff
                .iter()
                .map(|(&staff, indices)| {
                    let mut prefix = Vec::with_capacity(indices.len() + 1);
                    let mut combined = 0;
                    prefix.push(combined);
                    for &index in indices {
                        combined ^= obstacle_fingerprint(index, &events[index]);
                        prefix.push(combined);
                    }
                    (staff, prefix)
                })
                .collect()
        } else {
            HashMap::new()
        };
        Self {
            events,
            by_staff,
            fingerprints,
        }
    }

    fn range(
        &self,
        source: &GlobalSlurEvent,
        target: &GlobalSlurEvent,
    ) -> (&[usize], usize, usize) {
        let low = source.x.min(target.x);
        let high = source.x.max(target.x);
        let indices = self
            .by_staff
            .get(&(source.part_index, source.staff_idx))
            .map_or(&[][..], Vec::as_slice);
        let start = indices.partition_point(|&index| self.events[index].x <= low);
        let end = indices
            .partition_point(|&index| self.events[index].x < high)
            .max(start);
        (indices, start, end)
    }

    pub(super) fn fingerprint(
        &self,
        source: &GlobalSlurEvent,
        target: &GlobalSlurEvent,
    ) -> (usize, u64) {
        let (_, start, end) = self.range(source, target);
        let fingerprint = self
            .fingerprints
            .get(&(source.part_index, source.staff_idx))
            .map_or(0, |prefix| prefix[start] ^ prefix[end]);
        (end - start, fingerprint)
    }

    pub(super) fn between(
        &self,
        source: &GlobalSlurEvent,
        target: &GlobalSlurEvent,
    ) -> impl Iterator<Item = &GlobalSlurEvent> {
        let (indices, start, end) = self.range(source, target);
        let mut span = indices[start..end].to_vec();
        // Preserve the original event order for equal obstacle centers.
        span.sort_unstable();
        span.into_iter().map(|index| &self.events[index])
    }
}

fn obstacle_fingerprint(index: usize, event: &GlobalSlurEvent) -> u64 {
    let mut hash = DefaultHasher::new();
    index.hash(&mut hash);
    event.event_id.hash(&mut hash);
    event.voice_idx.hash(&mut hash);
    event.stem_up.hash(&mut hash);
    [
        event.x,
        event.eff_staff_y,
        event.y_pos,
        event.y_pos_bottom,
        event.notehead_w,
    ]
    .map(f64::to_bits)
    .hash(&mut hash);
    event.beam_top_y.map(f64::to_bits).hash(&mut hash);
    event.beam_bottom_y.map(f64::to_bits).hash(&mut hash);
    event
        .articulation_extent
        .map(|(top, bottom)| (top.to_bits(), bottom.to_bits()))
        .hash(&mut hash);
    hash.finish()
}
