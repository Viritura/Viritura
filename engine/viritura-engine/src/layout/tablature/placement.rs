//! String and fret for each note of a TAB event.
//!
//! Notes with native `tab` data keep their string. Notes without it get a
//! default placement so a TAB staff never drops a written pitch: standard
//! fingering practice favours the lowest, most compact position, one note per
//! string, within reach of the fretboard.

use super::tuning::open_string_midi;
use crate::model::{Note, StringConfig};
use std::collections::{HashMap, HashSet};

/// Highest fret a default placement will use.
const MAX_FRET: i64 = 24;
/// Fretted spans wider than this are penalized as hard stretches.
const COMFORTABLE_SPAN: i64 = 4;

/// A note's 1-based string (top line first) and fret.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) struct FretPlacement {
    pub string: i64,
    pub fret: i64,
}

fn explicit_placement(note: &Note, open: &[Option<i64>]) -> Option<FretPlacement> {
    let tab = note.tab.as_ref()?;
    let index = usize::try_from(tab.string.checked_sub(1)?).ok()?;
    let fret = match tab.fret {
        Some(fret) => fret,
        // MNX pitches are sounding pitches; clef octaves and written
        // transposition never affect the string/fret calculation.
        None => i64::from(note.pitch.to_midi()).checked_sub((*open.get(index)?)?)?,
    };
    (fret >= 0).then_some(FretPlacement {
        string: tab.string,
        fret,
    })
}

fn placement_cost(fret_sum: i64, min_fret: i64, max_fret: i64) -> i64 {
    let span = if min_fret <= MAX_FRET {
        max_fret - min_fret
    } else {
        0
    };
    fret_sum + (span - COMFORTABLE_SPAN).max(0) * 10
}

#[derive(Hash, PartialEq, Eq)]
struct SearchState {
    index: usize,
    used: Vec<bool>,
    min_fret: i64,
    max_fret: i64,
}

struct ChordSearch<'a> {
    pitches: &'a [i64],
    open: &'a [Option<i64>],
    used: Vec<bool>,
    chosen: Vec<Option<usize>>,
    best: Vec<Option<usize>>,
    best_placed: usize,
    best_cost: i64,
    seen: HashMap<SearchState, i64>,
}

impl ChordSearch<'_> {
    fn visit(&mut self, i: usize, placed: usize, fret_sum: i64, min_fret: i64, max_fret: i64) {
        let remaining = self.pitches.len() - i;
        if placed + remaining < self.best_placed
            || (placed + remaining == self.best_placed && fret_sum >= self.best_cost)
        {
            return;
        }
        let state = SearchState {
            index: i,
            used: self.used.clone(),
            min_fret,
            max_fret,
        };
        if self
            .seen
            .get(&state)
            .is_some_and(|&previous_sum| previous_sum <= fret_sum)
        {
            return;
        }
        self.seen.insert(state, fret_sum);

        let Some(&pitch) = self.pitches.get(i) else {
            let cost = placement_cost(fret_sum, min_fret, max_fret);
            if placed > self.best_placed || (placed == self.best_placed && cost < self.best_cost) {
                self.best.clone_from(&self.chosen);
                self.best_placed = placed;
                self.best_cost = cost;
            }
            return;
        };
        let mut tried_open_strings = HashSet::new();
        for string in 0..self.open.len() {
            let Some(open) = self.open[string] else {
                continue;
            };
            let fret = pitch - open;
            if !(0..=MAX_FRET).contains(&fret)
                || self.used[string]
                || !tried_open_strings.insert(open)
            {
                continue;
            }
            self.used[string] = true;
            self.chosen.push(Some(string));
            self.visit(
                i + 1,
                placed + 1,
                fret_sum + fret,
                if fret > 0 {
                    min_fret.min(fret)
                } else {
                    min_fret
                },
                if fret > 0 {
                    max_fret.max(fret)
                } else {
                    max_fret
                },
            );
            self.chosen.pop();
            self.used[string] = false;
        }
        self.chosen.push(None);
        self.visit(i + 1, placed, fret_sum, min_fret, max_fret);
        self.chosen.pop();
    }
}

fn assign_pitches(pitches: &[i64], open: &[Option<i64>], used: Vec<bool>) -> Vec<Option<usize>> {
    let mut search = ChordSearch {
        pitches,
        open,
        used,
        chosen: Vec::with_capacity(pitches.len()),
        best: vec![None; pitches.len()],
        best_placed: 0,
        best_cost: i64::MAX,
        seen: HashMap::new(),
    };
    search.visit(0, 0, 0, MAX_FRET + 1, 0);
    search.best
}

/// Place each note of one event. Explicit strings are honoured and reserved;
/// the remaining notes share the free strings. `None` marks a note no free
/// string can reach.
pub(super) fn event_placements(
    notes: &[Note],
    tuning: &StringConfig,
) -> Vec<Option<FretPlacement>> {
    let open: Vec<Option<i64>> = tuning
        .strings
        .iter()
        .map(|info| open_string_midi(&info.pitch))
        .collect();
    let mut placements: Vec<Option<FretPlacement>> = notes
        .iter()
        .map(|note| explicit_placement(note, &open))
        .collect();
    let pending: Vec<usize> = (0..notes.len())
        .filter(|&i| notes[i].tab.is_none())
        .collect();
    if pending.is_empty() {
        return placements;
    }
    let mut used = vec![false; open.len()];
    for note in notes {
        if let Some(index) = note
            .tab
            .as_ref()
            .and_then(|tab| usize::try_from(tab.string.checked_sub(1)?).ok())
            .filter(|&index| index < used.len())
        {
            used[index] = true;
        }
    }
    let pitches: Vec<i64> = pending
        .iter()
        .map(|&i| i64::from(notes[i].pitch.to_midi()))
        .collect();
    let best = assign_pitches(&pitches, &open, used);
    for ((slot, pitch), string) in pending.into_iter().zip(pitches).zip(best) {
        placements[slot] = string.and_then(|string| {
            Some(FretPlacement {
                string: i64::try_from(string).ok()? + 1,
                fret: pitch - open[string]?,
            })
        });
    }
    placements
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn places_large_unison_chords_without_string_permutations() {
        assert_eq!(
            assign_pitches(&[60; 9], &[Some(60); 9], vec![false; 9]),
            (0..9).map(Some).collect::<Vec<_>>()
        );
    }
}
