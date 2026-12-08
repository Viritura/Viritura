//! Reuse of paged broken-slur pieces across edits.
//!
//! A broken slur reads its piece systems' events and bounds, plus obstacle
//! shapes whose centres fall in its pieces' staff bands. [`read_set`] keys
//! that read set before obstacle context assembly, so an unchanged slur
//! replays its captured pieces and no system context is assembled for it.

use super::stitched_curve_cache::StitchedCurveCache;
use crate::layout::cache::DisplayListStoreMarker;
use crate::layout::mnx_layout::{display_list_store_marker, extract_display_list_range};
use crate::render::DisplayList;
use std::collections::{HashMap, HashSet};

mod read_set;
pub(crate) use read_set::{
    plan_paged_curve_keys, PagedCurveInputs, PagedKeyWork, PagedSystemIdentity,
};

#[derive(Default)]
pub(crate) struct PagedCurveCache {
    previous: HashMap<u64, DisplayList>,
    current: HashMap<u64, DisplayList>,
    /// Key and replay decision for each planned slur of the pending pass.
    planned: Vec<(Option<u64>, bool)>,
    reused: usize,
    rebuilt: usize,
    key_work: PagedKeyWork,
}

impl PagedCurveCache {
    /// Record this pass's keys and return which planned slurs replay. A key
    /// replays at most once per pass, so every other slur emits normally.
    pub(crate) fn plan(&mut self, keys: Vec<Option<u64>>, work: PagedKeyWork) -> Vec<bool> {
        self.key_work = work;
        let mut seen = HashSet::new();
        self.planned = keys
            .into_iter()
            .map(|key| {
                let hit =
                    key.is_some_and(|key| seen.insert(key) && self.previous.contains_key(&key));
                (key, hit)
            })
            .collect();
        self.planned.iter().map(|&(_, hit)| hit).collect()
    }

    pub(crate) fn counts(&self) -> (usize, usize) {
        (self.reused, self.rebuilt)
    }

    #[cfg(test)]
    pub(crate) fn key_work(&self) -> PagedKeyWork {
        self.key_work
    }

    fn begin(&mut self) {
        self.reused = 0;
        self.rebuilt = 0;
    }

    fn replay(&mut self, slur: usize, dl: &mut DisplayList) -> bool {
        let Some(&(Some(key), true)) = self.planned.get(slur) else {
            return false;
        };
        let pieces = self
            .previous
            .remove(&key)
            .expect("a planned replay is cached");
        dl.append(pieces.clone());
        self.current.insert(key, pieces);
        self.reused += 1;
        true
    }

    fn capture(&mut self, slur: usize, dl: &DisplayList, start: DisplayListStoreMarker) {
        self.rebuilt += 1;
        let Some(&(Some(key), _)) = self.planned.get(slur) else {
            return;
        };
        let end = display_list_store_marker(dl);
        if let Some(mut pieces) = extract_display_list_range(dl, start, end, dl.width, dl.height) {
            pieces.parts.clear();
            self.current.insert(key, pieces);
        }
    }

    fn finish(&mut self) {
        self.previous.clear();
        std::mem::swap(&mut self.previous, &mut self.current);
        self.planned.clear();
    }
}

/// Retained cross-system curves: stitched galley curves and paged pieces.
#[derive(Default)]
pub(crate) struct CurveCaches {
    pub(crate) stitched: StitchedCurveCache,
    pub(crate) paged: PagedCurveCache,
    pub(crate) ties: crate::layout::ties::CrossSystemTieIndex,
}

/// The curve cache one emission pass replays from and captures into.
pub(crate) enum CurveReuse<'c> {
    None,
    Stitched(&'c mut StitchedCurveCache),
    Paged(&'c mut PagedCurveCache),
}

impl CurveReuse<'_> {
    pub(super) fn begin(&mut self) {
        match self {
            Self::None => {}
            Self::Stitched(cache) => cache.begin(),
            Self::Paged(cache) => cache.begin(),
        }
    }

    pub(super) fn is_stitched(&self) -> bool {
        matches!(self, Self::Stitched(_))
    }

    pub(super) fn stitched(&mut self) -> Option<&mut StitchedCurveCache> {
        match self {
            Self::Stitched(cache) => Some(cache),
            _ => None,
        }
    }

    /// Append slur `slur`'s cached pieces, or mark where its emission starts.
    pub(super) fn replay_or_mark(
        &mut self,
        slur: usize,
        dl: &mut DisplayList,
    ) -> Result<(), Option<DisplayListStoreMarker>> {
        let Self::Paged(cache) = self else {
            return Err(None);
        };
        if cache.replay(slur, dl) {
            Ok(())
        } else {
            Err(Some(display_list_store_marker(dl)))
        }
    }

    pub(super) fn capture(
        &mut self,
        slur: usize,
        dl: &DisplayList,
        start: Option<DisplayListStoreMarker>,
    ) {
        if let (Self::Paged(cache), Some(start)) = (self, start) {
            cache.capture(slur, dl, start);
        }
    }

    pub(super) fn finish(self) {
        match self {
            Self::None => {}
            Self::Stitched(cache) => cache.finish(),
            Self::Paged(cache) => cache.finish(),
        }
    }
}
