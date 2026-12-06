#![allow(unused_imports)]

use super::super::*;
use super::shared::*;
use crate::model::*;
use crate::render::*;
use std::collections::{HashMap, HashSet};
use std::sync::Arc;

pub(super) struct SystemExtras {
    /// Below-staff protrusion (px) at the bottom staff of each system.
    pub(super) below_staff_extras: Vec<f64>,
    /// Above-staff protrusion (px) at the top staff of each system.
    pub(super) above_staff_extras: Vec<f64>,
    /// Total system height (px) including content-aware inter-staff inflation
    /// (pre-simulates Phase 2's `content_y.max(standard_y)` accumulation so
    /// page-break allocation is an upper bound on actual extent).
    pub(super) system_heights_px: Vec<f64>,
}

#[allow(clippy::too_many_arguments)] // Cached system measurement needs the same staff routes and geometry as rendering.
pub(super) fn compute_system_extras(
    score: &Score,
    facts: &super::dependency_facts::ScoreDependencyFacts,
    flat_staves: &[FlatStaff],
    group_ranges: &[GroupRange],
    precomp_layouts: &[Vec<Vec<MeasureLayout>>],
    precomp_content_hashes: &[Vec<Vec<u64>>],
    precomp_sys_signatures: &[u64],
    sp: f64,
    config: &LayoutConfig,
    staff_height: f64,
    reusable_system_sources: Option<&[Option<usize>]>,
    mut cache: Option<&mut cache::LayoutCache>,
) -> SystemExtras {
    let _split = crate::timing::split_scope("pass2.system_extras");
    let system_count = precomp_layouts.len();
    let mut below_staff_extras: Vec<f64> = Vec::with_capacity(system_count);
    let mut above_staff_extras: Vec<f64> = Vec::with_capacity(system_count);
    let mut content_aware_intra_total: Vec<f64> = Vec::with_capacity(system_count);

    // Phase T: per-system signature folds layout and content hashes plus the
    // knobs the extras computation depends on. When it matches the prior signature
    // for the same `sys_idx`, the three extras values are byte-identical and
    // we reuse them without touching the underlying measure layouts \u2014 the
    // single biggest unscoped O(score) pass before this change.
    //
    // `default_intra_staff_clearance` and `staff_spacing` are not currently in
    // `config_content_hash` (which invalidates the whole cache); fold them into the signature
    // defensively so a future config knob change can't surface stale extras.
    let sig_knobs: u64 = {
        let mut h = DefaultHasher::new();
        sp.to_bits().hash(&mut h);
        config.stem_length.to_bits().hash(&mut h);
        config.default_intra_staff_clearance.to_bits().hash(&mut h);
        config.staff_spacing.to_bits().hash(&mut h);
        facts.system_extras_salt(h.finish())
    };

    let default_inter = config.staff_gap();
    let mut next_entries: Vec<Option<cache::CachedSystemExtras>> =
        Vec::with_capacity(if cache.is_some() { system_count } else { 0 });
    if let Some(c) = cache.as_deref_mut() {
        c.note_system_extras_knobs(sig_knobs);
    }

    // `sys_idx` indexes `precomp_layouts` and `precomp_content_hashes.get`
    // together; a single iterator can't span both.
    #[allow(clippy::needless_range_loop)]
    for sys_idx in 0..system_count {
        let sys_layouts = &precomp_layouts[sys_idx];
        let sys_hashes = precomp_content_hashes.get(sys_idx);

        // Membership reconverged and this system lies outside the patch's
        // measure range: its own content is unchanged. Paged extras also read
        // score-wide ottavas, endings and lyric extenders through `sig_knobs`,
        // so the prior entry is reused by index only when those knobs and the
        // pass-1 layout signature match, without re-walking every
        // staff/measure hash.
        if let Some(prior_sys_idx) = reusable_system_sources
            .and_then(|sources| sources.get(sys_idx))
            .copied()
            .flatten()
        {
            if let Some(c) = cache.as_deref_mut() {
                if let Some(entry) = c.get_cached_system_extras_by_source(
                    prior_sys_idx,
                    sig_knobs,
                    precomp_sys_signatures[sys_idx],
                ) {
                    let entry = *entry;
                    let below = entry.below_staff_extra;
                    let above = entry.above_staff_extra;
                    let intra = (entry.system_height_px - staff_height - below - above).max(0.0);
                    below_staff_extras.push(below);
                    above_staff_extras.push(above);
                    content_aware_intra_total.push(intra);
                    c.bump_system_extras_reuse();
                    next_entries.push(Some(entry));
                    continue;
                }
            }
        }
        if let Some(c) = cache.as_deref_mut() {
            c.bump_system_extras_rehash();
        }

        // Signature: fold the per-(staff, measure) content hashes for the
        // system. Missing hashes (cold cache path inside `precompute_system_layouts`)
        // produce a partial signature \u2014 still safe because a miss only
        // forces a recompute, never a stale reuse.
        let signature: u64 = {
            let mut h = DefaultHasher::new();
            sig_knobs.hash(&mut h);
            precomp_sys_signatures[sys_idx].hash(&mut h);
            if let Some(hashes) = sys_hashes {
                hashes.len().hash(&mut h);
                for staff in hashes {
                    staff.len().hash(&mut h);
                    for &mh in staff {
                        mh.hash(&mut h);
                    }
                }
            } else {
                0u64.hash(&mut h);
            }
            h.finish()
        };

        // Cache hit: reuse the three extras values, skip the per-measure scan.
        if let Some(c) = cache.as_deref_mut() {
            if let Some(entry) = c.get_cached_system_extras(sys_idx, signature) {
                let entry = *entry;
                let below = entry.below_staff_extra;
                let above = entry.above_staff_extra;
                let intra = (entry.system_height_px - staff_height - below - above).max(0.0);
                below_staff_extras.push(below);
                above_staff_extras.push(above);
                content_aware_intra_total.push(intra);
                c.bump_system_extras_reuse();
                next_entries.push(Some(entry));
                continue;
            }
        }

        // Miss: compute fresh, then store.
        let mut below = sys_layouts
            .last()
            .map(|bottom_staff| {
                compute_below_staff_extra_from_layouts(
                    bottom_staff,
                    sp,
                    config.stem_length,
                    config,
                    score,
                )
            })
            .unwrap_or(0.0);

        let mut above = if let Some(top_staff) = sys_layouts.first() {
            let sys_measures: Vec<&ResolvedMeasure> =
                top_staff.iter().map(|ml| &ml.resolved).collect();
            compute_above_staff_extra(
                &sys_measures,
                Some(top_staff),
                sp,
                config.stem_length,
                config,
            )
        } else {
            0.0
        };

        let view: Vec<Vec<&MeasureLayout>> = sys_layouts
            .iter()
            .map(|staff| staff.iter().collect())
            .collect();
        let placement = {
            let _probe = crate::timing::split_scope("extras.staff_y");
            compute_staff_y_offsets_for_system(
                &view,
                flat_staves,
                group_ranges,
                0.0,
                default_inter,
                config.default_intra_staff_clearance * sp,
                sp,
                staff_height,
                config,
                false,
                score,
            )
        };
        let intra = placement.offsets.last().copied().unwrap_or(0.0);
        if config.page_width.is_some()
            || super::super::render_annotations::reserves_number_ink(&config.bar_numbers)
        {
            let (ink_above, ink_below) = {
                let _probe = crate::timing::split_scope("extras.outer_extents");
                super::system_ink::outer_extents(
                    sys_layouts,
                    flat_staves,
                    &placement.offsets,
                    score,
                    config,
                    group_ranges,
                )
            };
            above = ink_above;
            below = ink_below;
        }

        let system_height = staff_height + intra + below + above;

        if cache.is_some() {
            next_entries.push(Some(cache::CachedSystemExtras {
                signature,
                knobs: sig_knobs,
                layout_signature: precomp_sys_signatures[sys_idx],
                below_staff_extra: below,
                above_staff_extra: above,
                system_height_px: system_height,
            }));
        }

        below_staff_extras.push(below);
        above_staff_extras.push(above);
        content_aware_intra_total.push(intra);
    }

    let system_heights_px: Vec<f64> = (0..system_count)
        .map(|i| {
            staff_height
                + content_aware_intra_total[i]
                + below_staff_extras[i]
                + above_staff_extras[i]
        })
        .collect();

    if let Some(c) = cache {
        c.replace_cached_system_extras(next_entries);
    }

    SystemExtras {
        below_staff_extras,
        above_staff_extras,
        system_heights_px,
    }
}
