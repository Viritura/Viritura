use super::visit_measure;
use crate::model::ResolvedMeasure;
use std::collections::hash_map::DefaultHasher;
use std::hash::{Hash, Hasher};
use std::sync::Arc;

const EVENT_ID: u8 = 0;
const NOTE_ID: u8 = 1;

/// One resolved cell's slur, glissando and tie topology. Locations include
/// the measure index; [`super::SpannerTopology`] mixes in the staff index.
#[derive(Debug, Default, PartialEq, Eq)]
pub(super) struct CellSpanners {
    /// Ordered fingerprint of every spanner source and its location.
    pub(super) sources: u64,
    /// Namespaced target identifiers, with multiplicity.
    pub(super) targets: Vec<u64>,
    /// `(namespaced id, location hash)` for every identified event and note.
    pub(super) definitions: Vec<(u64, u64)>,
}

/// Per-cell spanner summaries for one staff, stored beside its cached
/// resolved cells. Unchanged cells keep their `Arc`, so the score combination
/// replaces only the contributions of cells resolve rewrote.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub(in crate::layout) struct StaffSpanners {
    pub(super) cells: Vec<Arc<CellSpanners>>,
}

fn id_key(namespace: u8, id: &str) -> u64 {
    let mut hasher = DefaultHasher::new();
    namespace.hash(&mut hasher);
    id.hash(&mut hasher);
    hasher.finish()
}

fn location_hash(value: impl Hash) -> u64 {
    let mut hasher = DefaultHasher::new();
    value.hash(&mut hasher);
    hasher.finish()
}

impl CellSpanners {
    /// Fingerprint sources and target locations, not pitch or engraving style.
    fn new(measure_index: usize, measure: &ResolvedMeasure) -> Self {
        let mut sources = DefaultHasher::new();
        let mut targets = Vec::new();
        let mut definitions = Vec::new();
        visit_measure(
            measure_index,
            measure,
            &mut |measure, sequence, index, event| {
                let location = (measure, sequence, index, &event.id, event.staff);
                for slur in event.slurs.iter().flatten() {
                    0u8.hash(&mut sources);
                    location.hash(&mut sources);
                    slur.target.hash(&mut sources);
                    slur.start_note.hash(&mut sources);
                    slur.end_note.hash(&mut sources);
                    targets.push(id_key(EVENT_ID, &slur.target));
                    targets.extend(slur.start_note.as_deref().map(|id| id_key(NOTE_ID, id)));
                    targets.extend(slur.end_note.as_deref().map(|id| id_key(NOTE_ID, id)));
                }
                for glissando in event.glissandos.iter().flatten() {
                    1u8.hash(&mut sources);
                    location.hash(&mut sources);
                    glissando.target.hash(&mut sources);
                    targets.push(id_key(EVENT_ID, &glissando.target));
                }
                if let Some(id) = event.id.as_deref() {
                    let defined = location_hash((3u8, location, event.notes().len()));
                    definitions.push((id_key(EVENT_ID, id), defined));
                }
                for (note_index, note) in event.notes.iter().flatten().enumerate() {
                    for tie in note.ties.iter().flatten() {
                        2u8.hash(&mut sources);
                        location.hash(&mut sources);
                        note_index.hash(&mut sources);
                        note.id.hash(&mut sources);
                        note.staff.hash(&mut sources);
                        tie.target.hash(&mut sources);
                        tie.target_type.hash(&mut sources);
                        tie.lv.hash(&mut sources);
                        targets.extend(tie.target.as_deref().map(|id| id_key(NOTE_ID, id)));
                    }
                    if let Some(id) = note.id.as_deref() {
                        let defined =
                            location_hash((4u8, location, note_index, &note.id, note.staff));
                        definitions.push((id_key(NOTE_ID, id), defined));
                    }
                }
            },
        );
        Self {
            sources: sources.finish(),
            targets,
            definitions,
        }
    }
}

impl StaffSpanners {
    /// Summarise every cell. Used where resolve already visited the whole staff.
    pub(in crate::layout) fn new(staff: &[ResolvedMeasure]) -> Self {
        Self {
            cells: staff
                .iter()
                .enumerate()
                .map(|(index, measure)| Arc::new(CellSpanners::new(index, measure)))
                .collect(),
        }
    }

    /// Re-summarise only the cells resolve rewrote. Other cells keep their
    /// `Arc` identity, which is how the score combination skips them.
    pub(in crate::layout) fn refresh(
        summary: &mut Arc<Self>,
        staff: &[ResolvedMeasure],
        cells: impl IntoIterator<Item = usize>,
    ) {
        if summary.cells.len() != staff.len() {
            *summary = Arc::new(Self::new(staff));
            return;
        }
        let mut cells = cells.into_iter().peekable();
        if cells.peek().is_none() {
            return;
        }
        let summary = Arc::make_mut(summary);
        for index in cells {
            summary.cells[index] = Arc::new(CellSpanners::new(index, &staff[index]));
        }
    }
}
