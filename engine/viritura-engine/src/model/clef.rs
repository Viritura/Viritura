use super::measure::PartMeasure;
use serde::{Deserialize, Serialize};

/// Clef sign type — aliased to the MNX `clef-sign` schema (G, F, C, P).
pub use crate::raw::ClefSign;

/// A clef definition (MNX-aligned).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Clef {
    /// Clef sign: G (treble), F (bass), C (alto/tenor), P (percussion — unpitched)
    pub sign: ClefSign,
    /// Staff position in half-spaces from center line.
    /// G clef (treble) = -2, F clef (bass) = 2
    #[serde(rename = "staffPosition")]
    pub staff_position: i32,
    /// Optional rendering color (MNX `simple-color`, e.g. "#ff0000").
    #[serde(skip_serializing_if = "Option::is_none")]
    pub color: Option<String>,
    /// Optional SMuFL glyph name override (e.g. "gClef8vb", "fClef8va").
    /// When set, the renderer uses this glyph instead of the default for the sign.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub glyph: Option<String>,
    /// Ottava transposition in octaves: -2, -1, 1, or 2.
    /// MNX `ottava-amount-or-zero`. Absent or 0 means no transposition.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub octave: Option<i32>,
    /// Whether to display the octave indicator ("8" or "15") on the clef glyph.
    /// Defaults to true when `octave` is set. MNX `showOctave`.
    #[serde(rename = "showOctave", skip_serializing_if = "Option::is_none")]
    pub show_octave: Option<bool>,
    /// Whether this clef should be hidden. MNX `hide`. When true, no glyph is
    /// rendered and no horizontal space is allocated for it (like CSS
    /// `display:none`, not `visibility:hidden`) — notes under the clef still
    /// use its pitch reference. Defaults to false.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub hide: Option<bool>,
}

impl Clef {
    /// Treble clef (G on the second line), the conventional fallback when a
    /// staff declares no clef.
    pub(crate) fn treble() -> Self {
        Self::standard(ClefSign::G)
    }

    /// The conventional clef for a sign: treble (G, second line), bass
    /// (F, fourth line), alto (C, middle line), or percussion (middle line).
    pub(crate) fn standard(sign: ClefSign) -> Self {
        let staff_position = match sign {
            ClefSign::G => -2,
            ClefSign::F => 2,
            ClefSign::C | ClefSign::P => 0,
        };
        Self {
            sign,
            staff_position,
            color: None,
            glyph: None,
            octave: None,
            show_octave: None,
            hide: None,
        }
    }

    /// Whether this clef's glyph should be suppressed and no space reserved
    /// for it, per MNX `hide`. Absent/false means visible.
    pub fn is_hidden(&self) -> bool {
        self.hide == Some(true)
    }

    /// Returns the effective SMuFL glyph name considering `octave`, `showOctave`,
    /// and explicit `glyph` override. Explicit `glyph` takes priority.
    /// When `octave` is set and `showOctave` is true (default), returns the
    /// appropriate ottava clef glyph (e.g. "gClef8vb" for G clef octave=-1).
    /// Reference: SMuFL clef range U+E050–U+E07F.
    pub fn effective_glyph(&self) -> Option<String> {
        if self.glyph.is_some() {
            return self.glyph.clone();
        }
        let octave = match self.octave {
            Some(o) if o != 0 => o,
            _ => return None,
        };
        // showOctave defaults to true when octave is present
        let show = self.show_octave.unwrap_or(true);
        if !show {
            return None;
        }
        match (&self.sign, octave) {
            (ClefSign::G, -1) => Some("gClef8vb".into()),
            (ClefSign::G, 1) => Some("gClef8va".into()),
            (ClefSign::G, -2) => Some("gClef15mb".into()),
            (ClefSign::G, 2) => Some("gClef15ma".into()),
            (ClefSign::F, -1) => Some("fClef8vb".into()),
            (ClefSign::F, 1) => Some("fClef8va".into()),
            (ClefSign::F, -2) => Some("fClef15mb".into()),
            (ClefSign::F, 2) => Some("fClef15ma".into()),
            (ClefSign::C, -1) => Some("cClef8vb".into()),
            _ => None,
        }
    }

    /// Get the diatonic position of the reference note for this clef.
    /// G clef: G4 (diatonic 32), F clef: F3 (diatonic 24), C clef: C4 (diatonic 28).
    /// Percussion (P) clefs have no pitch reference; pitched notes under a P
    /// clef (an unusual but structurally valid combination) fall back to the
    /// same neutral middle-line reference as a C clef.
    /// When `octave` is set, shifts the reference by 7 per octave
    /// (e.g. G clef octave=-1 → G3 = 25, making notes display an octave higher).
    pub fn reference_diatonic(&self) -> i32 {
        let base = match self.sign {
            ClefSign::G => 4 * 7 + 4,           // G4 = 32
            ClefSign::F => 3 * 7 + 3,           // F3 = 24
            ClefSign::C | ClefSign::P => 4 * 7, // C4 = 28
        };
        let octave_shift = self.octave.unwrap_or(0) * 7;
        base + octave_shift
    }

    /// Get the staff line (from bottom, 0-indexed) that the clef reference sits on.
    pub fn line_from_bottom(&self) -> i32 {
        // staffPosition: 0 = middle line (line 2 from bottom)
        // -2 => line 2+1 = 3... actually:
        // MNX: staffPosition is half-spaces, negative = below center
        // treble G on line 2 from bottom: staffPosition = -2
        // line from bottom = 2 + staffPosition/2 ... but -2/2 = -1, 2+(-1)=1
        // Actually for treble: G sits on line 1 from bottom (second line up)
        2 + (self.staff_position as f64 / 2.0).round() as i32
    }
}

/// A positioned clef at a point in a measure.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct PositionedClef {
    pub clef: Clef,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub position: Option<RhythmicPosition>,
    /// Staff number this clef belongs to (1-indexed, for grand staff).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub staff: Option<u32>,
}

impl PartMeasure {
    /// The clef in effect at the measure start: the first declared clef with
    /// no position (an explicit MNX start clef) or at beat 0 (a carried-forward
    /// clef injected by the resolver).
    pub(crate) fn start_clef(&self) -> Option<&PositionedClef> {
        self.clefs.as_deref()?.iter().find(|clef| {
            clef.position
                .as_ref()
                .is_none_or(|position| position.fraction.0 == 0)
        })
    }

    /// The first declared clef, falling back to treble when the measure
    /// declares none.
    pub(crate) fn first_clef_or_treble(&self) -> Clef {
        self.clefs
            .as_deref()
            .and_then(<[PositionedClef]>::first)
            .map_or_else(Clef::treble, |clef| clef.clef.clone())
    }

    /// Declared clef changes as `(beat, clef)` pairs, stably sorted by beat.
    /// Empty when the measure declares no clefs.
    pub(crate) fn clef_changes(&self) -> Vec<(f64, Clef)> {
        let mut changes: Vec<(f64, Clef)> = self
            .clefs
            .iter()
            .flatten()
            .map(|clef| {
                let beat = clef.position.as_ref().map_or(0.0, RhythmicPosition::beats);
                (beat, clef.clef.clone())
            })
            .collect();
        changes.sort_by(|a, b| a.0.total_cmp(&b.0));
        changes
    }
}

/// Rhythmic position within a measure (as a fraction).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, Hash)]
pub struct RhythmicPosition {
    pub fraction: (u32, u32),
}

impl RhythmicPosition {
    /// Position in quarter-note beats from the measure start.
    ///
    /// The fraction is expressed in whole-note units per the MNX spec
    /// (`[1, 4]` = one quarter note from the start = "beat 2"), so the
    /// conversion to quarter-note beats is always `fraction * 4`, independent
    /// of the active time signature. (A whole note spans four quarter beats.)
    pub fn beats(&self) -> f64 {
        if self.fraction.1 == 0 {
            0.0
        } else {
            (self.fraction.0 as f64 / self.fraction.1 as f64) * 4.0
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_treble_clef() {
        let clef = Clef {
            sign: ClefSign::G,
            staff_position: -2,
            color: None,
            glyph: None,
            octave: None,
            show_octave: None,
            hide: None,
        };
        assert_eq!(clef.reference_diatonic(), 32); // G4
        assert_eq!(clef.line_from_bottom(), 1); // second line from bottom
    }

    #[test]
    fn test_bass_clef() {
        let clef = Clef {
            sign: ClefSign::F,
            staff_position: 2,
            color: None,
            glyph: None,
            octave: None,
            show_octave: None,
            hide: None,
        };
        assert_eq!(clef.reference_diatonic(), 24); // F3
        assert_eq!(clef.line_from_bottom(), 3); // fourth line from bottom
    }

    #[test]
    fn test_effective_glyph_no_octave() {
        let clef = Clef {
            sign: ClefSign::G,
            staff_position: -2,
            color: None,
            glyph: None,
            octave: None,
            show_octave: None,
            hide: None,
        };
        assert_eq!(clef.effective_glyph(), None);
    }

    #[test]
    fn test_effective_glyph_octave_zero() {
        let clef = Clef {
            sign: ClefSign::G,
            staff_position: -2,
            color: None,
            glyph: None,
            octave: Some(0),
            show_octave: None,
            hide: None,
        };
        assert_eq!(clef.effective_glyph(), None);
    }

    #[test]
    fn test_effective_glyph_g_clef_8vb() {
        let clef = Clef {
            sign: ClefSign::G,
            staff_position: -2,
            color: None,
            glyph: None,
            octave: Some(-1),
            show_octave: None,
            hide: None,
        };
        assert_eq!(clef.effective_glyph(), Some("gClef8vb".into()));
    }

    #[test]
    fn test_effective_glyph_g_clef_8va() {
        let clef = Clef {
            sign: ClefSign::G,
            staff_position: -2,
            color: None,
            glyph: None,
            octave: Some(1),
            show_octave: None,
            hide: None,
        };
        assert_eq!(clef.effective_glyph(), Some("gClef8va".into()));
    }

    #[test]
    fn test_effective_glyph_g_clef_15mb() {
        let clef = Clef {
            sign: ClefSign::G,
            staff_position: -2,
            color: None,
            glyph: None,
            octave: Some(-2),
            show_octave: None,
            hide: None,
        };
        assert_eq!(clef.effective_glyph(), Some("gClef15mb".into()));
    }

    #[test]
    fn test_effective_glyph_f_clef_8va() {
        let clef = Clef {
            sign: ClefSign::F,
            staff_position: 2,
            color: None,
            glyph: None,
            octave: Some(1),
            show_octave: None,
            hide: None,
        };
        assert_eq!(clef.effective_glyph(), Some("fClef8va".into()));
    }

    #[test]
    fn test_effective_glyph_show_octave_false() {
        let clef = Clef {
            sign: ClefSign::G,
            staff_position: -2,
            color: None,
            glyph: None,
            octave: Some(-1),
            show_octave: Some(false),
            hide: None,
        };
        assert_eq!(clef.effective_glyph(), None);
    }

    #[test]
    fn test_effective_glyph_explicit_override() {
        let clef = Clef {
            sign: ClefSign::G,
            staff_position: -2,
            color: None,
            glyph: Some("fClef".into()),
            octave: Some(-1),
            show_octave: None,
            hide: None,
        };
        assert_eq!(clef.effective_glyph(), Some("fClef".into()));
    }

    #[test]
    fn test_deserialize_ottava_clef() {
        let json = r#"{"sign":"G","staffPosition":-2,"octave":-1,"showOctave":true}"#;
        let clef: Clef = serde_json::from_str(json).unwrap();
        assert_eq!(clef.octave, Some(-1));
        assert_eq!(clef.show_octave, Some(true));
        assert_eq!(clef.effective_glyph(), Some("gClef8vb".into()));
    }

    #[test]
    fn test_serialize_ottava_clef() {
        let clef = Clef {
            sign: ClefSign::G,
            staff_position: -2,
            color: None,
            glyph: None,
            octave: Some(-1),
            show_octave: Some(true),
            hide: None,
        };
        let json = serde_json::to_string(&clef).unwrap();
        assert!(json.contains(r#""octave":-1"#));
        assert!(json.contains(r#""showOctave":true"#));
    }

    #[test]
    fn test_serialize_no_octave_omits_fields() {
        let clef = Clef {
            sign: ClefSign::G,
            staff_position: -2,
            color: None,
            glyph: None,
            octave: None,
            show_octave: None,
            hide: None,
        };
        let json = serde_json::to_string(&clef).unwrap();
        assert!(!json.contains("octave"));
        assert!(!json.contains("showOctave"));
    }

    #[test]
    fn test_reference_diatonic_g_clef_8vb() {
        // G clef octave=-1 → reference is G3 (25) instead of G4 (32)
        let clef = Clef {
            sign: ClefSign::G,
            staff_position: -2,
            color: None,
            glyph: None,
            octave: Some(-1),
            show_octave: None,
            hide: None,
        };
        assert_eq!(clef.reference_diatonic(), 25); // G3 = 3*7+4
    }

    #[test]
    fn test_reference_diatonic_g_clef_8va() {
        // G clef octave=+1 → reference is G5 (39)
        let clef = Clef {
            sign: ClefSign::G,
            staff_position: -2,
            color: None,
            glyph: None,
            octave: Some(1),
            show_octave: None,
            hide: None,
        };
        assert_eq!(clef.reference_diatonic(), 39); // G5 = 5*7+4
    }

    #[test]
    fn test_reference_diatonic_f_clef_8vb() {
        // F clef octave=-1 → reference is F2 (17) instead of F3 (24)
        let clef = Clef {
            sign: ClefSign::F,
            staff_position: 2,
            color: None,
            glyph: None,
            octave: Some(-1),
            show_octave: None,
            hide: None,
        };
        assert_eq!(clef.reference_diatonic(), 17); // F2 = 2*7+3
    }

    #[test]
    fn test_reference_diatonic_g_clef_15mb() {
        // G clef octave=-2 → reference is G2 (18)
        let clef = Clef {
            sign: ClefSign::G,
            staff_position: -2,
            color: None,
            glyph: None,
            octave: Some(-2),
            show_octave: None,
            hide: None,
        };
        assert_eq!(clef.reference_diatonic(), 18); // G2 = 2*7+4
    }

    #[test]
    fn test_reference_diatonic_no_octave_unchanged() {
        // No octave → same as base reference
        let clef = Clef {
            sign: ClefSign::G,
            staff_position: -2,
            color: None,
            glyph: None,
            octave: None,
            show_octave: None,
            hide: None,
        };
        assert_eq!(clef.reference_diatonic(), 32); // G4
        let clef0 = Clef {
            sign: ClefSign::G,
            staff_position: -2,
            color: None,
            glyph: None,
            octave: Some(0),
            show_octave: None,
            hide: None,
        };
        assert_eq!(clef0.reference_diatonic(), 32); // octave=0 same as none
    }
}
