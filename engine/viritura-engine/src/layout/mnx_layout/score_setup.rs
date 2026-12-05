use super::authored_systems::{collect_authored_systems, resolve_explicit_systems_and_layouts};
use super::explicit_system_breaks::SystemLayoutChanges;
use super::instrument_regions::{automatic_instrument_regions, InstrumentRegions};
use super::structure_flattening::{build_measure_id_map, build_part_id_map, flatten_layout};
use crate::layout::cache::{DirtyRegion, LayoutCache, ScorePatchChanges};
use crate::layout::full_score::{FlatStaff, GroupRange};
use crate::layout::instrument_changes::InstrumentTimeline;
use crate::layout::page::resolve_part_score_name;
use crate::model::{
    ChordSymbolVisibility, Global, KitComponent, LayoutDefinition, MnxMeta, Part,
    PartInstrumentExtensions, Score, ScoreDefinition, SystemDefinition, Transposition,
};
use std::collections::{HashMap, HashSet};
use std::sync::{Arc, OnceLock};

pub(super) fn prepare(
    score: &Score,
    score_index: usize,
    paged: bool,
    changes: Option<&ScorePatchChanges>,
    dirty_region: &mut Option<DirtyRegion>,
    mut cache: Option<&mut LayoutCache>,
) -> (Arc<CachedScoreSetup>, bool) {
    let previous = cache.as_deref().and_then(|cache| cache.score_setup.clone());
    let same_identity = previous
        .as_ref()
        .is_some_and(|setup| setup.matches(score, score_index, paged));
    let reuse = same_identity && changes.is_some_and(|changes| !changes.staff_topology);
    let setup = if reuse {
        Arc::clone(previous.as_ref().expect("a reusable score setup exists"))
    } else {
        Arc::new(CachedScoreSetup::new(score, score_index, paged))
    };
    // Unclassified measure edits can change staff topology without changing identity.
    let changed_topology = changes.is_some_and(|changes| changes.staff_topology)
        || previous.as_ref().is_some_and(|previous| {
            !same_identity || (!reuse && !previous.same_derived_layout(&setup))
        });
    // Pruned on every edit, before any consumer, so a pass that skips the
    // dependency facts cannot leave a touched part's anchors behind.
    if let Some(cache) = cache.as_deref_mut() {
        let region = dirty_region.as_ref().filter(|_| reuse && !changed_topology);
        cache.prune_reminder_anchors(&setup, region);
    }
    if changed_topology {
        *dirty_region = None;
        if let Some(cache) = cache {
            let keep_timeline = same_identity
                && changes.is_some_and(|changes| !changes.instrument_timeline)
                && previous
                    .as_ref()
                    .is_some_and(|previous| previous.same_timeline_sources(&setup));
            let keep_repeat =
                same_identity && changes.is_some_and(|changes| !changes.repeat_glissandos);
            cache.invalidate_setup_change(keep_timeline, keep_repeat);
        }
    }
    (setup, same_identity)
}

struct PartIdentity {
    id: Option<String>,
    name: String,
    short_name: Option<String>,
    staves: u32,
    chord_symbol_visibility: Option<ChordSymbolVisibility>,
    transposition: Option<Transposition>,
    instrument_extensions: PartInstrumentExtensions,
    kit: Option<HashMap<String, KitComponent>>,
    measure_count: usize,
}

impl PartIdentity {
    fn new(part: &Part) -> Self {
        Self {
            id: part.id.clone(),
            name: part.name.clone(),
            short_name: part.short_name.clone(),
            staves: part.staves,
            chord_symbol_visibility: part.chord_symbol_visibility,
            transposition: part.transposition.clone(),
            instrument_extensions: part.instrument_extensions.clone(),
            kit: part.kit.clone(),
            measure_count: part.measures.len(),
        }
    }

    fn matches(&self, part: &Part) -> bool {
        self.id == part.id
            && self.name == part.name
            && self.short_name == part.short_name
            && self.staves == part.staves
            && self.chord_symbol_visibility == part.chord_symbol_visibility
            && self.transposition == part.transposition
            && self.instrument_extensions == part.instrument_extensions
            && self.kit == part.kit
            && self.measure_count == part.measures.len()
    }
}

#[derive(PartialEq, Eq)]
pub(super) struct AutoScoreSetup {
    pub staves: Vec<FlatStaff>,
    pub groups: Vec<GroupRange>,
    pub part_score_name: Option<String>,
}

#[derive(PartialEq, Eq)]
pub(super) struct AuthoredScoreSetup {
    pub ranges: Vec<(usize, usize)>,
    pub staves: Vec<(Vec<FlatStaff>, Vec<GroupRange>)>,
    pub layout_changes: SystemLayoutChanges,
}

pub(in crate::layout) struct CachedScoreSetup {
    score_index: usize,
    paged: bool,
    mnx: MnxMeta,
    global: Global,
    parts: Vec<PartIdentity>,
    layouts: Vec<LayoutDefinition>,
    definition: ScoreDefinition,
    pub(super) part_ids: HashMap<String, usize>,
    pub(super) measure_ids: HashMap<String, usize>,
    pub(super) systems: Vec<SystemDefinition>,
    pub(super) forced_page_starts: Vec<usize>,
    pub(super) mmr_skip: HashSet<usize>,
    pub(super) mmr_start: HashMap<usize, u32>,
    pub(super) mmr_labels: HashMap<usize, String>,
    pub(super) instrument_regions: Option<InstrumentRegions>,
    pub(super) auto_flow: bool,
    pub(super) auto: Option<AutoScoreSetup>,
    pub(super) authored: Option<AuthoredScoreSetup>,
    pub(super) authored_part_timelines: Vec<OnceLock<InstrumentTimeline>>,
    /// Global ending fingerprint. `global` is part of the setup identity.
    endings: OnceLock<u64>,
    /// Instrument-change label indices. Instrument-change patches mark staff
    /// topology changed, which rebuilds the setup.
    label_change_indices: OnceLock<Arc<[usize]>>,
}

impl CachedScoreSetup {
    pub(super) fn ending_dependency(&self, score: &Score) -> u64 {
        *self
            .endings
            .get_or_init(|| crate::layout::volta::ending_dependency_hash(score, 0))
    }

    pub(super) fn label_change_indices(&self, score: &Score) -> Arc<[usize]> {
        Arc::clone(
            self.label_change_indices
                .get_or_init(|| super::instrument_labels::label_change_indices(score).into()),
        )
    }

    fn same_timeline_sources(&self, other: &Self) -> bool {
        let (Some(left), Some(right)) = (&self.auto, &other.auto) else {
            return false;
        };
        left.staves
            .iter()
            .flat_map(|staff| staff.sources.iter().map(|source| source.part_index))
            .eq(right
                .staves
                .iter()
                .flat_map(|staff| staff.sources.iter().map(|source| source.part_index)))
    }

    fn same_derived_layout(&self, other: &Self) -> bool {
        self.auto_flow == other.auto_flow
            && self.auto == other.auto
            && self.authored == other.authored
            && self.instrument_regions == other.instrument_regions
    }

    #[cfg(test)]
    pub(in crate::layout) fn authored_part_timeline(
        &self,
        index: usize,
    ) -> Option<&InstrumentTimeline> {
        self.authored_part_timelines.get(index)?.get()
    }

    pub(super) fn matches(&self, score: &Score, score_index: usize, paged: bool) -> bool {
        self.score_index == score_index
            && self.paged == paged
            && self.mnx == score.mnx
            && self.global == score.global
            && self.layouts == score.layouts
            && score.scores.get(score_index) == Some(&self.definition)
            && self.parts.len() == score.parts.len()
            && self
                .parts
                .iter()
                .zip(&score.parts)
                .all(|(identity, part)| identity.matches(part))
    }

    pub(super) fn new(score: &Score, score_index: usize, paged: bool) -> Self {
        let definition = &score.scores[score_index];
        let part_ids = build_part_id_map(score);
        let measure_ids = build_measure_id_map(score);
        let layouts: HashMap<_, _> = score
            .layouts
            .iter()
            .map(|layout| (layout.id.clone(), layout))
            .collect();
        let (systems, forced_page_starts) = collect_authored_systems(definition, &measure_ids);
        let mut mmr_skip = HashSet::new();
        let mut mmr_start = HashMap::new();
        let mut mmr_labels = HashMap::new();
        for mmr in &definition.multimeasure_rests {
            if let Some(&start) = measure_ids.get(&mmr.start) {
                mmr_start.insert(start, mmr.duration);
                if let Some(label) = &mmr.label {
                    mmr_labels.insert(start, label.clone());
                }
                for index in (start + 1)..(start + mmr.duration as usize) {
                    mmr_skip.insert(index);
                }
            }
        }
        let layout = definition
            .layout
            .as_deref()
            .and_then(|id| layouts.get(id))
            .copied();
        let instrument_regions =
            systems
                .is_empty()
                .then_some(layout)
                .flatten()
                .and_then(|layout| {
                    automatic_instrument_regions(
                        &layout.content,
                        score,
                        definition,
                        &part_ids,
                        &measure_ids,
                        paged && !definition.auto_hide_empty_parts.is_empty(),
                    )
                });
        let auto_flow = systems.is_empty() && instrument_regions.is_none();
        let auto = auto_flow.then_some(layout).flatten().map(|layout| {
            let (staves, groups) = flatten_layout(&layout.content, &part_ids, score);
            let shown: HashSet<_> = staves
                .iter()
                .flat_map(|staff| staff.sources.iter().map(|source| source.part_index))
                .collect();
            let part_score_name = resolve_part_score_name(
                definition,
                &score.parts,
                &shown.into_iter().collect::<Vec<_>>(),
            );
            AutoScoreSetup {
                staves,
                groups,
                part_score_name,
            }
        });
        let mut setup = Self {
            score_index,
            paged,
            mnx: score.mnx.clone(),
            global: score.global.clone(),
            parts: score.parts.iter().map(PartIdentity::new).collect(),
            layouts: score.layouts.clone(),
            definition: definition.clone(),
            part_ids,
            measure_ids,
            systems,
            forced_page_starts,
            mmr_skip,
            mmr_start,
            mmr_labels,
            instrument_regions,
            auto_flow,
            auto,
            authored: None,
            authored_part_timelines: score.parts.iter().map(|_| OnceLock::new()).collect(),
            endings: OnceLock::new(),
            label_change_indices: OnceLock::new(),
        };
        if !setup.auto_flow && setup.instrument_regions.is_none() {
            let (ranges, staves, layout_changes) = resolve_explicit_systems_and_layouts(
                score,
                definition,
                &setup.systems,
                &setup.measure_ids,
                &setup.part_ids,
                &layouts,
                score.global.measures.len(),
            );
            setup.authored = Some(AuthoredScoreSetup {
                ranges,
                staves,
                layout_changes,
            });
        }
        setup
    }
}
