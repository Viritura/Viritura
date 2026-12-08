use crate::model::{Event, Part, SequenceContent, TablatureDisplay};

fn event_has_tablature(event: &Event) -> bool {
    event.notes().iter().any(|note| note.tab.is_some())
}

fn content_has_tablature(content: &[SequenceContent]) -> bool {
    content.iter().any(|item| match item {
        SequenceContent::Event(event) => event_has_tablature(event),
        SequenceContent::Tuplet(tuplet) => content_has_tablature(&tuplet.content),
        SequenceContent::Grace(grace) => grace.content.iter().any(event_has_tablature),
        SequenceContent::MultiNoteTremolo(tremolo) => {
            tremolo.content.iter().any(event_has_tablature)
        }
        SequenceContent::Space(_) | SequenceContent::Other(_) => false,
    })
}

pub(in crate::layout) fn part_has_tablature(part: &Part) -> bool {
    part.measures.iter().any(|measure| {
        measure
            .sequences
            .iter()
            .any(|sequence| content_has_tablature(&sequence.content))
    })
}

/// Until MNX layouts select TAB staves, a layout staff's provisional choice
/// decides; unset shows TAB only once notes carry string data. A tuning alone
/// never requests TAB display.
pub(in crate::layout) fn part_shows_tablature(
    part: &Part,
    display: Option<TablatureDisplay>,
) -> bool {
    match display {
        Some(TablatureDisplay::Notation) => false,
        Some(TablatureDisplay::Both | TablatureDisplay::Tab) => part
            .measures
            .iter()
            .any(|measure| measure.string_configs.is_some()),
        None => part_has_tablature(part),
    }
}
