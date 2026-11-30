use super::super::config::LayoutConfig;
use super::super::measure::{system_start_prefix_extra_for_measure, AlignedPrefix};
use crate::model::ResolvedMeasure;

pub(super) fn continuation_prefix_extra(
    all_resolved: &[Vec<ResolvedMeasure>],
    system_measures: &[usize],
    prefixes: &[AlignedPrefix],
    sp: f64,
    config: &LayoutConfig,
) -> f64 {
    let Some(&first_measure) = system_measures.first() else {
        return 0.0;
    };
    system_start_prefix_extra_for_measure(all_resolved, first_measure, prefixes[0], sp, config)
}
