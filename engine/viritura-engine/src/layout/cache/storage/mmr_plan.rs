use std::collections::{HashMap, HashSet};
use std::sync::Arc;

use super::LayoutCache;
use crate::model::measure::ResolvedMeasure;

#[derive(PartialEq, Eq)]
pub(crate) struct CachedMmrPlan {
    pub start_map: HashMap<usize, u32>,
    pub skip_measures: HashSet<usize>,
    pub visible_indices: Vec<usize>,
}

impl LayoutCache {
    pub(crate) fn cached_mmr_plan(
        &mut self,
        first_staff: &Arc<[ResolvedMeasure]>,
        input_signature: u64,
    ) -> Option<Arc<CachedMmrPlan>> {
        let reused = self
            .cached_mmr_plan
            .as_ref()
            .filter(|(snapshot, signature, _)| {
                *signature == input_signature
                    && snapshot
                        .upgrade()
                        .is_some_and(|cached| Arc::ptr_eq(&cached, first_staff))
            })
            .map(|(_, _, plan)| Arc::clone(plan));
        self.last_mmr_plan_reused = reused.is_some();
        reused
    }

    /// Stores a freshly built plan, keeping the prior `Arc` (and reporting
    /// reuse) when the rebuilt plan is identical. Multi-staff scores rebuild
    /// the plan on every pass because any staff may change, but downstream
    /// width splicing only depends on the grouping being unchanged.
    pub(crate) fn set_cached_mmr_plan(
        &mut self,
        first_staff: &Arc<[ResolvedMeasure]>,
        input_signature: u64,
        plan: Arc<CachedMmrPlan>,
    ) -> Arc<CachedMmrPlan> {
        let plan = match &self.cached_mmr_plan {
            Some((_, signature, cached)) if *signature == input_signature && **cached == *plan => {
                self.last_mmr_plan_reused = true;
                Arc::clone(cached)
            }
            _ => {
                self.last_mmr_plan_reused = false;
                plan
            }
        };
        self.cached_mmr_plan = Some((
            Arc::downgrade(first_staff),
            input_signature,
            Arc::clone(&plan),
        ));
        plan
    }

    pub fn last_mmr_plan_reused(&self) -> bool {
        self.last_mmr_plan_reused
    }
}
