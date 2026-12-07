use super::super::cache::{LayoutCache, RetainedSegment, RetainedStaffContentLayer};
use super::super::config::LayoutConfig;
use super::super::full_score::{FlatStaff, GroupRange};
use super::super::instrument_changes::{self, InstrumentTimeline, ReminderAnchors};
use super::super::slurs::{GlobalSlurEvent, SystemSlurBounds};
use super::super::ties::GlobalTieNote;
use super::super::types::{AccidentalObstacle, MeasureLayout};
use super::render_hashing::{staff_content_render_hash, system_has_cross_staff_events};
use super::render_setup::{clef_change_hash, score_render_context_hash};
use super::retained_segments::{display_list_store_marker, extract_display_list_range};
use super::score_setup::CachedScoreSetup;
use super::shared::{
    collect_system_slur_data, render_system_staff_content, render_system_staff_lines,
};
use super::staff_content_retention::{fresh_accidental_isolation, AccidentalReuseGuard};
use crate::model::{Clef, Score};
use crate::render::DisplayList;
use std::collections::hash_map::DefaultHasher;
use std::collections::{HashMap, HashSet};
use std::hash::{Hash, Hasher};
use std::sync::{Arc, OnceLock};

pub(super) struct ExplicitStaffRetention<'a> {
    prior: HashMap<u64, RetainedSegment>,
    next: HashMap<u64, RetainedSegment>,
    reused: usize,
    runs: usize,
    score_dependency_hash: u64,
    instrument_parts: &'a [OnceLock<InstrumentTimeline>],
    instrument_states: HashMap<Vec<usize>, u64>,
    /// Per-part reminder anchors borrowed from the cache for this pass.
    reminder_anchors: ReminderAnchors,
    label_change_indices: Arc<[usize]>,
    /// Label dependency salts keyed by the system's render context, which
    /// already covers every staff and group label component.
    label_salts: HashMap<u64, u64>,
}

impl<'a> ExplicitStaffRetention<'a> {
    /// Ending and label facts come from the setup's memos and the ottava
    /// fingerprint from the cache, so only the lyric dependency is rescanned.
    pub(super) fn new(cache: &mut LayoutCache, score: &Score, setup: &'a CachedScoreSetup) -> Self {
        let mut hasher = DefaultHasher::new();
        "authored-staff-content".hash(&mut hasher);
        super::super::lyric_extenders::cache_dependency_hash(score).hash(&mut hasher);
        cache
            .paged_ottava_dependency(|| super::super::volta::paged_ottava_dependency_hash(score, 0))
            .hash(&mut hasher);
        setup.ending_dependency(score).hash(&mut hasher);
        super::super::support_flags::engraving_flags(score).hash(&mut hasher);
        Self {
            prior: cache.take_retained_segments(),
            next: HashMap::new(),
            reused: 0,
            runs: 0,
            score_dependency_hash: hasher.finish(),
            instrument_parts: &setup.authored_part_timelines,
            instrument_states: HashMap::new(),
            reminder_anchors: cache.take_reminder_anchors(),
            label_change_indices: setup.label_change_indices(score),
            label_salts: HashMap::new(),
        }
    }

    fn label_salt(
        &mut self,
        score: &Score,
        staves: &[FlatStaff],
        groups: &[GroupRange],
        context_hash: u64,
    ) -> u64 {
        let indices = &self.label_change_indices;
        *self.label_salts.entry(context_hash).or_insert_with(|| {
            super::instrument_labels::label_dependency_hash_at(
                score,
                staves,
                groups,
                indices,
                context_hash,
            )
        })
    }

    fn instrument_state(&mut self, score: &Score, staves: &[FlatStaff]) -> u64 {
        let sources = staves
            .iter()
            .flat_map(|staff| staff.sources.iter().map(|source| source.part_index))
            .collect();
        let parts = self.instrument_parts;
        let anchors = &mut self.reminder_anchors;
        *self.instrument_states.entry(sources).or_insert_with(|| {
            let timeline = instrument_changes::timeline_from_parts(score, staves, parts);
            anchors.state(score, &timeline)
        })
    }

    pub(super) fn finish(self, cache: &mut LayoutCache) {
        cache.restore_reminder_anchors(self.reminder_anchors);
        cache.set_retained_segments(self.next);
        cache.set_staff_content_reuses(self.reused);
        cache.set_staff_content_reuse_runs(self.runs);
    }

    /// Replays the retained staff with `hash` when its accidental context is
    /// unchanged. `continues_run` reports that the previous staff of this
    /// system was also replayed, so both belong to one contiguous run.
    fn replay(
        &mut self,
        hash: u64,
        dl: &mut DisplayList,
        obstacles: &mut Vec<AccidentalObstacle>,
        guard: &mut AccidentalReuseGuard,
        margin: f64,
        continues_run: bool,
    ) -> bool {
        let Some(retained) = self.prior.get_mut(&hash) else {
            return false;
        };
        let layer = retained
            .staff_content_layers
            .as_mut()
            .and_then(|layers| layers.first_mut())
            .expect("retained authored staff must include accidental obstacles");
        let Some(isolated) = guard.admit(layer, 0.0, (0.0, 0.0), obstacles.iter(), margin) else {
            return false;
        };
        layer.accidental_isolated = isolated;
        obstacles.extend(layer.accidental_obstacles.iter().copied());
        let retained = self.prior.remove(&hash).expect("retained staff was found");
        let mut segment = retained.segment.as_ref().clone();
        segment.width = dl.width;
        segment.height = dl.height;
        dl.append(segment);
        self.next.insert(hash, retained);
        self.reused += 1;
        if !continues_run {
            self.runs += 1;
        }
        true
    }

    fn capture(
        &mut self,
        hash: u64,
        dl: &DisplayList,
        start: super::super::cache::DisplayListStoreMarker,
        obstacles: &[AccidentalObstacle],
        accidental_isolated: bool,
    ) {
        let end = display_list_store_marker(dl);
        let mut segment = extract_display_list_range(dl, start, end, dl.width, dl.height)
            .expect("authored staff render markers must delimit valid display-list stores");
        segment.parts.clear();
        let layer = RetainedStaffContentLayer {
            render_hash: hash,
            rendered_x0: 0.0,
            rendered_y: 0.0,
            start: Default::default(),
            end: display_list_store_marker(&segment),
            accidental_obstacles: obstacles.to_vec(),
            accidental_isolated,
        };
        self.next.insert(
            hash,
            RetainedSegment {
                rendered_x0: 0.0,
                rendered_y0: 0.0,
                current_x0: 0.0,
                current_y0: 0.0,
                published_x0: 0.0,
                published_y0: 0.0,
                published_dependent_shifts: HashMap::new(),
                postpass_shapes: Default::default(),
                segment: Arc::new(segment),
                slur_data: None,
                slur_data_x0: 0.0,
                slur_data_y0: 0.0,
                staff_content_layers: Some(vec![layer]),
            },
        );
    }
}

#[allow(clippy::too_many_arguments)] // Authored staff rendering keeps layout, shared accidental ordering, and cross-system capture together.
pub(super) fn render_system_staves_and_contents(
    dl: &mut DisplayList,
    all_staff_layouts: &[Vec<MeasureLayout>],
    flat_staves: &[FlatStaff],
    measure_staves: &[HashMap<usize, &FlatStaff>],
    staff_y_offsets: &[f64],
    next_sys_clef_per_staff: &[Option<&Clef>],
    score: &Score,
    lyric_line_order: Option<&[String]>,
    margin_left: f64,
    sp: f64,
    config: &LayoutConfig,
    sys_idx: usize,
    system_count: usize,
    suppress_final_barline: bool,
    logical_system_index: usize,
    slur_bounds: &mut HashMap<(usize, usize, usize), SystemSlurBounds>,
    global_slur_events: &mut Vec<GlobalSlurEvent>,
    global_tie_notes: &mut Vec<GlobalTieNote>,
    clef_change_measures: &HashSet<usize>,
    tie_maps_per_staff: Option<&[HashMap<String, bool>]>,
    group_ranges: &[GroupRange],
    mut retention: Option<&mut ExplicitStaffRetention<'_>>,
) {
    let annotation_start = dl.commands.len();
    render_system_staff_lines(
        dl,
        all_staff_layouts,
        flat_staves,
        staff_y_offsets,
        margin_left,
        sp,
        config,
    );
    let retain = retention.is_some()
        && !system_has_cross_staff_events(all_staff_layouts)
        && flat_staves.iter().all(|staff| staff.sources.len() == 1)
        && all_staff_layouts
            .iter()
            .flatten()
            .all(|measure| measure.resolved.effective_staff_meter.is_none());
    let context_hash = if retain {
        let context_hash = score_render_context_hash(
            sp,
            4.0 * sp,
            config.barline_width * sp,
            lyric_line_order,
            flat_staves,
            group_ranges,
            None,
        );
        let retention = retention.as_deref_mut().expect("retention is enabled");
        let instrument_state = retention.instrument_state(score, flat_staves);
        let context_hash = instrument_changes::combine_salt(context_hash, instrument_state);
        let context_hash = retention.label_salt(score, flat_staves, group_ranges, context_hash);
        let mut hasher = DefaultHasher::new();
        context_hash.hash(&mut hasher);
        retention.score_dependency_hash.hash(&mut hasher);
        hasher.finish()
    } else {
        0
    };
    let clef_hash = clef_change_hash(clef_change_measures);
    let mut acc_obstacles = Vec::new();
    let mut accidental_guard = AccidentalReuseGuard::default();
    let mut previous_replayed = false;
    let foreign_ink = super::cross_staff_ink::foreign_above_ink(
        all_staff_layouts,
        flat_staves,
        staff_y_offsets,
        score,
        config,
        group_ranges,
    );
    for staff_idx in 0..all_staff_layouts.len() {
        let hash = retain.then(|| {
            let content_hashes: Vec<_> = all_staff_layouts[staff_idx]
                .iter()
                .map(|measure| super::super::cache::measure_content_hash(&measure.resolved))
                .collect();
            let hash = staff_content_render_hash(
                &all_staff_layouts[staff_idx],
                &content_hashes,
                &score.global.measures,
                staff_y_offsets,
                next_sys_clef_per_staff[staff_idx],
                margin_left,
                0.0,
                sys_idx,
                staff_idx,
                sys_idx == system_count - 1,
                clef_hash,
                context_hash,
            );
            let mut hasher = DefaultHasher::new();
            hash.hash(&mut hasher);
            staff_y_offsets[staff_idx].to_bits().hash(&mut hasher);
            hasher.finish()
        });
        if let (Some(retention), Some(hash)) = (retention.as_deref_mut(), hash) {
            if retention.replay(
                hash,
                dl,
                &mut acc_obstacles,
                &mut accidental_guard,
                sp,
                previous_replayed,
            ) {
                previous_replayed = true;
                continue;
            }
        }
        previous_replayed = false;
        accidental_guard.record_fresh();
        let start = display_list_store_marker(dl);
        let obstacle_start = acc_obstacles.len();
        render_system_staff_content(
            dl,
            all_staff_layouts,
            flat_staves,
            measure_staves.get(staff_idx),
            staff_y_offsets,
            score,
            lyric_line_order,
            sp,
            config,
            sys_idx,
            system_count,
            suppress_final_barline,
            logical_system_index,
            clef_change_measures,
            tie_maps_per_staff,
            staff_idx,
            &mut acc_obstacles,
            None,
            group_ranges,
            &foreign_ink[staff_idx],
        );
        if let (Some(retention), Some(hash)) = (retention.as_deref_mut(), hash) {
            let isolated = fresh_accidental_isolation(&acc_obstacles, obstacle_start, sp);
            retention.capture(hash, dl, start, &acc_obstacles[obstacle_start..], isolated);
        }
    }
    let gliss_staves: Vec<super::super::glissando::GlissandoStaff<'_>> = all_staff_layouts
        .iter()
        .enumerate()
        .map(|(index, layouts)| (layouts.as_slice(), staff_y_offsets[index]))
        .collect();
    super::super::render_annotations::render_harp_pedal_diagrams(
        dl,
        &gliss_staves,
        config,
        annotation_start,
    );
    super::super::render_glissandos(dl, &gliss_staves, sp, config, Some(staff_y_offsets));
    super::super::trill_lines::render_trill_lines_for_system(
        dl,
        all_staff_layouts,
        staff_y_offsets,
        sp,
        config,
    );
    collect_system_slur_data(
        all_staff_layouts,
        flat_staves,
        staff_y_offsets,
        margin_left,
        sp,
        config,
        sys_idx,
        slur_bounds,
        global_slur_events,
        global_tie_notes,
    );
}
