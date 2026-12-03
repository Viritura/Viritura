//! Whether an automatic instrument name states its key ("Trumpet in C").

use super::{transposition_key_name, PITCH_NAMES};
use crate::model::{ActiveInstrument, Part, TranspositionInName};

/// Standard engraving practice: instruments built in several keys state the
/// key in every name, even "in C", because players otherwise assume the usual
/// key (a part for "Trumpet" reads as B♭). Single-key transposing instruments
/// are named without it. Keyed by MusicXML sound-ID prefix; the longest
/// matching prefix wins. Keep in sync with `packages/core/src/partDisplay.ts`.
const CONVENTIONS: &[(&str, bool)] = &[
    ("brass.cornet", true),
    ("brass.french-horn", true),
    ("brass.trumpet", true),
    ("brass.wagner-tuba", true),
    ("wind.reed.basset-horn", true),
    ("wind.reed.clarinet", true),
    ("brass.baritone-horn", false),
    ("brass.euphonium", false),
    ("brass.flugelhorn", false),
    ("wind.flutes.flute", false),
    ("wind.reed.clarinet.alto", false),
    ("wind.reed.clarinet.bass", false),
    ("wind.reed.clarinet.contra-alto", false),
    ("wind.reed.clarinet.contrabass", false),
    ("wind.reed.english-horn", false),
    ("wind.reed.oboe-da-caccia", false),
    ("wind.reed.oboe-damore", false),
    ("wind.reed.saxophone", false),
];

fn convention(instrument_id: &str) -> Option<bool> {
    CONVENTIONS
        .iter()
        .filter(|(prefix, _)| {
            instrument_id
                .strip_prefix(prefix)
                .is_some_and(|rest| rest.is_empty() || rest.starts_with('.'))
        })
        .max_by_key(|(prefix, _)| prefix.len())
        .map(|&(_, show)| show)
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
                Some(show) => show,
                None => return transposing,
            }
        }
    };
    show.then(|| transposing.unwrap_or(PITCH_NAMES[0]))
}
