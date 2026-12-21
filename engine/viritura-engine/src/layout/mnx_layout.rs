// MNX layout pipeline — barrel module.
//
// Folder structure (cohesion unit per AGENTS.md):
//   shared.rs    — helpers used by BOTH the auto-flow and explicit-pages paths
//   auto_flow.rs — `layout_auto_flow_mnx_score` and its phase helpers
//   entry.rs     — `layout_with_mnx_scores[_cached]`, the public entry points
//   explicit.rs  — the explicit-pages layout behind them, and its phase helpers
//
// Public surface is re-exported below; siblings reach shared items via
// `super::shared::*` (marked `pub(super)`) to keep them folder-internal.

mod auto_flow;
mod break_planning;
mod clef_change_index;
mod cross_staff_ink;
mod dependency_compaction;
mod dependency_facts;
mod horizon_bounds;
mod horizon_spanners;
mod measure_ink_profile;
mod measure_widths;
mod mmr_grouping;
mod number_ink_memo;
mod page_turn_planning;
mod patch_dependents;
mod pedal_continuations;
mod performer_staff;
mod player_merge;
mod render_hashing;
mod render_setup;
mod resolve_condensing;
mod retained_segments;
mod score_setup;
mod spanner_topology;
mod system_extras;
mod system_ink;
mod system_precompute;
mod system_rendering;

mod amalgamated_entry;
mod authored_systems;
mod cache_hashing;
mod chord_merging;
mod chord_symbols;
mod cutaways;
mod empty_staves;
mod entry;
mod explicit;
mod explicit_pagination;
mod explicit_staff_retention;
mod explicit_system_breaks;
mod explicit_system_layouts;
mod explicit_system_sizing;
mod explicit_widths;
mod incoming_connections;
mod instrument_labels;
mod instrument_regions;
mod inter_staff_barlines;
mod shared;
mod slur_list_reuse;
mod slur_tie_collection;
mod solo_handoff;
mod source_engraving;
mod staff_changes;
mod staff_players;
mod unison_opening;
pub(super) use staff_changes::StaffSourceSpan;
mod staff_content_retention;
mod staff_grouping;
mod staff_placement;
mod staff_sources;
mod structure_flattening;
mod system_connectors;

pub(super) use chord_symbols::above_staff_protrusion;
pub(super) use clef_change_index::ClefChangeIndex;
pub(super) use dependency_compaction::DependencyCompaction;
pub(super) use dependency_facts::SetupFacts;
#[cfg(test)]
pub(super) use dependency_facts::{
    retained_and_fresh as retained_and_fresh_dependency_facts, ScoreDependencyFacts,
};
pub use entry::{layout_with_mnx_scores, layout_with_mnx_scores_cached};
#[cfg(test)]
pub(crate) use horizon_spanners::horizon_staff_spanner_measures_scanned;
pub(crate) use horizon_spanners::CachedStaffSpanners;
#[cfg(test)]
pub(super) use instrument_labels::label_resolution_count;
pub(super) use patch_dependents::{DependentSolveState, DependentSolveVisits};
pub(super) use pedal_continuations::PedalContinuationCache;
#[cfg(test)]
pub(super) use pedal_continuations::PedalContinuationVisits;
pub(super) use retained_segments::{display_list_store_marker, extract_display_list_range};
pub(super) use score_setup::CachedScoreSetup;
#[cfg(test)]
pub(super) use slur_list_reuse::cloned_slur_list_items;
pub(super) use slur_list_reuse::RetainedSlurLists;
#[cfg(test)]
pub(super) use spanner_topology::legacy_spanner_topology_hash;
pub(super) use spanner_topology::{SpannerTopology, StaffSpanners};
