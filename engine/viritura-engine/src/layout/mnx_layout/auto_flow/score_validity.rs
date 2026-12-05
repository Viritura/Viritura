use crate::layout::cache::{DirtyRegion, LayoutCache};
use crate::layout::full_score::FlatStaff;
use crate::layout::{glissando, instrument_changes};
use crate::model::Score;
use std::sync::Arc;

pub(super) fn prepare(
    score: &Score,
    staves: &[FlatStaff],
    dirty_region: &mut Option<DirtyRegion>,
    reuse: (bool, bool),
    cache: Option<&mut LayoutCache>,
) -> (u64, u64) {
    let (timeline, repeat_salt) = if let Some(cache) = cache {
        let timeline = instrument_changes::revalidate(cache, score, staves, dirty_region, reuse.0);
        let (repeat_salt, changed) = cache
            .repeat_glissando_state(reuse.1, || glissando::repeat_glissando_state_salt(score, 0));
        if changed {
            *dirty_region = None;
        }
        (timeline, repeat_salt)
    } else {
        (
            Arc::new(instrument_changes::timeline(score, staves)),
            glissando::repeat_glissando_state_salt(score, 0),
        )
    };
    let instrument_state = instrument_changes::state(score, &timeline);
    (instrument_state, repeat_salt)
}
