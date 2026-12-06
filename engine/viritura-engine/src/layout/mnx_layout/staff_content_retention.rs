use super::super::cache::RetainedStaffContentLayer;
use super::super::full_score::FlatStaff;
use super::super::render_annotations::BarNumberRowPositions;
use super::super::types::MeasureLayout;
use super::render_hashing::{staff_content_render_hash, system_has_cross_staff_events};
use crate::model::{Clef, GlobalMeasure};
use std::collections::hash_map::DefaultHasher;
use std::hash::{Hash, Hasher};

pub(super) struct StaffContentReuseContext<'a> {
    pub layouts: &'a [Vec<MeasureLayout>],
    pub content_hashes: &'a [Vec<u64>],
    pub layout_hashes: &'a [Vec<(usize, u64)>],
    pub globals: &'a [GlobalMeasure],
    pub staves: &'a [FlatStaff],
    pub offsets: &'a [f64],
    pub number_rows: &'a [BarNumberRowPositions],
    pub next_clefs: &'a [Option<&'a Clef>],
    pub prior: Option<&'a [RetainedStaffContentLayer]>,
    pub margin_left: f64,
    pub current_x0: f64,
    pub system_index: usize,
    pub is_last_system: bool,
    pub chunked: bool,
    pub clef_change_hash: u64,
    pub render_salt: u64,
    pub system_render_salt: u64,
}

fn independent_staff(staves: &[FlatStaff], staff_index: usize) -> bool {
    let staff = &staves[staff_index];
    if staff.sources.len() != 1 {
        return false;
    }
    let part = staff.sources[0].part_index;
    !staves.iter().enumerate().any(|(index, other)| {
        index != staff_index && other.sources.iter().any(|source| source.part_index == part)
    })
}

fn local_salt(context: &StaffContentReuseContext<'_>, staff_index: usize) -> u64 {
    let mut hasher = DefaultHasher::new();
    "independent-horizon-staff".hash(&mut hasher);
    context.render_salt.hash(&mut hasher);
    let staff_y = context.offsets[staff_index];
    ((staff_y - context.offsets[0]).abs() < 0.01).hash(&mut hasher);
    ((staff_y - context.offsets[context.offsets.len() - 1]).abs() < 0.01).hash(&mut hasher);
    let rows = context
        .number_rows
        .get(staff_index)
        .copied()
        .unwrap_or_default();
    rows.above
        .map(|y| (y - staff_y).to_bits())
        .hash(&mut hasher);
    rows.below
        .map(|y| (y - staff_y).to_bits())
        .hash(&mut hasher);
    hasher.finish()
}

pub(super) fn plan_staff_content_reuse(
    context: StaffContentReuseContext<'_>,
) -> (Vec<u64>, Vec<bool>) {
    let cross_staff = system_has_cross_staff_events(context.layouts);
    let distinct_offsets = context
        .offsets
        .windows(2)
        .all(|pair| pair[1] - pair[0] > 0.01);
    let mut hashes = Vec::with_capacity(context.layouts.len());
    let mut reusable = Vec::with_capacity(context.layouts.len());
    let mut prefix_reusable = context.prior.is_some();
    let mut changed_prefix = false;
    let mut accidental_translation = None;
    let mut mixed_accidental_translations = false;

    for (staff_index, layouts) in context.layouts.iter().enumerate() {
        let independent = independent_staff(context.staves, staff_index);
        let local = context.chunked && !cross_staff && distinct_offsets && independent;
        let staff_y = context.offsets[staff_index];
        let neighbour = context
            .offsets
            .get(staff_index + 1)
            .or_else(|| {
                staff_index
                    .checked_sub(1)
                    .and_then(|i| context.offsets.get(i))
            })
            .copied()
            .unwrap_or(staff_y);
        // Between-staff dynamics can use the next staff's gap even on a
        // single-source staff. Shared-part and cross-staff cases keep the
        // complete offset vector instead.
        let local_offsets = [0.0, neighbour - staff_y];
        let offsets = if local {
            &local_offsets[..]
        } else {
            context.offsets
        };
        let salt = if local {
            local_salt(&context, staff_index)
        } else {
            context.system_render_salt
        };
        let hash = staff_content_render_hash(
            layouts,
            &context.content_hashes[staff_index],
            context.globals,
            offsets,
            context.next_clefs[staff_index],
            context.margin_left,
            context.current_x0,
            context.system_index,
            staff_index,
            context.is_last_system,
            context.clef_change_hash,
            salt,
        );
        let mut hasher = DefaultHasher::new();
        hash.hash(&mut hasher);
        // Shared horizontal spacing can change a staff's event positions even
        // when its own content and the enclosing measure width are unchanged.
        context.layout_hashes[staff_index].hash(&mut hasher);
        let hash = hasher.finish();
        hashes.push(hash);

        let prior = context.prior.and_then(|layers| layers.get(staff_index));
        let matches = prior.is_some_and(|layer| layer.render_hash == hash);
        let has_accidentals = prior.is_some_and(|layer| {
            layer
                .accidental_obstacles
                .iter()
                .any(|obstacle| obstacle.is_accidental)
        });
        let translation = prior.map(|layer| {
            (
                (context.current_x0 - layer.rendered_x0).to_bits(),
                (staff_y - layer.rendered_y).to_bits(),
            )
        });
        // Accidentals can clear earlier staves' glyphs in absolute coordinates.
        // Reuse them only if every preceding staff was retained and every
        // preceding accidental moved rigidly with this staff.
        let accidental_context_stable = !has_accidentals
            || (!changed_prefix
                && !mixed_accidental_translations
                && accidental_translation.is_none_or(|previous| Some(previous) == translation));
        // A later staff of the same part can mutate a selection group created
        // by an earlier staff, so its contribution cannot be replayed by slice.
        let reuse = independent
            && matches
            && if cross_staff {
                prefix_reusable
            } else {
                accidental_context_stable
            };
        reusable.push(reuse);
        prefix_reusable &= reuse;
        if !reuse {
            changed_prefix = true;
        } else if has_accidentals {
            if let Some(previous) = accidental_translation {
                mixed_accidental_translations |= Some(previous) != translation;
            } else {
                accidental_translation = translation;
            }
        }
    }
    (hashes, reusable)
}
