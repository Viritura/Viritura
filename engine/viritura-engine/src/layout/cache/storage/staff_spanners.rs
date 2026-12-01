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
        Some(&mut self.stitched_curve_cache)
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
}
