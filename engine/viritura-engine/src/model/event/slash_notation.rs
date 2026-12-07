use super::{Event, NoteheadShape};

impl Event {
    pub fn is_free_slash(&self) -> bool {
        !self.notes().is_empty()
            && self.notes().iter().all(|note| {
                note.notehead == Some(NoteheadShape::Slash)
                    && note
                        .notehead_wire
                        .as_ref()
                        .and_then(|wire| wire.pointer("/_x/viritura/slashNotation"))
                        .and_then(serde_json::Value::as_str)
                        == Some("free")
            })
    }

    pub fn has_stem(&self) -> bool {
        self.duration.base.has_stem() && !self.is_free_slash()
    }
}
