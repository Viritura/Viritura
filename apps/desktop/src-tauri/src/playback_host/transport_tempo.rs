//! The score's tempo and meter curve, advertised to hosted plugins.
//!
//! Notes reach a plugin as precompiled, sample-offset MIDI, so note timing never
//! depends on this module. Plugins also read the host `ProcessContext` for
//! tempo-synced behaviour: measured tremolo, synced LFOs and delays,
//! arpeggiators. The frontend sends the playback timeline's tempo map with each
//! prepared score, and the engine follows it while the transport runs. Each
//! segment is linear in BPM over quarter notes, matching the frontend's
//! `TempoModel`, so rit. and accel. ramps follow the same closed-form curve the
//! notes were timed against.

use serde::Deserialize;
use vst3_host::plugin::TransportPosition;

use super::mixer::MixerCore;
use super::SAMPLE_RATE;

/// Tempo advertised when a score has no tempo map: MNX's default quarter = 120.
const DEFAULT_BPM: f64 = 120.0;
/// Slopes below this (BPM per quarter note) are treated as constant.
const RAMP_EPS: f64 = 1e-6;
/// Tempo changes smaller than this are not re-sent to plugins.
const BPM_EPS: f64 = 1e-4;

/// One piece of the tempo curve, starting at a timeline second.
#[derive(Clone, Copy, Debug, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct TempoSegment {
    pub seconds: f64,
    pub quarters: f64,
    pub bpm: f64,
    /// BPM change per quarter note until the next segment.
    #[serde(default)]
    pub slope: f64,
    /// A caesura or grand pause: time passes, the musical position holds.
    #[serde(default)]
    pub paused: bool,
}

#[derive(Clone, Copy, Debug, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
struct MeterPoint {
    seconds: f64,
    numerator: i32,
    denominator: i32,
}

/// The transport tempo map for the prepared score.
#[derive(Clone, Debug, Default, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct TransportTempoMap {
    #[serde(default)]
    segments: Vec<TempoSegment>,
    #[serde(default)]
    meters: Vec<MeterPoint>,
}

/// The transport state at one timeline second.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct TransportFrame {
    pub bpm: f64,
    pub quarters: f64,
    /// Index of the governing tempo segment.
    pub segment: Option<usize>,
    /// Inside a caesura, where the plugin's own position integration overshoots.
    pub paused: bool,
    pub meter: (i32, i32),
}

impl TransportTempoMap {
    /// Reject maps a plugin could not follow: non-finite values, non-positive
    /// tempi, unsorted boundaries, or meters outside the VST3 denominators.
    pub fn validate(&self) -> Result<(), String> {
        let mut previous = f64::NEG_INFINITY;
        for segment in &self.segments {
            let values = [
                segment.seconds,
                segment.quarters,
                segment.bpm,
                segment.slope,
            ];
            if values.iter().any(|value| !value.is_finite()) || segment.bpm <= 0.0 {
                return Err("tempo segments need finite values and a positive tempo".to_owned());
            }
            if segment.seconds < previous {
                return Err("tempo segments must be sorted by time".to_owned());
            }
            previous = segment.seconds;
        }
        let mut previous = f64::NEG_INFINITY;
        for meter in &self.meters {
            if !meter.seconds.is_finite() || meter.seconds < previous {
                return Err("meter changes must be finite and sorted by time".to_owned());
            }
            if meter.numerator <= 0 || !matches!(meter.denominator, 1 | 2 | 4 | 8 | 16) {
                return Err(format!(
                    "unsupported meter {}/{}",
                    meter.numerator, meter.denominator
                ));
            }
            previous = meter.seconds;
        }
        Ok(())
    }

    /// The tempo, musical position, and meter at `seconds` on the playback timeline.
    pub fn at(&self, seconds: f64) -> TransportFrame {
        let meter = last_at(&self.meters, seconds, |meter| meter.seconds)
            .map(|index| {
                let meter = self.meters[index];
                (meter.numerator, meter.denominator)
            })
            .unwrap_or((4, 4));
        let Some(index) = last_at(&self.segments, seconds, |segment| segment.seconds)
            .or_else(|| (!self.segments.is_empty()).then_some(0))
        else {
            return TransportFrame {
                bpm: DEFAULT_BPM,
                quarters: seconds * DEFAULT_BPM / 60.0,
                segment: None,
                paused: false,
                meter,
            };
        };
        let segment = self.segments[index];
        let elapsed = seconds - segment.seconds;
        let (bpm, advanced) = if segment.paused {
            (segment.bpm, 0.0)
        } else if segment.slope.abs() < RAMP_EPS {
            (segment.bpm, elapsed * segment.bpm / 60.0)
        } else {
            // Linear in BPM over quarters: bpm(t) = bpm0 · e^(slope·t/60).
            let bpm = segment.bpm * (elapsed * segment.slope / 60.0).exp();
            (bpm, (bpm - segment.bpm) / segment.slope)
        };
        TransportFrame {
            bpm,
            quarters: segment.quarters + advanced,
            segment: Some(index),
            paused: segment.paused,
            meter,
        }
    }
}

/// Index of the last item whose time is at or before `seconds`.
fn last_at<T>(items: &[T], seconds: f64, time: impl Fn(&T) -> f64) -> Option<usize> {
    items
        .partition_point(|item| time(item) <= seconds + 1e-9)
        .checked_sub(1)
}

/// Follows the tempo map while the transport runs, sending plugins only changes.
#[derive(Debug, Default)]
pub struct TempoFollower {
    map: TransportTempoMap,
    applied: Option<TransportFrame>,
}

impl TempoFollower {
    pub fn set_map(&mut self, map: TransportTempoMap) -> Result<(), String> {
        map.validate()?;
        self.map = map;
        self.applied = None;
        Ok(())
    }

    /// Advertise the transport at `seconds`. A relocation (start, seek, or
    /// entering or leaving a caesura) also moves every plugin's musical
    /// position; otherwise plugins integrate position from the advertised tempo,
    /// which follows the same curve as the map.
    pub fn follow(&mut self, core: &mut MixerCore, seconds: f64, relocate: bool) {
        let frame = self.map.at(seconds);
        let applied = self.applied;
        let relocate = relocate
            || applied
                .is_none_or(|last| last.segment != frame.segment && (last.paused || frame.paused));
        let tempo_changed = applied.is_none_or(|last| (last.bpm - frame.bpm).abs() > BPM_EPS);
        let meter_changed = applied.is_none_or(|last| last.meter != frame.meter);
        if !(relocate || tempo_changed || meter_changed) {
            return;
        }
        let position = relocate.then(|| TransportPosition {
            samples: (seconds * SAMPLE_RATE).round() as i64,
            quarter_notes: frame.quarters,
        });
        core.for_each_strip(|strip| strip.set_transport(frame.bpm, frame.meter, position));
        self.applied = Some(frame);
    }

    /// Forget what plugins were last told, so the next follow resends everything.
    pub fn invalidate(&mut self) {
        self.applied = None;
    }
}

#[cfg(test)]
mod tests {
    use super::{MeterPoint, TempoSegment, TransportTempoMap};

    fn segment(seconds: f64, quarters: f64, bpm: f64, slope: f64, paused: bool) -> TempoSegment {
        TempoSegment {
            seconds,
            quarters,
            bpm,
            slope,
            paused,
        }
    }

    #[test]
    fn empty_map_plays_at_the_default_tempo() {
        let frame = TransportTempoMap::default().at(1.5);
        assert_eq!(frame.bpm, 120.0);
        assert_eq!(frame.quarters, 3.0);
        assert_eq!(frame.meter, (4, 4));
    }

    #[test]
    fn follows_a_ritardando_on_the_closed_form_curve() {
        // 120 → 60 over quarters 4..8, as the frontend's TempoModel integrates it.
        let map = TransportTempoMap {
            segments: vec![
                segment(0.0, 0.0, 120.0, 0.0, false),
                segment(2.0, 4.0, 120.0, -15.0, false),
            ],
            meters: vec![],
        };
        let ramp_seconds = (60.0 / -15.0) * (60.0_f64 / 120.0).ln();
        let end = map.at(2.0 + ramp_seconds);
        assert!((end.bpm - 60.0).abs() < 1e-9, "{}", end.bpm);
        assert!((end.quarters - 8.0).abs() < 1e-9, "{}", end.quarters);
        let middle = map.at(2.0 + ramp_seconds / 2.0);
        assert!(middle.bpm < 120.0 && middle.bpm > 60.0);
    }

    #[test]
    fn caesura_holds_position_then_resumes_on_a_new_segment() {
        let map = TransportTempoMap {
            segments: vec![
                segment(0.0, 0.0, 60.0, 0.0, false),
                segment(4.0, 4.0, 60.0, 0.0, true),
                segment(5.5, 4.0, 60.0, 0.0, false),
            ],
            meters: vec![],
        };
        assert_eq!(map.at(5.0).quarters, 4.0);
        assert_eq!(map.at(5.0).segment, Some(1));
        assert!(map.at(5.0).paused);
        assert_eq!(map.at(6.5).quarters, 5.0);
        assert_eq!(map.at(6.5).segment, Some(2));
        assert!(!map.at(6.5).paused);
    }

    #[test]
    fn applies_meter_changes_by_time() {
        let map = TransportTempoMap {
            segments: vec![],
            meters: vec![
                MeterPoint {
                    seconds: 0.0,
                    numerator: 4,
                    denominator: 4,
                },
                MeterPoint {
                    seconds: 8.0,
                    numerator: 7,
                    denominator: 8,
                },
            ],
        };
        assert_eq!(map.at(7.9).meter, (4, 4));
        assert_eq!(map.at(8.0).meter, (7, 8));
        assert!(map.validate().is_ok());
    }

    #[test]
    fn rejects_unfollowable_maps() {
        let unsorted = TransportTempoMap {
            segments: vec![
                segment(1.0, 2.0, 120.0, 0.0, false),
                segment(0.0, 0.0, 120.0, 0.0, false),
            ],
            meters: vec![],
        };
        assert!(unsorted.validate().is_err());
        let bad_meter = TransportTempoMap {
            segments: vec![],
            meters: vec![MeterPoint {
                seconds: 0.0,
                numerator: 3,
                denominator: 32,
            }],
        };
        assert!(bad_meter.validate().is_err());
    }
}
