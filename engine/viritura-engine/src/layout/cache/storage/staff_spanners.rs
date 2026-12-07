use super::LayoutCache;
use crate::render::DisplayList;

impl LayoutCache {
    pub(crate) fn stitched_curves(
        &mut self,
    ) -> Option<&mut crate::layout::slurs::StitchedCurveCache> {
        #[cfg(test)]
        if std::env::var_os("PROBE_NO_STITCHED_CURVE_CACHE").is_some() {
            return None;
        }
        Some(&mut self.curve_caches.stitched)
    }

    pub(crate) fn paged_curves(&mut self) -> Option<&mut crate::layout::slurs::PagedCurveCache> {
        #[cfg(test)]
        if std::env::var_os("PROBE_NO_PAGED_CURVE_CACHE").is_some() {
            return None;
        }
        Some(&mut self.curve_caches.paged)
    }

    pub(crate) fn cross_system_tie_index(
        &mut self,
    ) -> &mut crate::layout::ties::CrossSystemTieIndex {
        &mut self.curve_caches.ties
    }

    /// (paged slurs replayed, paged slurs emitted) in the last post-pass.
    pub fn last_paged_curves(&self) -> (usize, usize) {
        self.curve_caches.paged.counts()
    }

    /// Work done keying paged broken slurs in the last planned post-pass.
    #[cfg(test)]
    pub(crate) fn last_paged_key_work(&self) -> crate::layout::slurs::PagedKeyWork {
        self.curve_caches.paged.key_work()
    }

    /// Obstacle shapes assembled into the last paged slur context.
    pub fn last_slur_context_shapes(&self) -> usize {
        self.last_slur_context.2
    }

    /// Phase R: get the cached overlay if its signature matches. Returns
    /// `Some(&DisplayList)` to splice; the caller is responsible for
    /// re-storing via `set_cached_overlay` if it builds fresh (with the new
    /// signature).
    pub(crate) fn get_cached_overlay(&self, signature: u64) -> Option<&DisplayList> {
        self.cached_overlay.as_ref().and_then(|(sig, dl)| {
            #[cfg(test)]
            if std::env::var_os("PROBE_REUSE_STALE_OVERLAY").is_some() {
                return Some(dl);
            }
            (*sig == signature).then_some(dl)
        })
    }

    /// Phase R: store the fresh overlay with its inputs' signature.
    pub(crate) fn set_cached_overlay(&mut self, signature: u64, overlay: DisplayList) {
        self.cached_overlay = Some((signature, overlay));
    }

    pub(crate) fn update_paged_ottava_salt(&mut self, salt: u64) -> bool {
        self.last_paged_ottava_salt.replace(salt) == Some(salt)
    }

    pub(crate) fn set_slur_context(&mut self, kept: usize, total: usize, shapes: usize) {
        self.last_slur_context = (kept, total, shapes);
    }

    /// (systems with obstacle shapes, patch systems) in the last slur context.
    pub fn last_slur_context_systems(&self) -> (usize, usize) {
        (self.last_slur_context.0, self.last_slur_context.1)
    }

    pub(crate) fn take_horizon_staff_spanners(
        &mut self,
    ) -> Vec<Option<crate::layout::mnx_layout::CachedStaffSpanners>> {
        std::mem::take(&mut self.horizon_staff_spanners)
    }

    pub(crate) fn set_horizon_staff_spanners(
        &mut self,
        entries: Vec<Option<crate::layout::mnx_layout::CachedStaffSpanners>>,
        hits: usize,
    ) {
        self.horizon_staff_spanners = entries;
        self.last_horizon_staff_spanner_hits = hits;
    }

    /// Staves whose stitched-galley ottava/volta output was reused last pass.
    pub fn last_horizon_staff_spanner_hits(&self) -> usize {
        self.last_horizon_staff_spanner_hits
    }

    pub(in crate::layout) fn take_pedal_continuations(
        &mut self,
    ) -> crate::layout::mnx_layout::PedalContinuationCache {
        std::mem::take(&mut self.pedal_continuations)
    }

    pub(in crate::layout) fn set_pedal_continuations(
        &mut self,
        continuations: crate::layout::mnx_layout::PedalContinuationCache,
    ) {
        self.pedal_continuations = continuations;
    }

    /// Work done by the last scoped pedal continuation pass.
    #[cfg(test)]
    pub(in crate::layout) fn last_pedal_continuation_visits(
        &self,
    ) -> crate::layout::mnx_layout::PedalContinuationVisits {
        self.pedal_continuations.last
    }
}
