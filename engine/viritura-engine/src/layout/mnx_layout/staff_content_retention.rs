use super::super::cache::RetainedStaffContentLayer;
use super::super::full_score::FlatStaff;
use super::super::render_annotations::BarNumberRowPositions;
use super::super::types::{AccidentalObstacle, MeasureLayout};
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
        // A later staff of the same part can mutate a selection group created
        // by an earlier staff, so its contribution cannot be replayed by slice.
        // Accidental context is checked by `AccidentalReuseGuard` while the
        // staves render, once earlier staves' new obstacles are known.
        let reuse = independent && matches && (!cross_staff || prefix_reusable);
        reusable.push(reuse);
        prefix_reusable &= reuse;
    }
    (hashes, reusable)
}

fn accidental_band(obstacles: &[AccidentalObstacle], dy: f64, margin: f64) -> Option<(f64, f64)> {
    obstacles
        .iter()
        .filter(|obstacle| obstacle.is_accidental)
        .map(|obstacle| (obstacle.top + dy, obstacle.bottom + dy))
        .reduce(|(top, bottom), (t, b)| (top.min(t), bottom.max(b)))
        .map(|(top, bottom)| (top - margin, bottom + margin))
}

/// Whether no earlier accidental can reach this staff's accidentals.
///
/// Accidental placement clears another event's accidental only when the two
/// overlap vertically, so an earlier accidental outside the vertical hull of
/// this staff's accidentals (widened by `margin`) cannot move them. `own` is
/// shifted by `dy` into the frame of `earlier`.
fn accidental_isolated<'a>(
    own: &[AccidentalObstacle],
    dy: f64,
    earlier: impl IntoIterator<Item = &'a AccidentalObstacle>,
    margin: f64,
) -> bool {
    let Some((top, bottom)) = accidental_band(own, dy, margin) else {
        return true;
    };
    !earlier
        .into_iter()
        .any(|obstacle| obstacle.is_accidental && obstacle.top < bottom && obstacle.bottom > top)
}

/// Isolation flag for a freshly rendered staff whose obstacles start at
/// `start` in the system's accumulated obstacle list.
pub(super) fn fresh_accidental_isolation(
    obstacles: &[AccidentalObstacle],
    start: usize,
    margin: f64,
) -> bool {
    accidental_isolated(&obstacles[start..], 0.0, &obstacles[..start], margin)
}

/// A retained layer's accidental obstacles moved to `(x0, y)`.
pub(super) fn translated_accidental_obstacles(
    layer: &RetainedStaffContentLayer,
    x0: f64,
    y: f64,
) -> Vec<AccidentalObstacle> {
    layer
        .accidental_obstacles
        .iter()
        .map(|obstacle| AccidentalObstacle {
            top: (obstacle.top - layer.rendered_y) + y,
            bottom: (obstacle.bottom - layer.rendered_y) + y,
            left: (obstacle.left - layer.rendered_x0) + x0,
            right: (obstacle.right - layer.rendered_x0) + x0,
            visual_staff: obstacle.visual_staff,
            is_accidental: obstacle.is_accidental,
            alter: obstacle.alter,
        })
        .collect()
}

/// Admits retained staves whose accidentals were placed in an unchanged
/// context, visiting a system's staves in render order.
///
/// A staff's accidentals read the accidentals already placed by earlier
/// staves. A retained staff is therefore replayed only when it has no
/// accidentals; when it replays untranslated and no earlier accidental
/// overlapped its accidental band either when its ink was produced or now; or
/// when every earlier staff was
/// retained and every earlier retained accidental moved by the same rigid
/// translation.
#[derive(Clone, Copy, Default)]
pub(super) struct AccidentalReuseGuard {
    changed_prefix: bool,
    translation: Option<(u64, u64)>,
    mixed_translations: bool,
}

impl AccidentalReuseGuard {
    /// Returns the layer's isolation flag for the current pass when it may be
    /// replayed with `translated` obstacles after `earlier` ones.
    pub(super) fn admit<'a>(
        &mut self,
        layer: &RetainedStaffContentLayer,
        dy: f64,
        translation: (f64, f64),
        earlier: impl IntoIterator<Item = &'a AccidentalObstacle>,
        margin: f64,
    ) -> Option<bool> {
        let own = &layer.accidental_obstacles;
        if !own.iter().any(|obstacle| obstacle.is_accidental) {
            return Some(true);
        }
        let isolated = accidental_isolated(own, dy, earlier, margin);
        // Translated replay is not bit-identical to a fresh render, so only
        // an untranslated layer may bypass the rigid rule.
        let untranslated = translation.0 == 0.0 && translation.1 == 0.0;
        let translation = (translation.0.to_bits(), translation.1.to_bits());
        let rigid = !self.changed_prefix
            && !self.mixed_translations
            && self
                .translation
                .is_none_or(|previous| previous == translation);
        if !(rigid || (untranslated && layer.accidental_isolated && isolated)) {
            return None;
        }
        match self.translation {
            Some(previous) => self.mixed_translations |= previous != translation,
            None => self.translation = Some(translation),
        }
        Some(isolated)
    }

    pub(super) fn record_fresh(&mut self) {
        self.changed_prefix = true;
    }

    /// Admits the longest run of reusable retained staves from `start` that
    /// share one rigid translation to `(x0, staff_y)`, so the run's ink can be
    /// replayed with a single translation. Returns each admitted
    /// staff's translated obstacles and isolation flag; the run ends at
    /// `start + run.len()`.
    #[allow(clippy::too_many_arguments)] // Run admission needs the retained layers, current placement, and earlier ink together.
    pub(super) fn admit_run(
        &mut self,
        layers: &[RetainedStaffContentLayer],
        reusable: &[bool],
        start: usize,
        x0: f64,
        staff_y: &[f64],
        earlier: &[AccidentalObstacle],
        margin: f64,
    ) -> Vec<(Vec<AccidentalObstacle>, bool)> {
        let dx = x0 - layers[start].rendered_x0;
        let dy = staff_y[start] - layers[start].rendered_y;
        let mut run: Vec<(Vec<AccidentalObstacle>, bool)> = Vec::new();
        for index in start..reusable.len() {
            let layer = &layers[index];
            if !reusable[index]
                || (x0 - layer.rendered_x0).to_bits() != dx.to_bits()
                || (staff_y[index] - layer.rendered_y).to_bits() != dy.to_bits()
            {
                break;
            }
            let prior = earlier.iter().chain(run.iter().flat_map(|(own, _)| own));
            let Some(isolated) = self.admit(layer, dy, (dx, dy), prior, margin) else {
                break;
            };
            run.push((
                translated_accidental_obstacles(layer, x0, staff_y[index]),
                isolated,
            ));
        }
        run
    }
}
