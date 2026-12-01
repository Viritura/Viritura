use super::LayoutCache;

impl LayoutCache {
    /// Keep the established partition until its non-width identity changes.
    pub(crate) fn stabilize_horizon_chunks(
        &mut self,
        salt: u64,
        build: impl FnOnce() -> Vec<Vec<usize>>,
    ) -> Vec<Vec<usize>> {
        if let Some((prior_salt, prior)) = &self.cached_horizon_chunks {
            if *prior_salt == salt {
                self.last_horizon_chunks_reused = true;
                return prior.clone();
            }
        }
        self.last_horizon_chunks_reused = false;
        let candidate = build();
        self.cached_horizon_chunks = Some((salt, candidate.clone()));
        candidate
    }

    pub fn last_horizon_chunks_reused(&self) -> bool {
        self.last_horizon_chunks_reused
    }
}
