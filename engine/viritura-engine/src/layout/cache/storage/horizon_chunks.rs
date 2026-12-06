use super::LayoutCache;

impl LayoutCache {
    /// Keep the established partition until its non-width identity changes.
    pub(crate) fn stabilize_horizon_chunks(
        &mut self,
        partition_key: u64,
        build: impl FnOnce() -> Vec<Vec<usize>>,
    ) -> Vec<Vec<usize>> {
        if let Some((prior_key, prior)) = &self.cached_horizon_chunks {
            if *prior_key == partition_key {
                self.last_horizon_chunks_reused = true;
                return prior.clone();
            }
        }
        self.last_horizon_chunks_reused = false;
        let candidate = build();
        self.cached_horizon_chunks = Some((partition_key, candidate.clone()));
        candidate
    }

    pub fn last_horizon_chunks_reused(&self) -> bool {
        self.last_horizon_chunks_reused
    }

    #[cfg(test)]
    pub(crate) fn fresh_cache_with_horizon_partition(
        &self,
        config: &crate::layout::config::LayoutConfig,
    ) -> Self {
        let mut fresh = Self::new();
        fresh.check_config(config);
        fresh.cached_horizon_chunks = self.cached_horizon_chunks.clone();
        assert!(
            fresh.cached_horizon_chunks.is_some(),
            "warm horizon partition"
        );
        fresh
    }
}
