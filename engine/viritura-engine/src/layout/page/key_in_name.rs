//! Whether an automatic instrument name states its key ("Trumpet in C").

use super::{transposition_key_name, PITCH_NAMES};
use crate::model::{ActiveInstrument, Part, TranspositionInName};

/// Standard engraving practice: instruments built in several keys state the
/// key in every name, even "in C", because players otherwise assume the usual
/// key (a part for "Trumpet" reads as B♭). Other named conventions omit only
/// their usual key and state any unusual key. Keyed by MusicXML sound-ID prefix;
/// the longest matching prefix wins. None always states the key; Some omits only
/// that usual key. Keep in sync with `packages/core/src/transpositionInName.ts`.
const CONVENTIONS: &[(&str, Option<&str>)] = &[
    ("brass.cornet", None),
    ("brass.french-horn", None),
    ("brass.trumpet", None),
    ("brass.wagner-tuba", None),
    ("wind.reed.basset-horn", None),
    ("wind.reed.clarinet", None),
    ("brass.baritone-horn", Some("B♭")),
    ("brass.euphonium", Some("C")),
    ("brass.flugelhorn", Some("B♭")),
    ("wind.flutes.flute", Some("C")),
    ("wind.flutes.flute.alto", Some("G")),
    ("wind.reed.clarinet.alto", Some("E♭")),
    ("wind.reed.clarinet.bass", Some("B♭")),
    ("wind.reed.clarinet.contra-alto", Some("E♭")),
    ("wind.reed.clarinet.contrabass", Some("B♭")),
    ("wind.reed.english-horn", Some("F")),
    ("wind.reed.oboe-da-caccia", Some("F")),
    ("wind.reed.oboe-damore", Some("A")),
    ("wind.reed.saxophone.sopranino", Some("E♭")),
    ("wind.reed.saxophone.soprano", Some("B♭")),
    ("wind.reed.saxophone.alto", Some("E♭")),
    ("wind.reed.saxophone.tenor", Some("B♭")),
    ("wind.reed.saxophone.baritone", Some("E♭")),
    ("wind.reed.saxophone.bass", Some("B♭")),
    ("wind.reed.saxophone.contrabass", Some("E♭")),
];

fn convention(instrument_id: &str) -> Option<Option<&'static str>> {
    CONVENTIONS
        .iter()
        .filter(|(prefix, _)| {
            instrument_id
                .strip_prefix(prefix)
                .is_some_and(|rest| rest.is_empty() || rest.starts_with('.'))
        })
        .max_by_key(|(prefix, _)| prefix.len())
        .map(|&(_, usual_key)| usual_key)
}

/// The key an automatic name for `part` states while `active` sounds, if any.
/// Unknown instruments keep the plain rule: state the key only when transposing.
pub(crate) fn name_key(part: &Part, active: ActiveInstrument<'_>) -> Option<&'static str> {
    let transposing =
        transposition_key_name(active.transposition.map_or(0, |t| t.interval.half_steps));
    let show = match part.instrument_extensions.transposition_in_name {
        Some(TranspositionInName::Show) => true,
        Some(TranspositionInName::Hide) => false,
        Some(TranspositionInName::Auto) | None => {
            let instrument_id = active
                .definition
                .map(|d| d.instrument_id.as_str())
                .or(part.instrument_extensions.instrument_id.as_deref());
            match instrument_id.and_then(convention) {
                Some(usual_key) => usual_key != Some(transposing.unwrap_or(PITCH_NAMES[0])),
                None => return transposing,
            }
        }
    };
    show.then(|| transposing.unwrap_or(PITCH_NAMES[0]))
}
