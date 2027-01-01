use super::{Event, Note, NoteheadShape};

impl Note {
    /// The pitch sets the staff position and accidental. Kit components have
    /// their own position, and slashes sit at the staff center.
    pub fn is_placed_by_pitch(&self) -> bool {
        self.kit_component.is_none() && self.notehead != Some(NoteheadShape::Slash)
    }
}

impl Event {
    /// Every note has a slash notehead, so the chord reads as a single slash.
    pub fn is_slash(&self) -> bool {
        !self.notes().is_empty()
            && self
                .notes()
                .iter()
                .all(|note| note.notehead == Some(NoteheadShape::Slash))
    }

    pub fn is_free_slash(&self) -> bool {
        self.is_slash()
            && self.notes().iter().all(|note| {
                note.notehead_wire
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
