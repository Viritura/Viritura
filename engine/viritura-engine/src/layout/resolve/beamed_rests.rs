//! Rests named as members of authored beams.
//!
//! MNX beams may list the rests they span. Standard engraving practice beams
//! only the notes: stems attach to noteheads and interior rests sit beneath the
//! beam. Layout therefore keeps beam membership to stemmed events, and a rest
//! member, which has no notehead to anchor a stem, is dropped before any beam
//! geometry is computed.

use std::collections::HashSet;

use crate::model::{Beam, PartMeasure, SequenceContent};

pub(crate) fn drop_rest_beam_members(measure: &mut PartMeasure) {
    let Some(beams) = measure.beams.as_mut() else {
        return;
    };
    let mut rest_ids = HashSet::new();
    for sequence in &measure.sequences {
        collect_rest_ids(&sequence.content, &mut rest_ids);
    }
    if rest_ids.is_empty() {
        return;
    }
    for beam in beams {
        retain_non_rests(beam, &rest_ids);
    }
}

fn collect_rest_ids<'a>(content: &'a [SequenceContent], ids: &mut HashSet<&'a str>) {
    for item in content {
        match item {
            SequenceContent::Event(event) if event.is_rest() => {
                ids.extend(event.id.as_deref());
            }
            SequenceContent::Tuplet(tuplet) => collect_rest_ids(&tuplet.content, ids),
            _ => {}
        }
    }
}

fn retain_non_rests(beam: &mut Beam, rest_ids: &HashSet<&str>) {
    beam.events.retain(|id| !rest_ids.contains(id.as_str()));
    for inner in &mut beam.beams {
        retain_non_rests(inner, rest_ids);
    }
    beam.beams.retain(|inner| !inner.events.is_empty());
}
