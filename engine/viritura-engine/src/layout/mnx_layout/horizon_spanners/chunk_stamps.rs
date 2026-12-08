//! Per-chunk stamps that let a stitched-galley staff reuse its ottava and
//! volta output after a local edit without rescanning every chunk.

use super::super::super::types::MeasureLayout;
use std::collections::hash_map::DefaultHasher;
use std::hash::{Hash, Hasher};

#[cfg(test)]
thread_local! {
    static SCANNED: std::cell::Cell<usize> = const { std::cell::Cell::new(0) };
}

/// Measure layouts scanned for stitched-galley staff spanners on this thread.
#[cfg(test)]
pub(crate) fn horizon_staff_spanner_measures_scanned() -> usize {
    SCANNED.with(std::cell::Cell::get)
}

pub(super) fn count_scanned(_measures: usize) {
    #[cfg(test)]
    SCANNED.with(|scanned| scanned.set(scanned.get() + _measures));
}

/// Each chunk's patch render identity and absolute Y.
pub(super) type ChunkIdentities<'a> = (&'a [u64], &'a [f64]);

/// What a staff's stitched spanner output reads from one chunk when no
/// spanner covers it.
#[derive(Clone, Copy, PartialEq, Eq)]
struct ChunkStamp {
    identity: u64,
    y: u64,
    x: Option<u64>,
    /// Measure numbering, ids and system-object ownership of the staff's
    /// measures in this chunk.
    outline: u64,
    has_ottavas: bool,
}

impl ChunkStamp {
    fn moved(&self, identity: u64, y: f64, x: Option<u64>) -> bool {
        (self.identity, self.y, self.x) != (identity, y.to_bits(), x)
    }
}

fn stamp(measures: &[MeasureLayout], identity: u64, y: f64) -> ChunkStamp {
    count_scanned(measures.len());
    let mut hasher = DefaultHasher::new();
    let mut has_ottavas = false;
    for measure in measures {
        (
            measure.resolved.index,
            measure.multimeasure_rest_count,
            measure.resolved.global.id.as_deref(),
            measure.show_system_objects,
        )
            .hash(&mut hasher);
        has_ottavas |= measure
            .resolved
            .part
            .ottavas
            .as_ref()
            .is_some_and(|ottavas| !ottavas.is_empty());
    }
    ChunkStamp {
        identity,
        y: y.to_bits(),
        x: first_x(measures),
        outline: hasher.finish(),
        has_ottavas,
    }
}

fn first_x(measures: &[MeasureLayout]) -> Option<u64> {
    measures.first().map(|measure| measure.x.to_bits())
}

/// The inputs a cached staff spanner segment was keyed on, kept per chunk so
/// the next pass compares stamps and rescans only the chunks that changed.
#[derive(Clone)]
pub(super) struct StaffFrame {
    /// Staff, part, placement, global measure count and every ending.
    scope: u64,
    chunks: Vec<ChunkStamp>,
    /// Chunks whose content can reach the staff's spanner ink.
    covered: Vec<bool>,
}

impl StaffFrame {
    pub(super) fn capture(
        scope: u64,
        (order, ys): ChunkIdentities<'_>,
        chunks: &[Vec<Vec<MeasureLayout>>],
        staff: usize,
        covered: Vec<bool>,
    ) -> Self {
        let chunks = chunks
            .iter()
            .enumerate()
            .map(|(chunk, staves)| stamp(&staves[staff], order[chunk], ys[chunk]))
            .collect();
        Self {
            scope,
            chunks,
            covered,
        }
    }

    /// This pass's frame when it provably keys to the same output: only
    /// uncovered chunks changed, none of them holds an ottava for this staff
    /// before or after the edit, and their measure outline is unchanged.
    pub(super) fn advance(
        &self,
        scope: u64,
        (order, ys): ChunkIdentities<'_>,
        chunks: &[Vec<Vec<MeasureLayout>>],
        staff: usize,
    ) -> Option<Self> {
        if self.scope != scope || self.chunks.len() != chunks.len() {
            return None;
        }
        let mut next = self.chunks.clone();
        for (chunk, previous) in next.iter_mut().enumerate() {
            let measures = &chunks[chunk][staff];
            if !previous.moved(order[chunk], ys[chunk], first_x(measures)) {
                continue;
            }
            if self.covered[chunk] || previous.has_ottavas {
                return None;
            }
            let current = stamp(measures, order[chunk], ys[chunk]);
            if current.has_ottavas || current.outline != previous.outline {
                return None;
            }
            *previous = current;
        }
        Some(Self {
            scope,
            chunks: next,
            covered: self.covered.clone(),
        })
    }
}
