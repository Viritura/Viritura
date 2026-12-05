#![allow(unused_imports)]

use super::super::*;
use super::shared::*;
use crate::model::*;
use crate::render::*;
use std::collections::{HashMap, HashSet};
use std::sync::Arc;

pub(super) fn collect_cached_system_layouts(
    layouts: Vec<Vec<Vec<MeasureLayout>>>,
    content_hashes: Vec<Vec<Vec<u64>>>,
    restore_meta: Vec<Vec<Vec<(usize, u64)>>>,
    margins: Vec<f64>,
    signatures: Vec<u64>,
) -> Vec<Option<cache::CachedSystemLayout>> {
    let mut cached_layouts = Vec::with_capacity(layouts.len());
    let zipped = layouts
        .into_iter()
        .zip(content_hashes)
        .zip(restore_meta)
        .zip(margins)
        .zip(signatures);
    for ((((sys_layouts, sys_hashes), sys_restore), margin_left), signature) in zipped {
        cached_layouts.push(Some(cache::CachedSystemLayout {
            signature,
            margin_left,
            all_staff_layouts: sys_layouts,
            content_hashes: sys_hashes,
            restore_meta: sys_restore,
        }));
    }
    cached_layouts
}

pub(super) fn splice_retained_slur_data(
    src: &cache::RetainedSlurData,
    dx: f64,
    dy: f64,
    slur_bounds: &mut std::collections::HashMap<
        (usize, usize, usize),
        super::super::slurs::SystemSlurBounds,
    >,
    global_slur_events: &mut Vec<super::super::slurs::GlobalSlurEvent>,
    global_tie_notes: &mut Vec<super::super::ties::GlobalTieNote>,
) {
    for &(key, bounds) in &src.bounds {
        slur_bounds.insert(
            key,
            super::super::slurs::SystemSlurBounds {
                left_x: bounds.left_x + dx,
                right_x: bounds.right_x + dx,
            },
        );
    }
    if dx == 0.0 && dy == 0.0 {
        global_slur_events.extend(src.events.iter().cloned());
        global_tie_notes.extend(src.notes.iter().cloned());
    } else {
        for ev in &src.events {
            let mut ev = ev.clone();
            ev.x += dx;
            ev.eff_staff_y += dy;
            ev.part_top_staff_y += dy;
            if let Some(x) = ev.accidental_right_x.as_mut() {
                *x += dx;
            }
            if let Some(x) = ev.dot_right_x.as_mut() {
                *x += dx;
            }
            for np in &mut ev.note_positions {
                np.2 += dy; // (note_id, y_pos, eff_staff_y) — only eff_staff_y is absolute
            }
            global_slur_events.push(ev);
        }
        for n in &src.notes {
            let mut n = n.clone();
            n.x += dx;
            n.stem_x += dx;
            n.measure_left_x += dx;
            n.measure_right_x += dx;
            n.eff_staff_y += dy;
            global_tie_notes.push(n);
        }
    }
}

pub(super) fn capture_system_slur_data(
    system_index: usize,
    event_start: usize,
    note_start: usize,
    bounds: &HashMap<(usize, usize, usize), super::super::slurs::SystemSlurBounds>,
    events: &[super::super::slurs::GlobalSlurEvent],
    notes: &[super::super::ties::GlobalTieNote],
) -> cache::RetainedSlurData {
    cache::RetainedSlurData {
        bounds: bounds
            .iter()
            .filter_map(|(&key, &value)| (key.0 == system_index).then_some((key, value)))
            .collect(),
        events: events[event_start..].to_vec(),
        notes: notes[note_start..].to_vec(),
    }
}

/// Reduce cross-system dependency snapshots to the graph nodes the overlay can
/// actually query: spanner endpoints and the staff context of cross-system
/// slurs. Those slurs also query boundary notes and intervening obstacles, so
/// their systems must survive compaction in both fresh and retained snapshots.
pub(super) fn compact_cross_system_dependencies(
    events: &mut Vec<super::super::slurs::GlobalSlurEvent>,
    notes: &mut Vec<super::super::ties::GlobalTieNote>,
    bounds: &mut HashMap<(usize, usize, usize), super::super::slurs::SystemSlurBounds>,
    retained: &mut HashMap<u64, cache::RetainedSegment>,
) {
    let start = crate::timing::is_enabled().then(crate::timing::now_ms);
    let mut target_events: HashSet<String> = HashSet::new();
    let mut target_slur_notes: HashSet<String> = HashSet::new();
    for event in events.iter() {
        for glissando in &event.glissandos {
            target_events.insert(glissando.target.clone());
        }
        for slur in &event.slurs {
            target_events.insert(slur.target.clone());
            if let Some(note_id) = &slur.start_note {
                target_slur_notes.insert(note_id.clone());
            }
            if let Some(note_id) = &slur.end_note {
                target_slur_notes.insert(note_id.clone());
            }
        }
    }
    let mut target_locations: HashMap<&str, Vec<(usize, usize, usize)>> = HashMap::new();
    for event in events.iter() {
        if target_events.contains(event.event_id.as_ref()) {
            target_locations
                .entry(event.event_id.as_ref())
                .or_default()
                .push((event.system_idx, event.part_index, event.staff_idx));
        }
    }
    let mut slur_context_staves = HashSet::new();
    for event in events.iter() {
        for slur in &event.slurs {
            let Some(targets) = target_locations.get(slur.target.as_str()) else {
                continue;
            };
            for &(target_system, target_part, target_staff) in targets {
                if target_system <= event.system_idx {
                    continue;
                }
                for system in event.system_idx..=target_system {
                    slur_context_staves.insert((system, event.part_index, event.staff_idx));
                    slur_context_staves.insert((system, target_part, target_staff));
                }
            }
        }
    }
    let mut target_tie_notes: HashSet<String> = HashSet::new();
    for note in notes.iter() {
        for tie in &note.ties {
            if let Some(target) = &tie.target {
                target_tie_notes.insert(target.clone());
            }
        }
    }

    let keep_event = |event: &super::super::slurs::GlobalSlurEvent| {
        slur_context_staves.contains(&(event.system_idx, event.part_index, event.staff_idx))
            || !event.slurs.is_empty()
            || !event.glissandos.is_empty()
            || target_events.contains(event.event_id.as_ref())
            || event
                .note_positions
                .iter()
                .any(|(note_id, _, _)| target_slur_notes.contains(note_id.as_ref()))
    };
    let keep_note = |note: &super::super::ties::GlobalTieNote| {
        !note.ties.is_empty() || target_tie_notes.contains(note.note_id.as_ref())
    };
    events.retain(&keep_event);
    notes.retain(&keep_note);
    let required_bounds: HashSet<(usize, usize, usize)> = events
        .iter()
        .map(|event| (event.system_idx, event.part_index, event.staff_idx))
        .chain(
            notes
                .iter()
                .map(|note| (note.system_idx, note.part_index, note.staff_idx)),
        )
        .collect();
    bounds.retain(|key, _| required_bounds.contains(key));
    for segment in retained.values_mut() {
        if let Some(data) = segment.slur_data.as_mut() {
            data.events.retain(&keep_event);
            data.notes.retain(&keep_note);
            let segment_bounds: HashSet<(usize, usize, usize)> = data
                .events
                .iter()
                .map(|event| (event.system_idx, event.part_index, event.staff_idx))
                .chain(
                    data.notes
                        .iter()
                        .map(|note| (note.system_idx, note.part_index, note.staff_idx)),
                )
                .collect();
            data.bounds.retain(|(key, _)| segment_bounds.contains(key));
        }
    }
    if let Some(start) = start {
        crate::timing::record_split("curves.compact_dependencies", start);
    }
}

/// Slice the global content appended after the per-system render loop
/// (cross-system slurs/ties, page-turn hints) into a standalone, appendable
/// `DisplayList`. The slice runs from `marker` (store lengths captured at the
/// end of the per-system loop) to the current end of `dl`. `ShapeGeom::Cmd`
/// command indices are re-based to overlay-relative so a later `append`
/// re-bases them back correctly. The captured field set mirrors what the
/// per-system assembly carries; `element_shapes` are sliced for completeness
/// even though the binary protocol omits them.
pub(super) fn extract_overlay_segment(
    dl: &DisplayList,
    marker: cache::DisplayListStoreMarker,
    width: f64,
    height: f64,
) -> DisplayList {
    let nc = marker.commands;
    let mut overlay = DisplayList::new(width, height);
    overlay.parts = dl.parts.clone();
    overlay.commands = dl.commands[nc..].to_vec();
    // `element_ids` obeys the invariant: empty, or length == commands.len().
    // When non-empty, the overlay-relative ids are the tail aligned to the
    // sliced commands (start at `nc`, not the captured marker length).
    if dl.element_ids.len() == dl.commands.len() {
        overlay.element_ids = dl.element_ids[nc..].to_vec();
    }
    overlay.element_bboxes = dl.element_bboxes[marker.element_bboxes..].to_vec();
    overlay.selection_groups = dl.selection_groups[marker.selection_groups..].to_vec();
    overlay.slur_geometries = dl.slur_geometries[marker.slur_geometries..].to_vec();
    overlay.measure_bounds = dl.measure_bounds[marker.measure_bounds..].to_vec();
    for sh in &dl.element_shapes[marker.element_shapes..] {
        let mut sh = sh.clone();
        if let ShapeGeom::Cmd { cmd_idx } = &mut sh.geom {
            *cmd_idx = cmd_idx.saturating_sub(nc as u32);
        }
        overlay.element_shapes.push(sh);
    }
    overlay
}

pub(super) fn display_list_store_marker(dl: &DisplayList) -> cache::DisplayListStoreMarker {
    cache::DisplayListStoreMarker {
        commands: dl.commands.len(),
        element_bboxes: dl.element_bboxes.len(),
        element_shapes: dl.element_shapes.len(),
        selection_groups: dl.selection_groups.len(),
        slur_geometries: dl.slur_geometries.len(),
        measure_bounds: dl.measure_bounds.len(),
    }
}

pub(super) fn remap_store_marker(
    destination: cache::DisplayListStoreMarker,
    marker: cache::DisplayListStoreMarker,
    source_origin: cache::DisplayListStoreMarker,
) -> cache::DisplayListStoreMarker {
    cache::DisplayListStoreMarker {
        commands: destination.commands + marker.commands.saturating_sub(source_origin.commands),
        element_bboxes: destination.element_bboxes
            + marker
                .element_bboxes
                .saturating_sub(source_origin.element_bboxes),
        element_shapes: destination.element_shapes
            + marker
                .element_shapes
                .saturating_sub(source_origin.element_shapes),
        selection_groups: destination.selection_groups
            + marker
                .selection_groups
                .saturating_sub(source_origin.selection_groups),
        slur_geometries: destination.slur_geometries
            + marker
                .slur_geometries
                .saturating_sub(source_origin.slur_geometries),
        measure_bounds: destination.measure_bounds
            + marker
                .measure_bounds
                .saturating_sub(source_origin.measure_bounds),
    }
}

pub(super) fn extract_display_list_range(
    dl: &DisplayList,
    start: cache::DisplayListStoreMarker,
    end: cache::DisplayListStoreMarker,
    width: f64,
    height: f64,
) -> Option<DisplayList> {
    if start.commands > end.commands
        || end.commands > dl.commands.len()
        || start.element_bboxes > end.element_bboxes
        || end.element_bboxes > dl.element_bboxes.len()
        || start.element_shapes > end.element_shapes
        || end.element_shapes > dl.element_shapes.len()
        || start.selection_groups > end.selection_groups
        || end.selection_groups > dl.selection_groups.len()
        || start.slur_geometries > end.slur_geometries
        || end.slur_geometries > dl.slur_geometries.len()
        || start.measure_bounds > end.measure_bounds
        || end.measure_bounds > dl.measure_bounds.len()
    {
        return None;
    }

    let mut segment = DisplayList::new(width, height);
    segment.parts = dl.parts.clone();
    segment.commands = dl.commands[start.commands..end.commands].to_vec();
    if dl.element_ids.len() == dl.commands.len() {
        segment.element_ids = dl.element_ids[start.commands..end.commands].to_vec();
    }
    segment.element_bboxes = dl.element_bboxes[start.element_bboxes..end.element_bboxes].to_vec();
    segment.selection_groups =
        dl.selection_groups[start.selection_groups..end.selection_groups].to_vec();
    segment.slur_geometries =
        dl.slur_geometries[start.slur_geometries..end.slur_geometries].to_vec();
    segment.measure_bounds = dl.measure_bounds[start.measure_bounds..end.measure_bounds].to_vec();
    for shape in &dl.element_shapes[start.element_shapes..end.element_shapes] {
        let mut shape = shape.clone();
        if let ShapeGeom::Cmd { cmd_idx } = &mut shape.geom {
            *cmd_idx = cmd_idx.saturating_sub(start.commands as u32);
        }
        segment.element_shapes.push(shape);
    }
    Some(segment)
}

pub(super) fn compute_chunked_global_offsets(
    precomp_layouts: &[Vec<Vec<MeasureLayout>>],
    flat_staves: &[FlatStaff],
    group_ranges: &[GroupRange],
    dirty_region: Option<&cache::DirtyRegion>,
    margin_top: f64,
    justified_gap: f64,
    min_clearance: f64,
    sp: f64,
    staff_height: f64,
    config: &LayoutConfig,
    score: &Score,
    mut layout_cache: Option<&mut cache::LayoutCache>,
) -> StaffYPlacement {
    let _split = crate::timing::split_scope("pass2.global_staff_offsets");
    let prior_extents = layout_cache
        .as_deref_mut()
        .map(cache::LayoutCache::take_horizon_staff_extents)
        .unwrap_or_default();
    let can_reuse = !config.emit_layout_debug && prior_extents.len() == flat_staves.len();
    let mut reused = 0usize;
    let mut extents = Vec::with_capacity(flat_staves.len());

    for (staff_idx, _) in flat_staves.iter().enumerate() {
        let receives_meter = crate::layout::time_signatures::spanning::staff_receives_meter(
            staff_idx,
            group_ranges,
            flat_staves.len(),
            config.time_signature_settings,
        );
        let affected = dirty_region
            .map(|region| region.affects_flat_staff(staff_idx))
            .unwrap_or(true);
        if can_reuse && !affected {
            extents.push(prior_extents[staff_idx]);
            reused += 1;
            continue;
        }

        let mut below = staff_height;
        let mut above = 0.0f64;
        let mut has_dynamics = false;
        let mut has_lyrics = false;
        for measures in precomp_layouts
            .iter()
            .filter_map(|system| system.get(staff_idx))
        {
            if let Some(bottom) =
                super::super::tablature::system_bottom(measures, 0.0, config, score)
            {
                below = below.max(bottom);
            }
            for measure in measures {
                below = below.max(super::super::render_annotations::lowest_point_in_measure(
                    measure,
                    0.0,
                    sp,
                    config.stem_length,
                ));
                above = above.max(-super::super::render_annotations::highest_point_in_measure(
                    measure,
                    0.0,
                    sp,
                    config.stem_length,
                ));
                above = above.max(-super::super::render_annotations::global_caesura_top(
                    measure, sp,
                ));
                if receives_meter {
                    if let Some((_left, _right, meter_top)) =
                        crate::layout::time_signatures::above_staff_extent(
                            measure,
                            0.0,
                            sp,
                            config.time_signature_settings,
                        )
                    {
                        above = above.max(-meter_top);
                    }
                }
                has_dynamics |= measure
                    .resolved
                    .part
                    .dynamics
                    .as_ref()
                    .is_some_and(|dynamics| !dynamics.is_empty());
                has_lyrics |= super::staff_placement::measure_has_lyrics(measure);
            }
        }
        if has_dynamics {
            below = below.max(staff_height + 4.5 * sp);
        }
        if has_lyrics {
            below = below.max(staff_height + 5.0 * sp);
        }
        extents.push(cache::HorizonStaffExtent { below, above });
    }

    let mut offsets = Vec::with_capacity(flat_staves.len());
    let mut y = margin_top;
    if !flat_staves.is_empty() {
        offsets.push(y);
    }
    for staff_idx in 1..flat_staves.len() {
        let content_y = y + extents[staff_idx - 1].below + extents[staff_idx].above + min_clearance;
        let standard_y = y + staff_height + justified_gap;
        y = content_y.max(standard_y);
        offsets.push(y);
    }

    if let Some(layout_cache) = layout_cache {
        layout_cache.set_horizon_staff_extents(extents, reused);
    }
    StaffYPlacement {
        offsets,
        pair_debug: Vec::new(),
        number_staff_y: Vec::new(),
    }
}
