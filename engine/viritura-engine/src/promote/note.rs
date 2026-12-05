//! Promote MNX `note` + `kit-note` objects.
//!
//! Pitched notes carry `pitch`; kit notes carry `kitComponent` and the model
//! gets a placeholder C4 pitch (callers know to look at `kit_component`).

use crate::model::event::{Note as ModelNote, Written as ModelWritten};
use crate::model::note_markings::{
    NoteMarkings as ModelNoteMarkings, SlideInMarking, SlideOutMarking,
};
use crate::model::pitch::Pitch as ModelPitch;
use crate::promote::articulation::{
    promote_accidental_display, promote_accidental_enclosure, promote_tie,
};
use crate::promote::kit::{promote_native_notehead, promote_perform_options};
use crate::promote::pitch::promote_pitch;
use crate::raw;

fn placeholder_pitch() -> ModelPitch {
    ModelPitch {
        step: "C".into(),
        octave: 4,
        alter: None,
    }
}

pub(crate) fn promote_written(r: raw::Written) -> ModelWritten {
    ModelWritten {
        diatonic_delta: r.diatonic_delta.map(|d| i32::try_from(*d).unwrap_or(0)),
    }
}

pub(crate) fn promote_note(r: raw::Note) -> ModelNote {
    let notehead = r.notehead.as_ref().and_then(promote_native_notehead);
    let notehead_wire = r
        .notehead
        .as_ref()
        .map(|value| serde_json::to_value(value).expect("native notehead is JSON serializable"));
    ModelNote {
        pitch: promote_pitch(r.pitch),
        id: r.id.map(String::from),
        ties: r
            .ties
            .map(|list| list.0.into_iter().map(promote_tie).collect()),
        accidental_display: r.accidental_display.map(promote_accidental_display),
        written: r.written.map(promote_written),
        staff: r.staff.map(|s| u32::try_from(s.0).unwrap_or(1)),
        kit_component: None,
        perform: r.perform.map(promote_perform_options),
        notehead,
        notehead_wire,
        markings: r.markings.map(promote_note_markings),
        tab: r.tab.map(Into::into),
        source_part_index: None,
        source_event_id: None,
        source_note_index: None,
    }
}

fn promote_note_markings(markings: raw::NoteMarkings) -> ModelNoteMarkings {
    ModelNoteMarkings {
        enclosure: markings.enclosure.map(promote_accidental_enclosure),
        id: markings.id.map(String::from),
        comment: markings.c.map(String::from),
        vendor_extensions: markings
            .x
            .and_then(|extensions| serde_json::to_value(extensions).ok()),
        slide_in: markings.slide_in.map(|marking| SlideInMarking {
            type_: marking.type_,
            id: marking.id.map(String::from),
            comment: marking.c.map(String::from),
            vendor_extensions: marking
                .x
                .and_then(|extensions| serde_json::to_value(extensions).ok()),
        }),
        slide_out: markings.slide_out.map(|marking| SlideOutMarking {
            type_: marking.type_,
            id: marking.id.map(String::from),
            comment: marking.c.map(String::from),
            vendor_extensions: marking
                .x
                .and_then(|extensions| serde_json::to_value(extensions).ok()),
        }),
    }
}

pub(crate) fn promote_kit_note_to_note(r: raw::KitNote) -> ModelNote {
    let notehead_wire = r
        .notehead
        .as_ref()
        .map(|value| serde_json::to_value(value).expect("native notehead is JSON serializable"));
    ModelNote {
        pitch: placeholder_pitch(),
        id: r.id.map(String::from),
        ties: r
            .ties
            .map(|list| list.0.into_iter().map(promote_tie).collect()),
        accidental_display: None,
        written: None,
        staff: r.staff.map(|s| u32::try_from(s.0).unwrap_or(1)),
        kit_component: Some(String::from(r.kit_component)),
        perform: r.perform.map(promote_perform_options),
        notehead: r.notehead.as_ref().and_then(promote_native_notehead),
        notehead_wire,
        markings: r.markings.map(|markings| ModelNoteMarkings {
            enclosure: markings.enclosure.map(promote_accidental_enclosure),
            id: markings.id.map(String::from),
            comment: markings.c.map(String::from),
            vendor_extensions: markings.x.map(|extensions| {
                serde_json::to_value(extensions).expect("raw vendor extensions are serializable")
            }),
            slide_in: None,
            slide_out: None,
        }),
        tab: None,
        source_part_index: None,
        source_event_id: None,
        source_note_index: None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn promotes_pitched_note() {
        let json = r#"{"pitch":{"step":"E","octave":4},"id":"n1","notehead":{"shape":"diamond"}}"#;
        let r: raw::Note = serde_json::from_str(json).unwrap();
        let n = promote_note(r);
        assert_eq!(n.pitch.step, "E");
        assert_eq!(n.id.as_deref(), Some("n1"));
        assert_eq!(n.notehead, Some(crate::model::kit::NoteheadShape::Diamond));
        assert!(n.kit_component.is_none());
    }

    #[test]
    fn native_notehead_preserves_global_attributes() {
        let json = r#"{"pitch":{"step":"E","octave":4},"notehead":{"shape":"x","id":"head","_c":"notehead"}}"#;
        let r: raw::Note = serde_json::from_str(json).unwrap();
        let note = promote_note(r);
        assert_eq!(note.notehead, Some(crate::model::kit::NoteheadShape::X));
        assert_eq!(
            serde_json::to_value(note).unwrap()["notehead"],
            serde_json::json!({
                "shape":"x","id":"head","_c":"notehead"
            })
        );
    }

    #[test]
    fn promotes_kit_note_override() {
        let json = r#"{"kitComponent":"snare","notehead":{"shape":"square"}}"#;
        let r: raw::KitNote = serde_json::from_str(json).unwrap();
        assert_eq!(
            promote_kit_note_to_note(r).notehead,
            Some(crate::model::kit::NoteheadShape::Square)
        );
    }

    #[test]
    fn promotes_native_custom_notehead_glyph() {
        let json = r#"{"pitch":{"step":"C","octave":4},"notehead":{"shape":"custom","glyph":"noteheadXBlack"}}"#;
        let raw: raw::Note = serde_json::from_str(json).unwrap();
        let note = promote_note(raw);
        assert_eq!(
            note.notehead,
            Some(crate::model::kit::NoteheadShape::Custom(
                crate::render::smufl::smufl::NOTEHEAD_X_BLACK
            ))
        );
        assert_eq!(
            serde_json::to_value(note).unwrap()["notehead"],
            serde_json::json!({"shape":"custom","glyph":"noteheadXBlack"})
        );
    }

    #[test]
    fn promotes_kit_note_with_placeholder() {
        let json = r#"{"kitComponent":"snare","id":"k1"}"#;
        let r: raw::KitNote = serde_json::from_str(json).unwrap();
        let n = promote_kit_note_to_note(r);
        assert_eq!(n.kit_component.as_deref(), Some("snare"));
        assert_eq!(n.pitch.step, "C");
        assert_eq!(n.pitch.octave, 4);
    }

    #[test]
    fn promotes_note_scoped_slide_markings_and_metadata() {
        let raw_note: raw::Note = serde_json::from_str(
            r#"{
                "id":"n1",
                "pitch":{"step":"E","octave":4},
                "markings":{
                    "id":"container",
                    "slideIn": {
                        "type": "scoop",
                        "id": "mark1",
                        "_c": "phrase pickup",
                        "_x": {"viritura": {"source": "editor"}}
                    },
                    "slideOut": {"type": "doit"}
                }
            }"#,
        )
        .unwrap();

        let promoted = promote_note(raw_note);
        let markings = promoted.markings.expect("note markings are promoted");
        assert_eq!(markings.id.as_deref(), Some("container"));
        let slide_in = markings.slide_in.expect("slideIn is promoted");
        assert_eq!(
            slide_in.type_,
            crate::model::note_markings::SlideInType::Scoop
        );
        assert_eq!(slide_in.id.as_deref(), Some("mark1"));
        assert_eq!(slide_in.comment.as_deref(), Some("phrase pickup"));
        assert_eq!(
            slide_in
                .vendor_extensions
                .and_then(|extensions| extensions.get("viritura").cloned()),
            Some(serde_json::json!({"source": "editor"}))
        );
        assert_eq!(
            markings.slide_out.unwrap().type_,
            crate::model::note_markings::SlideOutType::Doit
        );
    }
}
