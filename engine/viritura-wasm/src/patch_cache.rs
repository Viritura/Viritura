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

    /// A clarinettist who switches to a doubling instrument (part p2) in m1.
    fn document() -> Value {
        let note = json!({"sequences":[{"content":[{
            "duration":{"base":"whole"},
            "notes":[{"pitch":{"step":"C","octave":4}}]
        }]}]});
        let rest = json!({"sequences":[{"content":[{"duration":{"base":"whole"},"rest":{}}]}]});
        let change = |measure: &str, part: &str| json!({"location":{"measure":measure,"position":{"fraction":[0, 1]}},"part":part});
        json!({
            "mnx":{"version":1},
            "global":{"measures":[
                {"id":"m0","time":{"count":4,"unit":4}},
                {"id":"m1"}, {"id":"m2"}
            ]},
            "parts":[
                {"id":"p1","name":"Clarinet","_x":{"viritura":{"instrumentId":"wind.reed.clarinet"}},
                 "measures":[note.clone(),rest.clone(),rest.clone()]},
                {"id":"p2","name":"Piccolo","_x":{"viritura":{"instrumentId":"wind.flutes.piccolo"}},
                 "measures":[rest,note.clone(),note]}
            ],
            "performers":[{"id":"cl","parts":["p1","p2"],
                "instrumentChanges":[change("m0","p1"),change("m1","p2")]}],
            "layouts":[{"id":"score","content":[
                {"type":"staff","sources":[{"part":"p1"},{"part":"p2"}],"labelRef":{"ref":"auto"}}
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

            value["parts"][1]["name"] = json!("Flute");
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
            // Override the generated change label at m1 and edit a later note.
            value["parts"][1]["measures"][1]["_x"] =
                json!({"viritura":{"condensingLabels":[{"slot":"entry","text":"Flute"}]}});
            value["parts"][1]["measures"][2]["sequences"][0]["content"][0]["notes"][0]["pitch"]
                ["octave"] = json!(5);
            let patch = json!({"partMeasures":{"1":{
                "1":value["parts"][1]["measures"][1],
                "2":value["parts"][1]["measures"][2]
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
