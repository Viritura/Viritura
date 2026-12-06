use super::LayoutCache;

/// Phase T cached output of `compute_system_extras` for one system. The
/// signature folds the per-(measure, staff) content hashes for every staff in
/// the system plus the layout knobs the extras depend on (sp, stem_length,
/// default_intra_staff_clearance). When it matches, the three extras values
/// are reused verbatim — skipping the per-measure highest/lowest scans that
/// otherwise scale with total score size on every edit.
#[derive(Clone, Copy)]
pub(crate) struct CachedSystemExtras {
    pub signature: u64,
    /// Score-global extras inputs (layout knobs plus the paged ottava, ending
    /// and lyric extender salt) that produced this entry.
    pub knobs: u64,
    /// Whole-system layout signature from pass 1 that produced this entry.
    pub layout_signature: u64,
    pub below_staff_extra: f64,
    pub above_staff_extra: f64,
    pub system_height_px: f64,
}

impl LayoutCache {
    /// Phase T: bump the per-pass system-extras reuse counter.
    pub(crate) fn bump_system_extras_reuse(&mut self) {
        self.system_extras_reuse_hits += 1;
    }

    /// (test) Phase T system-extras reuse hits from the most recent pass.
    #[cfg(test)]
    #[allow(dead_code)] // instrumentation accessor; called only by ignored perf probes
    pub(crate) fn system_extras_reuse_hits(&self) -> usize {
        self.system_extras_reuse_hits
    }

    /// Phase T: lookup the cached extras entry for `sys_idx`. Returns
    /// `Some(entry)` only when an entry exists at that index AND its signature
    /// matches `signature`. Fresh entries are installed at the end of the pass
    /// via [`Self::replace_cached_system_extras`].
    pub(crate) fn get_cached_system_extras(
        &self,
        sys_idx: usize,
        signature: u64,
    ) -> Option<&CachedSystemExtras> {
        self.cached_system_extras
            .get(sys_idx)
            .and_then(|slot| slot.as_ref())
            .filter(|entry| entry.signature == signature)
    }

    /// Index reuse for a system outside the dirty island: the prior entry is
    /// valid only when the score-global extras knobs and the system's pass-1
    /// layout signature are unchanged, so the content-hash grid walk can be
    /// skipped.
    pub(crate) fn get_cached_system_extras_by_source(
        &self,
        prior_sys_idx: usize,
        knobs: u64,
        layout_signature: u64,
    ) -> Option<&CachedSystemExtras> {
        self.cached_system_extras
            .get(prior_sys_idx)
            .and_then(|slot| slot.as_ref())
            .filter(|entry| entry.knobs == knobs && entry.layout_signature == layout_signature)
    }

    pub(crate) fn bump_system_extras_rehash(&mut self) {
        self.system_extras_rehashes += 1;
    }

    /// (test) Systems whose extras signature walked the content-hash grid in
    /// the most recent pass.
    #[cfg(test)]
    pub(crate) fn system_extras_rehashes(&self) -> usize {
        self.system_extras_rehashes
    }

    /// Record this pass's score-global extras knobs.
    pub(crate) fn note_system_extras_knobs(&mut self, knobs: u64) {
        self.system_extras_knobs_changed = self.last_system_extras_knobs != Some(knobs);
        self.last_system_extras_knobs = Some(knobs);
    }

    /// (test) Whether the most recent pass changed the score-global extras knobs.
    #[cfg(test)]
    #[allow(dead_code)] // instrumentation accessor; called only by ignored perf probes
    pub(crate) fn system_extras_knobs_changed(&self) -> bool {
        self.system_extras_knobs_changed
    }

    /// Phase T: install this pass's extras entries, indexed by system. The
    /// whole vector is replaced at the end of the pass so index reuse within
    /// the pass always reads the prior pass's entries, even after membership
    /// shifts move a system to a different index.
    pub(crate) fn replace_cached_system_extras(
        &mut self,
        entries: Vec<Option<CachedSystemExtras>>,
    ) {
        self.cached_system_extras = entries;
    }
}
