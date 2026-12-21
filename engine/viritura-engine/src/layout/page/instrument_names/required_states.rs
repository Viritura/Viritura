//! The instruments and tunings a player actually needs, in first-use order.
//!
//! A player who doubles is a native MNX performer of several parts; each part
//! has one instrument and one transposition.

use crate::model::{Part, Score};

pub(super) struct RequiredName {
    pub full: String,
    pub short: String,
}

fn interval(part: &Part) -> (i32, i32) {
    part.transposition.as_ref().map_or((0, 0), |t| {
        (t.interval.half_steps, t.interval.staff_distance)
    })
}

/// Same instrument identity: equal `_x.viritura.instrumentId` base IDs, or
/// equal names when either part has no ID.
pub(crate) fn same_instrument(a: &Part, b: &Part) -> bool {
    match (
        a.instrument_extensions.instrument_id.as_deref(),
        b.instrument_extensions.instrument_id.as_deref(),
    ) {
        (Some(a), Some(b)) => instrument_base_id(a) == instrument_base_id(b),
        _ => a.name.trim() == b.name.trim(),
    }
}

fn instrument_base_id(id: &str) -> &str {
    let Some((base, suffix)) = id.rsplit_once('.') else {
        return id;
    };
    let mut chars = suffix.chars();
    // Keyed MusicXML sound IDs share an instrument; register names do not.
    if matches!(chars.next(), Some('a'..='g')) && matches!(chars.as_str(), "" | "flat" | "sharp") {
        base
    } else {
        id
    }
}

/// The parts a player needs, in first-use order: a switching performer's
/// parts, or the part alone.
fn player_parts(score: &Score, part_index: usize) -> Vec<usize> {
    score.switching_performer(part_index).map_or_else(
        || vec![part_index],
        |performer| performer.parts_in_first_use_order(),
    )
}

pub(super) fn names(score: &Score, part_index: usize) -> Vec<RequiredName> {
    let parts: Vec<&Part> = player_parts(score, part_index)
        .into_iter()
        .map(|index| &score.parts[index])
        .collect();
    parts
        .iter()
        .map(|part| {
            let own = interval(part);
            let same_pitch_other_octave = parts.iter().any(|other| {
                same_instrument(part, other)
                    && interval(other) != own
                    && interval(other).0.rem_euclid(12) == own.0.rem_euclid(12)
            });
            RequiredName {
                full: state_name(part, &part.name, same_pitch_other_octave),
                short: state_name(part, &short_name(part), same_pitch_other_octave),
            }
        })
        .collect()
}

fn state_name(part: &Part, authored: &str, distinguish_octave: bool) -> String {
    let interval = interval(part);
    if !distinguish_octave && interval == (0, 0) {
        return authored.to_string();
    }
    // A pure octave has seven staff steps per twelve semitones.
    if !distinguish_octave
        && interval.0 != 0
        && i64::from(interval.0) * 7 == i64::from(interval.1) * 12
    {
        return authored.to_string();
    }
    format_name(authored, &part.name, interval, interval, distinguish_octave)
}

fn short_name(part: &Part) -> String {
    part.short_name
        .clone()
        .unwrap_or_else(|| super::super::abbreviate_part_name(&part.name))
}

/// The name of `part` at an instrument change: its full name for the change
/// label, or its short name for an advance reminder. A change of tuning on
/// the same instrument states the new key ("Clarinet in A").
pub(crate) fn instrument_change_name(
    part: &Part,
    include_tuning: bool,
    abbreviated: bool,
) -> String {
    let name = if abbreviated {
        short_name(part)
    } else {
        part.name.clone()
    };
    let interval = interval(part);
    if include_tuning {
        return format_name(&name, &part.name, interval, interval, false);
    }
    let (pitch, _) = tuning(interval);
    without_tuning(&name, &pitch, &pitch)
}
fn tuning(interval: (i32, i32)) -> (String, i64) {
    let diatonic = -i64::from(interval.1);
    let chromatic = -i64::from(interval.0);
    let letter = diatonic.rem_euclid(7) as usize;
    let natural = [0, 2, 4, 5, 7, 9, 11][letter] + 12 * diatonic.div_euclid(7);
    let accidental = match chromatic - natural {
        -2 => "\u{1d12b}",
        -1 => "\u{266d}",
        0 => "",
        1 => "\u{266f}",
        2 => "\u{1d12a}",
        _ => {
            let pitch = super::super::transposition_key_name(interval.0).unwrap_or("C");
            return (pitch.to_string(), 4 + chromatic.div_euclid(12));
        }
    };
    (
        format!(
            "{}{accidental}",
            ["C", "D", "E", "F", "G", "A", "B"][letter]
        ),
        4 + diatonic.div_euclid(7),
    )
}

fn format_name(
    authored: &str,
    full: &str,
    interval: (i32, i32),
    default_interval: (i32, i32),
    distinguish_octave: bool,
) -> String {
    let (pitch, octave) = tuning(interval);
    let (default_pitch, _) = tuning(default_interval);
    let mut base = without_tuning(authored, &pitch, &default_pitch);
    let lower = full.to_lowercase();
    let qualifier = if lower.contains("horn") && interval.0.rem_euclid(12) == 2 {
        match interval {
            (2, 1) => Some("alto"),
            (14, 8) => Some("basso"),
            _ => None,
        }
    } else if lower.contains("clarinet") && interval.0.rem_euclid(12) == 9 {
        match interval {
            (-3, -2) => Some("piccolo"),
            (9, 5) => Some("alto"),
            _ => None,
        }
    } else {
        None
    };
    if qualifier.is_some() {
        base = base
            .split_whitespace()
            .filter(|word| !matches!(word.to_lowercase().as_str(), "alto" | "basso" | "piccolo"))
            .collect::<Vec<_>>()
            .join(" ");
    }
    let mut label = format!("{base} in {pitch}");
    if let Some(qualifier) = qualifier {
        label.push_str(&format!(" {qualifier}"));
    } else if distinguish_octave || (interval.0 != 0 && interval.0.rem_euclid(12) == 0) {
        label.push_str(&format!(" (sounds {pitch}{octave} for written C4)"));
    }
    label
}

fn without_tuning(authored: &str, pitch: &str, default_pitch: &str) -> String {
    let mut base = authored.to_string();
    for suffix in [format!(" in {default_pitch}"), format!(" in {pitch}")] {
        if let Some(index) = base.find(&suffix) {
            let end = index + suffix.len();
            if end == base.len() || base[end..].starts_with(' ') {
                base.replace_range(index..end, "");
            }
        }
    }
    base
}
