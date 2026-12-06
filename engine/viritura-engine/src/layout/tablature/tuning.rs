use crate::model::{
    Part, PartMeasure, PositionedStringConfig, StringConfig, StringPitch, TablatureAttrs,
};

fn grace_order(setting: &PositionedStringConfig) -> Option<i128> {
    setting
        .position
        .as_ref()
        .and_then(|position| position.grace_index)
        .map(i128::from)
}

fn compare_grace_indices(a: Option<i128>, b: Option<i128>) -> std::cmp::Ordering {
    match (a, b) {
        (None, None) => std::cmp::Ordering::Equal,
        (None, Some(_)) => std::cmp::Ordering::Less,
        (Some(_), None) => std::cmp::Ordering::Greater,
        (Some(a), Some(b)) => b.cmp(&a),
    }
}

fn compare_configs(a: &PositionedStringConfig, b: &PositionedStringConfig) -> std::cmp::Ordering {
    config_beat(a)
        .total_cmp(&config_beat(b))
        .then_with(|| compare_grace_indices(grace_order(a), grace_order(b)))
}

pub(super) fn config_beat(setting: &PositionedStringConfig) -> f64 {
    setting.position.as_ref().map_or(0.0, |position| {
        position.fraction.0 as f64 / position.fraction.1 as f64 * 4.0
    })
}

#[derive(Clone, Copy)]
pub(super) struct StringConfigChange<'a> {
    pub beat: f64,
    pub grace_index: Option<i128>,
    pub config: Option<&'a StringConfig>,
}

fn changes(measure: &PartMeasure) -> impl Iterator<Item = StringConfigChange<'_>> {
    let authored = measure
        .string_configs
        .iter()
        .flatten()
        .map(|setting| StringConfigChange {
            beat: config_beat(setting),
            grace_index: grace_order(setting),
            config: Some(&setting.config),
        });
    let projected = measure
        .projected_string_configs
        .iter()
        .map(|setting| StringConfigChange {
            beat: setting.position.fraction.0 as f64 / setting.position.fraction.1 as f64 * 4.0,
            grace_index: setting.position.grace_index.map(i128::from),
            config: setting.config.as_ref(),
        });
    authored.chain(projected)
}

fn compare_changes(a: &StringConfigChange<'_>, b: &StringConfigChange<'_>) -> std::cmp::Ordering {
    a.beat
        .total_cmp(&b.beat)
        .then_with(|| compare_grace_indices(a.grace_index, b.grace_index))
}

pub(super) fn config_changes(measure: &PartMeasure) -> Vec<StringConfigChange<'_>> {
    let mut changes: Vec<_> = changes(measure).collect();
    changes.sort_by(compare_changes);
    changes
}

pub(in crate::layout) fn has_string_configs(measure: &PartMeasure) -> bool {
    changes(measure).any(|setting| setting.config.is_some())
}

pub(in crate::layout) fn config_before_measure(part: &Part, index: usize) -> Option<StringConfig> {
    part.measures[..index.min(part.measures.len())]
        .iter()
        .rev()
        .find_map(|measure| {
            measure
                .string_configs
                .as_ref()?
                .iter()
                .max_by(|a, b| compare_configs(a, b))
                .map(|setting| setting.config.clone())
        })
}

pub(in crate::layout) fn carry_string_configs(
    measure: &mut PartMeasure,
    active: &mut Option<StringConfig>,
) {
    let mut settings = measure.string_configs.take().unwrap_or_default();
    settings.sort_by(compare_configs);
    if settings
        .first()
        .is_none_or(|setting| setting.position.is_some())
    {
        if let Some(config) = active.as_ref() {
            settings.insert(
                0,
                PositionedStringConfig {
                    config: config.clone(),
                    position: None,
                    attrs: TablatureAttrs::default(),
                },
            );
        }
    }
    measure.string_configs = (!settings.is_empty()).then_some(settings);
    if let Some(last) = config_changes(measure).last() {
        *active = last.config.cloned();
    }
}

pub(in crate::layout) fn config_at_beat(measure: &PartMeasure, beat: f64) -> Option<&StringConfig> {
    config_at_position(measure, beat, None)
}

pub(super) fn config_at_position(
    measure: &PartMeasure,
    beat: f64,
    grace_index: Option<u64>,
) -> Option<&StringConfig> {
    let grace_index = grace_index.map(i128::from);
    changes(measure)
        .filter(|setting| {
            setting.beat < beat - 1e-9
                || ((setting.beat - beat).abs() <= 1e-9
                    && !compare_grace_indices(setting.grace_index, grace_index).is_gt())
        })
        .max_by(compare_changes)
        .and_then(|setting| setting.config)
}

/// MIDI number of an open string; MNX string pitches are sounding pitches.
pub(super) fn open_string_midi(pitch: &StringPitch) -> Option<i64> {
    let step = crate::model::Pitch {
        step: pitch.step.clone(),
        octave: -1,
        alter: None,
    }
    .to_midi();
    pitch
        .octave
        .checked_add(1)?
        .checked_mul(12)?
        .checked_add(i64::from(step))?
        .checked_add(pitch.alter.unwrap_or(0))
}
