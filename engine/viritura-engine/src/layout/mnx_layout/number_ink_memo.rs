//! Retained bar-number ink probes for the stitched-horizon global staff
//! placement.
//!
//! Reserving bar-number ink makes staff placement render each staff's full
//! galley content as scratch ink (up to three times per staff). Each probe
//! is a pure function of its staff's part content and the offset vector it
//! is placed against, so a probe is reused while its part is outside the
//! dirty region and the offsets are bit-identical.

use super::super::cache::{DirtyFlags, DirtyRegion, LayoutCache, NumberInkStaffMemo};
use super::super::config::LayoutConfig;
use super::super::full_score::{FlatStaff, GroupRange};
use super::super::render_annotations::BarNumberRowPositions;
use super::super::types::MeasureLayout;
use super::staff_placement::StaffYPlacement;
use crate::model::Score;
use crate::render::BoundingBox;

pub(super) struct NumberInkMemo {
    staves: Vec<NumberInkStaffMemo>,
    hits: usize,
}

fn key(offsets: &[f64]) -> Vec<u64> {
    offsets.iter().map(|offset| offset.to_bits()).collect()
}

fn shares_part(left: &FlatStaff, right: &FlatStaff) -> bool {
    left.sources.iter().any(|source| {
        right
            .sources
            .iter()
            .any(|other| other.part_index == source.part_index)
    })
}

impl NumberInkMemo {
    /// Keep only probes whose staff shares no part with a dirty staff.
    /// Structural, global, or unscoped passes start empty.
    pub(super) fn retain(
        prior: Vec<NumberInkStaffMemo>,
        flat_staves: &[FlatStaff],
        dirty_region: Option<&DirtyRegion>,
    ) -> Self {
        let empty = || vec![NumberInkStaffMemo::default(); flat_staves.len()];
        let staves = match dirty_region {
            Some(region)
                if prior.len() == flat_staves.len()
                    && !region.flags.contains(DirtyFlags::STRUCTURAL)
                    && !region.flags.contains(DirtyFlags::GLOBAL) =>
            {
                let dirty: Vec<bool> = (0..flat_staves.len())
                    .map(|staff| region.affects_flat_staff(staff))
                    .collect();
                prior
                    .into_iter()
                    .enumerate()
                    .map(|(staff, memo)| {
                        let stale = flat_staves.iter().enumerate().any(|(other, flat)| {
                            dirty[other] && shares_part(flat, &flat_staves[staff])
                        });
                        if stale {
                            NumberInkStaffMemo::default()
                        } else {
                            memo
                        }
                    })
                    .collect()
            }
            _ => empty(),
        };
        Self { staves, hits: 0 }
    }
}

/// Global stitched-horizon staff placement when bar-number ink is reserved
/// (or layout debug is emitted), over the union of every chunk's measures.
#[allow(clippy::too_many_arguments)] // placement boundary plus the retaining cache
pub(super) fn global_number_ink_placement(
    precomp_layouts: &[Vec<Vec<MeasureLayout>>],
    flat_staves: &[FlatStaff],
    group_ranges: &[GroupRange],
    dirty_region: Option<&DirtyRegion>,
    margin_top: f64,
    justified_gap: f64,
    min_clearance: f64,
    sp: f64,
    staff_height: f64,
    config: &LayoutConfig,
    score: &Score,
    mut layout_cache: Option<&mut LayoutCache>,
) -> StaffYPlacement {
    let _split = crate::timing::split_scope("pass2.number_ink_offsets");
    let mut global_view: Vec<Vec<&MeasureLayout>> = vec![Vec::new(); flat_staves.len()];
    for system in precomp_layouts {
        for (staff, measures) in system.iter().enumerate().take(flat_staves.len()) {
            global_view[staff].extend(measures.iter());
        }
    }
    let mut memo = NumberInkMemo::retain(
        layout_cache
            .as_deref_mut()
            .map(LayoutCache::take_horizon_number_ink)
            .unwrap_or_default(),
        flat_staves,
        dirty_region,
    );
    let placement = super::staff_placement::compute_staff_y_offsets_memoized(
        &global_view,
        flat_staves,
        group_ranges,
        margin_top,
        justified_gap,
        min_clearance,
        sp,
        staff_height,
        config,
        false,
        score,
        (!config.emit_layout_debug).then_some(&mut memo),
    );
    if let Some(layout_cache) = layout_cache {
        layout_cache.set_horizon_number_ink(memo.staves, memo.hits);
    }
    placement
}

type ProbeSlot<T> = fn(&mut NumberInkStaffMemo) -> &mut Option<(Vec<u64>, T)>;

fn probe<T: Clone>(
    memo: Option<&mut NumberInkMemo>,
    staff: usize,
    offsets: &[f64],
    slot: ProbeSlot<T>,
    compute: impl FnOnce() -> T,
) -> T {
    let Some(memo) = memo else {
        return compute();
    };
    let Some(entry) = memo.staves.get_mut(staff) else {
        return compute();
    };
    let key = key(offsets);
    if let Some((cached_key, value)) = slot(entry) {
        if *cached_key == key {
            memo.hits += 1;
            return value.clone();
        }
    }
    let value = compute();
    *slot(entry) = Some((key, value.clone()));
    value
}

pub(super) fn bounds(
    memo: Option<&mut NumberInkMemo>,
    staff: usize,
    offsets: &[f64],
    compute: impl FnOnce() -> Option<BoundingBox>,
) -> Option<BoundingBox> {
    probe(memo, staff, offsets, |entry| &mut entry.bounds, compute)
}

pub(super) fn protrusion(
    memo: Option<&mut NumberInkMemo>,
    staff: usize,
    offsets: &[f64],
    compute: impl FnOnce() -> f64,
) -> f64 {
    probe(memo, staff, offsets, |entry| &mut entry.protrusion, compute)
}

pub(super) fn rows(
    memo: Option<&mut NumberInkMemo>,
    staff: usize,
    offsets: &[f64],
    compute: impl FnOnce() -> BarNumberRowPositions,
) -> BarNumberRowPositions {
    probe(memo, staff, offsets, |entry| &mut entry.rows, compute)
}
