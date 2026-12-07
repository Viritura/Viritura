use super::{DirtyRegion, LayoutCache, LayoutConfig, ScorePatchChanges};
use crate::layout::instrument_changes::{InstrumentTimeline, ReminderAnchors};
use crate::layout::lyric_extenders::{self, LyricDependency};
use crate::layout::mnx_layout::{
    CachedScoreSetup, ClefChangeIndex, SetupFacts, SpannerTopology, StaffSpanners,
};
use crate::layout::text_styles::TextStyle;
use crate::model::{InstrumentNameDisplaySettings, Score};
use std::sync::Arc;

struct CachedSetupFacts {
    setup: Arc<CachedScoreSetup>,
    timeline_salt: u64,
    facts: SetupFacts,
}

struct CachedLabelMargins {
    setup: Arc<CachedScoreSetup>,
    timeline_salt: u64,
    settings: Option<InstrumentNameDisplaySettings>,
    style: TextStyle,
    sp_bits: u64,
    margins: (f64, f64),
    #[cfg(test)]
    reuses: usize,
}

#[derive(Default)]
pub(super) struct ScoreDependencySalts {
    instrument_timeline: Option<Arc<crate::layout::instrument_changes::InstrumentTimeline>>,
    /// Per-part reminder anchors under the score setup they were computed for.
    reminder_anchors: Option<(Arc<CachedScoreSetup>, ReminderAnchors)>,
    repeat_glissando: Option<u64>,
    spanner_topology: Option<u64>,
    spanner_state: SpannerTopology,
    label_margins: Option<CachedLabelMargins>,
    setup_facts: Option<CachedSetupFacts>,
    /// Paged ottava fingerprint under the score setup it was computed for.
    paged_ottavas: Option<(Arc<CachedScoreSetup>, u64)>,
    /// Shown-staff clef changes under the score setup they were indexed for.
    clef_changes: Option<(Arc<CachedScoreSetup>, ClefChangeIndex)>,
    /// Lyric dependency under the score setup it was computed for.
    lyrics: Option<(Arc<CachedScoreSetup>, Arc<LyricDependency>)>,
    #[cfg(test)]
    lyric_reuses: usize,
    #[cfg(test)]
    last_facts: Option<crate::layout::mnx_layout::ScoreDependencyFacts>,
}

impl LayoutCache {
    /// Keep reminder anchors only for parts the classified patch left alone.
    /// `reused` is the patch's dirty region when `setup` is the retained
    /// setup; any other edit starts over. Runs on every edit before any
    /// consumer reads the anchors.
    pub(in crate::layout) fn prune_reminder_anchors(
        &mut self,
        setup: &Arc<CachedScoreSetup>,
        reused: Option<&DirtyRegion>,
    ) {
        let anchors = &mut self.score_dependencies.reminder_anchors;
        match (anchors.as_mut(), reused) {
            (Some((retained, anchors)), Some(region)) if Arc::ptr_eq(retained, setup) => {
                anchors.retain_unaffected(region);
            }
            _ => *anchors = Some((Arc::clone(setup), ReminderAnchors::default())),
        }
    }

    /// Keep the clef-change index only under the retained setup, recording
    /// the classified edit for the next refresh; any other edit drops it.
    pub(in crate::layout) fn prune_clef_changes(
        &mut self,
        setup: &Arc<CachedScoreSetup>,
        reused: Option<&DirtyRegion>,
    ) {
        let slot = &mut self.score_dependencies.clef_changes;
        match (slot.as_mut(), reused) {
            (Some((retained, index)), Some(region)) if Arc::ptr_eq(retained, setup) => {
                index.invalidate(region);
            }
            _ => *slot = None,
        }
    }

    /// Widen the pending clef-change edit to the measures staff resolution
    /// changed outside the classified region.
    pub(in crate::layout) fn widen_clef_changes(
        &mut self,
        start: Option<usize>,
        end: Option<usize>,
    ) {
        if let Some((_, index)) = self.score_dependencies.clef_changes.as_mut() {
            index.widen(start, end);
        }
    }

    /// The clef-change index retained for the current score setup, or none.
    pub(in crate::layout) fn take_clef_changes(&mut self) -> Option<ClefChangeIndex> {
        match (
            self.score_setup.as_ref(),
            self.score_dependencies.clef_changes.take(),
        ) {
            (Some(setup), Some((retained, index))) if Arc::ptr_eq(setup, &retained) => Some(index),
            _ => None,
        }
    }

    pub(in crate::layout) fn set_clef_changes(&mut self, index: ClefChangeIndex) {
        if let Some(setup) = self.score_setup.clone() {
            self.score_dependencies.clef_changes = Some((setup, index));
        }
    }

    /// Resolved measures the last clef-change refresh read.
    #[cfg(test)]
    pub(in crate::layout) fn clef_change_cells_scanned(&self) -> Option<usize> {
        let (_, index) = self.score_dependencies.clef_changes.as_ref()?;
        Some(index.scanned)
    }

    /// Reminder anchors retained for the current score setup, or none.
    /// Return them with [`Self::restore_reminder_anchors`].
    pub(in crate::layout) fn take_reminder_anchors(&mut self) -> ReminderAnchors {
        match (
            self.score_setup.as_ref(),
            self.score_dependencies.reminder_anchors.take(),
        ) {
            (Some(setup), Some((retained, anchors))) if Arc::ptr_eq(setup, &retained) => anchors,
            _ => ReminderAnchors::default(),
        }
    }

    pub(in crate::layout) fn restore_reminder_anchors(&mut self, anchors: ReminderAnchors) {
        if let Some(setup) = self.score_setup.clone() {
            self.score_dependencies.reminder_anchors = Some((setup, anchors));
        }
    }

    /// Instrument state for `timeline`, recomputing reminder anchors only for
    /// parts without a retained fingerprint under the current score setup.
    pub(in crate::layout) fn instrument_state(
        &mut self,
        score: &Score,
        timeline: &InstrumentTimeline,
    ) -> u64 {
        let mut anchors = self.take_reminder_anchors();
        let state = anchors.state(score, timeline);
        self.restore_reminder_anchors(anchors);
        state
    }

    /// Parts whose reminder anchors were recomputed since the last prune.
    #[cfg(test)]
    pub(in crate::layout) fn recomputed_reminder_parts(&self) -> Option<Vec<usize>> {
        let (_, anchors) = self.score_dependencies.reminder_anchors.as_ref()?;
        let mut parts = anchors.recomputed.clone();
        parts.sort_unstable();
        parts.dedup();
        Some(parts)
    }

    pub(in crate::layout) fn setup_dependency_facts(
        &mut self,
        timeline_salt: u64,
        compute: impl FnOnce() -> SetupFacts,
    ) -> SetupFacts {
        let Some(setup) = self.score_setup.clone() else {
            return compute();
        };
        if let Some(previous) = &self.score_dependencies.setup_facts {
            if Arc::ptr_eq(&setup, &previous.setup) && previous.timeline_salt == timeline_salt {
                return previous.facts.clone();
            }
        }
        let facts = compute();
        self.score_dependencies.setup_facts = Some(CachedSetupFacts {
            setup,
            timeline_salt,
            facts: facts.clone(),
        });
        facts
    }

    /// Reuse the ottava fingerprint until a patch touches ottavas or the
    /// score setup is rebuilt.
    pub(in crate::layout) fn paged_ottava_dependency(
        &mut self,
        compute: impl FnOnce() -> u64,
    ) -> u64 {
        let Some(setup) = self.score_setup.clone() else {
            return compute();
        };
        if let Some((previous, hash)) = &self.score_dependencies.paged_ottavas {
            if Arc::ptr_eq(&setup, previous) {
                return *hash;
            }
        }
        let hash = compute();
        self.score_dependencies.paged_ottavas = Some((setup, hash));
        hash
    }

    /// Drop the retained ottava fingerprint after a patch touches ottavas.
    pub(in crate::layout) fn forget_paged_ottava_dependency(&mut self) {
        self.score_dependencies.paged_ottavas = None;
    }

    /// Install this layout's lyric dependency and return its fingerprint.
    /// `reuse` keeps the one retained under `setup`: the edit is classified
    /// and left every lyric input untouched, so no score-wide scan runs.
    pub(in crate::layout) fn lyric_dependency(
        &mut self,
        score: &Score,
        setup: &Arc<CachedScoreSetup>,
        reuse: bool,
    ) -> u64 {
        let retained = self
            .score_dependencies
            .lyrics
            .take()
            .filter(|(previous, _)| reuse && Arc::ptr_eq(previous, setup))
            .map(|(_, dependency)| dependency);
        #[cfg(test)]
        {
            self.score_dependencies.lyric_reuses += usize::from(retained.is_some());
        }
        let dependency = lyric_extenders::layout_dependency(score, retained);
        let hash = dependency.hash;
        self.score_dependencies.lyrics = Some((Arc::clone(setup), dependency));
        hash
    }

    /// Layouts that reused a retained lyric dependency.
    #[cfg(test)]
    pub(in crate::layout) fn lyric_dependency_reuses(&self) -> usize {
        self.score_dependencies.lyric_reuses
    }

    #[cfg(test)]
    pub(in crate::layout) fn record_dependency_facts(
        &mut self,
        facts: crate::layout::mnx_layout::ScoreDependencyFacts,
    ) {
        self.score_dependencies.last_facts = Some(facts);
    }

    #[cfg(test)]
    pub(in crate::layout) fn last_dependency_facts(
        &self,
    ) -> Option<crate::layout::mnx_layout::ScoreDependencyFacts> {
        self.score_dependencies.last_facts.clone()
    }
    pub(in crate::layout) fn auto_label_margins(
        &mut self,
        settings: Option<&InstrumentNameDisplaySettings>,
        sp: f64,
        style: &TextStyle,
        compute: impl FnOnce() -> (f64, f64),
    ) -> (f64, f64) {
        let identity = self
            .score_setup
            .as_ref()
            .zip(self.score_dependencies.instrument_timeline.as_ref());
        if let (Some((setup, timeline)), Some(previous)) =
            (identity, self.score_dependencies.label_margins.as_mut())
        {
            if Arc::ptr_eq(setup, &previous.setup)
                && timeline.salt == previous.timeline_salt
                && settings.copied() == previous.settings
                && *style == previous.style
                && sp.to_bits() == previous.sp_bits
            {
                #[cfg(test)]
                {
                    previous.reuses += 1;
                }
                return previous.margins;
            }
        }
        let margins = compute();
        if let Some((setup, timeline)) = identity {
            self.score_dependencies.label_margins = Some(CachedLabelMargins {
                setup: Arc::clone(setup),
                timeline_salt: timeline.salt,
                settings: settings.copied(),
                style: style.clone(),
                sp_bits: sp.to_bits(),
                margins,
                #[cfg(test)]
                reuses: 0,
            });
        }
        margins
    }

    #[cfg(test)]
    pub(in crate::layout) fn auto_label_margin_state(&self) -> Option<((f64, f64), usize)> {
        self.score_dependencies
            .label_margins
            .as_ref()
            .map(|entry| (entry.margins, entry.reuses))
    }

    pub(in crate::layout) fn check_score_config(
        &mut self,
        config: &LayoutConfig,
        reuse_timeline: bool,
        reuse_repeat: bool,
        reuse_ottavas: bool,
    ) {
        let timeline = reuse_timeline.then(|| self.instrument_timeline()).flatten();
        let repeat = reuse_repeat
            .then_some(self.score_dependencies.repeat_glissando)
            .flatten();
        self.check_config(config);
        if let Some(timeline) = timeline {
            self.score_dependencies.instrument_timeline = Some(timeline);
        }
        if let Some(repeat) = repeat {
            self.score_dependencies.repeat_glissando = Some(repeat);
        }
        if !reuse_ottavas {
            self.score_dependencies.paged_ottavas = None;
        }
    }

    pub(in crate::layout) fn invalidate_setup_change(
        &mut self,
        keep_timeline: bool,
        keep_repeat: bool,
    ) {
        let timeline = if keep_timeline {
            self.score_dependencies.instrument_timeline.take()
        } else {
            None
        };
        let repeat = keep_repeat
            .then_some(self.score_dependencies.repeat_glissando)
            .flatten();
        self.invalidate();
        self.score_dependencies.instrument_timeline = timeline;
        self.score_dependencies.repeat_glissando = repeat;
    }

    /// Set a dirty region whose complete part-measure changes were classified.
    pub fn set_pending_classified_dirty_region(
        &mut self,
        region: DirtyRegion,
        changes: ScorePatchChanges,
    ) {
        self.pending_dirty_region = Some(region);
        self.pending_score_changes = Some(changes);
    }

    pub(crate) fn take_pending_score_changes(&mut self) -> Option<ScorePatchChanges> {
        self.pending_score_changes.take()
    }

    /// Whether the score's spanner topology matches the previous edit.
    pub(in crate::layout) fn update_spanner_topology(
        &mut self,
        staves: &[Arc<StaffSpanners>],
    ) -> bool {
        let dependencies = &mut self.score_dependencies;
        let hash = dependencies.spanner_state.update(staves);
        dependencies.spanner_topology.replace(hash) == Some(hash)
    }

    pub(in crate::layout) fn changed_spanner_range(&self) -> Option<(usize, usize)> {
        self.score_dependencies.spanner_state.changed_range()
    }

    /// Retained fingerprint, fresh recombination, legacy whole-score hash,
    /// whether every retained staff summary matches its snapshot, and how
    /// many cell contributions the last update replaced.
    #[cfg(test)]
    pub(in crate::layout) fn spanner_topology_check(&self) -> Option<(u64, u64, u64, bool, usize)> {
        let staves = self.resolved_staves.as_ref()?;
        let summaries: Vec<_> = staves
            .iter()
            .map(|staff| Arc::clone(&staff.spanners))
            .collect();
        let snapshots: Vec<_> = staves
            .iter()
            .map(|staff| Arc::clone(&staff.resolved))
            .collect();
        let summaries_match = staves
            .iter()
            .all(|staff| *staff.spanners == StaffSpanners::new(&staff.resolved));
        Some((
            self.score_dependencies.spanner_topology?,
            SpannerTopology::default().update(&summaries),
            crate::layout::mnx_layout::legacy_spanner_topology_hash(&snapshots),
            summaries_match,
            self.score_dependencies.spanner_state.changed_cells(),
        ))
    }

    pub(in crate::layout) fn instrument_timeline(
        &self,
    ) -> Option<Arc<crate::layout::instrument_changes::InstrumentTimeline>> {
        self.score_dependencies.instrument_timeline.clone()
    }

    pub(in crate::layout) fn check_instrument_timeline(
        &mut self,
        timeline: Arc<crate::layout::instrument_changes::InstrumentTimeline>,
    ) -> bool {
        let changed = self
            .score_dependencies
            .instrument_timeline
            .as_ref()
            .is_some_and(|previous| previous.salt != timeline.salt);
        if changed {
            // Retained widths can still reflect a previous instrument transposition.
            let setup = self.score_setup.take();
            self.invalidate();
            self.score_setup = setup;
        }
        self.score_dependencies.instrument_timeline = Some(timeline);
        changed
    }

    #[cfg(test)]
    pub(crate) fn repeat_glissandos(&self) -> Option<u64> {
        self.score_dependencies.repeat_glissando
    }

    pub(crate) fn repeat_glissando_state(
        &mut self,
        reuse: bool,
        compute: impl FnOnce() -> u64,
    ) -> (u64, bool) {
        if reuse {
            if let Some(salt) = self.score_dependencies.repeat_glissando {
                return (salt, false);
            }
        }
        let salt = compute();
        let changed = self
            .score_dependencies
            .repeat_glissando
            .is_some_and(|previous| previous != salt);
        self.score_dependencies.repeat_glissando = Some(salt);
        (salt, changed)
    }
}
