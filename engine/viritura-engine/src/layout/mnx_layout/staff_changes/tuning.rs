//! Tablature tuning follows the source that currently owns a layout staff.
//!
//! A staff change hands the staff to another part, so string configurations
//! must come from that part rather than from the outgoing source, including
//! when an earlier source returns after retuning while it was hidden.

use super::{compare, StaffSourceSpan, BAR_START};
use crate::layout::full_score::{FlatSource, FlatStaff};
use crate::layout::tablature::{carry_string_configs, config_before_measure};
use crate::model::tablature::ProjectedStringConfig;
use crate::model::{PartMeasure, PositionedStringConfig, Score, StaffChangePosition, StringConfig};

/// String configurations are authored on a part's first staff.
fn tuning_source(sources: &[FlatSource]) -> Option<usize> {
    sources
        .iter()
        .find(|source| source.staff_number.unwrap_or(1) == 1)
        .map(|source| source.part_index)
}

fn incoming_config(score: &Score, source: Option<usize>, measure: usize) -> Option<StringConfig> {
    config_before_measure(score.parts.get(source?)?, measure)
}

fn config_position(setting: &PositionedStringConfig) -> StaffChangePosition {
    setting
        .position
        .as_ref()
        .map_or(BAR_START, |position| StaffChangePosition {
            fraction: (
                u64::try_from(position.fraction.0).unwrap_or(0),
                u64::try_from(position.fraction.1).unwrap_or(1),
            ),
            grace_index: position
                .grace_index
                .and_then(|index| u64::try_from(index).ok()),
        })
}

impl StaffSourceSpan {
    /// Keeps only the tuning changes authored inside this span. Later spans
    /// restate the tuning their source had reached when it takes over the
    /// staff; the first span inherits through the measure-to-measure carry.
    pub(super) fn project_string_configs(
        &self,
        part: &mut PartMeasure,
        score: &Score,
        measure: usize,
        first: bool,
    ) {
        let (inside, before): (Vec<_>, Vec<_>) = part
            .string_configs
            .take()
            .unwrap_or_default()
            .into_iter()
            .filter(|setting| {
                self.end
                    .is_none_or(|end| compare(config_position(setting), end).is_lt())
            })
            .partition(|setting| compare(config_position(setting), self.start).is_ge());
        let starts_here = inside
            .iter()
            .any(|setting| compare(config_position(setting), self.start).is_eq());
        if !first && !starts_here {
            let restated = before
                .into_iter()
                .max_by(|a, b| compare(config_position(a), config_position(b)))
                .map(|setting| setting.config)
                .or_else(|| incoming_config(score, tuning_source(&self.sources), measure));
            part.projected_string_configs.push(ProjectedStringConfig {
                position: self.start,
                config: restated,
            });
        }
        part.string_configs = (!inside.is_empty()).then_some(inside);
    }
}

/// Measure-to-measure tuning state for one explicit-layout staff.
pub(in crate::layout::mnx_layout) struct TuningCarry {
    source: Option<usize>,
    active: Option<StringConfig>,
}

impl TuningCarry {
    pub(in crate::layout::mnx_layout) fn new(
        staff: &FlatStaff,
        score: &Score,
        measure: usize,
    ) -> Self {
        let source = tuning_source(&staff.sources);
        Self {
            source,
            active: incoming_config(score, source, measure),
        }
    }

    /// Restarts from the incoming source's own tuning when a staff change hands
    /// the staff to another part at the barline, then carries it forward.
    pub(in crate::layout::mnx_layout) fn carry(
        &mut self,
        staff: &FlatStaff,
        score: &Score,
        measure: usize,
        part: &mut PartMeasure,
    ) {
        let spans = &staff.source_spans;
        let entry = tuning_source(spans.first().map_or(&staff.sources, |span| &span.sources));
        if entry != self.source {
            self.active = incoming_config(score, entry, measure);
        }
        self.source = tuning_source(spans.last().map_or(&staff.sources, |span| &span.sources));
        carry_string_configs(part, &mut self.active);
    }
}
