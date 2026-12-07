use super::super::types::MeasureLayout;
use super::global_endpoints::GlobalSlurEvent;
use std::collections::{HashMap, HashSet};

#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) struct ResolvedTieEndpoint {
    pub(super) event_id: String,
    pub(super) note_id: Option<String>,
}

/// Note-ID tie graph shared by local and global slur passes. Event ownership
/// remains alongside note links so note-specific chord endpoints follow only
/// their own chains.
#[derive(Default)]
pub(super) struct TieChainIndex {
    note_to_event: HashMap<String, String>,
    event_notes: HashMap<String, Vec<String>>,
    incoming: HashMap<String, String>,
    outgoing: HashMap<String, String>,
}

impl TieChainIndex {
    pub(super) fn add_event<'a>(
        &mut self,
        event_id: &str,
        note_ids: impl IntoIterator<Item = &'a str>,
        links: impl IntoIterator<Item = (&'a str, &'a str)>,
    ) {
        let owned_notes = self.event_notes.entry(event_id.to_string()).or_default();
        for note_id in note_ids {
            self.note_to_event
                .entry(note_id.to_string())
                .or_insert_with(|| event_id.to_string());
            if !owned_notes.iter().any(|existing| existing == note_id) {
                owned_notes.push(note_id.to_string());
            }
        }
        for (source_note, target_note) in links {
            self.outgoing
                .entry(source_note.to_string())
                .or_insert_with(|| target_note.to_string());
            self.incoming
                .entry(target_note.to_string())
                .or_insert_with(|| source_note.to_string());
        }
    }

    pub(super) fn has_incoming_event(&self, event_id: &str) -> bool {
        self.event_notes
            .get(event_id)
            .is_some_and(|notes| notes.iter().any(|note| self.incoming.contains_key(note)))
    }

    pub(super) fn resolve(
        &self,
        event_id: &str,
        authored_note_id: Option<&str>,
        toward_start: bool,
    ) -> ResolvedTieEndpoint {
        resolve_endpoint(self, event_id, authored_note_id, toward_start, &mut |_| {})
    }

    /// Resolve a slur target according to connector semantics. Phrase slurs
    /// encompass a forward tie chain, but a grace-to-principal slur is a local
    /// gesture and terminates at the first principal notehead.
    pub(super) fn resolve_slur_target(
        &self,
        event_id: &str,
        authored_note_id: Option<&str>,
        source_is_grace: bool,
    ) -> ResolvedTieEndpoint {
        resolve_slur_target(
            self,
            event_id,
            authored_note_id,
            source_is_grace,
            &mut |_| {},
        )
    }
}

/// The tie links and note ownership endpoint resolution reads.
pub(super) trait TieGraph {
    /// Notes of every occurrence of `event_id`, in first-appearance order.
    fn event_notes(&self, event_id: &str) -> Vec<&str>;
    /// The first link from `note_id`, backward when `toward_start`.
    fn link(&self, note_id: &str, toward_start: bool) -> Option<&str>;
    /// The first event owning `note_id`.
    fn note_owner(&self, note_id: &str) -> Option<&str>;
}

impl TieGraph for TieChainIndex {
    fn event_notes(&self, event_id: &str) -> Vec<&str> {
        self.event_notes
            .get(event_id)
            .map(|notes| notes.iter().map(String::as_str).collect())
            .unwrap_or_default()
    }

    fn link(&self, note_id: &str, toward_start: bool) -> Option<&str> {
        let links = if toward_start {
            &self.incoming
        } else {
            &self.outgoing
        };
        links.get(note_id).map(String::as_str)
    }

    fn note_owner(&self, note_id: &str) -> Option<&str> {
        self.note_to_event.get(note_id).map(String::as_str)
    }
}

/// Follow an endpoint's tie chain to its far end. `visit` sees every note
/// whose links or ownership the result depends on.
pub(super) fn resolve_endpoint(
    graph: &impl TieGraph,
    event_id: &str,
    authored_note_id: Option<&str>,
    toward_start: bool,
    visit: &mut dyn FnMut(&str),
) -> ResolvedTieEndpoint {
    let start_note = match authored_note_id {
        Some(note_id) => Some(note_id.to_string()),
        None => graph
            .event_notes(event_id)
            .into_iter()
            .find(|note_id| {
                visit(note_id);
                graph.link(note_id, toward_start).is_some()
            })
            .map(str::to_string),
    };
    let Some(mut note_id) = start_note else {
        return ResolvedTieEndpoint {
            event_id: event_id.to_string(),
            note_id: None,
        };
    };
    visit(&note_id);
    let mut visited = HashSet::from([note_id.clone()]);
    for _ in 0..64 {
        let Some(next) = graph.link(&note_id, toward_start) else {
            break;
        };
        if !visited.insert(next.to_string()) {
            break;
        }
        note_id = next.to_string();
        visit(&note_id);
    }
    ResolvedTieEndpoint {
        event_id: graph
            .note_owner(&note_id)
            .map_or_else(|| event_id.to_string(), str::to_string),
        note_id: Some(note_id),
    }
}

/// [`resolve_endpoint`] toward the end, except that a grace-to-principal
/// slur stays at the first principal notehead.
pub(super) fn resolve_slur_target(
    graph: &impl TieGraph,
    event_id: &str,
    authored_note_id: Option<&str>,
    source_is_grace: bool,
    visit: &mut dyn FnMut(&str),
) -> ResolvedTieEndpoint {
    if source_is_grace {
        ResolvedTieEndpoint {
            event_id: event_id.to_string(),
            note_id: authored_note_id.map(str::to_string),
        }
    } else {
        resolve_endpoint(graph, event_id, authored_note_id, false, visit)
    }
}

pub(super) fn build_tie_chain_index(measure_layouts: &[MeasureLayout]) -> TieChainIndex {
    let mut index = TieChainIndex::default();
    for measure in measure_layouts {
        for voice in &measure.voice_layouts {
            for event_index in 0..voice.events.len() {
                if let Some(event_id) = voice.events.id(event_index) {
                    let notes = voice.events.event(event_index).notes();
                    index.add_event(
                        event_id,
                        notes.iter().filter_map(|note| note.id.as_deref()),
                        notes.iter().flat_map(note_tie_links),
                    );
                }
                for grace in voice.events.grace_notes(event_index) {
                    let Some(event_id) = grace.id.as_deref() else {
                        continue;
                    };
                    let notes = grace.event.notes();
                    index.add_event(
                        event_id,
                        notes.iter().filter_map(|note| note.id.as_deref()),
                        notes.iter().flat_map(note_tie_links),
                    );
                }
            }
        }
    }
    index
}

fn note_tie_links(note: &crate::model::Note) -> impl Iterator<Item = (&str, &str)> {
    let source = note.id.as_deref();
    note.ties
        .iter()
        .flatten()
        .filter_map(move |tie| Some((source?, tie.target.as_deref()?)))
}

/// Tie graph for the global slur pass. `resolve` reads event notes only for
/// slur endpoints and note owners only for tie-linked or authored endpoint
/// notes, so events retained solely as obstacle context are skipped. Included
/// events keep their global order, preserving first-wins ownership and links.
pub(super) fn build_global_tie_chain_index(events: &[GlobalSlurEvent]) -> TieChainIndex {
    let mut endpoint_events: HashSet<&str> = HashSet::new();
    let mut endpoint_notes: HashSet<&str> = HashSet::new();
    for event in events {
        for slur in &event.slurs {
            endpoint_events.insert(event.event_id.as_ref());
            endpoint_events.insert(slur.target.as_str());
            endpoint_notes.extend(slur.start_note.as_deref());
            endpoint_notes.extend(slur.end_note.as_deref());
        }
        for (source, target) in &event.tie_links {
            endpoint_notes.insert(source.as_ref());
            endpoint_notes.insert(target.as_ref());
        }
    }
    let mut index = TieChainIndex::default();
    for event in events {
        let needed = !event.tie_links.is_empty()
            || endpoint_events.contains(event.event_id.as_ref())
            || event
                .note_positions
                .iter()
                .any(|(note_id, _, _)| endpoint_notes.contains(note_id.as_ref()));
        if needed {
            index.add_event(
                &event.event_id,
                event
                    .note_positions
                    .iter()
                    .map(|(note_id, _, _)| note_id.as_ref()),
                event
                    .tie_links
                    .iter()
                    .map(|(source, target)| (source.as_ref(), target.as_ref())),
            );
        }
    }
    index
}

#[cfg(test)]
mod tests {
    use super::*;

    fn chain_index() -> TieChainIndex {
        let mut index = TieChainIndex::default();
        index.add_event("event-a", ["note-a"], [("note-a", "note-b")]);
        index.add_event("event-b", ["note-b"], [("note-b", "note-c")]);
        index.add_event("event-c", ["note-c"], []);
        index
    }

    #[test]
    fn resolves_source_to_chain_start_and_target_to_chain_end() {
        let index = chain_index();
        assert_eq!(
            index.resolve("event-b", Some("note-b"), true),
            ResolvedTieEndpoint {
                event_id: "event-a".to_string(),
                note_id: Some("note-a".to_string()),
            }
        );
        assert_eq!(
            index.resolve("event-b", Some("note-b"), false),
            ResolvedTieEndpoint {
                event_id: "event-c".to_string(),
                note_id: Some("note-c".to_string()),
            }
        );
    }

    #[test]
    fn note_specific_chord_endpoint_follows_only_its_chain() {
        let mut index = chain_index();
        index.add_event("chord", ["untied", "tied"], [("tied", "note-a")]);
        assert_eq!(
            index.resolve("chord", Some("untied"), false),
            ResolvedTieEndpoint {
                event_id: "chord".to_string(),
                note_id: Some("untied".to_string()),
            }
        );
        assert_eq!(
            index.resolve("chord", Some("tied"), false).event_id,
            "event-c"
        );
    }

    #[test]
    fn grace_slur_target_stays_at_tie_chain_start() {
        let index = chain_index();
        assert_eq!(
            index.resolve_slur_target("event-a", Some("note-a"), true),
            ResolvedTieEndpoint {
                event_id: "event-a".to_string(),
                note_id: Some("note-a".to_string()),
            }
        );
        assert_eq!(
            index
                .resolve_slur_target("event-a", Some("note-a"), false)
                .event_id,
            "event-c"
        );
    }

    #[test]
    fn malformed_cycle_terminates_at_first_repeated_edge() {
        let mut index = TieChainIndex::default();
        index.add_event("event-a", ["note-a"], [("note-a", "note-b")]);
        index.add_event("event-b", ["note-b"], [("note-b", "note-a")]);
        let first = index.resolve("event-a", Some("note-a"), false);
        assert_eq!(first, index.resolve("event-a", Some("note-a"), false));
        assert_eq!(first.note_id.as_deref(), Some("note-b"));
    }

    #[test]
    fn global_index_skips_context_events_without_changing_resolution() {
        use crate::layout::slurs::participation::endpoint_snapshot;
        use crate::model::event::Slur;
        use std::rc::Rc;

        let slur = |target: &str, start: Option<&str>, end: Option<&str>| Slur {
            target: target.to_string(),
            side: None,
            side_end: None,
            line_type: None,
            start_note: start.map(str::to_string),
            end_note: end.map(str::to_string),
            shape: None,
        };
        let event =
            |id: &str, notes: &[&str], ties: &[(&str, &str)], slurs: Vec<Slur>| GlobalSlurEvent {
                event_id: Rc::from(id),
                endpoint: endpoint_snapshot(
                    0.0, 0.0, 0.0, true, true, 12.0, 1, 0.0, 1, 1, 0, 1.0, false, false, None,
                ),
                system_idx: 0,
                part_index: 0,
                staff_idx: 0,
                slurs,
                note_positions: notes.iter().map(|n| (Rc::from(*n), 0.0, 0.0)).collect(),
                tie_links: ties
                    .iter()
                    .map(|(s, t)| (Rc::from(*s), Rc::from(*t)))
                    .collect(),
                glissandos: Vec::new(),
                part_top_staff_y: 0.0,
            };
        let mut grace = event("grace", &["g1"], &[], vec![slur("tgt", None, None)]);
        grace.endpoint.mag = 0.6;
        let events = vec![
            event("context", &["x1"], &[], Vec::new()),
            event(
                "src",
                &["s1", "s2"],
                &[("s2", "m1")],
                vec![slur("tgt", None, None)],
            ),
            // Condensed expansion copy sharing the source event id.
            event("src", &["s3"], &[], Vec::new()),
            event("mid", &["m1"], &[("m1", "t1")], Vec::new()),
            // Earlier owner of a chain note wins note-to-event ownership.
            event("ghost", &["t1"], &[], Vec::new()),
            event("tgt", &["t1", "t2"], &[], Vec::new()),
            event(
                "chord",
                &["c1", "c2"],
                &[],
                vec![slur("end", Some("c2"), Some("e1"))],
            ),
            event("end", &["e1"], &[], Vec::new()),
            event("unrelated", &["u1", "u2"], &[], Vec::new()),
            grace,
        ];

        let mut full = TieChainIndex::default();
        for e in &events {
            full.add_event(
                &e.event_id,
                e.note_positions.iter().map(|(n, _, _)| n.as_ref()),
                e.tie_links.iter().map(|(s, t)| (s.as_ref(), t.as_ref())),
            );
        }
        let sparse = build_global_tie_chain_index(&events);

        assert!(!sparse.event_notes.contains_key("context"));
        assert!(!sparse.event_notes.contains_key("unrelated"));
        assert_eq!(sparse.event_notes.get("src"), full.event_notes.get("src"));
        for e in &events {
            for slur in &e.slurs {
                let start = slur.start_note.as_deref();
                let end = slur.end_note.as_deref();
                assert_eq!(
                    sparse.resolve(&e.event_id, start, true),
                    full.resolve(&e.event_id, start, true)
                );
                for is_grace in [false, true] {
                    assert_eq!(
                        sparse.resolve_slur_target(&slur.target, end, is_grace),
                        full.resolve_slur_target(&slur.target, end, is_grace)
                    );
                }
            }
        }
        assert_eq!(
            sparse.resolve_slur_target("tgt", None, false).event_id,
            "tgt"
        );
        assert_eq!(sparse.resolve("src", None, false).event_id, "ghost");
    }
}
