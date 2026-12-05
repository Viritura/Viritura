use viritura_engine::layout::cache::{DirtyRegion, LayoutCache, ScorePatchChanges};

pub(crate) struct PatchCacheGuard<'a> {
    cache: &'a mut LayoutCache,
    finished: bool,
}

impl<'a> PatchCacheGuard<'a> {
    pub(crate) fn new(cache: &'a mut LayoutCache) -> Self {
        Self {
            cache,
            finished: false,
        }
    }

    pub(crate) fn cache_mut(&mut self) -> &mut LayoutCache {
        self.cache
    }

    pub(crate) fn finish(mut self, region: Option<DirtyRegion>, changes: ScorePatchChanges) {
        if let Some(region) = region {
            self.cache
                .set_pending_classified_dirty_region(region, changes);
        } else {
            self.cache.set_pending_dirty_region(None);
        }
        self.finished = true;
    }
}

impl Drop for PatchCacheGuard<'_> {
    fn drop(&mut self) {
        if !self.finished {
            self.cache.invalidate();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{parse_reconciled_score, LayoutEngine};
    use serde_json::{json, Value};

    fn document() -> Value {
        let measure = json!({"sequences":[{"content":[{
            "duration":{"base":"whole"},
            "notes":[{"pitch":{"step":"C","octave":4}}]
        }]}]});
        json!({
            "mnx":{"version":1},
            "global":{"measures":[
                {"id":"m0","time":{"count":4,"unit":4}},
                {"id":"m1"}, {"id":"m2"}
            ]},
            "parts":[{
                "id":"p1","name":"Clarinet",
                "_x":{"viritura":{
                    "initialInstrument":"clarinet",
                    "instruments":{
                        "clarinet":{"instrumentId":"wind.reed.clarinet","name":"Clarinet"},
                        "flute":{"instrumentId":"wind.flutes.flute","name":"Flute"}
                    }
                }},
                "measures":[measure.clone(),measure.clone(),measure]
            }],
            "layouts":[{"id":"score","content":[
                {"type":"staff","sources":[{"part":"p1"}],"labelRef":{"ref":"auto"}}
            ]}],
            "scores":[{"name":"Score","layout":"score"}]
        })
    }

    #[test]
    fn failed_partial_patch_cannot_poison_the_next_classified_edit() {
        for page_width in [0.0, 360.0] {
            let mut value = document();
            let mut engine = LayoutEngine::default();
            engine
                .compute_full_score_layout_cached_dl(
                    &value.to_string(),
                    10.0,
                    page_width,
                    None,
                    Some(0),
                )
                .unwrap();

            value["parts"][0]["measures"][1]["_x"] =
                json!({"viritura":{"instrumentChanges":[{"instrument":"flute"}]}});
            {
                let _guard = PatchCacheGuard::new(&mut engine.cache);
                engine.score = Some(parse_reconciled_score(&value.to_string()).unwrap());
            }

            value["parts"][0]["measures"][0]["sequences"][0]["content"][0]["notes"][0]["pitch"]
                ["octave"] = json!(5);
            let patch = json!({"partMeasures":{"0":{"0":value["parts"][0]["measures"][0]}}});
            let cached = engine
                .apply_patch_and_layout_display_list(
                    &patch.to_string(),
                    10.0,
                    page_width,
                    None,
                    Some(0),
                )
                .unwrap();
            let fresh = LayoutEngine::default()
                .compute_full_score_layout_cached_dl(
                    &value.to_string(),
                    10.0,
                    page_width,
                    None,
                    Some(0),
                )
                .unwrap();
            assert!(
                serde_json::to_value(&cached).unwrap() == serde_json::to_value(&fresh).unwrap(),
                "a failed patch must invalidate setup before the next edit"
            );
            assert!(cached.commands.iter().any(|command| matches!(
                command,
                viritura_engine::render::RenderCommand::DrawText { text, .. } if text == "Flute"
            )));
        }
    }

    #[test]
    fn coalesced_measure_patch_keeps_all_dependency_changes() {
        for page_width in [0.0, 360.0] {
            let mut value = document();
            let mut engine = LayoutEngine::default();
            engine
                .compute_full_score_layout_cached_dl(
                    &value.to_string(),
                    10.0,
                    page_width,
                    None,
                    Some(0),
                )
                .unwrap();
            value["parts"][0]["measures"][0]["_x"] =
                json!({"viritura":{"instrumentChanges":[{"instrument":"flute"}]}});
            value["parts"][0]["measures"][2]["sequences"][0]["content"][0]["notes"][0]["pitch"]
                ["octave"] = json!(5);
            let patch = json!({"partMeasures":{"0":{
                "0":value["parts"][0]["measures"][0],
                "2":value["parts"][0]["measures"][2]
            }}});
            let cached = engine
                .apply_patch_and_layout_display_list(
                    &patch.to_string(),
                    10.0,
                    page_width,
                    None,
                    Some(0),
                )
                .unwrap();
            let fresh = LayoutEngine::default()
                .compute_full_score_layout_cached_dl(
                    &value.to_string(),
                    10.0,
                    page_width,
                    None,
                    Some(0),
                )
                .unwrap();
            assert!(
                serde_json::to_value(&cached).unwrap() == serde_json::to_value(&fresh).unwrap(),
                "every measure in a combined patch must affect classification"
            );
            assert!(cached.commands.iter().any(|command| matches!(
                command,
                viritura_engine::render::RenderCommand::DrawText { text, .. } if text == "Flute"
            )));
        }
    }
}
