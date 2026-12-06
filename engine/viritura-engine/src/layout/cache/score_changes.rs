use crate::layout::measure::collect_flat_events;
use crate::model::{GlobalMeasure, PartMeasure};

/// Complete dependency changes for a patch that replaces part measures only.
///
/// Every replaced measure must be included before attaching this to a dirty
/// region. Other score mutations must use an unclassified dirty region.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct ScorePatchChanges {
    pub(crate) instrument_timeline: bool,
    pub(crate) repeat_glissandos: bool,
    pub(crate) staff_topology: bool,
    pub(crate) ottavas: bool,
    /// Whether a replaced measure changed an input of the lyric dependency.
    pub(crate) lyrics: bool,
}

impl ScorePatchChanges {
    pub fn include_part_measure(
        &mut self,
        before: &PartMeasure,
        after: &PartMeasure,
        index: usize,
        global_measures: &[GlobalMeasure],
    ) {
        let Some(global) = global_measures.get(index) else {
            self.instrument_timeline = true;
            self.repeat_glissandos = true;
            self.staff_topology = true;
            self.ottavas = true;
            self.lyrics = true;
            return;
        };
        self.ottavas |= before.ottavas != after.ottavas;
        self.lyrics |= !crate::layout::lyric_extenders::measure_inputs_match(before, after);
        let instrument_changed = before.instrument_changes != after.instrument_changes;
        self.instrument_timeline |= instrument_changed;
        self.staff_topology |= instrument_changed || before.staff_meters != after.staff_meters;
        if self.repeat_glissandos || before.sequences == after.sequences {
            return;
        }
        let implicit_start = index == 0
            && global_measures
                .iter()
                .find(|measure| measure.repeat_start.is_some() || measure.repeat_end.is_some())
                .is_some_and(|measure| measure.repeat_start.is_none());
        let near_repeat = implicit_start
            || global.repeat_start.is_some()
            || global.repeat_end.is_some()
            || index
                .checked_sub(1)
                .and_then(|previous| global_measures.get(previous))
                .is_some_and(|measure| measure.repeat_end.is_some())
            || global_measures
                .get(index + 1)
                .is_some_and(|measure| measure.repeat_start.is_some());
        self.repeat_glissandos = near_repeat || has_glissandos(before) || has_glissandos(after);
    }
}

fn has_glissandos(measure: &PartMeasure) -> bool {
    measure.sequences.iter().any(|sequence| {
        collect_flat_events(&sequence.content, 0.0, 1.0)
            .iter()
            .any(|(_, event)| {
                event
                    .glissandos
                    .as_ref()
                    .is_some_and(|lines| !lines.is_empty())
            })
    })
}
