//! Score-wide dependency fingerprints gathered once per automatic-flow edit.
//!
//! Render retention, system extras, and resolve validity all depend on the
//! same whole-score facts. Each is scanned once here and handed to every
//! consumer. Facts derived only from the cached score setup are retained
//! across edits: the setup is reused only for classified part-measure edits
//! that leave the global measures, instrument changes, and staff topology
//! untouched. Reminder anchors are retained per part and recomputed only for
//! the parts such an edit touches.

use super::instrument_labels::{label_change_indices, LabelEpochs};
use super::CachedScoreSetup;
use crate::layout::cache::{DirtyRegion, LayoutCache};
use crate::layout::full_score::{FlatStaff, GroupRange};
use crate::layout::{glissando, instrument_changes, lyric_extenders, volta};
use crate::model::Score;
use std::collections::hash_map::DefaultHasher;
use std::hash::{Hash, Hasher};
use std::sync::Arc;

/// Facts that can change only when the cached score setup is rebuilt.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(in crate::layout) struct SetupFacts {
    /// Measures where an instrument change can alter a staff label.
    pub(in crate::layout) change_indices: Arc<[usize]>,
    pub(in crate::layout) labels: u64,
    pub(in crate::layout) endings: u64,
    /// Labels resolved at each change index, shared by every system start.
    pub(in crate::layout) label_epochs: LabelEpochs,
}

impl SetupFacts {
    /// `setup` supplies setup-lifetime memos; `None` scans the score.
    fn new(
        score: &Score,
        staves: &[FlatStaff],
        groups: &[GroupRange],
        setup: Option<&CachedScoreSetup>,
    ) -> Self {
        let change_indices: Arc<[usize]> = match setup {
            Some(setup) => setup.label_change_indices(score),
            None => label_change_indices(score).into(),
        };
        let label_epochs = LabelEpochs::resolve(score, staves, groups, change_indices.clone());
        Self {
            labels: label_epochs.dependency_hash(0),
            label_epochs,
            endings: setup.map_or_else(
                || volta::ending_dependency_hash(score, 0),
                |setup| setup.ending_dependency(score),
            ),
            change_indices,
        }
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub(in crate::layout) struct ScoreDependencyFacts {
    pub(in crate::layout) instrument_state: u64,
    pub(in crate::layout) repeat_glissandos: u64,
    pub(in crate::layout) setup: SetupFacts,
    pub(in crate::layout) paged_ottavas: u64,
    pub(in crate::layout) lyrics: u64,
}

impl ScoreDependencyFacts {
    /// Gather the facts, reusing every value the classified patch cannot change.
    ///
    /// A changed repeat-glissando state clears the dirty region because its
    /// effects reach measures outside the patch.
    pub(in crate::layout) fn gather(
        score: &Score,
        staves: &[FlatStaff],
        groups: &[GroupRange],
        dirty_region: &mut Option<DirtyRegion>,
        reuse: (bool, bool),
        cache: Option<&mut LayoutCache>,
    ) -> Self {
        let Some(cache) = cache else {
            return Self::fresh(score, staves, groups);
        };
        let timeline = instrument_changes::revalidate(cache, score, staves, dirty_region, reuse.0);
        let (repeat_glissandos, changed) =
            cache.repeat_glissando_state(reuse.1, || glissando::repeat_glissando_state_hash(score));
        if changed {
            *dirty_region = None;
        }
        let score_setup = cache.score_setup.clone();
        let setup = cache.setup_dependency_facts(timeline.salt, || {
            SetupFacts::new(score, staves, groups, score_setup.as_deref())
        });
        let paged_ottavas =
            cache.paged_ottava_dependency(|| volta::paged_ottava_dependency_hash(score, 0));
        let facts = Self {
            instrument_state: cache.instrument_state(score, &timeline),
            repeat_glissandos,
            setup,
            paged_ottavas,
            lyrics: lyric_extenders::cache_dependency_hash(score),
        };
        #[cfg(test)]
        cache.record_dependency_facts(facts.clone());
        facts
    }

    /// Uncached facts, scanned directly from the score.
    pub(in crate::layout) fn fresh(
        score: &Score,
        staves: &[FlatStaff],
        groups: &[GroupRange],
    ) -> Self {
        let timeline = instrument_changes::timeline(score, staves);
        Self {
            instrument_state: instrument_changes::state(score, &timeline),
            repeat_glissandos: glissando::repeat_glissando_state_hash(score),
            setup: SetupFacts::new(score, staves, groups, None),
            paged_ottavas: volta::paged_ottava_dependency_hash(score, 0),
            lyrics: lyric_extenders::cache_dependency_hash(score),
        }
    }

    /// Fold the score-global label, ending, and (paged) ottava facts into a
    /// retained-render context hash.
    pub(in crate::layout) fn render_context(&self, context_hash: u64, paged: bool) -> u64 {
        let mut hasher = DefaultHasher::new();
        context_hash.hash(&mut hasher);
        self.setup.labels.hash(&mut hasher);
        self.setup.endings.hash(&mut hasher);
        if paged {
            self.paged_ottavas.hash(&mut hasher);
        }
        hasher.finish()
    }

    /// Fingerprint of ottava continuations and the endings that bound them.
    pub(in crate::layout) fn paged_ottava_salt(&self) -> u64 {
        let mut hasher = DefaultHasher::new();
        self.setup.endings.hash(&mut hasher);
        self.paged_ottavas.hash(&mut hasher);
        hasher.finish()
    }

    /// Score-global inputs to the per-system extras signature.
    pub(in crate::layout) fn system_extras_salt(&self, knobs: u64) -> u64 {
        let mut hasher = DefaultHasher::new();
        knobs.hash(&mut hasher);
        self.paged_ottava_salt().hash(&mut hasher);
        hasher.finish() ^ self.lyrics
    }
}

/// Retained facts from the last automatic-flow pass, and the same facts
/// scanned fresh from `score` with the cached setup's staves.
#[cfg(test)]
pub(in crate::layout) fn retained_and_fresh(
    cache: &LayoutCache,
    score: &Score,
) -> Option<(ScoreDependencyFacts, ScoreDependencyFacts)> {
    let auto = cache.score_setup.as_ref()?.auto.as_ref()?;
    let retained = cache.last_dependency_facts()?;
    Some((
        retained,
        ScoreDependencyFacts::fresh(score, &auto.staves, &auto.groups),
    ))
}
