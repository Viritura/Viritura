use super::{DirtyRegion, LayoutCache, LayoutConfig, ScorePatchChanges};
use std::sync::Arc;

#[derive(Default)]
pub(super) struct ScoreDependencySalts {
    instrument_timeline: Option<Arc<crate::layout::instrument_changes::InstrumentTimeline>>,
    repeat_glissando: Option<u64>,
    spanner_topology: Option<u64>,
}

impl LayoutCache {
    pub(in crate::layout) fn check_score_config(
        &mut self,
        config: &LayoutConfig,
        reuse_timeline: bool,
        reuse_repeat: bool,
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

    pub(crate) fn update_spanner_topology(&mut self, hash: u64) -> bool {
        self.score_dependencies.spanner_topology.replace(hash) == Some(hash)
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
