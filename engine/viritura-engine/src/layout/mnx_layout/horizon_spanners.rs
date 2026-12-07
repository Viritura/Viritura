use super::super::cache::LayoutCache;
use super::super::config::LayoutConfig;
use super::super::full_score::FlatStaff;
use super::super::types::MeasureLayout;
use super::super::volta::{
    ottava_spans_across_chunks, render_ottavas_across_chunks, render_volta_brackets_across_chunks,
    VoltaSkyline,
};
use super::patch_dependents::PatchDependentSources;
use super::pedal_continuations::render_scoped_pedal_continuations;
use super::retained_segments::{display_list_store_marker, extract_overlay_segment};
use super::staff_placement::StaffYPlacement;
use crate::model::Score;
use crate::render::DisplayList;
use std::collections::hash_map::DefaultHasher;
use std::hash::{Hash, Hasher};

mod chunk_stamps;

#[cfg(test)]
pub(crate) use chunk_stamps::horizon_staff_spanner_measures_scanned;
use chunk_stamps::{count_scanned, ChunkIdentities, StaffFrame};

pub(super) fn ottava_obstacles(
    chunks: &[Vec<Vec<MeasureLayout>>],
    placement: Option<&StaffYPlacement>,
    sp: f64,
) -> Vec<Vec<super::super::render_annotations::FixedAboveInkBox>> {
    let Some(placement) = placement else {
        return Vec::new();
    };
    placement
        .offsets
        .iter()
        .enumerate()
        .map(|(staff, &y)| {
            let measures: Vec<_> = chunks
                .iter()
                .filter_map(|system| system.get(staff))
                .flatten()
                .collect();
            if !measures.iter().any(|measure| has_chord_symbols(measure)) {
                return Vec::new();
            }
            super::super::render_annotations::collect_ottava_obstacles(&measures, y, sp)
        })
        .collect()
}

/// Whether any staff's chord symbols must clear cross-chunk ottava ink.
pub(super) fn chords_meet_ottavas(
    obstacles: &[Vec<super::super::render_annotations::FixedAboveInkBox>],
    layouts: &[Vec<MeasureLayout>],
) -> bool {
    layouts
        .iter()
        .zip(obstacles)
        .any(|(measures, boxes)| !boxes.is_empty() && measures.iter().any(has_chord_symbols))
}

pub(super) fn chunk_ottava_salt(
    obstacles: &[Vec<super::super::render_annotations::FixedAboveInkBox>],
    layouts: &[Vec<MeasureLayout>],
    offsets: &[f64],
    salt: u64,
) -> u64 {
    if !layouts.iter().flatten().any(has_chord_symbols) {
        return salt;
    }
    let mut hasher = DefaultHasher::new();
    salt.hash(&mut hasher);
    for (staff, boxes) in obstacles.iter().enumerate() {
        if !layouts[staff].iter().any(has_chord_symbols) {
            continue;
        }
        let Some((first, last)) = layouts[staff].first().zip(layouts[staff].last()) else {
            continue;
        };
        for &(left, right, top, measure) in boxes {
            if right >= first.x && left <= last.x + last.width {
                staff.hash(&mut hasher);
                (left - first.x).to_bits().hash(&mut hasher);
                (right - first.x).to_bits().hash(&mut hasher);
                (top - offsets[staff]).to_bits().hash(&mut hasher);
                measure.hash(&mut hasher);
            }
        }
    }
    hasher.finish()
}

pub(super) fn has_chord_symbols(measure: &MeasureLayout) -> bool {
    measure
        .resolved
        .chord_symbols
        .as_ref()
        .is_some_and(|chords| !chords.is_empty())
}

/// One staff's stitched-galley ottava and volta output (None when the staff
/// draws none), its input key, and the per-chunk inputs behind that key.
pub(crate) struct CachedStaffSpanners {
    key: u64,
    segment: Option<DisplayList>,
    frame: StaffFrame,
}

pub(super) fn capture_volta_skylines(
    skylines: &mut [VoltaSkyline],
    display: &DisplayList,
    staff_layers: &[super::super::cache::RetainedStaffContentLayer],
    staff_layouts: &[Vec<MeasureLayout>],
    staff_y_offsets: &[f64],
    dx: f64,
    dy: f64,
) {
    for (index, layouts) in staff_layouts.iter().enumerate() {
        if layouts
            .first()
            .is_some_and(|layout| layout.show_system_objects)
        {
            // Lower layers can place cross-staff markings above this staff.
            for layer in &staff_layers[index..] {
                skylines[index].capture(
                    display,
                    layer.start.element_shapes..layer.end.element_shapes,
                    staff_y_offsets[index],
                    dx,
                    dy,
                );
            }
        }
    }
}

/// Staff-attached spanners drawn after the per-system loop.
pub(super) struct StaffSpannerInputs<'a> {
    pub chunks: &'a [Vec<Vec<MeasureLayout>>],
    pub flat_staves: &'a [FlatStaff],
    pub placement: Option<&'a StaffYPlacement>,
    pub score: &'a Score,
    pub volta_skylines: &'a [VoltaSkyline],
    /// Patch render identity and absolute Y of each chunk, when valid.
    pub identities: Option<(&'a [u64], &'a [f64])>,
    /// Scoped patch systems; pedal continuations then read only the bounds of
    /// the systems they span.
    pub patch: Option<&'a PatchDependentSources<'a>>,
    pub sp: f64,
    pub config: &'a LayoutConfig,
}

pub(super) fn render_staff_spanners(
    dl: &mut DisplayList,
    inputs: &StaffSpannerInputs<'_>,
    mut cache: Option<&mut LayoutCache>,
) {
    let split = crate::timing::split_start();
    if let Some(placement) = inputs.placement {
        let identities = inputs.identities.filter(|(order, ys)| {
            order.len() == inputs.chunks.len() && ys.len() >= inputs.chunks.len()
        });
        let mut previous = cache
            .as_deref_mut()
            .map(LayoutCache::take_horizon_staff_spanners)
            .unwrap_or_default();
        let mut hits = 0;
        let endings = identities.map(|_| endings_signature(inputs.score));
        let next: Vec<Option<CachedStaffSpanners>> = (0..inputs.flat_staves.len())
            .map(|staff_index| {
                let previous = previous.get_mut(staff_index).and_then(Option::take);
                render_staff(
                    dl,
                    inputs,
                    StaffTarget {
                        index: staff_index,
                        y: placement.offsets[staff_index],
                    },
                    identities.zip(endings),
                    previous,
                    &mut hits,
                )
            })
            .collect();
        if let Some(cache) = cache.as_deref_mut() {
            cache.set_horizon_staff_spanners(next, hits);
        }
    }
    crate::timing::accumulate_since("staff_spanners.ottavas_voltas", split);
    if let Some(patch) = inputs.patch {
        render_scoped_pedal_continuations(dl, inputs, patch, cache);
        return;
    }
    super::super::cross_system::render_layout_staff_spanner_continuations(
        dl,
        inputs.score,
        inputs.flat_staves,
        inputs.sp,
        inputs.config,
    );
}

#[derive(Clone, Copy)]
struct StaffTarget {
    index: usize,
    y: f64,
}

fn render_staff(
    dl: &mut DisplayList,
    inputs: &StaffSpannerInputs<'_>,
    staff: StaffTarget,
    identities: Option<(ChunkIdentities<'_>, u64)>,
    mut previous: Option<CachedStaffSpanners>,
    hits: &mut usize,
) -> Option<CachedStaffSpanners> {
    let staff_index = staff.index;
    let part_index = inputs.flat_staves[staff_index]
        .sources
        .first()
        .map_or(staff_index, |source| source.part_index);
    let scoped = identities.map(|(identities, endings)| {
        let mut hasher = DefaultHasher::new();
        (
            staff_index,
            part_index,
            staff.y.to_bits(),
            inputs.sp.to_bits(),
        )
            .hash(&mut hasher);
        (inputs.score.global.measures.len(), endings).hash(&mut hasher);
        (identities, hasher.finish())
    });
    let advanced = scoped
        .zip(previous.as_ref())
        .and_then(|((identities, scope), previous)| {
            previous
                .frame
                .advance(scope, identities, inputs.chunks, staff_index)
        });
    if let Some((frame, mut previous)) =
        advanced.and_then(|frame| previous.take().map(|p| (frame, p)))
    {
        if let Some(segment) = &previous.segment {
            dl.append(segment.clone());
            *hits += 1;
        }
        previous.frame = frame;
        return Some(previous);
    }
    let staff_measures = || {
        inputs
            .chunks
            .iter()
            .flat_map(|staves| staves[staff_index].iter())
    };
    let has_ottavas = staff_measures().any(|measure| {
        measure
            .resolved
            .part
            .ottavas
            .as_ref()
            .is_some_and(|ottavas| !ottavas.is_empty())
    });
    // Alternate endings draw only on the staff that owns system objects.
    let has_voltas = staff_measures()
        .next()
        .is_some_and(|measure| measure.show_system_objects);
    if !has_ottavas && !has_voltas {
        return scoped.map(|(identities, scope)| CachedStaffSpanners {
            key: 0,
            segment: None,
            frame: StaffFrame::capture(
                scope,
                identities,
                inputs.chunks,
                staff_index,
                vec![false; inputs.chunks.len()],
            ),
        });
    }
    let (chunk_of, measures): (Vec<usize>, Vec<&MeasureLayout>) = inputs
        .chunks
        .iter()
        .enumerate()
        .flat_map(|(chunk_index, staves)| {
            staves[staff_index]
                .iter()
                .map(move |measure| (chunk_index, measure))
        })
        .unzip();
    count_scanned(measures.len());
    let ottava_spans = if has_ottavas {
        ottava_spans_across_chunks(&chunk_of, &measures)
    } else {
        Vec::new()
    };
    let keyed = scoped.map(|(identities, scope)| {
        let mut hasher = DefaultHasher::new();
        (scope, has_voltas).hash(&mut hasher);
        let mut covered = vec![false; inputs.chunks.len()];
        for &(start, end) in &ottava_spans {
            (measures[start].resolved.index, measures[end].resolved.index).hash(&mut hasher);
            cover(&mut covered, chunk_of[start], chunk_of[end], 0);
        }
        if has_voltas {
            cover_endings(&mut covered, inputs.score, &chunk_of, &measures);
        }
        hash_covered_chunks(
            &mut hasher,
            &covered,
            identities,
            inputs.chunks,
            staff_index,
        );
        let frame = StaffFrame::capture(scope, identities, inputs.chunks, staff_index, covered);
        (hasher.finish(), frame)
    });
    if let (Some((key, frame)), Some(previous)) = (&keyed, previous) {
        if previous.key == *key {
            if let Some(segment) = &previous.segment {
                dl.append(segment.clone());
                *hits += 1;
                return Some(CachedStaffSpanners {
                    key: *key,
                    segment: previous.segment,
                    frame: frame.clone(),
                });
            }
        }
    }
    let marker = display_list_store_marker(dl);
    // Placed layouts remain available even when patch rendering omits
    // retained chunks from the current display list.
    if !ottava_spans.is_empty() {
        render_ottavas_across_chunks(dl, &chunk_of, &measures, staff.y, inputs.sp, part_index);
    }
    if has_voltas {
        render_volta_brackets_across_chunks(
            dl,
            &chunk_of,
            &measures,
            staff.y,
            inputs.sp,
            inputs.score,
            &inputs.volta_skylines[staff_index],
        );
    }
    keyed.map(|(key, frame)| {
        let mut segment = extract_overlay_segment(dl, marker, 0.0, 0.0);
        segment.parts.clear();
        CachedStaffSpanners {
            key,
            segment: Some(segment),
            frame,
        }
    })
}

/// Every ending's number, span, openness and colour, in score order.
fn endings_signature(score: &Score) -> u64 {
    let mut hasher = DefaultHasher::new();
    for (measure_index, global) in score.global.measures.iter().enumerate() {
        if let Some(ending) = &global.ending {
            measure_index.hash(&mut hasher);
            ending.duration.hash(&mut hasher);
            ending.numbers.hash(&mut hasher);
            ending.open.hash(&mut hasher);
            ending.color.hash(&mut hasher);
        }
    }
    hasher.finish()
}

/// Endings depend on their own measures, the following measure (whose
/// rehearsal mark can shorten the bracket), and skyline ink that may sit in
/// a neighbouring chunk near the seam.
fn cover_endings(
    covered: &mut [bool],
    score: &Score,
    chunk_of: &[usize],
    measures: &[&MeasureLayout],
) {
    let count = score.global.measures.len();
    for (measure_index, global) in score.global.measures.iter().enumerate() {
        let Some(ending) = &global.ending else {
            continue;
        };
        let end_measure = measure_index
            .saturating_add(ending.duration as usize)
            .min(count);
        let mut range: Option<(usize, usize)> = None;
        for (layout, &chunk) in measures.iter().zip(chunk_of) {
            let first = layout.resolved.index;
            let after = first + layout.multimeasure_rest_count.unwrap_or(1) as usize;
            if first <= end_measure && after > measure_index {
                range =
                    Some(range.map_or((chunk, chunk), |(lo, hi)| (lo.min(chunk), hi.max(chunk))));
            }
        }
        if let Some((lo, hi)) = range {
            cover(covered, lo, hi, 1);
        }
    }
}

fn cover(covered: &mut [bool], lo: usize, hi: usize, margin: usize) {
    let Some(last) = covered.len().checked_sub(1) else {
        return;
    };
    for slot in covered
        .iter_mut()
        .take((hi + margin).min(last) + 1)
        .skip(lo.saturating_sub(margin))
    {
        *slot = true;
    }
}

/// A chunk's patch identity covers its measure content, x geometry, relative
/// staff offsets and render salt. Absolute Y and the staff's first measure X
/// are hashed too, so a rigidly moved chunk never reuses stale spanner ink.
fn hash_covered_chunks(
    hasher: &mut DefaultHasher,
    covered: &[bool],
    (order, ys): (&[u64], &[f64]),
    chunks: &[Vec<Vec<MeasureLayout>>],
    staff_index: usize,
) {
    covered.len().hash(hasher);
    for (chunk, _) in covered.iter().enumerate().filter(|(_, covered)| **covered) {
        let x = chunks[chunk][staff_index]
            .first()
            .map(|measure| measure.x.to_bits());
        (chunk, order[chunk], ys[chunk].to_bits(), x).hash(hasher);
    }
}
